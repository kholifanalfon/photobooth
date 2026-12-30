package liveview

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
	"photobooth-camera-agent/internal/events"
)

const maxFrameBytes = 5 << 20

// SourceInfo supplies camera mode, profile, and gphoto2 metadata without importing internal/camera.
type SourceInfo struct {
	Mode         string
	CameraIP     string
	Gphoto2Path  string
	ProfileModel string
	PreviewFPS   int
	GphotoEnv    []string
}

// Option configures a Service.
type Option func(*Service)

// WithSourceProvider registers a callback returning live camera source metadata.
func WithSourceProvider(fn func() SourceInfo) Option {
	return func(s *Service) {
		s.sourceProvider = fn
	}
}

// Service owns the latest simulator liveview frame and serves WS, HTTP push, and MJPEG endpoints.
type Service struct {
	bus            *events.Bus
	sourceProvider func() SourceInfo
	upgrader       websocket.Upgrader

	mu      sync.RWMutex
	frame   []byte
	frameAt time.Time
	seq     uint64
}

// NewService constructs a liveview Service with owned frame state.
func NewService(bus *events.Bus, opts ...Option) *Service {
	s := &Service{
		bus: bus,
		upgrader: websocket.Upgrader{
			CheckOrigin: func(r *http.Request) bool { return true },
		},
	}
	for _, opt := range opts {
		if opt != nil {
			opt(s)
		}
	}
	return s
}

// PushFrame stores a new JPEG frame and increments the sequence counter.
func (s *Service) PushFrame(data []byte) {
	if len(data) == 0 {
		return
	}
	copied := make([]byte, len(data))
	copy(copied, data)
	s.mu.Lock()
	s.frame = copied
	s.frameAt = time.Now()
	s.seq++
	s.mu.Unlock()
}

// LatestFrame returns the latest frame, its sequence number, and whether it is within maxAge.
func (s *Service) LatestFrame(maxAge time.Duration) (frame []byte, seq uint64, fresh bool) {
	s.mu.RLock()
	frame = s.frame
	seq = s.seq
	fresh = !s.frameAt.IsZero() && time.Since(s.frameAt) < maxAge
	s.mu.RUnlock()
	return frame, seq, fresh
}

// HandleWS accepts binary JPEG frames over WebSocket.
func (s *Service) HandleWS(w http.ResponseWriter, r *http.Request) {
	conn, err := s.upgrader.Upgrade(w, r, nil)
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
		s.PushFrame(data)
	}
}

// HandlePush accepts JPEG frame uploads via HTTP POST.
func (s *Service) HandlePush(w http.ResponseWriter, r *http.Request) {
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
	data, err := io.ReadAll(io.LimitReader(r.Body, maxFrameBytes+1))
	if err != nil || len(data) == 0 || len(data) > maxFrameBytes {
		http.Error(w, "invalid frame", http.StatusBadRequest)
		return
	}
	s.PushFrame(data)
	w.WriteHeader(http.StatusNoContent)
}

// HandleLiveView streams MJPEG frames from either the simulator buffer or gphoto2 --capture-movie.
func (s *Service) HandleLiveView(w http.ResponseWriter, r *http.Request) {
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

	var info SourceInfo
	if s.sourceProvider != nil {
		info = s.sourceProvider()
	}

	source := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("source")))
	ip := strings.TrimSpace(r.URL.Query().Get("ip"))
	if ip == "" {
		ip = strings.TrimSpace(info.CameraIP)
	}

	curMode := strings.ToLower(strings.TrimSpace(info.Mode))
	useGphoto := curMode != "ftp" && ip != "" && info.ProfileModel != "Direct MJPEG"
	if ip == "127.0.0.1" || ip == "localhost" {
		useGphoto = useGphoto && info.ProfileModel == "Canon EOS 70D"
	}
	if source == "direct" || !useGphoto {
		fps := info.PreviewFPS
		if fps <= 0 {
			fps = 30
		}
		interval := time.Second / time.Duration(fps)
		if s.bus != nil {
			s.bus.Log("cam", events.LevelInfo, fmt.Sprintf("live preview stream started (direct-sim, no gphoto2, model=%s ~%d FPS)", info.ProfileModel, fps))
		}
		ticker := time.NewTicker(interval)
		defer ticker.Stop()
		var lastSeq uint64
		for {
			select {
			case <-r.Context().Done():
				return
			case <-ticker.C:
				frame, seq, fresh := s.LatestFrame(5 * time.Second)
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

	gphotoPath := strings.TrimSpace(info.Gphoto2Path)
	if gphotoPath == "" {
		http.Error(w, "gphoto2 not found", http.StatusServiceUnavailable)
		return
	}
	if s.bus != nil {
		s.bus.Log("gphoto", events.LevelInfo, fmt.Sprintf("live preview stream started via gphoto2 (ptpip:%s)", ip))
	}
	cmd := exec.CommandContext(r.Context(), gphotoPath, "--port=ptpip:"+ip, "--capture-movie", "--stdout")
	if len(info.GphotoEnv) > 0 {
		cmd.Env = info.GphotoEnv
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	if err := cmd.Start(); err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	defer func() {
		waitErr := cmd.Wait()
		if waitErr != nil && r.Context().Err() == nil && s.bus != nil {
			msg := strings.TrimSpace(stderr.String())
			if msg == "" {
				msg = waitErr.Error()
			}
			s.bus.Log("gphoto", events.LevelError, fmt.Sprintf("live preview exited: %s", msg))
		}
	}()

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
