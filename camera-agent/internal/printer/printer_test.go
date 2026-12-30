package printer

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"

	"photobooth-camera-agent/internal/config"
	"photobooth-camera-agent/internal/events"
)

func TestNewPrinterStrategySelection(t *testing.T) {
	bus := events.NewBus()
	p := NewPrinter(true, "EPSON L3250", bus)
	if err := p.Print(context.Background(), Job{ID: "j1", FilePath: "/tmp/x.jpg", PrinterName: "EPSON L3250", PaperSize: "4R", Copies: 1}); err != nil {
		t.Fatalf("dryrun Print returned error: %v", err)
	}
	osP := NewPrinter(false, "EPSON L3250", bus)
	if osP == nil {
		t.Fatal("expected non-nil OS printer")
	}
}

func TestDerivePrintWSURL(t *testing.T) {
	cases := map[string]string{
		"https://example.com":    "wss://example.com/ws/print-agent",
		"http://localhost:3000/": "ws://localhost:3000/ws/print-agent",
		"":                       "",
	}
	for in, want := range cases {
		if got := DerivePrintWSURL(in); got != want {
			t.Errorf("DerivePrintWSURL(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestDecodeImageDataURL(t *testing.T) {
	raw := []byte("hello-img")
	jpgURL := "data:image/jpeg;base64," + base64.StdEncoding.EncodeToString(raw)
	got, ext, err := DecodeImageDataURL(jpgURL)
	if err != nil || ext != "jpg" || string(got) != string(raw) {
		t.Fatalf("jpeg decode got (%q, %q, %v)", got, ext, err)
	}

	pngURL := "data:image/png;base64," + base64.StdEncoding.EncodeToString(raw)
	got, ext, err = DecodeImageDataURL(pngURL)
	if err != nil || ext != "png" || string(got) != string(raw) {
		t.Fatalf("png decode got (%q, %q, %v)", got, ext, err)
	}

	if _, _, err := DecodeImageDataURL("data:image/png;base64,!!!invalid!!!"); err == nil {
		t.Fatal("expected error for invalid base64")
	}
	if _, _, err := DecodeImageDataURL(""); err == nil {
		t.Fatal("expected error for empty data URL")
	}
}

func TestSimStoreCapAndLookup(t *testing.T) {
	dir := t.TempDir()
	store := NewSimStore(dir)
	for i := 1; i <= 55; i++ {
		if _, err := store.Save(fmt.Sprintf("job-%d", i), "EPSON", "4R", 1, "portrait", []byte("img"), "jpg"); err != nil {
			t.Fatalf("Save %d failed: %v", i, err)
		}
	}
	jobs := store.Jobs()
	if len(jobs) != 50 {
		t.Fatalf("len(Jobs()) = %d, want 50", len(jobs))
	}
	if jobs[0].ID != "job-55" {
		t.Fatalf("newest job = %q, want job-55", jobs[0].ID)
	}

	rec := httptest.NewRecorder()
	store.HandleJobs(rec, httptest.NewRequest(http.MethodGet, "/api/print-sim/jobs", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("HandleJobs code = %d, want 200", rec.Code)
	}
	var payload struct {
		Jobs []SimJob `json:"jobs"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &payload); err != nil {
		t.Fatalf("decode HandleJobs: %v", err)
	}
	if len(payload.Jobs) != 50 {
		t.Fatalf("HTTP jobs len = %d, want 50", len(payload.Jobs))
	}
}

func TestSimStoreHandleFileRejectsTraversal(t *testing.T) {
	dir := t.TempDir()
	store := NewSimStore(dir)
	saved, err := store.Save("ok1", "EPSON", "4R", 1, "portrait", []byte("good-bytes"), "png")
	if err != nil {
		t.Fatal(err)
	}

	// Traversal outside dir -> 404
	rec := httptest.NewRecorder()
	store.HandleFile(rec, httptest.NewRequest(http.MethodGet, "/print-sim/files/../../etc/passwd", nil))
	if rec.Code != http.StatusNotFound {
		t.Fatalf("traversal code = %d, want 404", rec.Code)
	}

	// Valid saved file -> 200 with exact bytes
	rec = httptest.NewRecorder()
	store.HandleFile(rec, httptest.NewRequest(http.MethodGet, "/print-sim/files/"+saved.Filename, nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("valid file code = %d, want 200", rec.Code)
	}
	if rec.Body.String() != "good-bytes" {
		t.Fatalf("body = %q, want good-bytes", rec.Body.String())
	}

	// Ensure nothing leaked outside dir
	if _, err := os.Stat(filepath.Join(filepath.Dir(dir), "passwd")); !os.IsNotExist(err) {
		t.Fatal("unexpected file outside dir")
	}
}

func TestAgentStopsDuringBackoff(t *testing.T) {
	bus := events.NewBus()
	agent := NewAgent(config.Config{
		PrintWSURL:  "ws://127.0.0.1:1/ws",
		PrinterName: "TestPrinter",
		PrintDryRun: true,
	}, NewPrinter(true, "TestPrinter", bus), nil, bus)

	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() {
		done <- agent.Run(ctx)
	}()

	time.Sleep(100 * time.Millisecond)
	cancel()

	select {
	case err := <-done:
		if err != nil {
			t.Fatalf("Agent.Run returned error: %v", err)
		}
	case <-time.After(1 * time.Second):
		t.Fatal("Agent.Run did not exit promptly during reconnect backoff")
	}
}
