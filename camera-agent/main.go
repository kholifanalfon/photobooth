package main

import (
	"bufio"
	"bytes"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"flag"
	"fmt"
	"io"
	"log"
	"math/big"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"

	tea "github.com/charmbracelet/bubbletea"
	"golang.org/x/term"
)

const (
	ansiReset = "\033[0m"
	ansiBold  = "\033[1m"
	ansiDim   = "\033[2m"
	ansiMuted = "\033[90m"
	ansiAmber = "\033[38;5;179m"
	ansiGreen = "\033[32m"
	ansiRed   = "\033[31m"
)

func promptValue(reader *bufio.Reader, step int, total int, label string, def string, optional bool) string {
	hint := def
	if hint == "" && optional {
		hint = "Enter untuk lewati"
	}
	fmt.Printf("  %s%d/%d%s  %s%s%s", ansiMuted, step, total, ansiReset, ansiBold, label, ansiReset)
	if hint != "" {
		fmt.Printf("  %s[%s]%s", ansiDim, hint, ansiReset)
	}
	fmt.Printf("\n  %s>%s ", ansiAmber, ansiReset)
	line, _ := reader.ReadString('\n')
	line = strings.TrimSpace(line)
	if line == "" {
		return def
	}
	return line
}

func loadOrCreatePrintToken(tokenFile string) string {
	if raw, err := os.ReadFile(tokenFile); err == nil {
		if tok := strings.TrimSpace(string(raw)); tok != "" {
			return tok
		}
	}
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		return fmt.Sprintf("pb-%d", time.Now().UnixNano())
	}
	tok := fmt.Sprintf("%x", b)
	_ = os.WriteFile(tokenFile, []byte(tok+"\n"), 0o600)
	return tok
}

func resolveGphoto2Path() (path string, source string) {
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
			abs, err := filepath.Abs(c)
			if err == nil {
				return abs, "bundled"
			}
			return c, "bundled"
		}
	}
	if p, err := exec.LookPath("gphoto2"); err == nil {
		return p, "system"
	}
	return "", "not-found"
}

type selectItem struct {
	Label string
	Desc  string
	Value string
}

func selectOption(reader *bufio.Reader, step int, total int, label string, items []selectItem, defaultIdx int) string {
	fd := int(os.Stdin.Fd())
	if !term.IsTerminal(fd) {
		for i, it := range items {
			fmt.Printf("  %s%d%s %-8s %s%s%s\n", ansiAmber, i+1, ansiReset, it.Label, ansiDim, it.Desc, ansiReset)
		}
		ans := promptValue(reader, step, total, label, fmt.Sprintf("%d", defaultIdx+1), false)
		for i, it := range items {
			if ans == fmt.Sprintf("%d", i+1) || strings.EqualFold(ans, it.Value) || strings.EqualFold(ans, it.Label) {
				return it.Value
			}
		}
		return items[defaultIdx].Value
	}

	oldState, err := term.MakeRaw(fd)
	if err != nil {
		return items[defaultIdx].Value
	}
	defer func() { _ = term.Restore(fd, oldState) }()

	selected := defaultIdx
	render := func(first bool) {
		if !first {
			fmt.Printf("\033[%dA", len(items))
		}
		for i, it := range items {
			fmt.Print("\r\033[2K")
			if i == selected {
				fmt.Printf("  %s[・]%s %s%-8s%s %s%s%s\r\n", ansiAmber, ansiReset, ansiBold, it.Label, ansiReset, ansiDim, it.Desc, ansiReset)
			} else {
				fmt.Printf("  %s[ ]%s  %s%-8s %s%s\r\n", ansiMuted, ansiReset, ansiMuted, it.Label, it.Desc, ansiReset)
			}
		}
	}

	fmt.Printf("  %s%d/%d%s  %s%s%s  %s[panah + Enter]%s\r\n", ansiMuted, step, total, ansiReset, ansiBold, label, ansiReset, ansiDim, ansiReset)
	render(true)

	buf := make([]byte, 3)
	for {
		n, err := os.Stdin.Read(buf)
		if err != nil || n == 0 {
			break
		}
		if n == 1 {
			switch buf[0] {
			case '\r', '\n':
				return items[selected].Value
			case 3: // Ctrl+C
				_ = term.Restore(fd, oldState)
				os.Exit(130)
			case 'k', 'K':
				if selected > 0 {
					selected--
					render(false)
				}
			case 'j', 'J':
				if selected < len(items)-1 {
					selected++
					render(false)
				}
			default:
				if buf[0] >= '1' && buf[0] <= byte('0'+len(items)) {
					selected = int(buf[0] - '1')
					render(false)
					return items[selected].Value
				}
			}
		} else if n == 3 && buf[0] == 27 && buf[1] == '[' {
			switch buf[2] {
			case 'A': // Up
				if selected > 0 {
					selected--
					render(false)
				}
			case 'B': // Down
				if selected < len(items)-1 {
					selected++
					render(false)
				}
			}
		}
	}
	return items[selected].Value
}

func selectYesNo(reader *bufio.Reader, step int, total int, label string, desc string, defaultYes bool) bool {
	fd := int(os.Stdin.Fd())
	defStr := "n"
	if defaultYes {
		defStr = "y"
	}
	if !term.IsTerminal(fd) {
		if desc != "" {
			fmt.Printf("  %s%s%s\n", ansiDim, desc, ansiReset)
		}
		ans := strings.ToLower(promptValue(reader, step, total, label+" (y/n)", defStr, false))
		return ans == "y" || ans == "yes" || ans == "ya"
	}

	oldState, err := term.MakeRaw(fd)
	if err != nil {
		return defaultYes
	}
	defer func() { _ = term.Restore(fd, oldState) }()

	selectedYes := defaultYes
	render := func() {
		fmt.Print("\r\033[2K")
		if selectedYes {
			fmt.Printf("  %s[yes]%s                            %s no %s", ansiAmber+ansiBold, ansiReset, ansiMuted, ansiReset)
		} else {
			fmt.Printf("  %s yes %s                            %s[no]%s", ansiMuted, ansiReset, ansiAmber+ansiBold, ansiReset)
		}
	}

	fmt.Printf("  %s%d/%d%s  %s%s%s  %s[←/→ + Enter]%s\r\n", ansiMuted, step, total, ansiReset, ansiBold, label, ansiReset, ansiDim, ansiReset)
	if desc != "" {
		fmt.Printf("  %s%s%s\r\n", ansiDim, desc, ansiReset)
	}
	render()

	buf := make([]byte, 3)
	for {
		n, err := os.Stdin.Read(buf)
		if err != nil || n == 0 {
			break
		}
		if n == 1 {
			switch buf[0] {
			case '\r', '\n':
				fmt.Print("\r\n")
				return selectedYes
			case 3: // Ctrl+C
				_ = term.Restore(fd, oldState)
				os.Exit(130)
			case 'y', 'Y':
				selectedYes = true
				render()
				fmt.Print("\r\n")
				return true
			case 'n', 'N':
				selectedYes = false
				render()
				fmt.Print("\r\n")
				return false
			case 'h', 'H', 'a', 'A':
				selectedYes = true
				render()
			case 'l', 'L', 'd', 'D':
				selectedYes = false
				render()
			}
		} else if n == 3 && buf[0] == 27 && buf[1] == '[' {
			switch buf[2] {
			case 'D': // Left
				selectedYes = true
				render()
			case 'C': // Right
				selectedYes = false
				render()
			}
		}
	}
	fmt.Print("\r\n")
	return selectedYes
}

func runInteractiveTUI(cfg *Config) {
	reader := bufio.NewReader(os.Stdin)
	fmt.Print("\033[2J\033[H")
	fmt.Printf("\n  %sPHOTOBOOTH AGENT%s  %s%s%s\n", ansiBold, ansiReset, ansiMuted, runtime.GOOS, ansiReset)
	fmt.Printf("  %s────────────────────────────────────────────────%s\n", ansiMuted, ansiReset)

	gphotoPath, gphotoSrc := resolveGphoto2Path()
	if gphotoPath != "" {
		fmt.Printf("  %s%-10s%s %s%s%s %s(%s)%s\n", ansiMuted, "gphoto2", ansiReset, ansiGreen, "ready", ansiReset, ansiDim, gphotoSrc, ansiReset)
	} else {
		fmt.Printf("  %s%-10s%s %snot found%s %s(ftp only)%s\n", ansiMuted, "gphoto2", ansiReset, ansiAmber, ansiReset, ansiDim, ansiReset)
	}
	fmt.Printf("  %s%-10s%s %s%s%s\n\n", ansiMuted, "inbox", ansiReset, ansiDim, cfg.WatchDir, ansiReset)

	cfg.UseHTTPS = selectYesNo(
		reader, 1, 3, "HTTPS lokal",
		"Aktifkan jika web photobooth diakses lewat HTTPS (menghindari blokir mixed-content).",
		false,
	)
	if cfg.UseHTTPS {
		_, cErr := os.Stat(cfg.TLSCert)
		_, kErr := os.Stat(cfg.TLSKey)
		if cErr == nil && kErr == nil {
			if selectYesNo(
				reader, 1, 3, "Regenerate cert.pem",
				"Sertifikat lama ditemukan. Pilih yes hanya jika IP LAN laptop berubah.",
				false,
			) {
				_ = os.Remove(cfg.TLSCert)
				_ = os.Remove(cfg.TLSKey)
				fmt.Printf("  %sok%s cert lama dihapus\n", ansiGreen, ansiReset)
			}
		}
	}
	fmt.Println()

	cameraModes := []selectItem{
		{Label: "ftp", Desc: "Wi-Fi FTP (foto dikirim otomatis ke tether-inbox)", Value: "ftp"},
		{Label: "ptpip", Desc: "Wi-Fi PTP/IP (trigger & download via gphoto2)", Value: "ptpip"},
		{Label: "hybrid", Desc: "Trigger via PTP/IP + foto HD via Wi-Fi FTP", Value: "hybrid"},
	}
	cfg.CameraMode = selectOption(reader, 2, 3, "Mode kamera", cameraModes, 0)

	if cfg.CameraMode == "ptpip" || cfg.CameraMode == "hybrid" {
		cfg.CameraIP = promptValue(reader, 2, 3, "IP kamera Wi-Fi", cfg.CameraIP, true)
		if cfg.CameraIP != "" && gphotoPath != "" {
			fmt.Printf("  %s..%s menguji ptpip:%s\n", ansiMuted, ansiReset, cfg.CameraIP)
			cmd := exec.Command(gphotoPath, "--port=ptpip:"+cfg.CameraIP, "--summary")
			cmd.Env = gphotoEnv(gphotoPath)
			if err := cmd.Run(); err != nil {
				fmt.Printf("  %sfail%s %v\n", ansiRed, ansiReset, err)
			} else {
				fmt.Printf("  %sok%s terhubung ke %s\n", ansiGreen, ansiReset, cfg.CameraIP)
			}
		} else if cfg.CameraIP != "" && gphotoPath == "" {
			fmt.Printf("  %swarn%s gphoto2 tidak ada di bin/%s/ atau PATH\n", ansiAmber, ansiReset, runtime.GOOS)
		}
	}
	fmt.Println()

	cfg.EnablePrint = selectYesNo(
		reader, 3, 3, "Printer agent auto-print",
		"Aktifkan untuk mencetak foto otomatis melalui printer lokal (direct LAN).",
		false,
	)

	camSummary := cfg.CameraMode
	if cfg.CameraIP != "" && (cfg.CameraMode == "ptpip" || cfg.CameraMode == "hybrid") {
		camSummary = fmt.Sprintf("%s (%s)", cfg.CameraMode, cfg.CameraIP)
	}
	printSummary := "off"
	if cfg.EnablePrint {
		printSummary = "on"
	}
	fmt.Printf("\n  %s────────────────────────────────────────────────%s\n", ansiMuted, ansiReset)
	fmt.Printf("  %s%-10s%s %s\n", ansiMuted, "camera", ansiReset, camSummary)
	fmt.Printf("  %s%-10s%s %v\n", ansiMuted, "https", ansiReset, cfg.UseHTTPS)
	fmt.Printf("  %s%-10s%s %s\n", ansiMuted, "print", ansiReset, printSummary)
	fmt.Printf("  %s────────────────────────────────────────────────%s\n\n", ansiMuted, ansiReset)
}

type Config struct {
	ServerURL        string
	HomeDir          string
	Gphoto2Path      string
	AgentKey         string
	EventID          string
	WatchDir         string
	SimPort          string
	CameraMode       string
	CameraIP         string
	UseHTTPS         bool
	TLSCert          string
	TLSKey           string
	PollInterval     time.Duration
	EnablePrint      bool
	PrintWSURL       string
	PrintToken       string
	PrinterName      string
	PrintAgentName   string
	PrintCA          string
	PrintTLSInsecure bool
	PrintDryRun      bool
}

type triggerPayload struct {
	ShotID  string `json:"shotId"`
	EventID string `json:"eventId"`
}

type uploadPayload struct {
	ShotID    string `json:"shotId"`
	EventID   string `json:"eventId"`
	Filename  string `json:"filename"`
	ImageData string `json:"imageData"`
}

type sseHub struct {
	mu      sync.Mutex
	clients map[chan string]struct{}
}

func newSSEHub() *sseHub {
	return &sseHub{clients: make(map[chan string]struct{})}
}

func (h *sseHub) add() chan string {
	ch := make(chan string, 16)
	h.mu.Lock()
	h.clients[ch] = struct{}{}
	h.mu.Unlock()
	return ch
}

func (h *sseHub) remove(ch chan string) {
	h.mu.Lock()
	delete(h.clients, ch)
	close(ch)
	h.mu.Unlock()
}

func (h *sseHub) broadcast(eventName string, payload any) {
	raw, err := json.Marshal(payload)
	if err != nil {
		return
	}
	msg := fmt.Sprintf("event: %s\ndata: %s\n\n", eventName, string(raw))
	h.mu.Lock()
	count := len(h.clients)
	for ch := range h.clients {
		select {
		case ch <- msg:
		default:
		}
	}
	h.mu.Unlock()
	if eventName != "ping" {
		log.Printf("[sse] broadcast %s -> %d client(s)", eventName, count)
	}
}

func envOrDefault(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}

func isPrivateLANIPv4(ip net.IP) bool {
	if ip == nil {
		return false
	}
	return ip[0] == 192 && ip[1] == 168 ||
		ip[0] == 10 ||
		(ip[0] == 172 && ip[1] >= 16 && ip[1] <= 31)
}

func getLocalIP() string {
	// 1. Prefer the outbound default-route IP (no packet is actually sent for UDP Dial)
	if conn, err := net.Dial("udp4", "8.8.8.8:80"); err == nil {
		defer conn.Close()
		if addr, ok := conn.LocalAddr().(*net.UDPAddr); ok {
			if ip4 := addr.IP.To4(); ip4 != nil && !ip4.IsLoopback() && !ip4.IsLinkLocalUnicast() {
				return ip4.String()
			}
		}
	}

	// 2. Fallback: scan interfaces, skipping loopback and link-local (169.254.x.x)
	addrs, err := net.InterfaceAddrs()
	if err != nil {
		return "127.0.0.1"
	}
	var fallback string
	for _, addr := range addrs {
		ipNet, ok := addr.(*net.IPNet)
		if !ok || ipNet.IP.IsLoopback() || ipNet.IP.IsLinkLocalUnicast() {
			continue
		}
		if ip4 := ipNet.IP.To4(); ip4 != nil {
			if isPrivateLANIPv4(ip4) {
				return ip4.String()
			}
			if fallback == "" {
				fallback = ip4.String()
			}
		}
	}
	if fallback != "" {
		return fallback
	}
	return "127.0.0.1"
}

func isImageFile(name string) bool {
	ext := strings.ToLower(filepath.Ext(name))
	return ext == ".jpg" || ext == ".jpeg" || ext == ".png" || ext == ".webp"
}

func mimeForExt(name string) string {
	switch strings.ToLower(filepath.Ext(name)) {
	case ".png":
		return "image/png"
	case ".webp":
		return "image/webp"
	default:
		return "image/jpeg"
	}
}

func waitUntilStable(path string, timeout time.Duration) ([]byte, error) {
	deadline := time.Now().Add(timeout)
	var prevSize int64 = -1
	stableChecks := 0

	for time.Now().Before(deadline) {
		info, err := os.Stat(path)
		if err != nil {
			time.Sleep(150 * time.Millisecond)
			continue
		}
		if info.Size() > 0 && info.Size() == prevSize {
			stableChecks++
			if stableChecks >= 2 {
				return os.ReadFile(path)
			}
		} else {
			stableChecks = 0
			prevSize = info.Size()
		}
		time.Sleep(150 * time.Millisecond)
	}
	return os.ReadFile(path)
}

func postJSON(client *http.Client, url, agentKey string, body any) error {
	raw, err := json.Marshal(body)
	if err != nil {
		return err
	}
	req, err := http.NewRequest(http.MethodPost, url, bytes.NewReader(raw))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	if agentKey != "" {
		req.Header.Set("x-agent-key", agentKey)
	}
	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 300 {
		return fmt.Errorf("server returned HTTP %d", resp.StatusCode)
	}
	return nil
}

const simulatorHTML = `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1" />
  <title>Camera Simulator — Photobooth Agent</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: #09090b; color: #fafafa; display: flex; min-height: 100dvh; align-items: center; justify-content: center; padding: 20px; }
    .card { width: 100%; max-width: 380px; background: #18181b; border: 1px solid #27272a; border-radius: 24px; padding: 24px; text-align: center; box-shadow: 0 20px 50px rgba(0,0,0,0.45); }
    h1 { margin: 0 0 6px; font-size: 20px; font-weight: 800; }
    p { margin: 0 0 20px; font-size: 13px; color: #a1a1aa; line-height: 1.5; }
    .btn { display: flex; align-items: center; justify-content: center; gap: 8px; width: 100%; padding: 14px 18px; border: 0; border-radius: 16px; font-size: 15px; font-weight: 700; cursor: pointer; background: #e11d48; color: #fff; margin-bottom: 10px; }
    .btn:active { transform: scale(0.98); }
    .btn.secondary { background: #27272a; color: #e4e4e7; font-size: 13px; padding: 12px; }
    #status { margin-top: 14px; font-size: 12px; color: #a1a1aa; min-height: 18px; }
    #preview { width: 100%; border-radius: 14px; margin-top: 14px; display: none; border: 1px solid #27272a; }
    input[type=file] { position: absolute; opacity: 0; width: 0; height: 0; pointer-events: none; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Simulasi Kamera Eksternal</h1>
    <p>Ambil foto dari HP ini seolah-olah dari Sony a6400 untuk menguji trigger instan &amp; upgrade HD.</p>
    <input id="camInput" type="file" accept="image/*" capture="environment" />
    <input id="galInput" type="file" accept="image/*" />
    <div style="display:flex;gap:6px;justify-content:center;margin-bottom:14px;" id="timerRow">
      <button type="button" class="tbtn" data-sec="0" style="flex:1;padding:8px 0;border-radius:12px;border:1px solid #3f3f46;background:#27272a;color:#e4e4e7;font-weight:700;font-size:12px;cursor:pointer;">0s</button>
      <button type="button" class="tbtn active" data-sec="3" style="flex:1;padding:8px 0;border-radius:12px;border:1px solid #e11d48;background:#e11d48;color:#fff;font-weight:700;font-size:12px;cursor:pointer;">3s</button>
      <button type="button" class="tbtn" data-sec="5" style="flex:1;padding:8px 0;border-radius:12px;border:1px solid #3f3f46;background:#27272a;color:#e4e4e7;font-weight:700;font-size:12px;cursor:pointer;">5s</button>
      <button type="button" class="tbtn" data-sec="10" style="flex:1;padding:8px 0;border-radius:12px;border:1px solid #3f3f46;background:#27272a;color:#e4e4e7;font-weight:700;font-size:12px;cursor:pointer;">10s</button>
    </div>
    <button class="btn" id="openCamBtn" type="button">Ambil Foto (Kamera HP)</button>
    <button class="btn secondary" id="openGalBtn" type="button">Pilih dari Galeri</button>
    <div id="status">Siap terhubung ke photobooth.</div>
    <img id="preview" alt="Preview" />
  </div>
  <script>
    const statusEl = document.getElementById('status');
    const previewEl = document.getElementById('preview');

    async function sendFile(file) {
      if (!file) return;
      statusEl.textContent = 'Mengirim trigger & mengunggah foto...';
      // Fire instant trigger FIRST before reading/uploading the large photo file!
      fetch('/sim/trigger', { method: 'POST' }).catch(() => {});
      const reader = new FileReader();
      reader.onload = async () => {
        const dataUrl = reader.result;
        previewEl.src = dataUrl;
        previewEl.style.display = 'block';
        try {
          const res = await fetch('/sim/upload', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ filename: file.name || 'sim.jpg', imageData: dataUrl })
          });
          const json = await res.json();
          if (res.ok && json.ok) {
            statusEl.textContent = 'Berhasil terkirim! Shot ID: ' + json.shotId;
          } else {
            statusEl.textContent = 'Gagal: ' + (json.error || res.status);
          }
        } catch (err) {
          statusEl.textContent = 'Error jaringan: ' + err.message;
        }
      };
      reader.readAsDataURL(file);
    }

    let selectedTimer = 3;
    document.querySelectorAll('.tbtn').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedTimer = Number(btn.dataset.sec) || 0;
        document.querySelectorAll('.tbtn').forEach((b) => {
          const active = Number(b.dataset.sec) === selectedTimer;
          b.style.background = active ? '#e11d48' : '#27272a';
          b.style.borderColor = active ? '#e11d48' : '#3f3f46';
          b.style.color = active ? '#fff' : '#e4e4e7';
        });
      });
    });

    async function runTimerThenSend(file) {
      if (!file) return;
      if (selectedTimer > 0) {
        fetch('/sim/countdown', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ seconds: selectedTimer })
        }).catch(() => {});
        for (let s = selectedTimer; s > 0; s--) {
          statusEl.textContent = 'Hitung mundur: ' + s + 's...';
          await new Promise((r) => setTimeout(r, 1000));
        }
      }
      sendFile(file);
    }

    document.getElementById('openCamBtn').addEventListener('click', () => document.getElementById('camInput').click());
    document.getElementById('openGalBtn').addEventListener('click', () => document.getElementById('galInput').click());
    document.getElementById('camInput').addEventListener('change', (e) => runTimerThenSend(e.target.files[0]));
    document.getElementById('galInput').addEventListener('change', (e) => runTimerThenSend(e.target.files[0]));
  </script>
</body>
</html>`

func ensureSelfSignedCert(certPath, keyPath, localIP string) error {
	if _, err := os.Stat(certPath); err == nil {
		if _, kErr := os.Stat(keyPath); kErr == nil {
			return nil
		}
	}

	priv, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return err
	}
	serial, err := rand.Int(rand.Reader, new(big.Int).Lsh(big.NewInt(1), 128))
	if err != nil {
		return err
	}

	ipAddr := net.ParseIP(localIP)
	ipList := []net.IP{net.ParseIP("127.0.0.1")}
	if ipAddr != nil {
		ipList = append(ipList, ipAddr)
	}

	tmpl := x509.Certificate{
		SerialNumber: serial,
		Subject:      pkix.Name{CommonName: "Photobooth Camera Agent"},
		NotBefore:    time.Now().Add(-1 * time.Hour),
		NotAfter:     time.Now().Add(365 * 24 * time.Hour),
		KeyUsage:     x509.KeyUsageKeyEncipherment | x509.KeyUsageDigitalSignature | x509.KeyUsageCertSign,
		ExtKeyUsage:  []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
		BasicConstraintsValid: true,
		IsCA:         true,
		DNSNames:     []string{"localhost"},
		IPAddresses:  ipList,
	}

	derBytes, err := x509.CreateCertificate(rand.Reader, &tmpl, &tmpl, &priv.PublicKey, priv)
	if err != nil {
		return err
	}

	certOut, err := os.Create(certPath)
	if err != nil {
		return err
	}
	if err := pem.Encode(certOut, &pem.Block{Type: "CERTIFICATE", Bytes: derBytes}); err != nil {
		_ = certOut.Close()
		return err
	}
	_ = certOut.Close()

	keyBytes, err := x509.MarshalECPrivateKey(priv)
	if err != nil {
		return err
	}
	keyOut, err := os.Create(keyPath)
	if err != nil {
		return err
	}
	if err := pem.Encode(keyOut, &pem.Block{Type: "EC PRIVATE KEY", Bytes: keyBytes}); err != nil {
		_ = keyOut.Close()
		return err
	}
	_ = keyOut.Close()

	log.Printf("[tls] Auto-generated self-signed cert for %s, localhost, 127.0.0.1 -> %s / %s", localIP, certPath, keyPath)
	return nil
}

func startMinimalFTPServer(cfg Config, localIP string) {
	addr := ":2121"
	ln, err := net.Listen("tcp", addr)
	if err != nil {
		log.Printf("[ftp] failed to listen on %s: %v", addr, err)
		return
	}
	log.Printf("[ftp] Listening for camera Wi-Fi FTP on %s:2121 (user=photobooth pass=1234)", localIP)

	for {
		conn, err := ln.Accept()
		if err != nil {
			continue
		}
		go handleFTPConn(conn, cfg.WatchDir, localIP)
	}
}

func handleFTPConn(conn net.Conn, watchDir, localIP string) {
	defer conn.Close()
	write := func(s string) { _, _ = conn.Write([]byte(s + "\r\n")) }
	write("220 Photobooth Camera Agent FTP Ready")

	reader := bufio.NewReader(conn)
	var pasvLn net.Listener

	for {
		line, err := reader.ReadString('\n')
		if err != nil {
			break
		}
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		parts := strings.SplitN(line, " ", 2)
		cmd := strings.ToUpper(parts[0])
		arg := ""
		if len(parts) > 1 {
			arg = strings.TrimSpace(parts[1])
		}

		switch cmd {
		case "USER":
			write("331 Password required")
		case "PASS":
			write("230 Logged in")
		case "SYST":
			write("215 UNIX Type: L8")
		case "FEAT":
			write("211-Features:\r\n PASV\r\n UTF8\r\n211 End")
		case "TYPE", "CWD", "CDUP", "MODE", "STRU", "NOOP", "OPTS":
			write("200 OK")
		case "PWD", "XPWD":
			write(`257 "/" is current directory`)
		case "PASV":
			if pasvLn != nil {
				_ = pasvLn.Close()
			}
			ln, err := net.Listen("tcp", ":0")
			if err != nil {
				write("425 Can't open data connection")
				continue
			}
			pasvLn = ln
			port := ln.Addr().(*net.TCPAddr).Port
			ipParts := strings.Split(localIP, ".")
			if len(ipParts) != 4 {
				ipParts = []string{"127", "0", "0", "1"}
			}
			write(fmt.Sprintf("227 Entering Passive Mode (%s,%s,%s,%s,%d,%d)",
				ipParts[0], ipParts[1], ipParts[2], ipParts[3], port/256, port%256))
		case "STOR":
			if pasvLn == nil {
				write("425 Use PASV first")
				continue
			}
			write("150 Opening binary mode data connection")
			dataConn, err := pasvLn.Accept()
			_ = pasvLn.Close()
			pasvLn = nil
			if err != nil {
				write("425 Data connection failed")
				continue
			}
			safeName := filepath.Base(arg)
			if safeName == "" || safeName == "." || safeName == "/" {
				safeName = fmt.Sprintf("cam_%d.jpg", time.Now().UnixMilli())
			}
			dstPath := filepath.Join(watchDir, safeName)
			out, err := os.Create(dstPath)
			if err != nil {
				_ = dataConn.Close()
				write("550 Cannot create file")
				continue
			}
			n, _ := io.Copy(out, dataConn)
			_ = out.Close()
			_ = dataConn.Close()
			log.Printf("[ftp] Received from camera: %s (%d bytes)", safeName, n)
			write("226 Transfer complete")
		case "QUIT":
			write("221 Goodbye")
			if pasvLn != nil {
				_ = pasvLn.Close()
			}
			return
		default:
			write("202 Command not implemented")
		}
	}
}

func startSimulatorServer(cfg Config, localIP string, hub *sseHub, seen map[string]bool, mu *sync.Mutex, client *http.Client, bus *EventBus) {
	mux := http.NewServeMux()
	registerSimProfileRoutes(mux)

	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		_, _ = io.WriteString(w, simulatorHTML)
	})

	// Direct LAN SSE stream (0 ms cloud latency!)
	mux.HandleFunc("/camera-sim", handleCameraSimPage(localIP, bus))
	mux.HandleFunc("/liveview", handleLiveView(cfg, bus))
	mux.HandleFunc("/sim/liveview", handleSimLiveViewPush)
	mux.HandleFunc("/ws/sim-liveview", handleSimLiveViewWS)
	mux.HandleFunc("/print-sim", handlePrintSimPage)
	mux.HandleFunc("/api/print-sim/jobs", handlePrintSimJobs)
	mux.HandleFunc("/print-sim/files/", handlePrintSimFile)
	mux.HandleFunc("/api/print", handleLocalPrint(cfg.PrinterName, cfg.PrintDryRun))
	mux.HandleFunc("/api/printers", handleLocalPrinters(cfg.PrinterName))
	mux.HandleFunc("/events", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		w.Header().Set("Cache-Control", "no-cache, no-transform")
		w.Header().Set("Connection", "keep-alive")
		w.Header().Set("Access-Control-Allow-Origin", "*")
		flusher, ok := w.(http.Flusher)
		if !ok {
			http.Error(w, "streaming unsupported", http.StatusInternalServerError)
			return
		}
		_, _ = io.WriteString(w, ": connected\n\n")
		flusher.Flush()

		ch := hub.add()
		clientIP := detectClientIP(r)
		bus.Log("sse", levelInfo, fmt.Sprintf("client connected (%s)", clientIP))
		defer func() {
			hub.remove(ch)
			bus.Log("sse", levelInfo, fmt.Sprintf("client disconnected (%s)", clientIP))
		}()

		ticker := time.NewTicker(20 * time.Second)
		defer ticker.Stop()

		for {
			select {
			case msg := <-ch:
				_, _ = io.WriteString(w, msg)
				flusher.Flush()
			case <-ticker.C:
				_, _ = io.WriteString(w, ": ping\n\n")
				flusher.Flush()
			case <-r.Context().Done():
				return
			}
		}
	})

	// Local LAN printer list endpoint
	mux.HandleFunc("/printers", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Content-Type", "application/json")
		out, err := exec.Command("lpstat", "-a").Output()
		var printers []string
		if err == nil {
			for _, line := range strings.Split(string(out), "\n") {
				fields := strings.Fields(line)
				if len(fields) > 0 {
					printers = append(printers, fields[0])
				}
			}
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"printers": printers})
	})

	// Local LAN direct print endpoint (0 ms, no backend required)
	mux.HandleFunc("/print", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "POST, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		if r.Method != http.MethodPost {
			w.WriteHeader(http.StatusMethodNotAllowed)
			return
		}
		w.Header().Set("Content-Type", "application/json")

		var req struct {
			ImageData string `json:"imageData"`
			ImageURL  string `json:"imageUrl"`
			Printer   string `json:"printer"`
			Copies    int    `json:"copies"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			w.WriteHeader(http.StatusBadRequest)
			_ = json.NewEncoder(w).Encode(map[string]any{"error": "invalid JSON body"})
			return
		}
		if req.Copies <= 0 {
			req.Copies = 1
		}

		var imgBytes []byte
		if req.ImageData != "" {
			raw := req.ImageData
			if idx := strings.Index(raw, ","); idx >= 0 {
				raw = raw[idx+1:]
			}
			decoded, err := base64.StdEncoding.DecodeString(raw)
			if err != nil {
				w.WriteHeader(http.StatusBadRequest)
				_ = json.NewEncoder(w).Encode(map[string]any{"error": "invalid base64 imageData"})
				return
			}
			imgBytes = decoded
		} else if req.ImageURL != "" {
			resp, err := http.Get(req.ImageURL)
			if err != nil || resp.StatusCode >= 400 {
				w.WriteHeader(http.StatusBadGateway)
				_ = json.NewEncoder(w).Encode(map[string]any{"error": "failed to fetch imageUrl"})
				return
			}
			defer resp.Body.Close()
			imgBytes, err = io.ReadAll(resp.Body)
			if err != nil {
				w.WriteHeader(http.StatusBadGateway)
				_ = json.NewEncoder(w).Encode(map[string]any{"error": "failed to read imageUrl body"})
				return
			}
		} else {
			w.WriteHeader(http.StatusBadRequest)
			_ = json.NewEncoder(w).Encode(map[string]any{"error": "imageData or imageUrl is required"})
			return
		}

		tmpFile, err := os.CreateTemp("", "photobooth-print-*.jpg")
		if err != nil {
			w.WriteHeader(http.StatusInternalServerError)
			_ = json.NewEncoder(w).Encode(map[string]any{"error": err.Error()})
			return
		}
		tmpPath := tmpFile.Name()
		defer os.Remove(tmpPath)
		if _, err := tmpFile.Write(imgBytes); err != nil {
			_ = tmpFile.Close()
			w.WriteHeader(http.StatusInternalServerError)
			_ = json.NewEncoder(w).Encode(map[string]any{"error": err.Error()})
			return
		}
		_ = tmpFile.Close()

		args := []string{"-n", fmt.Sprintf("%d", req.Copies)}
		if req.Printer != "" {
			args = append(args, "-d", req.Printer)
		}
		args = append(args, tmpPath)

		out, err := exec.Command("lp", args...).CombinedOutput()
		if err != nil {
			w.WriteHeader(http.StatusInternalServerError)
			_ = json.NewEncoder(w).Encode(map[string]any{"error": string(out), "details": err.Error()})
			return
		}
		log.Printf("[local-print] Printed %d copy/copies via %q", req.Copies, req.Printer)
		_ = json.NewEncoder(w).Encode(map[string]any{"success": true, "output": strings.TrimSpace(string(out))})
	})

	// Manual pull endpoint: return the latest image file in WatchDir for recovery when SSE photo-ready is missed
	mux.HandleFunc("/photos/latest", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Content-Type", "application/json")
		entries, err := os.ReadDir(cfg.WatchDir)
		if err != nil {
			w.WriteHeader(http.StatusInternalServerError)
			_ = json.NewEncoder(w).Encode(map[string]any{"error": err.Error()})
			return
		}
		var latestName string
		var latestTime time.Time
		for _, e := range entries {
			if e.IsDir() || !isImageFile(e.Name()) {
				continue
			}
			info, err := e.Info()
			if err != nil {
				continue
			}
			if latestName == "" || info.ModTime().After(latestTime) {
				latestName = e.Name()
				latestTime = info.ModTime()
			}
		}
		if latestName == "" {
			w.WriteHeader(http.StatusNotFound)
			_ = json.NewEncoder(w).Encode(map[string]any{"error": "No image found in watch directory"})
			return
		}
		scheme := "http"
		if cfg.UseHTTPS {
			scheme = "https"
		}
		_ = json.NewEncoder(w).Encode(map[string]any{
			"filename":  latestName,
			"url":       fmt.Sprintf("%s://%s:%s/photos/%s", scheme, localIP, cfg.SimPort, url.PathEscape(latestName)),
			"timestamp": latestTime.UnixMilli(),
		})
	})

	// Direct LAN photo file serve with CORS so iPad loads full-res JPEG/Blob straight from agent
	mux.HandleFunc("/photos/", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		name := filepath.Base(strings.TrimPrefix(r.URL.Path, "/photos/"))
		fullPath := filepath.Join(cfg.WatchDir, name)
		http.ServeFile(w, r, fullPath)
	})

	mux.HandleFunc("/sim/countdown", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "POST, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		if r.Method != http.MethodPost {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		var body struct {
			Seconds int `json:"seconds"`
		}
		_ = json.NewDecoder(r.Body).Decode(&body)
		if body.Seconds < 0 {
			body.Seconds = 0
		}
		hub.broadcast("timer-started", map[string]any{
			"seconds":   body.Seconds,
			"timestamp": time.Now().UnixMilli(),
		})
		callerIP := detectClientIP(r)
		if bus != nil {
			bus.Log("cam", levelInfo, fmt.Sprintf("countdown dari Photobooth App (%s): %ds -> /camera-sim", callerIP, body.Seconds))
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{"ok": true, "seconds": body.Seconds})
	})

	var lastSimShotID string
	var lastRemoteTriggerAt time.Time
	var lastSimMu sync.Mutex
	var lastTriggerAt time.Time
	var triggerMu sync.Mutex

	// Unified external camera trigger endpoint (for iPad / USB wireless clicker / PTP/IP)
	mux.HandleFunc("/trigger-camera", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "POST, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		if r.Method != http.MethodPost {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		w.Header().Set("Content-Type", "application/json")

		triggerMu.Lock()
		if time.Since(lastTriggerAt) < 600*time.Millisecond {
			triggerMu.Unlock()
			_ = json.NewEncoder(w).Encode(map[string]any{"ok": false, "debounced": true})
			return
		}
		lastTriggerAt = time.Now()
		triggerMu.Unlock()

		var req struct {
			CameraIP string `json:"cameraIp"`
			Mode     string `json:"mode"`
		}
		_ = json.NewDecoder(r.Body).Decode(&req)
		mode := strings.ToLower(strings.TrimSpace(req.Mode))
		agentMode := strings.ToLower(strings.TrimSpace(getRuntimeCameraMode(cfg.CameraMode)))
		if mode == "" || ((agentMode == "hybrid" || agentMode == "ptpip") && strings.TrimSpace(cfg.CameraIP) != "") {
			mode = agentMode
		}
		if mode == "" {
			mode = "ftp"
		}

		// Broadcast remote shutter to any active /camera-sim phone simulator (only in ftp mode)
		callerIP := detectClientIP(r)
		if mode == "ftp" {
			hub.broadcast("remote-shutter", map[string]any{
				"timestamp": time.Now().UnixMilli(),
				"mode":      mode,
				"from":      callerIP,
			})
		}
		if bus != nil {
			if mode == "ftp" {
				bus.Log("cam", levelInfo, fmt.Sprintf("trigger dari Photobooth App (%s) -> /camera-sim (mode=%s)", callerIP, mode))
			} else {
				bus.Log("cam", levelInfo, fmt.Sprintf("trigger dari Photobooth App (%s) -> gphoto2 (mode=%s ip=%s)", callerIP, mode, cfg.CameraIP))
			}
		}
		cameraIP := strings.TrimSpace(req.CameraIP)
		if cameraIP == "" {
			cameraIP = strings.TrimSpace(cfg.CameraIP)
		}

		shotID := fmt.Sprintf("shot-%d", time.Now().UnixMilli())
		lastSimMu.Lock()
		lastSimShotID = shotID
		lastRemoteTriggerAt = time.Now()
		lastSimMu.Unlock()

		// 1. Instant SSE shutter-triggered to iPad
		hub.broadcast("shutter-triggered", map[string]any{
			"shotId":    shotID,
			"eventId":   cfg.EventID,
			"mode":      mode,
			"timestamp": time.Now().UnixMilli(),
		})
		if cfg.ServerURL != "" {
			go func(id string) {
				_ = postJSON(client, cfg.ServerURL+"/api/camera/trigger", cfg.AgentKey, triggerPayload{
					ShotID:  id,
					EventID: cfg.EventID,
				})
			}(shotID)
		}

		// 2. If PTP/IP or Hybrid mode, fire gphoto2 asynchronously
		dispatched := false
		if (mode == "ptpip" || mode == "hybrid") && cameraIP != "" {
			gphotoPath := strings.TrimSpace(cfg.Gphoto2Path)
			if gphotoPath == "" {
				gphotoPath, _ = resolveGphoto2Path()
			}
			if gphotoPath == "" {
				log.Printf("[camera] gphoto2 not found for %s trigger (ip=%s)", mode, cameraIP)
				hub.broadcast("camera-error", map[string]any{
					"shotId":  shotID,
					"message": "gphoto2 not found in agent bin/ or PATH",
				})
			} else {
				dispatched = true
				go func(bin, ip, m, id string) {
					outFile := filepath.Join(cfg.WatchDir, id+".jpg")
					if tryGphotoDaemonCapture(m, outFile) {
						log.Printf("[camera] trigger sent via gphoto-daemon (mode=%s ip=%s)", m, ip)
						return
					}
					var args []string
					if m == "hybrid" {
						args = []string{"--port=ptpip:" + ip, "--trigger-capture"}
					} else {
						args = []string{"--port=ptpip:" + ip, "--capture-image-and-download", "--force-overwrite", "--filename=" + outFile}
					}
					log.Printf("[camera] exec: %s %s", bin, strings.Join(args, " "))
					cmd := exec.Command(bin, args...)
					cmd.Env = gphotoEnv(bin)
					out, err := cmd.CombinedOutput()
					if err != nil {
						log.Printf("[camera] gphoto2 error: %v (%s)", err, strings.TrimSpace(string(out)))
						hub.broadcast("camera-error", map[string]any{
							"shotId":  id,
							"message": strings.TrimSpace(err.Error()),
						})
					}
				}(gphotoPath, cameraIP, mode, shotID)
			}
		}

		_ = json.NewEncoder(w).Encode(map[string]any{
			"ok":         true,
			"shotId":     shotID,
			"mode":       mode,
			"dispatched": dispatched,
		})
	})

	mux.HandleFunc("/sim/trigger", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		shotID := fmt.Sprintf("sim-%d", time.Now().UnixMilli())
		lastSimMu.Lock()
		lastSimShotID = shotID
		skipShutterBroadcast := time.Since(lastRemoteTriggerAt) < 10*time.Second
		lastSimMu.Unlock()
		// Instant local LAN broadcast (~5 ms), skip if /trigger-camera just broadcast shutter-triggered
		if !skipShutterBroadcast {
			hub.broadcast("shutter-triggered", map[string]any{
				"shotId":    shotID,
				"eventId":   cfg.EventID,
				"timestamp": time.Now().UnixMilli(),
			})
		}
		if cfg.ServerURL != "" {
			go func(id string) {
				_ = postJSON(client, cfg.ServerURL+"/api/camera/trigger", cfg.AgentKey, triggerPayload{
					ShotID:  id,
					EventID: cfg.EventID,
				})
			}(shotID)
		}
		w.Header().Set("Content-Type", "application/json")
		log.Printf("[simulator] Instant local trigger sent: %s", shotID)
		_ = json.NewEncoder(w).Encode(map[string]any{"ok": true, "shotId": shotID})
	})

	mux.HandleFunc("/sim/upload", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		var body struct {
			Filename  string `json:"filename"`
			ImageData string `json:"imageData"`
		}
		if err := json.NewDecoder(io.LimitReader(r.Body, 50<<20)).Decode(&body); err != nil {
			w.WriteHeader(http.StatusBadRequest)
			_ = json.NewEncoder(w).Encode(map[string]any{"ok": false, "error": "invalid payload"})
			return
		}
		lastSimMu.Lock()
		shotID := lastSimShotID
		lastSimShotID = ""
		lastSimMu.Unlock()
		if shotID == "" {
			shotID = fmt.Sprintf("sim-%d", time.Now().UnixMilli())
		}
		fileName := body.Filename
		if strings.TrimSpace(fileName) == "" {
			fileName = shotID + ".jpg"
		}
		safeName := fmt.Sprintf("%d_%s", time.Now().UnixMilli(), filepath.Base(fileName))
		scheme := "http"
		if cfg.UseHTTPS {
			scheme = "https"
		}
		localPhotoURL := fmt.Sprintf("%s://%s:%s/photos/%s", scheme, localIP, cfg.SimPort, safeName)

		// 1. Mark file as seen so the folder watcher does NOT fire a duplicate trigger
		mu.Lock()
		seen[safeName] = true
		mu.Unlock()

		// 2. Save incoming image locally to WatchDir & broadcast local HD URL (~50 ms LAN!)
		if idx := strings.Index(body.ImageData, ";base64,"); idx != -1 {
			if rawBytes, decErr := base64.StdEncoding.DecodeString(body.ImageData[idx+8:]); decErr == nil {
				if writeErr := os.WriteFile(filepath.Join(cfg.WatchDir, safeName), rawBytes, 0o644); writeErr == nil {
					mu.Lock()
					seen[safeName] = true
					mu.Unlock()
					hub.broadcast("photo-ready", map[string]any{
						"shotId":    shotID,
						"eventId":   cfg.EventID,
						"filename":  safeName,
						"url":       localPhotoURL,
						"timestamp": time.Now().UnixMilli(),
					})
				}
			}
		}

	// 3. Optional background cloud backup only if explicitly configured via -server/SERVER_URL
	if cfg.ServerURL != "" {
		go func(id, fName, imgData string) {
			_ = postJSON(client, cfg.ServerURL+"/api/camera/trigger", cfg.AgentKey, triggerPayload{
				ShotID:  id,
				EventID: cfg.EventID,
			})
			if err := postJSON(client, cfg.ServerURL+"/api/camera/upload", cfg.AgentKey, uploadPayload{
				ShotID:    id,
				EventID:   cfg.EventID,
				Filename:  fName,
				ImageData: imgData,
			}); err != nil {
				log.Printf("[simulator] background cloud upload error: %v", err)
			}
		}(shotID, safeName, body.ImageData)
	}

		w.Header().Set("Content-Type", "application/json")
		log.Printf("[simulator] Local instant trigger + photo ready: %s (%s)", safeName, shotID)
		_ = json.NewEncoder(w).Encode(map[string]any{"ok": true, "shotId": shotID, "url": localPhotoURL})
	})

	addr := ":" + cfg.SimPort
	if cfg.UseHTTPS && cfg.TLSCert != "" && cfg.TLSKey != "" {
		if err := ensureSelfSignedCert(cfg.TLSCert, cfg.TLSKey, localIP); err != nil {
			log.Printf("[tls] failed to generate cert: %v", err)
			return
		}
		log.Printf("[camera-agent] Starting HTTPS server on %s (cert=%s)", addr, cfg.TLSCert)
		if err := http.ListenAndServeTLS(addr, cfg.TLSCert, cfg.TLSKey, mux); err != nil {
			log.Printf("[simulator] HTTPS server error: %v", err)
		}
		return
	}
	if err := http.ListenAndServe(addr, mux); err != nil {
		log.Printf("[simulator] server error: %v", err)
	}
}

func relaunchInTerminalIfNeeded() {
	if runtime.GOOS == "windows" {
		return // Windows console binaries open CMD automatically on double-click
	}
	if os.Getenv("CAMERA_AGENT_IN_TERMINAL") == "1" {
		return
	}
	if info, err := os.Stdout.Stat(); err == nil && (info.Mode()&os.ModeCharDevice) != 0 {
		return // Already attached to a terminal
	}

	exe, err := os.Executable()
	if err != nil {
		return
	}
	args := strings.Join(os.Args[1:], " ")

	switch runtime.GOOS {
	case "darwin":
		cmdStr := fmt.Sprintf("CAMERA_AGENT_IN_TERMINAL=1 '%s' %s", exe, args)
		script := fmt.Sprintf(`tell application "Terminal" to do script "%s"`, strings.ReplaceAll(cmdStr, `"`, `\"`))
		_ = exec.Command("osascript", "-e", script).Start()
		_ = exec.Command("osascript", "-e", `tell application "Terminal" to activate`).Start()
		os.Exit(0)
	case "linux":
		launchCmd := fmt.Sprintf("CAMERA_AGENT_IN_TERMINAL=1 '%s' %s; echo ''; read -rp 'Tekan Enter untuk menutup...' _", exe, args)
		terminals := [][]string{
			{"x-terminal-emulator", "-e", "bash", "-c", launchCmd},
			{"gnome-terminal", "--", "bash", "-c", launchCmd},
			{"konsole", "-e", "bash", "-c", launchCmd},
			{"xfce4-terminal", "-e", "bash -c \"" + launchCmd + "\""},
			{"xterm", "-e", "bash", "-c", launchCmd},
		}
		for _, t := range terminals {
			if _, err := exec.LookPath(t[0]); err == nil {
				if err := exec.Command(t[0], t[1:]...).Start(); err == nil {
					os.Exit(0)
				}
			}
		}
	}
}

func main() {
	if exePath, err := os.Executable(); err == nil {
		_ = os.Chdir(filepath.Dir(exePath))
	}
	initConsole()
	relaunchInTerminalIfNeeded()
	serverURL := flag.String("server", envOrDefault("SERVER_URL", ""), "Optional photobooth cloud backend base URL")
	agentKey := flag.String("key", envOrDefault("CAMERA_AGENT_KEY", ""), "Shared x-agent-key secret")
	eventID := flag.String("event", envOrDefault("EVENT_ID", "default"), "Target eventId")
	watchDir := flag.String("watch", envOrDefault("WATCH_DIR", "./tether-inbox"), "Local folder to watch for incoming photos")
	simPort := flag.String("sim-port", envOrDefault("SIM_PORT", "8088"), "Port for mobile browser camera simulator")
	cameraMode := flag.String("camera-mode", envOrDefault("CAMERA_MODE", "ftp"), "Camera mode: ftp, ptpip, or hybrid")
	cameraIP := flag.String("camera-ip", envOrDefault("CAMERA_IP", ""), "Camera IP address for Wi-Fi PTP/IP mode")
	useHTTPS := flag.Bool("https", true, "Serve photobooth-agent over HTTPS using local TLS cert/key")
	tlsCert := flag.String("cert", envOrDefault("TLS_CERT", "./cert.pem"), "Path to TLS certificate file (.pem)")
	tlsKey := flag.String("key-file", envOrDefault("TLS_KEY", "./key.pem"), "Path to TLS private key file (.pem)")
	enablePrint := flag.Bool("print", false, "Enable integrated printer agent (auto-print)")
	printWSURL := flag.String("print-ws", envOrDefault("SERVER_WS_URL", ""), "WebSocket URL for printer agent (default: derived from -server)")
	printToken := flag.String("print-token", envOrDefault("PRINT_AGENT_TOKEN", ""), "Shared PRINT_AGENT_TOKEN secret")
	printerName := flag.String("printer", envOrDefault("DEFAULT_PRINTER_NAME", "EPSON L3250 Series"), "Default Windows printer name")
	printAgentName := flag.String("agent-name", envOrDefault("AGENT_NAME", ""), "Printer agent display name (default: hostname)")
	printCA := flag.String("print-ca", envOrDefault("PRINT_CA_CERT", ""), "Optional CA cert (.pem) for self-signed WSS")
	printTLSInsecure := flag.Bool("print-tls-insecure", false, "Skip TLS verification for local IP WSS")
	printDryRun := flag.Bool("print-dry-run", false, "Simulate silent printing without sending to printer")
	noPrompt := flag.Bool("no-prompt", false, "Skip interactive TUI setup wizard")
	useGUI := flag.Bool("gui", guiDefaultEnabled, "Launch Fyne darkroom desktop GUI (default true on -tags gui builds)")
	guiStartPage := flag.String("gui-page", "dashboard", "Initial GUI page: dashboard, camera, printer, logs, settings")
	doUpdate := flag.Bool("update", false, "Download and install the latest photobooth-agent binary from GitHub Release")
	pollMs := flag.Int("poll-ms", 250, "Folder poll interval in milliseconds")
	flag.Parse()

	cleanupOldBinary()
	if *doUpdate {
		if err := runSelfUpdate(); err != nil {
			fmt.Fprintf(os.Stderr, "Update gagal: %v\n", err)
			os.Exit(1)
		}
		return
	}

	cfg := Config{
		ServerURL:        strings.TrimRight(*serverURL, "/"),
		AgentKey:         *agentKey,
		EventID:          *eventID,
		WatchDir:         *watchDir,
		SimPort:          *simPort,
		CameraMode:       strings.ToLower(strings.TrimSpace(*cameraMode)),
		CameraIP:         strings.TrimSpace(*cameraIP),
		UseHTTPS:         *useHTTPS,
		TLSCert:          *tlsCert,
		TLSKey:           *tlsKey,
		PollInterval:     time.Duration(*pollMs) * time.Millisecond,
		EnablePrint:      *enablePrint,
		PrintWSURL:       strings.TrimSpace(*printWSURL),
		PrintToken:       strings.TrimSpace(*printToken),
		PrinterName:      strings.TrimSpace(*printerName),
		PrintAgentName:   strings.TrimSpace(*printAgentName),
		PrintCA:          strings.TrimSpace(*printCA),
		PrintTLSInsecure: *printTLSInsecure,
		PrintDryRun:      *printDryRun,
	}

	showWizard := !*noPrompt && flag.NFlag() == 0
	isTTY := term.IsTerminal(int(os.Stdin.Fd())) && term.IsTerminal(int(os.Stdout.Fd()))

	if err := os.MkdirAll(cfg.WatchDir, 0o755); err != nil {
		// Inside /Applications/Photobooth.app (read-only), fall back to ~/.photobooth-agent.env or ~/Pictures/Photobooth-Inbox
		if home, hErr := os.UserHomeDir(); hErr == nil {
			fallback := filepath.Join(home, "Pictures", "Photobooth-Inbox")
			if data, rErr := os.ReadFile(filepath.Join(home, ".photobooth-agent.env")); rErr == nil {
				for _, line := range strings.Split(string(data), "\n") {
					if strings.HasPrefix(strings.TrimSpace(line), "WATCH_DIR=") {
						val := strings.TrimSpace(strings.TrimPrefix(strings.TrimSpace(line), "WATCH_DIR="))
						if val != "" {
							fallback = val
						}
					}
				}
			}
			cfg.WatchDir = fallback
			err = os.MkdirAll(cfg.WatchDir, 0o755)
		}
		if err != nil {
			log.Fatalf("[photobooth-agent] failed to create watch dir %q: %v", cfg.WatchDir, err)
		}
	}
	if cfg.TLSCert == "./cert.pem" || cfg.TLSKey == "./key.pem" {
		certDir := filepath.Dir(cfg.WatchDir)
		if cfg.TLSCert == "./cert.pem" {
			cfg.TLSCert = filepath.Join(certDir, "cert.pem")
		}
		if cfg.TLSKey == "./key.pem" {
			cfg.TLSKey = filepath.Join(certDir, "key.pem")
		}
	}

	localIP := getLocalIP()
	hub := newSSEHub()
	startPTPIPSimServer(":15740", func() {
		shotID := fmt.Sprintf("sim-%d", time.Now().UnixMilli())
		hub.broadcast("remote-shutter", map[string]any{
			"shotId":    shotID,
			"mode":      "ptpip-sim",
			"timestamp": time.Now().UnixMilli(),
		})
	})
	client := &http.Client{Timeout: 30 * time.Second}
	bus := newEventBus()
	seen := make(map[string]bool)
	var mu sync.Mutex

	runWatcher := func(activeCfg Config, startServers bool) {
		if startServers {
			go startMinimalFTPServer(activeCfg, localIP)
			go startSimulatorServer(activeCfg, localIP, hub, seen, &mu, client, bus)
			if activeCfg.EnablePrint && activeCfg.PrintWSURL != "" && activeCfg.PrintToken != "" {
				go runPrintAgent(&activeCfg)
			}
		}

		// Seed existing files so old photos are not re-uploaded on startup
		if entries, err := os.ReadDir(activeCfg.WatchDir); err == nil {
			for _, e := range entries {
				if !e.IsDir() && isImageFile(e.Name()) {
					seen[e.Name()] = true
				}
			}
		}

		lastWatchDir := activeCfg.WatchDir
		lastDirErr := ""
		for {
			currentDir := strings.TrimSpace(cfg.WatchDir)
			if currentDir == "" {
				currentDir = activeCfg.WatchDir
			}
			if currentDir != lastWatchDir {
				log.Printf("[camera-agent] watch folder changed: %s", currentDir)
				lastWatchDir = currentDir
				lastDirErr = ""
			}
			entries, err := os.ReadDir(currentDir)
			if err != nil {
				errMsg := err.Error()
				if errMsg != lastDirErr {
					log.Printf("[camera-agent] read dir error: %v (waiting for valid watch folder)", err)
					lastDirErr = errMsg
				}
				time.Sleep(activeCfg.PollInterval)
				continue
			}
			if lastDirErr != "" {
				log.Printf("[camera-agent] watch folder ready: %s", currentDir)
				lastDirErr = ""
			}
			activeCfg.WatchDir = currentDir

			for _, e := range entries {
				name := e.Name()
				if e.IsDir() || !isImageFile(name) {
					continue
				}
				mu.Lock()
				alreadySeen := seen[name]
				if !alreadySeen {
					seen[name] = true
				}
				mu.Unlock()
				if alreadySeen {
					continue
				}

				fullPath := filepath.Join(activeCfg.WatchDir, name)
				shotID := fmt.Sprintf("shot-%d-%s", time.Now().UnixMilli(), strings.TrimSuffix(name, filepath.Ext(name)))

				go func(filePath, fileName, id string) {
					localPhotoURL := fmt.Sprintf("http://%s:%s/photos/%s", localIP, activeCfg.SimPort, fileName)
					bus.Emit(AgentEvent{Kind: EventShot})
					log.Printf("[camera-agent] Detected %s -> local instant trigger (%s)", fileName, id)
					hub.broadcast("shutter-triggered", map[string]any{
						"shotId":    id,
						"eventId":   activeCfg.EventID,
						"timestamp": time.Now().UnixMilli(),
					})

					if activeCfg.ServerURL != "" {
						_ = postJSON(client, activeCfg.ServerURL+"/api/camera/trigger", activeCfg.AgentKey, triggerPayload{
							ShotID:  id,
							EventID: activeCfg.EventID,
						})
					}

					data, err := waitUntilStable(filePath, 15*time.Second)
					if err != nil {
						bus.Emit(AgentEvent{Kind: EventUploadFail})
						log.Printf("[camera-agent] read file error for %s: %v", fileName, err)
						return
					}

					hub.broadcast("photo-ready", map[string]any{
						"shotId":    id,
						"eventId":   activeCfg.EventID,
						"filename":  fileName,
						"url":       localPhotoURL,
						"timestamp": time.Now().UnixMilli(),
					})

					if activeCfg.ServerURL != "" {
						encoded := fmt.Sprintf("data:%s;base64,%s", mimeForExt(fileName), base64.StdEncoding.EncodeToString(data))
						if err := postJSON(client, activeCfg.ServerURL+"/api/camera/upload", activeCfg.AgentKey, uploadPayload{
							ShotID:    id,
							EventID:   activeCfg.EventID,
							Filename:  fileName,
							ImageData: encoded,
						}); err != nil {
							bus.Emit(AgentEvent{Kind: EventUploadFail})
							log.Printf("[camera-agent] upload error for %s: %v", fileName, err)
							return
						}
						bus.Emit(AgentEvent{Kind: EventUploadOK})
						log.Printf("[camera-agent] HD photo uploaded to cloud: %s (%d bytes)", fileName, len(data))
						if err := os.Remove(filePath); err != nil {
							log.Printf("[camera-agent] warning: failed to remove %s: %v", fileName, err)
						} else {
							log.Printf("[camera-agent] removed from work dir: %s", fileName)
						}
					}
				}(fullPath, name, shotID)
			}

			time.Sleep(activeCfg.PollInterval)
		}
	}

	if *useGUI {
		prevLogOut := log.Writer()
		log.SetOutput(LogWriter{bus: bus})
		log.SetFlags(0)
		defer log.SetOutput(prevLogOut)

		if err := loadPersistedConfig(&cfg); err == nil {
			bus.Log("config", levelInfo, "Loaded saved configuration")
		}

		var startOnce sync.Once
		go startSimulatorServer(cfg, localIP, hub, seen, &mu, client, bus)

		onStart := func(selected *Config) {
			cfgCopy := *selected
			startOnce.Do(func() {
				go func() {
					bus.Log("agent", levelInfo, fmt.Sprintf("started (mode=%s, https=%v, print=%v)", cfgCopy.CameraMode, cfgCopy.UseHTTPS, cfgCopy.EnablePrint))
					go startMinimalFTPServer(cfgCopy, localIP)
					if cfgCopy.EnablePrint && cfgCopy.PrintWSURL != "" && cfgCopy.PrintToken != "" {
						go runPrintAgent(&cfgCopy)
					}
					runWatcher(cfgCopy, false)
				}()
			})
		}

		initialPage := pageDashboard
		switch strings.ToLower(*guiStartPage) {
		case "camera":
			initialPage = pageCamera
		case "printer":
			initialPage = pagePrinter
		case "logs":
			initialPage = pageLogs
		case "settings":
			initialPage = pageSettings
		}

		if err := runGUIAtPage(&cfg, localIP, bus, onStart, func() {
			hub.broadcast("remote-shutter", map[string]any{
				"timestamp": time.Now().UnixMilli(),
				"mode":      "sim-test",
			})
		}, initialPage); err != nil {
			log.SetOutput(prevLogOut)
			log.Fatalf("[photobooth-agent] GUI error: %v", err)
		}
		return
	}

	if isTTY {
		prevLogOut := log.Writer()
		log.SetOutput(LogWriter{bus: bus})
		log.SetFlags(0)
		defer log.SetOutput(prevLogOut)

		var startOnce sync.Once
		var simStartOnce sync.Once
		seen := make(map[string]bool)
		var mu sync.Mutex

		// Start simulator HTTP(S) server immediately so /camera-sim is usable during wizard
		simStartOnce.Do(func() {
			go startSimulatorServer(cfg, localIP, hub, seen, &mu, client, bus)
		})

		onStart := func(selected *Config) {
			cfgCopy := *selected
			startOnce.Do(func() {
				go func() {
					bus.Log("agent", levelInfo, fmt.Sprintf("started (mode=%s, https=%v, print=%v)", cfgCopy.CameraMode, cfgCopy.UseHTTPS, cfgCopy.EnablePrint))
					go startMinimalFTPServer(cfgCopy, localIP)
					if cfgCopy.EnablePrint && cfgCopy.PrintWSURL != "" && cfgCopy.PrintToken != "" {
						go runPrintAgent(&cfgCopy)
					}
					runWatcher(cfgCopy, false)
				}()
			})
		}

		model := newTUIModel(&cfg, localIP, bus, showWizard, onStart, func() {
			hub.broadcast("remote-shutter", map[string]any{
				"timestamp": time.Now().UnixMilli(),
				"mode":      "sim-test",
			})
		})
		prog := tea.NewProgram(model, tea.WithAltScreen())
		bus.SetSender(func(ev AgentEvent) {
			prog.Send(agentEventMsg{ev: ev})
		})
		if _, err := prog.Run(); err != nil {
			log.SetOutput(prevLogOut)
			log.Fatalf("[photobooth-agent] TUI error: %v", err)
		}
		return
	}

	if showWizard {
		runInteractiveTUI(&cfg)
	}

	fmt.Print("\033[2J\033[H")
	fmt.Printf("%s%s╭────────────────────────────────────────────────────╮%s\n", ansiGreen, ansiBold, ansiReset)
	fmt.Printf("%s%s│%s   %s● PHOTOBOOTH AGENT AKTIF%s  %sCamera & Printer%s       %s%s│%s\n", ansiGreen, ansiBold, ansiReset, ansiBold, ansiReset, ansiDim, ansiReset, ansiGreen, ansiBold, ansiReset)
	fmt.Printf("%s%s╰────────────────────────────────────────────────────╯%s\n", ansiGreen, ansiBold, ansiReset)
	fmt.Printf("  %sAgent Local IP     :%s %s%s%s\n", ansiDim, ansiReset, ansiBold, localIP, ansiReset)
	fmt.Printf("  %sPort               :%s %s\n", ansiDim, ansiReset, cfg.SimPort)
	fmt.Printf("  %s%-12s%s %s\n", ansiMuted, "watch", ansiReset, cfg.WatchDir)
	fmt.Printf("  %s────────────────────────────────────────────────%s\n", ansiMuted, ansiReset)
	scheme := "http"
	if cfg.UseHTTPS {
		scheme = "https"
	}
	fmt.Printf("  %s1%s Photobooth App\n", ansiAmber, ansiReset)
	fmt.Printf("    %s%-12s%s %s%s://%s:%s%s\n\n", ansiMuted, "agent url", ansiReset, ansiBold, scheme, localIP, cfg.SimPort, ansiReset)
	fmt.Printf("  %s2%s Camera (Wi-Fi FTP)\n", ansiAmber, ansiReset)
	fmt.Printf("    %s%-12s%s %s%s%s : %s2121%s\n", ansiMuted, "host / port", ansiReset, ansiBold, localIP, ansiReset, ansiBold, ansiReset)
	fmt.Printf("    %s%-12s%s Off  |  Passive: On\n", ansiMuted, "secure", ansiReset)
	fmt.Printf("    %s%-12s%s photobooth / 1234\n", ansiMuted, "auth", ansiReset)
	fmt.Printf("    %s%-12s%s Only JPEG  |  Auto FTP: On\n\n", ansiMuted, "transfer", ansiReset)
	fmt.Printf("  %s3%s Mobile Simulator\n", ansiAmber, ansiReset)
	fmt.Printf("    %s%-12s%s %s%s://%s:%s%s\n\n", ansiMuted, "open url", ansiReset, ansiBold, scheme, localIP, cfg.SimPort, ansiReset)
	if cfg.EnablePrint {
		fmt.Printf("  %s4%s Printer Agent (Direct LAN)\n", ansiAmber, ansiReset)
		fmt.Printf("    %s%-12s%s %son%s\n", ansiMuted, "status", ansiReset, ansiGreen, ansiReset)
		fmt.Printf("    %s%-12s%s %s%s://%s:%s/api/print%s\n", ansiMuted, "endpoint", ansiReset, ansiBold, scheme, localIP, cfg.SimPort, ansiReset)
		fmt.Printf("    %s%-12s%s %s\n", ansiMuted, "printer", ansiReset, cfg.PrinterName)
		if cfg.PrintDryRun {
			fmt.Printf("    %s%-12s%s %sdry-run%s\n", ansiMuted, "mode", ansiReset, ansiAmber, ansiReset)
		}
		fmt.Printf("    %s%-12s%s %s%s://%s:%s/print-sim%s\n\n", ansiMuted, "sim url", ansiReset, ansiBold, scheme, localIP, cfg.SimPort, ansiReset)
	}

	runWatcher(cfg, true)
}
