package server

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"photobooth-camera-agent/internal/camera"
	"photobooth-camera-agent/internal/config"
	"photobooth-camera-agent/internal/events"
	"photobooth-camera-agent/internal/printer"
)

type fakeCameraBackend struct {
	called int
	gotCtx context.Context
}

func (f *fakeCameraBackend) Name() string { return "fake" }
func (f *fakeCameraBackend) Trigger(ctx context.Context, _ camera.TriggerRequest) (bool, error) {
	f.called++
	f.gotCtx = ctx
	return true, nil
}

type fakePrinter struct {
	names   []string
	printed []printer.Job
}

func (f *fakePrinter) List(context.Context) ([]string, error) { return f.names, nil }
func (f *fakePrinter) Print(_ context.Context, job printer.Job) error {
	f.printed = append(f.printed, job)
	return nil
}

func TestSSEHubNonBlockingBroadcast(t *testing.T) {
	hub := NewSSEHub()
	slow := hub.Add()
	fast := hub.Add()
	defer hub.Remove(slow)
	defer hub.Remove(fast)

	for i := 0; i < 16; i++ {
		hub.Broadcast("ping", map[string]int{"i": i})
	}
	// Drain fast so it can receive the 17th event.
	for i := 0; i < 16; i++ {
		<-fast
	}
	hub.Broadcast("photo-ready", map[string]string{"id": "1"})
	select {
	case msg := <-fast:
		if !strings.Contains(msg, "event: photo-ready") {
			t.Fatalf("unexpected msg: %q", msg)
		}
	case <-time.After(1 * time.Second):
		t.Fatal("fast client did not receive photo-ready")
	}
}

func TestTriggerCameraDebounceAndFakeBackend(t *testing.T) {
	svcCtx := context.WithValue(context.Background(), struct{ k string }{"svc"}, "yes")
	fc := &fakeCameraBackend{}
	hub := NewSSEHub()
	srv := New(config.Config{WatchDir: t.TempDir(), SimPort: "8088"},
		WithCamera(fc),
		WithSSE(hub),
		WithServiceContext(svcCtx),
	)

	rec1 := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec1, httptest.NewRequest(http.MethodPost, "/trigger-camera", nil))
	if rec1.Code != http.StatusOK || !strings.Contains(rec1.Body.String(), `"dispatched":true`) {
		t.Fatalf("first trigger = %d %s", rec1.Code, rec1.Body.String())
	}
	if fc.called != 1 || fc.gotCtx != svcCtx {
		t.Fatalf("expected fake backend called once with svcCtx, called=%d", fc.called)
	}

	rec2 := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec2, httptest.NewRequest(http.MethodPost, "/trigger-camera", nil))
	if rec2.Code != http.StatusOK || !strings.Contains(rec2.Body.String(), `"debounced":true`) {
		t.Fatalf("second trigger = %d %s", rec2.Code, rec2.Body.String())
	}
}

func TestSimUploadCallsMarkSeenAndBroadcasts(t *testing.T) {
	dir := t.TempDir()
	bus := events.NewBus()
	hub := NewSSEHub()
	ch := hub.Add()
	defer hub.Remove(ch)

	w := camera.NewWatcher(config.Config{WatchDir: dir, SimPort: "8088", PollInterval: 20 * time.Millisecond}, "127.0.0.1", bus, nil, hub.Broadcast)
	srv := New(config.Config{WatchDir: dir, SimPort: "8088"},
		WithEventBus(bus),
		WithSSE(hub),
		WithWatcher(w),
		WithLocalIP("127.0.0.1"),
	)

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go func() { _ = w.Run(ctx) }()

	imgB64 := base64.StdEncoding.EncodeToString([]byte("sim-jpeg-bytes"))
	body, _ := json.Marshal(map[string]string{
		"filename":  "sim_upload.jpg",
		"imageData": "data:image/jpeg;base64," + imgB64,
	})
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/sim/upload", bytes.NewReader(body)))
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"ok":true`) {
		t.Fatalf("sim upload = %d %s", rec.Code, rec.Body.String())
	}

	if _, err := os.Stat(filepath.Join(dir, "sim_upload.jpg")); err != nil {
		t.Fatalf("expected uploaded file in watchDir: %v", err)
	}
	select {
	case msg := <-ch:
		if !strings.Contains(msg, "event: photo-ready") {
			t.Fatalf("expected photo-ready, got %q", msg)
		}
	case <-time.After(1 * time.Second):
		t.Fatal("timed out waiting for photo-ready SSE")
	}

	time.Sleep(80 * time.Millisecond)
	_, stats := bus.Snapshot()
	if stats.Shots != 1 {
		t.Fatalf("expected exactly 1 Shot (from /sim/upload, none duplicated by watcher), got Shots=%d", stats.Shots)
	}
}

func TestSimProfileMalformedAndUnknown(t *testing.T) {
	srv := New(config.Config{SimPort: "8088"})

	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/sim/profile", strings.NewReader("{bad")))
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("malformed json code = %d, want 400", rec.Code)
	}

	rec = httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/sim/profile", strings.NewReader(`{"id":"unknown"}`)))
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("unknown id code = %d, want 400", rec.Code)
	}

	rec = httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/sim/profile", strings.NewReader(`{"id":"sony-a7iii"}`)))
	if rec.Code != http.StatusOK {
		t.Fatalf("valid id code = %d, want 200", rec.Code)
	}

	rec = httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/sim/profile", nil))
	if !strings.Contains(rec.Body.String(), `"id":"sony-a7iii"`) {
		t.Fatalf("GET active profile mismatch: %s", rec.Body.String())
	}
}

func TestPrintRoutesJSONShapes(t *testing.T) {
	apiP := &fakePrinter{names: []string{"DryPrinter"}}
	osP := &fakePrinter{names: []string{"OSPrinter"}}
	sim := printer.NewSimStore(t.TempDir())
	srv := New(config.Config{PrinterName: "DefaultP", PrintDryRun: true},
		WithPrinter(apiP),
		WithOSPrinter(osP),
		WithSimStore(sim),
	)

	// GET /printers -> no defaultPrinter key
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/printers", nil))
	if rec.Code != http.StatusOK || strings.Contains(rec.Body.String(), "defaultPrinter") {
		t.Fatalf("GET /printers = %d %s", rec.Code, rec.Body.String())
	}

	// GET /api/printers -> includes defaultPrinter
	rec = httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/printers", nil))
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"defaultPrinter":"DefaultP"`) {
		t.Fatalf("GET /api/printers = %d %s", rec.Code, rec.Body.String())
	}

	imgURL := "data:image/png;base64," + base64.StdEncoding.EncodeToString([]byte("pngdata"))
	body, _ := json.Marshal(map[string]any{"imageDataUrl": imgURL, "copies": 1})

	// POST /print -> uses osPrinter, does NOT add to SimStore
	rec = httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/print", bytes.NewReader(body)))
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"output":"sent"`) {
		t.Fatalf("POST /print = %d %s", rec.Code, rec.Body.String())
	}
	if len(osP.printed) != 1 || len(sim.Jobs()) != 0 {
		t.Fatalf("expected osPrinter=1 simJobs=0, got os=%d sim=%d", len(osP.printed), len(sim.Jobs()))
	}

	// POST /api/print -> uses apiP and records to SimStore
	rec = httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/print", bytes.NewReader(body)))
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"status":"COMPLETED"`) {
		t.Fatalf("POST /api/print = %d %s", rec.Code, rec.Body.String())
	}
	if len(apiP.printed) != 1 || len(sim.Jobs()) != 1 {
		t.Fatalf("expected apiP=1 simJobs=1, got api=%d sim=%d", len(apiP.printed), len(sim.Jobs()))
	}
}
