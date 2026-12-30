package camera

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"
)

const gphotoCmdTimeout = 15 * time.Second

// ModeState stores the active camera mode safely across goroutines.
type ModeState struct {
	mu   sync.RWMutex
	mode string
}

// NewModeState creates a ModeState initialized with the given mode.
func NewModeState(initial string) *ModeState {
	return &ModeState{mode: strings.ToLower(strings.TrimSpace(initial))}
}

// Set updates the runtime camera mode.
func (m *ModeState) Set(mode string) {
	m.mu.Lock()
	m.mode = strings.ToLower(strings.TrimSpace(mode))
	m.mu.Unlock()
}

// Get returns the active camera mode, or fallback if unset.
func (m *ModeState) Get(fallback string) string {
	if m == nil {
		return fallback
	}
	m.mu.RLock()
	v := m.mode
	m.mu.RUnlock()
	if v != "" {
		return v
	}
	return fallback
}

// GphotoResult holds the output and metadata of a gphoto2 invocation.
type GphotoResult struct {
	Action   string
	Output   string
	Err      error
	Duration time.Duration
	Cameras  []string
}

// ResolveGphoto2Path locates a bundled gphoto2 binary in bin/<os>/ or on PATH.
func ResolveGphoto2Path() (string, string) {
	binName := "gphoto2"
	if runtime.GOOS == "windows" {
		binName = "gphoto2.exe"
	}
	candidates := []string{
		filepath.Join("bin", runtime.GOOS, binName),
		filepath.Join("bin", binName),
	}
	if exe, err := os.Executable(); err == nil {
		exeDir := filepath.Dir(exe)
		candidates = append(candidates,
			filepath.Join(exeDir, "bin", runtime.GOOS, binName),
			filepath.Join(exeDir, "bin", binName),
			filepath.Join(exeDir, binName),
		)
	}
	for _, c := range candidates {
		if info, err := os.Stat(c); err == nil && !info.IsDir() {
			if abs, err := filepath.Abs(c); err == nil {
				return abs, "bundled"
			}
			return c, "bundled"
		}
	}
	if p, err := exec.LookPath(binName); err == nil {
		return p, "system"
	}
	return "", ""
}

// GphotoEnv builds the environment slice with CAMLIBS/IOLIBS when bundled next to gphoto2.
func GphotoEnv(gphotoPath string) []string {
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

// RunGphotoCommand executes gphoto2 with a bounded timeout.
func RunGphotoCommand(gphotoPath, action string, args ...string) GphotoResult {
	start := time.Now()
	if gphotoPath == "" {
		return GphotoResult{
			Action: action,
			Err:    fmt.Errorf("gphoto2 tidak ditemukan di bin/%s/ atau PATH", runtime.GOOS),
		}
	}

	ctx, cancel := context.WithTimeout(context.Background(), gphotoCmdTimeout)
	defer cancel()

	cmd := exec.CommandContext(ctx, gphotoPath, args...)
	cmd.Env = GphotoEnv(gphotoPath)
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

	res := GphotoResult{
		Action:   action,
		Output:   out,
		Err:      err,
		Duration: duration,
	}
	if action == "list-cameras" && err == nil {
		res.Cameras = ParseGphotoCameraList(stdout.String())
	}
	return res
}

// ParseGphotoCameraList extracts camera model names from `gphoto2 --list-cameras`.
func ParseGphotoCameraList(raw string) []string {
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

// FilterCameras returns camera names containing all whitespace-separated tokens in query.
func FilterCameras(cameras []string, query string) []string {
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

var daemonCaptureURL = "http://127.0.0.1:8089/capture"

// TryGphotoDaemonCapture asks the local gphoto daemon to capture if running.
func TryGphotoDaemonCapture(mode, outFile string) bool {
	body := fmt.Sprintf(`{"mode":%q,"outFile":%q}`, mode, outFile)
	client := &http.Client{Timeout: 2 * time.Second}
	resp, err := client.Post(daemonCaptureURL, "application/json", strings.NewReader(body))
	if err != nil {
		return false
	}
	defer resp.Body.Close()
	return resp.StatusCode == http.StatusOK
}

// ResolveGphotoDaemonPath searches for the photobooth-gphoto-daemon binary.
func ResolveGphotoDaemonPath() string {
	names := []string{"photobooth-gphoto-daemon"}
	switch runtime.GOOS {
	case "windows":
		names = []string{
			fmt.Sprintf("photobooth-gphoto-daemon-windows-%s.exe", runtime.GOARCH),
			"photobooth-gphoto-daemon-windows-amd64.exe",
			"photobooth-gphoto-daemon.exe",
		}
	case "darwin":
		names = []string{
			fmt.Sprintf("photobooth-gphoto-daemon-macos-%s", runtime.GOARCH),
			"photobooth-gphoto-daemon",
		}
	case "linux":
		names = []string{
			fmt.Sprintf("photobooth-gphoto-daemon-linux-%s", runtime.GOARCH),
			"photobooth-gphoto-daemon",
		}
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

var (
	daemonMu  sync.Mutex
	daemonCmd *exec.Cmd
)

// DaemonStatus describes the current state reported by photobooth-gphoto-daemon.
type DaemonStatus struct {
	Running   bool   `json:"running"`
	Connected bool   `json:"connected"`
	IP        string `json:"ip"`
	LastError string `json:"lastError"`
}

// GetGphotoDaemonStatus queries http://127.0.0.1:8089/status.
func GetGphotoDaemonStatus() DaemonStatus {
	client := &http.Client{Timeout: 800 * time.Millisecond}
	resp, err := client.Get("http://127.0.0.1:8089/status")
	if err != nil {
		return DaemonStatus{}
	}
	defer resp.Body.Close()
	var st DaemonStatus
	if err := json.NewDecoder(resp.Body).Decode(&st); err != nil {
		return DaemonStatus{}
	}
	st.Running = true
	return st
}

// StopGphotoDaemon terminates the daemon process spawned by this agent (if any).
func StopGphotoDaemon() {
	daemonMu.Lock()
	cmd := daemonCmd
	daemonCmd = nil
	daemonMu.Unlock()
	if cmd != nil && cmd.Process != nil {
		_ = cmd.Process.Kill()
		_, _ = cmd.Process.Wait()
	}
}

// EnsureGphotoDaemon starts or connects the local gphoto daemon for the given camera IP.
func EnsureGphotoDaemon(ip string) error {
	if ip == "" {
		return nil
	}
	client := &http.Client{Timeout: 1 * time.Second}
	if resp, err := client.Get("http://127.0.0.1:8089/status"); err == nil {
		resp.Body.Close()
		reqBody := fmt.Sprintf(`{"ip":%q}`, ip)
		cResp, cErr := client.Post("http://127.0.0.1:8089/connect", "application/json", strings.NewReader(reqBody))
		if cErr != nil {
			return cErr
		}
		cResp.Body.Close()
		return nil
	}

	daemonPath := ResolveGphotoDaemonPath()
	if daemonPath == "" {
		return fmt.Errorf("binary photobooth-gphoto-daemon tidak ditemukan")
	}
	cmd := exec.Command(daemonPath, "-ip="+ip)
	env := os.Environ()
	if runtime.GOOS == "darwin" {
		pathVal := os.Getenv("PATH")
		extra := "/opt/homebrew/bin:/usr/local/bin"
		if pathVal == "" {
			pathVal = extra
		} else if !strings.Contains(pathVal, "/opt/homebrew/bin") {
			pathVal = pathVal + ":" + extra
		}
		env = append(env, "PATH="+pathVal)
	}
	if gp, _ := ResolveGphoto2Path(); gp != "" {
		gpDir := filepath.Dir(gp)
		env = append(env, "PATH="+gpDir+":"+os.Getenv("PATH"))
		env = append(env, GphotoEnv(gp)...)
	}
	cmd.Env = env
	configureDaemonCmd(cmd)
	if err := cmd.Start(); err != nil {
		return err
	}
	daemonMu.Lock()
	daemonCmd = cmd
	daemonMu.Unlock()
	return nil
}

// SupportsWirelessLivePreview reports whether gphoto2 abilities output indicates preview support.
func SupportsWirelessLivePreview(abilitiesOutput string) bool {
	lower := strings.ToLower(abilitiesOutput)
	return strings.Contains(lower, ": preview") || (strings.Contains(lower, "capture choices") && strings.Contains(lower, "preview"))
}
