package main

import (
	"bufio"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
)

type daemon struct {
	mu        sync.Mutex
	cmd       *exec.Cmd
	stdin     io.WriteCloser
	cameraIP  string
	connected bool
	lastError string
}

func resolveGphoto2() string {
	binName := "gphoto2"
	subDir := runtime.GOOS
	if runtime.GOOS == "windows" {
		binName = "gphoto2.exe"
	}
	candidates := []string{
		filepath.Join("bin", subDir, binName),
	}
	if exe, err := os.Executable(); err == nil {
		exeDir := filepath.Dir(exe)
		candidates = append(candidates,
			filepath.Join(exeDir, "bin", subDir, binName),
			filepath.Join(exeDir, "..", "bin", subDir, binName),
		)
	}
	for _, c := range candidates {
		if info, err := os.Stat(c); err == nil && !info.IsDir() {
			if abs, err := filepath.Abs(c); err == nil {
				return abs
			}
			return c
		}
	}
	if p, err := exec.LookPath("gphoto2"); err == nil {
		return p
	}
	return ""
}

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

func (d *daemon) disconnectLocked() {
	if d.stdin != nil {
		_, _ = io.WriteString(d.stdin, "exit\n")
		_ = d.stdin.Close()
		d.stdin = nil
	}
	if d.cmd != nil && d.cmd.Process != nil {
		_ = d.cmd.Process.Kill()
		_, _ = d.cmd.Process.Wait()
		d.cmd = nil
	}
	d.connected = false
}

func (d *daemon) connect(ip string) error {
	d.mu.Lock()
	defer d.mu.Unlock()

	if d.connected && d.cameraIP == ip && d.stdin != nil {
		return nil
	}
	d.disconnectLocked()

	bin := resolveGphoto2()
	if bin == "" {
		d.lastError = "gphoto2 not found"
		return fmt.Errorf("%s", d.lastError)
	}

	args := []string{"--shell"}
	if ip != "" {
		args = []string{"--port=ptpip:" + ip, "--shell"}
	}

	cmd := exec.Command(bin, args...)
	cmd.Env = gphotoEnv(bin)
	stdin, err := cmd.StdinPipe()
	if err != nil {
		d.lastError = err.Error()
		return err
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		d.lastError = err.Error()
		return err
	}
	stderr, err := cmd.StderrPipe()
	if err != nil {
		d.lastError = err.Error()
		return err
	}

	if err := cmd.Start(); err != nil {
		d.lastError = err.Error()
		return err
	}

	d.cmd = cmd
	d.stdin = stdin
	d.cameraIP = ip
	d.connected = true
	d.lastError = ""
	// Warm up the lazy gphoto2 --shell PTP/IP session so the first trigger is instant.
	_, _ = io.WriteString(stdin, "summary\n")
	log.Printf("[gphoto-daemon] session started (bin=%s args=%s)", bin, strings.Join(args, " "))

	go streamLogs("stdout", stdout)
	go streamLogs("stderr", stderr)
	go func(c *exec.Cmd) {
		err := c.Wait()
		d.mu.Lock()
		if d.cmd == c {
			d.connected = false
			d.stdin = nil
			d.cmd = nil
			if err != nil {
				d.lastError = err.Error()
			}
			log.Printf("[gphoto-daemon] session exited: %v", err)
		}
		d.mu.Unlock()
	}(cmd)

	return nil
}

func (d *daemon) capture(mode, outFile string) error {
	d.mu.Lock()
	defer d.mu.Unlock()

	if !d.connected || d.stdin == nil {
		return fmt.Errorf("gphoto-daemon not connected")
	}

	var shellCmd string
	if mode == "hybrid" {
		shellCmd = "trigger-capture\n"
	} else if outFile != "" {
		shellCmd = fmt.Sprintf("capture-image-and-download\n")
	} else {
		shellCmd = "capture-image-and-download\n"
	}

	if _, err := io.WriteString(d.stdin, shellCmd); err != nil {
		d.connected = false
		d.lastError = err.Error()
		return err
	}
	log.Printf("[gphoto-daemon] sent: %s", strings.TrimSpace(shellCmd))
	return nil
}

func streamLogs(prefix string, r io.Reader) {
	sc := bufio.NewScanner(r)
	for sc.Scan() {
		log.Printf("[%s] %s", prefix, sc.Text())
	}
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}

func main() {
	addr := flag.String("addr", "127.0.0.1:8089", "Local listen address for gphoto-daemon")
	defaultIP := flag.String("ip", "", "Optional camera PTP/IP address to connect immediately")
	flag.Parse()

	d := &daemon{}
	if *defaultIP != "" {
		if err := d.connect(*defaultIP); err != nil {
			log.Printf("[gphoto-daemon] initial connect failed: %v", err)
		}
	}

	http.HandleFunc("/status", func(w http.ResponseWriter, r *http.Request) {
		d.mu.Lock()
		defer d.mu.Unlock()
		writeJSON(w, http.StatusOK, map[string]any{
			"connected": d.connected,
			"ip":        d.cameraIP,
			"lastError": d.lastError,
		})
	})

	http.HandleFunc("/connect", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "POST required"})
			return
		}
		var body struct {
			IP string `json:"ip"`
		}
		_ = json.NewDecoder(r.Body).Decode(&body)
		if err := d.connect(strings.TrimSpace(body.IP)); err != nil {
			writeJSON(w, http.StatusBadGateway, map[string]string{"error": err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "ip": body.IP})
	})

	http.HandleFunc("/capture", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "POST required"})
			return
		}
		var body struct {
			Mode    string `json:"mode"`
			OutFile string `json:"outFile"`
		}
		_ = json.NewDecoder(r.Body).Decode(&body)
		if err := d.capture(body.Mode, body.OutFile); err != nil {
			writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true})
	})

	http.HandleFunc("/disconnect", func(w http.ResponseWriter, r *http.Request) {
		d.mu.Lock()
		d.disconnectLocked()
		d.mu.Unlock()
		writeJSON(w, http.StatusOK, map[string]any{"ok": true})
	})

	log.Printf("[gphoto-daemon] listening on http://%s", *addr)
	log.Fatal(http.ListenAndServe(*addr, nil))
}
