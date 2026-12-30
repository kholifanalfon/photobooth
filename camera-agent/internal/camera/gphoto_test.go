package camera

import (
	"context"
	"os"
	"path/filepath"
	"runtime"
	"sync"
	"testing"
	"time"

	"photobooth-camera-agent/internal/events"
)

func TestParseGphotoCameraList(t *testing.T) {
	raw := "Supported cameras:\n\"Canon EOS 70D\"\n\n  \"Sony Alpha-A7 III\"  \n"
	got := ParseGphotoCameraList(raw)
	if len(got) != 2 || got[0] != "Canon EOS 70D" || got[1] != "Sony Alpha-A7 III" {
		t.Fatalf("unexpected cameras: %#v", got)
	}
}

func TestFilterCameras(t *testing.T) {
	cams := []string{"Canon EOS 70D", "Sony Alpha-A7 III", "Nikon Z 6"}
	if got := FilterCameras(cams, ""); len(got) != 3 {
		t.Fatalf("empty query should return all 3, got %#v", got)
	}
	if got := FilterCameras(cams, "eos 70d"); len(got) != 1 || got[0] != "Canon EOS 70D" {
		t.Fatalf("unexpected filtered result: %#v", got)
	}
	if got := FilterCameras(cams, "canon nikon"); len(got) != 0 {
		t.Fatalf("expected 0 matches, got %#v", got)
	}
}

func TestModeStateConcurrent(t *testing.T) {
	ms := NewModeState("")
	if got := ms.Get("ftp"); got != "ftp" {
		t.Fatalf("empty ModeState should fall back to ftp, got %q", got)
	}

	var wg sync.WaitGroup
	for i := 0; i < 20; i++ {
		wg.Add(2)
		go func() {
			defer wg.Done()
			ms.Set("HYBRID")
		}()
		go func() {
			defer wg.Done()
			_ = ms.Get("ftp")
		}()
	}
	wg.Wait()
	if got := ms.Get("ftp"); got != "hybrid" {
		t.Fatalf("expected hybrid, got %q", got)
	}
}

func TestBackendStrategies(t *testing.T) {
	origURL := daemonCaptureURL
	daemonCaptureURL = "http://127.0.0.1:1/capture"
	t.Cleanup(func() { daemonCaptureURL = origURL })

	bus := events.NewBus()
	ctx := context.Background()
	dir := t.TempDir()

	// FTP backend does not dispatch external trigger.
	ftpB := NewBackend("ftp", "", bus)
	if ftpB.Name() != "ftp" {
		t.Fatalf("expected name ftp, got %q", ftpB.Name())
	}
	dispatched, err := ftpB.Trigger(ctx, TriggerRequest{ShotID: "s0", CameraIP: "192.168.1.10", WatchDir: dir})
	if err != nil || dispatched {
		t.Fatalf("ftp Trigger = (%v, %v), want (false, nil)", dispatched, err)
	}

	// ptpip with empty CameraIP returns (false, nil).
	ptpB := NewBackend("ptpip", "", bus)
	dispatched, err = ptpB.Trigger(ctx, TriggerRequest{ShotID: "s1", CameraIP: "", WatchDir: dir})
	if err != nil || dispatched {
		t.Fatalf("ptpip empty IP Trigger = (%v, %v), want (false, nil)", dispatched, err)
	}

	// ptpip with non-empty CameraIP and no gphoto2 in PATH calls OnError.
	t.Setenv("PATH", t.TempDir())
	var gotShot, gotMsg string
	dispatched, err = ptpB.Trigger(ctx, TriggerRequest{
		ShotID:   "s2",
		CameraIP: "192.168.1.10",
		WatchDir: dir,
		OnError: func(shotID, message string) {
			gotShot = shotID
			gotMsg = message
		},
	})
	if err != nil || dispatched {
		t.Fatalf("ptpip missing gphoto2 Trigger = (%v, %v), want (false, nil)", dispatched, err)
	}
	if gotShot != "s2" || gotMsg != "gphoto2 not found in agent bin/ or PATH" {
		t.Fatalf("unexpected OnError(%q, %q)", gotShot, gotMsg)
	}

	// hybrid with failing fake script dispatches asynchronously and reports OnError.
	if runtime.GOOS == "windows" {
		return
	}
	fakeScript := filepath.Join(t.TempDir(), "fake-gphoto2")
	if err := os.WriteFile(fakeScript, []byte("#!/bin/sh\nexit 1\n"), 0o755); err != nil {
		t.Fatalf("write fake script: %v", err)
	}
	errCh := make(chan string, 1)
	hybridB := NewBackend("hybrid", fakeScript, bus)
	dispatched, err = hybridB.Trigger(ctx, TriggerRequest{
		ShotID:   "s3",
		CameraIP: "192.168.1.10",
		WatchDir: dir,
		OnError: func(shotID, message string) {
			errCh <- shotID + ":" + message
		},
	})
	if err != nil || !dispatched {
		t.Fatalf("hybrid Trigger = (%v, %v), want (true, nil)", dispatched, err)
	}
	select {
	case msg := <-errCh:
		if msg == "" {
			t.Fatal("expected non-empty error message")
		}
	case <-time.After(3 * time.Second):
		t.Fatal("timed out waiting for async hybrid OnError")
	}
}
