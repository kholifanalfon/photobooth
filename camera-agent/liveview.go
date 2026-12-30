package main

import (
	"bytes"
	"fmt"
	"io"
	"net/http"
	"os/exec"
	"strings"
	"sync"
	"time"

	"github.com/gorilla/websocket"
)

var simWSUpgrader = websocket.Upgrader{
	CheckOrigin: func(r *http.Request) bool { return true },
}

func handleSimLiveViewWS(w http.ResponseWriter, r *http.Request) {
	conn, err := simWSUpgrader.Upgrade(w, r, nil)
	if err != nil {
		return
	}
	defer conn.Close()
	for {
		msgType, data, err := conn.ReadMessage()
		if err != nil {
			return
		}
		if msgType != websocket.BinaryMessage || len(data) == 0 {
			continue
		}
		simFrameMu.Lock()
		simFrame = data
		simFrameAt = time.Now()
		simFrameSeq++
		simFrameMu.Unlock()
	}
}

var (
	simFrameMu  sync.RWMutex
	simFrame    []byte
	simFrameAt  time.Time
	simFrameSeq uint64
)

func handleSimLiveViewPush(w http.ResponseWriter, r *http.Request) {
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
	data, err := io.ReadAll(io.LimitReader(r.Body, 5<<20))
	if err != nil || len(data) == 0 {
		http.Error(w, "empty frame", http.StatusBadRequest)
		return
	}
	simFrameMu.Lock()
	simFrame = data
	simFrameAt = time.Now()
	simFrameSeq++
	simFrameMu.Unlock()
	w.WriteHeader(http.StatusNoContent)
}

func handleLiveView(cfg Config, bus *EventBus) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "GET, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		w.Header().Set("Cache-Control", "no-cache, no-store, must-revalidate")
		w.Header().Set("Pragma", "no-cache")
		w.Header().Set("Content-Type", "multipart/x-mixed-replace; boundary=frame")

		flusher, ok := w.(http.Flusher)
		if !ok {
			http.Error(w, "streaming unsupported", http.StatusInternalServerError)
			return
		}

		source := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("source")))
		ip := strings.TrimSpace(r.URL.Query().Get("ip"))
		if ip == "" {
			ip = strings.TrimSpace(cfg.CameraIP)
		}

		// Use camera simulator MJPEG stream if explicitly requested, mode is ftp, or no PTP/IP camera configured
		curMode := getRuntimeCameraMode(cfg.CameraMode)
		if source == "sim" || curMode == "ftp" || ip == "" || ip == "127.0.0.1" || ip == "localhost" {
			profile := getActiveSimProfile()
			fps := profile.PreviewFPS
			if fps <= 0 {
				fps = 30
			}
			interval := time.Second / time.Duration(fps)
			if bus != nil {
				bus.Log("cam", levelInfo, fmt.Sprintf("live preview stream started (source=%s ~%d FPS)", profile.Model, fps))
			}
			ticker := time.NewTicker(interval)
			defer ticker.Stop()
			var lastSeq uint64
			for {
				select {
				case <-r.Context().Done():
					return
				case <-ticker.C:
					simFrameMu.RLock()
					seq := simFrameSeq
					frame := simFrame
					fresh := !simFrameAt.IsZero() && time.Since(simFrameAt) < 5*time.Second
					simFrameMu.RUnlock()
					if !fresh || len(frame) == 0 || seq == lastSeq {
						continue
					}
					lastSeq = seq
					if _, err := fmt.Fprintf(w, "--frame\r\nContent-Type: image/jpeg\r\nContent-Length: %d\r\n\r\n", len(frame)); err != nil {
						return
					}
					if _, err := w.Write(frame); err != nil {
						return
					}
					if _, err := w.Write([]byte("\r\n")); err != nil {
						return
					}
					flusher.Flush()
				}
			}
		}

		// Real camera live preview via Wi-Fi PTP/IP (gphoto2 --capture-movie --stdout)
		gphotoPath := strings.TrimSpace(cfg.Gphoto2Path)
		if gphotoPath == "" {
			gphotoPath, _ = resolveGphoto2Path()
		}
		if gphotoPath == "" {
			http.Error(w, "gphoto2 not found", http.StatusServiceUnavailable)
			return
		}
		if bus != nil {
			bus.Log("gphoto", levelInfo, fmt.Sprintf("live preview stream started (ptpip:%s)", ip))
		}
		cmd := exec.CommandContext(r.Context(), gphotoPath, "--port=ptpip:"+ip, "--capture-movie", "--stdout")
		cmd.Env = gphotoEnv(gphotoPath)
		stdout, err := cmd.StdoutPipe()
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		if err := cmd.Start(); err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		defer func() { _ = cmd.Wait() }()

		// Split MJPEG stream on JPEG SOI (FF D8) .. EOI (FF D9)
		buf := make([]byte, 32*1024)
		var accum bytes.Buffer
		soi := []byte{0xFF, 0xD8}
		eoi := []byte{0xFF, 0xD9}

		for {
			select {
			case <-r.Context().Done():
				return
			default:
			}
			n, readErr := stdout.Read(buf)
			if n > 0 {
				accum.Write(buf[:n])
				for {
					data := accum.Bytes()
					start := bytes.Index(data, soi)
					if start == -1 {
						accum.Reset()
						break
					}
					end := bytes.Index(data[start+2:], eoi)
					if end == -1 {
						if start > 0 {
							rem := append([]byte(nil), data[start:]...)
							accum.Reset()
							accum.Write(rem)
						}
						break
					}
					frameEnd := start + 2 + end + 2
					frame := data[start:frameEnd]
					if _, err := fmt.Fprintf(w, "--frame\r\nContent-Type: image/jpeg\r\nContent-Length: %d\r\n\r\n", len(frame)); err != nil {
						return
					}
					if _, err := w.Write(frame); err != nil {
						return
					}
					if _, err := w.Write([]byte("\r\n")); err != nil {
						return
					}
					flusher.Flush()

					rem := append([]byte(nil), data[frameEnd:]...)
					accum.Reset()
					accum.Write(rem)
				}
			}
			if readErr != nil {
				return
			}
		}
	}
}
