package camera

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"photobooth-camera-agent/internal/config"
	"photobooth-camera-agent/internal/events"
)

func TestWatcherSeedsExistingFiles(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "old.jpg"), []byte("old"), 0o644); err != nil {
		t.Fatal(err)
	}
	bus := events.NewBus()
	var mu sync.Mutex
	var gotEvents []string
	w := NewWatcher(config.Config{WatchDir: dir, SimPort: "8088", PollInterval: 20 * time.Millisecond}, "127.0.0.1", bus, nil, func(name string, _ any) {
		mu.Lock()
		gotEvents = append(gotEvents, name)
		mu.Unlock()
	})
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- w.Run(ctx) }()

	time.Sleep(80 * time.Millisecond)
	cancel()
	<-done

	mu.Lock()
	defer mu.Unlock()
	if len(gotEvents) != 0 {
		t.Fatalf("expected 0 events for seeded file, got %v", gotEvents)
	}
}

func TestWatcherMarkSeenPreventsDuplicate(t *testing.T) {
	dir := t.TempDir()
	bus := events.NewBus()
	var mu sync.Mutex
	counts := map[string]int{}
	w := NewWatcher(config.Config{WatchDir: dir, SimPort: "8088", PollInterval: 20 * time.Millisecond}, "127.0.0.1", bus, nil, func(name string, _ any) {
		mu.Lock()
		counts[name]++
		mu.Unlock()
	})
	w.MarkSeen("sim_1.jpg")

	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- w.Run(ctx) }()

	if err := os.WriteFile(filepath.Join(dir, "sim_1.jpg"), []byte("simdata"), 0o644); err != nil {
		t.Fatal(err)
	}
	time.Sleep(80 * time.Millisecond)

	if err := os.WriteFile(filepath.Join(dir, "new_2.jpg"), []byte("newdata"), 0o644); err != nil {
		t.Fatal(err)
	}

	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		mu.Lock()
		ready := counts["photo-ready"]
		mu.Unlock()
		if ready >= 1 {
			break
		}
		time.Sleep(25 * time.Millisecond)
	}
	cancel()
	<-done

	mu.Lock()
	defer mu.Unlock()
	if counts["shutter-triggered"] != 1 || counts["photo-ready"] != 1 {
		t.Fatalf("unexpected event counts: %#v", counts)
	}
}

func TestWatcherCancelDuringStableWait(t *testing.T) {
	dir := t.TempDir()
	bus := events.NewBus()
	w := NewWatcher(config.Config{WatchDir: dir, SimPort: "8088", PollInterval: 20 * time.Millisecond}, "127.0.0.1", bus, nil, nil)

	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- w.Run(ctx) }()

	if err := os.WriteFile(filepath.Join(dir, "shot.jpg"), []byte("abc"), 0o644); err != nil {
		t.Fatal(err)
	}
	time.Sleep(50 * time.Millisecond)
	cancel()

	select {
	case err := <-done:
		if err != nil {
			t.Fatalf("Run returned error: %v", err)
		}
	case <-time.After(1 * time.Second):
		t.Fatal("Run did not exit promptly after ctx cancel")
	}
}

func TestWatcherHotSwitchMissingDirRecovers(t *testing.T) {
	dir1 := t.TempDir()
	missing := filepath.Join(t.TempDir(), "not-yet")
	bus := events.NewBus()
	ready := make(chan string, 2)
	w := NewWatcher(config.Config{WatchDir: dir1, SimPort: "8088", PollInterval: 20 * time.Millisecond}, "127.0.0.1", bus, nil, func(name string, _ any) {
		if name == "photo-ready" {
			ready <- name
		}
	})

	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- w.Run(ctx) }()

	w.SetWatchDir(missing)
	time.Sleep(60 * time.Millisecond)
	if err := os.MkdirAll(missing, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(missing, "after.jpg"), []byte("ok"), 0o644); err != nil {
		t.Fatal(err)
	}

	select {
	case <-ready:
	case <-time.After(2 * time.Second):
		t.Fatal("watcher did not recover after missing dir was created")
	}
	cancel()
	<-done
}

func TestWatcherCloudUploadAndCleanup(t *testing.T) {
	dir := t.TempDir()
	var mu sync.Mutex
	var triggerKey, uploadKey string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		switch r.URL.Path {
		case "/api/camera/trigger":
			triggerKey = r.Header.Get("x-agent-key")
		case "/api/camera/upload":
			uploadKey = r.Header.Get("x-agent-key")
		}
		mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{"ok": true})
	}))
	defer srv.Close()

	bus := events.NewBus()
	w := NewWatcher(config.Config{
		ServerURL:    srv.URL,
		AgentKey:     "secret-key",
		EventID:      "evt-1",
		WatchDir:     dir,
		SimPort:      "8088",
		PollInterval: 20 * time.Millisecond,
	}, "127.0.0.1", bus, srv.Client(), nil)

	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- w.Run(ctx) }()
	time.Sleep(40 * time.Millisecond)

	filePath := filepath.Join(dir, "cloud_1.jpg")
	if err := os.WriteFile(filePath, []byte("jpegbytes"), 0o644); err != nil {
		t.Fatal(err)
	}

	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		_, stats := bus.Snapshot()
		if stats.Uploaded == 1 {
			break
		}
		time.Sleep(30 * time.Millisecond)
	}
	cancel()
	<-done

	mu.Lock()
	tk, uk := triggerKey, uploadKey
	mu.Unlock()
	if tk != "secret-key" || uk != "secret-key" {
		t.Fatalf("expected x-agent-key=secret-key, got trigger=%q upload=%q", tk, uk)
	}
	if _, err := os.Stat(filePath); !os.IsNotExist(err) {
		t.Fatalf("expected uploaded file to be removed, stat err=%v", err)
	}
}
