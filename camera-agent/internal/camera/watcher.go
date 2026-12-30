package camera

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"photobooth-camera-agent/internal/config"
	"photobooth-camera-agent/internal/events"
)

// TriggerPayload is sent to /api/camera/trigger when a new photo is detected.
type TriggerPayload struct {
	ShotID  string `json:"shotId"`
	EventID string `json:"eventId,omitempty"`
}

// UploadPayload is sent to /api/camera/upload with the base64-encoded image data URL.
type UploadPayload struct {
	ShotID    string `json:"shotId"`
	EventID   string `json:"eventId,omitempty"`
	Filename  string `json:"filename"`
	ImageData string `json:"imageData"`
}

// EventBroadcaster emits real-time events (e.g. SSE) from the watcher.
type EventBroadcaster func(eventName string, payload any)

// IsImageFile reports whether name has a supported image extension.
func IsImageFile(name string) bool {
	ext := strings.ToLower(filepath.Ext(name))
	switch ext {
	case ".jpg", ".jpeg", ".png", ".webp":
		return true
	default:
		return false
	}
}

// MimeForExt returns the MIME type for a filename based on its extension.
func MimeForExt(name string) string {
	switch strings.ToLower(filepath.Ext(name)) {
	case ".png":
		return "image/png"
	case ".webp":
		return "image/webp"
	default:
		return "image/jpeg"
	}
}

// PostJSON sends a JSON POST request with the optional x-agent-key header.
func PostJSON(ctx context.Context, client *http.Client, url, agentKey string, body any) error {
	if client == nil {
		client = &http.Client{Timeout: 30 * time.Second}
	}
	b, err := json.Marshal(body)
	if err != nil {
		return fmt.Errorf("marshal json: %w", err)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(b))
	if err != nil {
		return fmt.Errorf("build request %q: %w", url, err)
	}
	req.Header.Set("Content-Type", "application/json")
	if agentKey != "" {
		req.Header.Set("x-agent-key", agentKey)
	}
	resp, err := client.Do(req)
	if err != nil {
		return fmt.Errorf("post %q: %w", url, err)
	}
	defer resp.Body.Close()
	respBody, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
	if resp.StatusCode >= 300 {
		return fmt.Errorf("HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(respBody)))
	}
	return nil
}

// Watcher polls a directory for new camera photos, broadcasts local events, and uploads to cloud.
type Watcher struct {
	cfg       config.Config
	localIP   string
	bus       *events.Bus
	client    *http.Client
	broadcast EventBroadcaster

	mu   sync.Mutex
	seen map[string]bool

	dirMu    sync.RWMutex
	watchDir string
}

// NewWatcher creates a Watcher with a single owned seen map and safe WatchDir hot-switching.
func NewWatcher(cfg config.Config, localIP string, bus *events.Bus, client *http.Client, broadcast EventBroadcaster) *Watcher {
	if cfg.PollInterval <= 0 {
		cfg.PollInterval = 250 * time.Millisecond
	}
	if client == nil {
		client = &http.Client{Timeout: 30 * time.Second}
	}
	return &Watcher{
		cfg:       cfg,
		localIP:   localIP,
		bus:       bus,
		client:    client,
		broadcast: broadcast,
		seen:      make(map[string]bool),
		watchDir:  cfg.WatchDir,
	}
}

// MarkSeen records filename as already processed so the watcher skips it.
func (w *Watcher) MarkSeen(name string) {
	w.mu.Lock()
	w.seen[name] = true
	w.mu.Unlock()
}

func (w *Watcher) markIfNew(name string) bool {
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.seen[name] {
		return false
	}
	w.seen[name] = true
	return true
}

// SetWatchDir updates the directory being polled by Run.
func (w *Watcher) SetWatchDir(dir string) {
	w.dirMu.Lock()
	w.watchDir = dir
	w.dirMu.Unlock()
}

// WatchDir returns the current directory being polled.
func (w *Watcher) WatchDir() string {
	w.dirMu.RLock()
	defer w.dirMu.RUnlock()
	return w.watchDir
}

// Run seeds existing files and polls WatchDir until ctx is cancelled.
func (w *Watcher) Run(ctx context.Context) error {
	if entries, err := os.ReadDir(w.WatchDir()); err == nil {
		for _, e := range entries {
			if !e.IsDir() && IsImageFile(e.Name()) {
				w.MarkSeen(e.Name())
			}
		}
	}

	var wg sync.WaitGroup
	ticker := time.NewTicker(w.cfg.PollInterval)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			wg.Wait()
			return nil
		case <-ticker.C:
			dir := w.WatchDir()
			entries, err := os.ReadDir(dir)
			if err != nil {
				continue
			}
			for _, e := range entries {
				if e.IsDir() || !IsImageFile(e.Name()) {
					continue
				}
				fileName := e.Name()
				if !w.markIfNew(fileName) {
					continue
				}
				fullPath := filepath.Join(dir, fileName)
				wg.Add(1)
				go func(name, path string) {
					defer wg.Done()
					w.processFile(ctx, name, path)
				}(fileName, fullPath)
			}
		}
	}
}

func (w *Watcher) processFile(ctx context.Context, fileName, fullPath string) {
	shotID := fmt.Sprintf("shot_%d", time.Now().UnixMilli())
	if w.bus != nil {
		w.bus.Log("shot", events.LevelInfo, fmt.Sprintf("detected %s -> local instant trigger", fileName))
		w.bus.Emit(events.Event{Kind: events.KindShot})
	}
	if w.broadcast != nil {
		w.broadcast("shutter-triggered", map[string]any{
			"shotId":   shotID,
			"filename": fileName,
		})
	}

	if w.cfg.ServerURL != "" {
		go func() {
			if err := PostJSON(ctx, w.client, w.cfg.ServerURL+"/api/camera/trigger", w.cfg.AgentKey, TriggerPayload{
				ShotID:  shotID,
				EventID: w.cfg.EventID,
			}); err != nil && ctx.Err() == nil && w.bus != nil {
				w.bus.Log("cam", events.LevelWarn, fmt.Sprintf("cloud trigger error: %v", err))
			}
		}()
	}

	data, err := waitUntilStable(ctx, fullPath, 15*time.Second)
	if err != nil {
		if ctx.Err() != nil {
			return
		}
		if w.bus != nil {
			w.bus.Log("cam", events.LevelError, fmt.Sprintf("read error (%s): %v", fileName, err))
			w.bus.Emit(events.Event{Kind: events.KindUploadFail})
		}
		return
	}

	localPhotoURL := fmt.Sprintf("http://%s:%s/photos/%s", w.localIP, w.cfg.SimPort, fileName)
	if w.broadcast != nil {
		w.broadcast("photo-ready", map[string]any{
			"shotId":   shotID,
			"filename": fileName,
			"photoUrl": localPhotoURL,
		})
	}

	if w.cfg.ServerURL == "" {
		return
	}

	dataURL := fmt.Sprintf("data:%s;base64,%s", MimeForExt(fileName), base64.StdEncoding.EncodeToString(data))
	if err := PostJSON(ctx, w.client, w.cfg.ServerURL+"/api/camera/upload", w.cfg.AgentKey, UploadPayload{
		ShotID:    shotID,
		EventID:   w.cfg.EventID,
		Filename:  fileName,
		ImageData: dataURL,
	}); err != nil {
		if ctx.Err() != nil {
			return
		}
		if w.bus != nil {
			w.bus.Log("cloud", events.LevelError, fmt.Sprintf("upload error (%s): %v", fileName, err))
			w.bus.Emit(events.Event{Kind: events.KindUploadFail})
		}
		return
	}

	if w.bus != nil {
		w.bus.Log("cloud", events.LevelInfo, fmt.Sprintf("HD photo uploaded to cloud: %s", fileName))
		w.bus.Emit(events.Event{Kind: events.KindUploadOK})
	}
	if err := os.Remove(fullPath); err == nil && w.bus != nil {
		w.bus.Log("clean", events.LevelInfo, fmt.Sprintf("removed from work dir: %s", fileName))
	}
}

func waitUntilStable(ctx context.Context, path string, maxWait time.Duration) ([]byte, error) {
	deadline := time.Now().Add(maxWait)
	var lastSize int64 = -1
	stableTicks := 0

	for time.Now().Before(deadline) {
		info, err := os.Stat(path)
		if err == nil && info.Size() > 0 {
			if info.Size() == lastSize {
				stableTicks++
				if stableTicks >= 2 {
					return os.ReadFile(path)
				}
			} else {
				lastSize = info.Size()
				stableTicks = 0
			}
		}
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-time.After(150 * time.Millisecond):
		}
	}
	return os.ReadFile(path)
}
