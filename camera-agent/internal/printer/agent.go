package printer

import (
	"bytes"
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"

	"github.com/gorilla/websocket"
	"photobooth-camera-agent/internal/config"
	"photobooth-camera-agent/internal/events"
)

type printJobMsg struct {
	Type         string `json:"type"`
	JobID        string `json:"jobId"`
	ImageDataURL string `json:"imageDataUrl"`
	PrinterName  string `json:"printerName"`
	PaperSize    string `json:"paperSize"`
	Copies       int    `json:"copies"`
	Orientation  string `json:"orientation"`
}

// DerivePrintWSURL converts an HTTP(S) server URL into the /ws/print-agent WebSocket URL.
func DerivePrintWSURL(serverURL string) string {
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

// DecodeImageDataURL decodes a base64 data URL or downloads an HTTP(S) image URL.
func DecodeImageDataURL(imageDataURL string) ([]byte, string, error) {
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

// BuildPrintTLSConfig builds an optional custom TLS configuration for the print WebSocket client.
func BuildPrintTLSConfig(caPath string, insecure bool) (*tls.Config, error) {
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

// Agent connects to the cloud print WebSocket and dispatches jobs to a Printer backend.
type Agent struct {
	cfg     config.Config
	printer Printer
	sim     *SimStore
	bus     *events.Bus
}

// NewAgent constructs a new WebSocket auto-print Agent.
func NewAgent(cfg config.Config, p Printer, sim *SimStore, bus *events.Bus) *Agent {
	return &Agent{
		cfg:     cfg,
		printer: p,
		sim:     sim,
		bus:     bus,
	}
}

// Run maintains the WebSocket connection with cancellable reconnect backoff until ctx is cancelled.
func (a *Agent) Run(ctx context.Context) error {
	wsURL := strings.TrimSpace(a.cfg.PrintWSURL)
	if wsURL == "" {
		wsURL = DerivePrintWSURL(a.cfg.ServerURL)
	}
	if wsURL == "" {
		if a.bus != nil {
			a.bus.Log("print", events.LevelWarn, "Print WS URL kosong, fitur printer tidak dijalankan.")
		}
		return nil
	}

	agentName := strings.TrimSpace(a.cfg.PrintAgentName)
	if agentName == "" {
		if h, err := os.Hostname(); err == nil && h != "" {
			agentName = h
		} else {
			agentName = "Photobooth-Agent"
		}
	}

	defaultPrinter := strings.TrimSpace(a.cfg.PrinterName)
	if defaultPrinter == "" {
		defaultPrinter = "EPSON L3250 Series"
	}

	tlsCfg, err := BuildPrintTLSConfig(strings.TrimSpace(a.cfg.PrintCA), a.cfg.PrintTLSInsecure)
	if err != nil {
		if a.bus != nil {
			a.bus.Log("print", events.LevelError, fmt.Sprintf("TLS config error: %v", err))
		}
		return err
	}

	dialer := websocket.Dialer{
		HandshakeTimeout: 10 * time.Second,
		TLSClientConfig:  tlsCfg,
	}

	reconnectDelay := 1 * time.Second
	for {
		if ctx.Err() != nil {
			return nil
		}
		printers := ListPrintersWithFallback(ctx, a.printer, defaultPrinter)
		if a.bus != nil {
			a.bus.Log("print", events.LevelInfo, fmt.Sprintf("Connecting to %s as %q (printers: %v)...", wsURL, agentName, printers))
		}

		headers := http.Header{}
		if tok := strings.TrimSpace(a.cfg.PrintToken); tok != "" {
			headers.Set("Authorization", "Bearer "+tok)
		}

		conn, _, err := dialer.DialContext(ctx, wsURL, headers)
		if err != nil {
			if ctx.Err() != nil {
				return nil
			}
			if a.bus != nil {
				a.bus.Log("print", events.LevelWarn, fmt.Sprintf("Connect failed: %v. Reconnecting in %v...", err, reconnectDelay))
			}
			select {
			case <-ctx.Done():
				return nil
			case <-time.After(reconnectDelay):
			}
			reconnectDelay *= 2
			if reconnectDelay > 15*time.Second {
				reconnectDelay = 15 * time.Second
			}
			continue
		}

		reconnectDelay = 1 * time.Second
		if a.bus != nil {
			a.bus.Log("print", events.LevelInfo, "Connected to Photobooth server!")
		}

		connDone := make(chan struct{})
		go func() {
			select {
			case <-ctx.Done():
				_ = conn.Close()
			case <-connDone:
			}
		}()

		var writeMu sync.Mutex
		sendJSON := func(v any) error {
			writeMu.Lock()
			defer writeMu.Unlock()
			return conn.WriteJSON(v)
		}

		if err := sendJSON(map[string]any{
			"type":      "register",
			"agentName": agentName,
			"printers":  printers,
		}); err != nil && a.bus != nil {
			a.bus.Log("print", events.LevelWarn, fmt.Sprintf("register send failed: %v", err))
		}

		hbDone := make(chan struct{})
		go func() {
			ticker := time.NewTicker(20 * time.Second)
			defer ticker.Stop()
			for {
				select {
				case <-hbDone:
					return
				case <-ctx.Done():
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
				if ctx.Err() == nil && a.bus != nil {
					a.bus.Log("print", events.LevelWarn, fmt.Sprintf("Disconnected: %v", err))
				}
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
			job := normalizeJob(Job{
				ID:          msg.JobID,
				PrinterName: targetPrinter,
				PaperSize:   strings.TrimSpace(msg.PaperSize),
				Copies:      msg.Copies,
				Orientation: strings.TrimSpace(msg.Orientation),
			})

			if a.bus != nil {
				a.bus.Log("print", events.LevelInfo, fmt.Sprintf("Received print job %s -> %s (%s, %dx)", job.ID, job.PrinterName, job.PaperSize, job.Copies))
			}

			go func(j Job, imgURL string) {
				sendAck := func(status, errMsg string) {
					payload := map[string]any{
						"type":   "job_ack",
						"jobId":  j.ID,
						"status": status,
					}
					if errMsg != "" {
						payload["error"] = errMsg
					}
					if err := sendJSON(payload); err != nil && ctx.Err() == nil && a.bus != nil {
						a.bus.Log("print", events.LevelWarn, fmt.Sprintf("job_ack (%s) send failed: %v", status, err))
					}
				}

				sendAck("PRINTING", "")
				data, ext, err := DecodeImageDataURL(imgURL)
				if err != nil {
					if a.bus != nil {
						a.bus.Log("print", events.LevelError, fmt.Sprintf("Job %s FAILED: %v", j.ID, err))
					}
					sendAck("FAILED", err.Error())
					return
				}

				if a.sim != nil && (a.cfg.PrintDryRun || runtime.GOOS != "windows") {
					if _, err := a.sim.Save(j.ID, j.PrinterName, j.PaperSize, j.Copies, j.Orientation, data, ext); err != nil && a.bus != nil {
						a.bus.Log("print", events.LevelWarn, fmt.Sprintf("sim save failed (%s): %v", j.ID, err))
					}
				}

				tmpFile := filepath.Join(os.TempDir(), fmt.Sprintf("photobooth_ws_%d.%s", time.Now().UnixNano(), ext))
				if err := os.WriteFile(tmpFile, data, 0o600); err != nil {
					sendAck("FAILED", err.Error())
					return
				}
				defer os.Remove(tmpFile)

				j.FilePath = tmpFile
				if err := a.printer.Print(ctx, j); err != nil {
					if a.bus != nil {
						a.bus.Log("print", events.LevelError, fmt.Sprintf("Job %s FAILED: %v", j.ID, err))
					}
					sendAck("FAILED", err.Error())
					return
				}
				if a.bus != nil {
					a.bus.Emit(events.Event{Kind: events.KindPrintOK})
				}
				sendAck("COMPLETED", "")
			}(job, msg.ImageDataURL)
		}

		close(hbDone)
		close(connDone)
		_ = conn.Close()
	}
}
