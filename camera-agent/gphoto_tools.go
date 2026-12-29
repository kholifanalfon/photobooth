package main

import (
	"bytes"
	"context"
	"fmt"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

func gphotoEnv(gphotoPath string) []string {
	env := os.Environ()
	dir := filepath.Dir(gphotoPath)
	if sub := findFirstSubdir(filepath.Join(dir, "lib", "libgphoto2")); sub != "" {
		env = append(env, "CAMLIBS="+sub)
	}
	if sub := findFirstSubdir(filepath.Join(dir, "lib", "libgphoto2_port")); sub != "" {
		env = append(env, "IOLIBS="+sub)
	}
	return env
}

func findFirstSubdir(parent string) string {
	entries, err := os.ReadDir(parent)
	if err != nil {
		return ""
	}
	for _, e := range entries {
		if e.IsDir() {
			return filepath.Join(parent, e.Name())
		}
	}
	return ""
}

const gphotoCmdTimeout = 15 * time.Second

type gphotoResult struct {
	Action   string
	Output   string
	Err      error
	Duration time.Duration
	Cameras  []string
}

func runGphotoCommand(gphotoPath string, action string, args ...string) gphotoResult {
	start := time.Now()
	if gphotoPath == "" {
		return gphotoResult{
			Action: action,
			Err:    fmt.Errorf("gphoto2 tidak ditemukan di bin/%s/ atau PATH", runtime.GOOS),
		}
	}

	ctx, cancel := context.WithTimeout(context.Background(), gphotoCmdTimeout)
	defer cancel()

	cmd := exec.CommandContext(ctx, gphotoPath, args...)
	cmd.Env = gphotoEnv(gphotoPath)
	var stdout, stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr

	err := cmd.Run()
	duration := time.Since(start)

	out := strings.TrimSpace(stdout.String())
	errOut := strings.TrimSpace(stderr.String())
	if errOut != "" {
		if out != "" {
			out += "\n\n[stderr]\n" + errOut
		} else {
			out = errOut
		}
	}
	if ctx.Err() == context.DeadlineExceeded {
		err = fmt.Errorf("timeout setelah %s", gphotoCmdTimeout)
	}

	res := gphotoResult{
		Action:   action,
		Output:   out,
		Err:      err,
		Duration: duration,
	}
	if action == "list-cameras" && err == nil {
		res.Cameras = parseGphotoCameraList(stdout.String())
	}
	return res
}

func parseGphotoCameraList(raw string) []string {
	lines := strings.Split(raw, "\n")
	cameras := make([]string, 0, len(lines))
	for _, line := range lines {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		if strings.HasPrefix(line, "Supported cameras:") {
			continue
		}
		line = strings.TrimPrefix(line, "\"")
		line = strings.TrimSuffix(line, "\"")
		line = strings.TrimSpace(line)
		if line != "" {
			cameras = append(cameras, line)
		}
	}
	return cameras
}

func filterCameras(cameras []string, query string) []string {
	q := strings.ToLower(strings.TrimSpace(query))
	if q == "" {
		return cameras
	}
	tokens := strings.Fields(q)
	out := make([]string, 0, 64)
	for _, cam := range cameras {
		lc := strings.ToLower(cam)
		match := true
		for _, tok := range tokens {
			if !strings.Contains(lc, tok) {
				match = false
				break
			}
		}
		if match {
			out = append(out, cam)
		}
	}
	return out
}

func tryGphotoDaemonCapture(mode, outFile string) bool {
	body := fmt.Sprintf(`{"mode":%q,"outFile":%q}`, mode, outFile)
	client := &http.Client{Timeout: 2 * time.Second}
	resp, err := client.Post("http://127.0.0.1:8089/capture", "application/json", strings.NewReader(body))
	if err != nil {
		return false
	}
	defer resp.Body.Close()
	return resp.StatusCode == http.StatusOK
}

func resolveGphotoDaemonPath() string {
	names := []string{"photobooth-gphoto-daemon"}
	if runtime.GOOS == "windows" {
		names = []string{"photobooth-gphoto-daemon-windows-amd64.exe", "photobooth-gphoto-daemon.exe"}
	}
	dirs := []string{"."}
	if exe, err := os.Executable(); err == nil {
		exeDir := filepath.Dir(exe)
		dirs = append(dirs, exeDir, filepath.Join(exeDir, "dist"))
	}
	for _, d := range dirs {
		for _, n := range names {
			p := filepath.Join(d, n)
			if info, err := os.Stat(p); err == nil && !info.IsDir() {
				if abs, err := filepath.Abs(p); err == nil {
					return abs
				}
				return p
			}
		}
	}
	return ""
}

func ensureGphotoDaemon(ip string) error {
	if ip == "" {
		return nil
	}
	client := &http.Client{Timeout: 1 * time.Second}
	if resp, err := client.Get("http://127.0.0.1:8089/status"); err == nil {
		resp.Body.Close()
		// Daemon already running — tell it to connect to this IP.
		reqBody := fmt.Sprintf(`{"ip":%q}`, ip)
		cResp, cErr := client.Post("http://127.0.0.1:8089/connect", "application/json", strings.NewReader(reqBody))
		if cErr != nil {
			return cErr
		}
		cResp.Body.Close()
		return nil
	}

	daemonPath := resolveGphotoDaemonPath()
	if daemonPath == "" {
		return nil // fallback to direct gphoto2 if daemon binary not present
	}
	var cmd *exec.Cmd
	if runtime.GOOS == "windows" {
		cmd = exec.Command("cmd", "/c", "start", "Photobooth gPhoto2 Daemon", daemonPath, "-ip="+ip)
	} else if runtime.GOOS == "darwin" {
		script := fmt.Sprintf(`tell application "Terminal" to do script "'%s' -ip='%s'"`, daemonPath, ip)
		cmd = exec.Command("osascript", "-e", script)
	} else {
		cmd = exec.Command(daemonPath, "-ip="+ip)
	}
	return cmd.Start()
}

var runtimeCameraMode string

func setRuntimeCameraMode(mode string) {
	runtimeCameraMode = strings.ToLower(strings.TrimSpace(mode))
}

func getRuntimeCameraMode(fallback string) string {
	if runtimeCameraMode != "" {
		return runtimeCameraMode
	}
	return fallback
}

func supportsWirelessLivePreview(abilitiesOutput string) bool {
	lower := strings.ToLower(abilitiesOutput)
	return strings.Contains(lower, ": preview") || strings.Contains(lower, "capture choices") && strings.Contains(lower, "preview")
}
