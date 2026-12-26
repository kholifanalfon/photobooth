package main

import (
	"bytes"
	"crypto/tls"
	"crypto/x509"
	_ "embed"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gorilla/websocket"
)

//go:embed print-windows.ps1
var embeddedPrintPS1 []byte

type printJobMsg struct {
	Type         string `json:"type"`
	JobID        string `json:"jobId"`
	ImageDataURL string `json:"imageDataUrl"`
	PrinterName  string `json:"printerName"`
	PaperSize    string `json:"paperSize"`
	Copies       int    `json:"copies"`
	Orientation  string `json:"orientation"`
}

func derivePrintWSURL(serverURL string) string {
	s := strings.TrimSpace(strings.TrimRight(serverURL, "/"))
	if s == "" {
		return ""
	}
	u, err := url.Parse(s)
	if err != nil {
		return ""
	}
	switch strings.ToLower(u.Scheme) {
	case "https", "wss":
		u.Scheme = "wss"
	case "http", "ws":
		u.Scheme = "ws"
	default:
		u.Scheme = "ws"
	}
	u.Path = strings.TrimRight(u.Path, "/") + "/ws/print-agent"
	u.RawQuery = ""
	u.Fragment = ""
	return u.String()
}

func listWindowsPrinters(defaultPrinter string) []string {
	fallback := []string{defaultPrinter}
	if defaultPrinter == "" {
		fallback = []string{"EPSON L3250 Series"}
	}
	if runtime.GOOS == "darwin" || runtime.GOOS == "linux" {
		cmd := exec.Command("lpstat", "-a")
		out, err := cmd.Output()
		if err != nil {
			return fallback
		}
		var names []string
		for _, line := range strings.Split(string(out), "\n") {
			fields := strings.Fields(line)
			if len(fields) > 0 && fields[0] != "" {
				names = append(names, fields[0])
			}
		}
		if len(names) == 0 {
			return fallback
		}
		return names
	}
	if runtime.GOOS != "windows" {
		return fallback
	}
	cmd := exec.Command("powershell.exe", "-NoProfile", "-Command", "Get-Printer | Select-Object -ExpandProperty Name")
	out, err := cmd.Output()
	if err != nil {
		return fallback
	}
	var names []string
	for _, line := range strings.Split(string(out), "\n") {
		name := strings.TrimSpace(line)
		if name != "" {
			names = append(names, name)
		}
	}
	if len(names) == 0 {
		return fallback
	}
	return names
}

func decodeImageDataURL(imageDataURL string) ([]byte, string, error) {
	ext := "png"
	trimmed := strings.TrimSpace(imageDataURL)
	lower := strings.ToLower(trimmed)
	if strings.HasPrefix(lower, "http://") || strings.HasPrefix(lower, "https://") {
		client := &http.Client{Timeout: 30 * time.Second}
		resp, err := client.Get(trimmed)
		if err != nil {
			return nil, "", fmt.Errorf("download image URL failed: %w", err)
		}
		defer resp.Body.Close()
		if resp.StatusCode < 200 || resp.StatusCode >= 300 {
			return nil, "", fmt.Errorf("download image URL returned HTTP %d", resp.StatusCode)
		}
		ct := strings.ToLower(resp.Header.Get("Content-Type"))
		if strings.Contains(ct, "jpeg") || strings.Contains(ct, "jpg") {
			ext = "jpg"
		} else if strings.Contains(ct, "webp") {
			ext = "webp"
		}
		var buf bytes.Buffer
		if _, err := buf.ReadFrom(resp.Body); err != nil {
			return nil, "", fmt.Errorf("read image URL body failed: %w", err)
		}
		if buf.Len() == 0 {
			return nil, "", fmt.Errorf("downloaded image is empty")
		}
		return buf.Bytes(), ext, nil
	}

	b64 := trimmed
	if strings.HasPrefix(lower, "data:image/") {
		if idx := strings.Index(b64, ";base64,"); idx != -1 {
			mime := strings.ToLower(strings.TrimPrefix(b64[:idx], "data:image/"))
			if mime == "jpeg" {
				ext = "jpg"
			} else if mime != "" {
				ext = mime
			}
			b64 = b64[idx+len(";base64,"):]
		}
	}
	data, err := base64.StdEncoding.DecodeString(b64)
	if err != nil {
		return nil, "", fmt.Errorf("invalid base64 image: %w", err)
	}
	if len(data) == 0 {
		return nil, "", fmt.Errorf("empty image buffer")
	}
	return data, ext, nil
}

func printImageOnWindows(filePath, printerName, paperSize string, copies int, orientation string, dryRun bool) error {
	if dryRun {
		log.Printf("[print-agent][DRY-RUN] Simulated silent print: file=%s printer=%q paper=%s copies=%d orientation=%s",
			filePath, printerName, paperSize, copies, orientation)
		return nil
	}

	if paperSize == "" {
		paperSize = "4R"
	}
	if copies < 1 {
		copies = 1
	}
	if copies > 10 {
		copies = 10
	}
	if orientation == "" {
		orientation = "portrait"
	}

	if runtime.GOOS == "darwin" || runtime.GOOS == "linux" {
		var args []string
		if strings.TrimSpace(printerName) != "" {
			args = append(args, "-d", strings.TrimSpace(printerName))
		}
		args = append(args, "-n", strconv.Itoa(copies), filePath)

		cmd := exec.Command("lp", args...)
		var stderr bytes.Buffer
		cmd.Stderr = &stderr
		if err := cmd.Run(); err != nil {
			msg := strings.TrimSpace(stderr.String())
			if msg == "" {
				msg = err.Error()
			}
			return fmt.Errorf("cups print error (lp): %s", msg)
		}
		log.Printf("[print-agent][%s] Sent to CUPS (lp): printer=%q copies=%d",
			runtime.GOOS, printerName, copies)
		return nil
	}

	if runtime.GOOS != "windows" {
		log.Printf("[print-agent][%s] Simulated silent print: file=%s printer=%q paper=%s copies=%d orientation=%s",
			runtime.GOOS, filePath, printerName, paperSize, copies, orientation)
		return nil
	}

	psFile, err := os.CreateTemp("", "photobooth-print-*.ps1")
	if err != nil {
		return fmt.Errorf("create temp ps1: %w", err)
	}
	psPath := psFile.Name()
	defer os.Remove(psPath)
	if _, err := psFile.Write(embeddedPrintPS1); err != nil {
		_ = psFile.Close()
		return fmt.Errorf("write temp ps1: %w", err)
	}
	_ = psFile.Close()

	args := []string{
		"-NoProfile",
		"-ExecutionPolicy", "Bypass",
		"-File", psPath,
		"-ImagePath", filePath,
		"-PrinterName", printerName,
		"-PaperSize", paperSize,
		"-Copies", strconv.Itoa(copies),
		"-Orientation", orientation,
	}

	cmd := exec.Command("powershell.exe", args...)
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		msg := strings.TrimSpace(stderr.String())
		if msg == "" {
			msg = err.Error()
		}
		return fmt.Errorf("windows print error: %s", msg)
	}
	return nil
}

func buildPrintTLSConfig(caPath string, insecure bool) (*tls.Config, error) {
	if !insecure && caPath == "" {
		return nil, nil
	}
	tlsCfg := &tls.Config{
		InsecureSkipVerify: insecure,
	}
	if caPath != "" {
		pemData, err := os.ReadFile(caPath)
		if err != nil {
			return nil, fmt.Errorf("read CA file %q: %w", caPath, err)
		}
		pool := x509.NewCertPool()
		if !pool.AppendCertsFromPEM(pemData) {
			return nil, fmt.Errorf("failed to parse CA certificate from %q", caPath)
		}
		tlsCfg.RootCAs = pool
	}
	return tlsCfg, nil
}

func runPrintAgent(cfg *Config) {
	wsURL := strings.TrimSpace(cfg.PrintWSURL)
	if wsURL == "" {
		wsURL = derivePrintWSURL(cfg.ServerURL)
	}
	if wsURL == "" {
		log.Printf("[print-agent] Print WS URL kosong, fitur printer tidak dijalankan.")
		return
	}

	agentName := strings.TrimSpace(cfg.PrintAgentName)
	if agentName == "" {
		if h, err := os.Hostname(); err == nil && h != "" {
			agentName = h
		} else {
			agentName = "Photobooth-Agent"
		}
	}

	defaultPrinter := strings.TrimSpace(cfg.PrinterName)
	if defaultPrinter == "" {
		defaultPrinter = "EPSON L3250 Series"
	}

	tlsCfg, err := buildPrintTLSConfig(strings.TrimSpace(cfg.PrintCA), cfg.PrintTLSInsecure)
	if err != nil {
		log.Printf("[print-agent] TLS config error: %v", err)
		return
	}

	dialer := websocket.Dialer{
		HandshakeTimeout: 10 * time.Second,
		TLSClientConfig:  tlsCfg,
	}

	reconnectDelay := 1 * time.Second
	for {
		printers := listWindowsPrinters(defaultPrinter)
		log.Printf("[print-agent] Connecting to %s as %q (printers: %v)...", wsURL, agentName, printers)

		headers := http.Header{}
		if tok := strings.TrimSpace(cfg.PrintToken); tok != "" {
			headers.Set("Authorization", "Bearer "+tok)
		}

		conn, _, err := dialer.Dial(wsURL, headers)
		if err != nil {
			log.Printf("[print-agent] Connect failed: %v. Reconnecting in %v...", err, reconnectDelay)
			time.Sleep(reconnectDelay)
			reconnectDelay *= 2
			if reconnectDelay > 15*time.Second {
				reconnectDelay = 15 * time.Second
			}
			continue
		}

		reconnectDelay = 1 * time.Second
		log.Printf("[print-agent] Connected to Photobooth server!")

		var writeMu sync.Mutex
		sendJSON := func(v any) error {
			writeMu.Lock()
			defer writeMu.Unlock()
			return conn.WriteJSON(v)
		}

		_ = sendJSON(map[string]any{
			"type":      "register",
			"agentName": agentName,
			"printers":  printers,
		})

		done := make(chan struct{})
		go func() {
			ticker := time.NewTicker(20 * time.Second)
			defer ticker.Stop()
			for {
				select {
				case <-done:
					return
				case <-ticker.C:
					if err := sendJSON(map[string]any{"type": "heartbeat"}); err != nil {
						return
					}
				}
			}
		}()

		for {
			_, raw, err := conn.ReadMessage()
			if err != nil {
				log.Printf("[print-agent] Disconnected: %v", err)
				break
			}

			var msg printJobMsg
			if err := json.Unmarshal(raw, &msg); err != nil {
				continue
			}
			if msg.Type != "print_job" {
				continue
			}

			targetPrinter := strings.TrimSpace(msg.PrinterName)
			if targetPrinter == "" {
				targetPrinter = defaultPrinter
			}
			paperSize := strings.TrimSpace(msg.PaperSize)
			if paperSize == "" {
				paperSize = "4R"
			}
			copies := msg.Copies
			if copies < 1 {
				copies = 1
			}
			orientation := strings.TrimSpace(msg.Orientation)
			if orientation == "" {
				orientation = "portrait"
			}

			log.Printf("[print-agent] Received print job %s -> %s (%s, %dx)", msg.JobID, targetPrinter, paperSize, copies)
			go func(job printJobMsg, printer, paper string, numCopies int, orient string) {
				sendAck := func(status string, errMsg string) {
					payload := map[string]any{
						"type":   "job_ack",
						"jobId":  job.JobID,
						"status": status,
					}
					if errMsg != "" {
						payload["error"] = errMsg
					}
					_ = sendJSON(payload)
				}

				sendAck("PRINTING", "")
				data, ext, err := decodeImageDataURL(job.ImageDataURL)
				if err != nil {
					log.Printf("[print-agent] Job %s FAILED: %v", job.JobID, err)
					sendAck("FAILED", err.Error())
					return
				}

				tmpFile := filepath.Join(os.TempDir(), fmt.Sprintf("photobooth_%d.%s", time.Now().UnixNano(), ext))
				if err := os.WriteFile(tmpFile, data, 0o600); err != nil {
					log.Printf("[print-agent] Job %s FAILED: %v", job.JobID, err)
					sendAck("FAILED", err.Error())
					return
				}
				defer os.Remove(tmpFile)

				if cfg.PrintDryRun || runtime.GOOS != "windows" {
					if saved, sErr := saveSimulatedPrint(job.JobID, printer, paper, numCopies, orient, data, ext); sErr != nil {
						log.Printf("[print-agent] Warning: failed to save simulated print: %v", sErr)
					} else {
						log.Printf("[print-agent] Simulated print saved: %s (lihat di /print-sim)", saved.Filename)
					}
				}

				if err := printImageOnWindows(tmpFile, printer, paper, numCopies, orient, cfg.PrintDryRun); err != nil {
					log.Printf("[print-agent] Job %s FAILED: %v", job.JobID, err)
					sendAck("FAILED", err.Error())
					return
				}

				sendAck("COMPLETED", "")
				log.Printf("[print-agent] Job %s COMPLETED.", job.JobID)
			}(msg, targetPrinter, paperSize, copies, orientation)
		}

		close(done)
		_ = conn.Close()
		log.Printf("[print-agent] Reconnecting in %v...", reconnectDelay)
		time.Sleep(reconnectDelay)
		reconnectDelay *= 2
		if reconnectDelay > 15*time.Second {
			reconnectDelay = 15 * time.Second
		}
	}
}
