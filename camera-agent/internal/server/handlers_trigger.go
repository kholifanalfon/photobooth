package server

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"photobooth-camera-agent/internal/camera"
	"photobooth-camera-agent/internal/events"
)

func (s *Server) handleSimCountdown(w http.ResponseWriter, r *http.Request) {
	setCORS(w, "POST, OPTIONS")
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
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil && !errors.Is(err, io.EOF) {
		if s.bus != nil {
			s.bus.Log("http", events.LevelWarn, fmt.Sprintf("/sim/countdown decode error: %v", err))
		}
	}
	if body.Seconds <= 0 {
		body.Seconds = 3
	}
	if s.hub != nil {
		s.hub.Broadcast("timer-started", map[string]any{
			"seconds": body.Seconds,
			"at":      time.Now().UnixMilli(),
		})
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "seconds": body.Seconds})
}

func (s *Server) handleTriggerCamera(w http.ResponseWriter, r *http.Request) {
	setCORS(w, "POST, OPTIONS")
	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	if r.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}

	s.triggerMu.Lock()
	if time.Since(s.lastTriggerAt) < 600*time.Millisecond {
		s.triggerMu.Unlock()
		writeJSON(w, http.StatusOK, map[string]any{"ok": false, "debounced": true})
		return
	}
	s.lastTriggerAt = time.Now()
	s.triggerMu.Unlock()

	shotID := fmt.Sprintf("shot_%d", time.Now().UnixMilli())
	var body struct {
		ShotID string `json:"shotId"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil && !errors.Is(err, io.EOF) {
		if s.bus != nil {
			s.bus.Log("http", events.LevelWarn, fmt.Sprintf("/trigger-camera decode error: %v", err))
		}
	}
	if strings.TrimSpace(body.ShotID) != "" {
		shotID = strings.TrimSpace(body.ShotID)
	}

	backend := s.camera
	if backend == nil {
		mode := s.cfg.CameraMode
		if s.modeState != nil {
			mode = s.modeState.Get(s.cfg.CameraMode)
		}
		backend = camera.NewBackend(mode, s.cfg.Gphoto2Path, s.bus)
	}

	svcCtx := s.serviceCtx
	if svcCtx == nil {
		svcCtx = r.Context()
	}

	dispatched, err := backend.Trigger(svcCtx, camera.TriggerRequest{
		ShotID:   shotID,
		CameraIP: s.cfg.CameraIP,
		WatchDir: s.currentWatchDir(),
		OnError: func(id, message string) {
			if s.hub != nil {
				s.hub.Broadcast("camera-error", map[string]any{
					"shotId":  id,
					"message": message,
				})
			}
		},
	})
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"ok": false, "error": err.Error()})
		return
	}
	if !dispatched && s.hub != nil {
		s.hub.Broadcast("remote-shutter", map[string]any{
			"shotId": shotID,
			"source": "web",
		})
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "shotId": shotID, "dispatched": dispatched})
}

func (s *Server) handleSimTrigger(w http.ResponseWriter, r *http.Request) {
	setCORS(w, "POST, OPTIONS")
	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	if r.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	shotID := fmt.Sprintf("sim_%d", time.Now().UnixMilli())
	s.simMu.Lock()
	s.lastSimShotID = shotID
	s.lastRemoteTriggerAt = time.Now()
	s.simMu.Unlock()

	if s.hub != nil {
		s.hub.Broadcast("shutter-triggered", map[string]any{
			"shotId": shotID,
			"source": "sim",
		})
	}
	if s.cfg.ServerURL != "" {
		go func() {
			ctx := s.serviceCtx
			if ctx == nil {
				ctx = r.Context()
			}
			if err := camera.PostJSON(ctx, s.httpClient, s.cfg.ServerURL+"/api/camera/trigger", s.cfg.AgentKey, camera.TriggerPayload{
				ShotID:  shotID,
				EventID: s.cfg.EventID,
			}); err != nil && s.bus != nil {
				s.bus.Log("cam", events.LevelWarn, fmt.Sprintf("sim cloud trigger error: %v", err))
			}
		}()
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "shotId": shotID})
}

func (s *Server) handleSimUpload(w http.ResponseWriter, r *http.Request) {
	setCORS(w, "POST, OPTIONS")
	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	if r.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	var req struct {
		ShotID    string `json:"shotId"`
		Filename  string `json:"filename"`
		ImageData string `json:"imageData"`
		Source    string `json:"source"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 25<<20)).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "invalid json"})
		return
	}

	b64 := strings.TrimSpace(req.ImageData)
	ext := "jpg"
	if idx := strings.Index(b64, ";base64,"); idx != -1 {
		prefix := strings.ToLower(b64[:idx])
		if strings.Contains(prefix, "png") {
			ext = "png"
		} else if strings.Contains(prefix, "webp") {
			ext = "webp"
		}
		b64 = b64[idx+len(";base64,"):]
	}
	data, err := base64.StdEncoding.DecodeString(b64)
	if err != nil || len(data) == 0 {
		writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "invalid imageData"})
		return
	}

	s.simMu.Lock()
	shotID := strings.TrimSpace(req.ShotID)
	if shotID == "" {
		shotID = s.lastSimShotID
	}
	if shotID == "" {
		shotID = fmt.Sprintf("sim_%d", time.Now().UnixMilli())
	}
	s.simMu.Unlock()

	safeName := filepath.Base(strings.TrimSpace(req.Filename))
	if safeName == "" || safeName == "." || safeName == "/" {
		safeName = fmt.Sprintf("%s.%s", shotID, ext)
	}
	if s.watcher != nil {
		s.watcher.MarkSeen(safeName)
	}
	dir := s.currentWatchDir()
	if err := os.MkdirAll(dir, 0o755); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"ok": false, "error": err.Error()})
		return
	}
	if err := os.WriteFile(filepath.Join(dir, safeName), data, 0o644); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"ok": false, "error": err.Error()})
		return
	}
	if s.bus != nil {
		src := strings.TrimSpace(req.Source)
		if src == "" {
			src = "sim"
		}
		s.bus.Log("cam", events.LevelInfo, fmt.Sprintf("sim photo saved [%s]: %s (%d bytes)", src, safeName, len(data)))
		s.bus.Emit(events.Event{Kind: events.KindShot})
		s.bus.Emit(events.Event{Kind: events.KindUploadOK})
	}

	localPhotoURL := fmt.Sprintf("http://%s:%s/photos/%s", s.localIP, s.cfg.SimPort, safeName)
	if s.hub != nil {
		s.hub.Broadcast("photo-ready", map[string]any{
			"shotId":   shotID,
			"filename": safeName,
			"photoUrl": localPhotoURL,
		})
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":       true,
		"shotId":   shotID,
		"filename": safeName,
		"photoUrl": localPhotoURL,
	})
}
