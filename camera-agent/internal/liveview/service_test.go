package liveview

import (
	"bytes"
	"context"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"

	"photobooth-camera-agent/internal/events"
)

func TestServicePushAndLatestFrameConcurrent(t *testing.T) {
	svc := NewService(events.NewBus())
	var wg sync.WaitGroup
	for i := 0; i < 20; i++ {
		wg.Add(2)
		go func() {
			defer wg.Done()
			svc.PushFrame([]byte{0xFF, 0xD8, 0x01, 0xFF, 0xD9})
		}()
		go func() {
			defer wg.Done()
			_, _, _ = svc.LatestFrame(5 * time.Second)
		}()
	}
	wg.Wait()

	frame, seq, fresh := svc.LatestFrame(5 * time.Second)
	if !fresh || len(frame) == 0 || seq != 20 {
		t.Fatalf("got len=%d seq=%d fresh=%v, want len>0 seq=20 fresh=true", len(frame), seq, fresh)
	}
}

func TestServiceHandlePushValidation(t *testing.T) {
	svc := NewService(events.NewBus())

	// OPTIONS -> 204
	rec := httptest.NewRecorder()
	svc.HandlePush(rec, httptest.NewRequest(http.MethodOptions, "/sim/liveview", nil))
	if rec.Code != http.StatusNoContent {
		t.Fatalf("OPTIONS code = %d, want 204", rec.Code)
	}

	// GET -> 405
	rec = httptest.NewRecorder()
	svc.HandlePush(rec, httptest.NewRequest(http.MethodGet, "/sim/liveview", nil))
	if rec.Code != http.StatusMethodNotAllowed {
		t.Fatalf("GET code = %d, want 405", rec.Code)
	}

	// Empty POST -> 400
	rec = httptest.NewRecorder()
	svc.HandlePush(rec, httptest.NewRequest(http.MethodPost, "/sim/liveview", bytes.NewReader(nil)))
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("empty POST code = %d, want 400", rec.Code)
	}

	// Valid POST -> 204
	payload := []byte{0xFF, 0xD8, 0xAA, 0xFF, 0xD9}
	rec = httptest.NewRecorder()
	svc.HandlePush(rec, httptest.NewRequest(http.MethodPost, "/sim/liveview", bytes.NewReader(payload)))
	if rec.Code != http.StatusNoContent {
		t.Fatalf("valid POST code = %d, want 204", rec.Code)
	}
	frame, _, fresh := svc.LatestFrame(5 * time.Second)
	if !fresh || !bytes.Equal(frame, payload) {
		t.Fatalf("LatestFrame mismatch: fresh=%v len=%d", fresh, len(frame))
	}

	// Oversized POST (> 5 MiB) -> 400
	oversized := make([]byte, (5<<20)+1)
	rec = httptest.NewRecorder()
	svc.HandlePush(rec, httptest.NewRequest(http.MethodPost, "/sim/liveview", bytes.NewReader(oversized)))
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("oversized POST code = %d, want 400", rec.Code)
	}
}

func TestLiveViewStaleFrameAndCancel(t *testing.T) {
	svc := NewService(events.NewBus(), WithSourceProvider(func() SourceInfo {
		return SourceInfo{Mode: "ftp", ProfileModel: "SimCam", PreviewFPS: 30}
	}))
	want := []byte{0xFF, 0xD8, 0x11, 0x22, 0xFF, 0xD9}
	svc.PushFrame(want)

	// Stale cutoff (>5s).
	svc.mu.Lock()
	svc.frameAt = time.Now().Add(-6 * time.Second)
	svc.mu.Unlock()
	if _, _, fresh := svc.LatestFrame(5 * time.Second); fresh {
		t.Fatal("expected stale frame to have fresh=false")
	}

	// Fresh frame over MJPEG stream with ctx cancel.
	svc.PushFrame(want)
	ts := httptest.NewServer(http.HandlerFunc(svc.HandleLiveView))
	defer ts.Close()

	ctx, cancel := context.WithCancel(context.Background())
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, ts.URL+"/liveview?source=sim", nil)
	resp, err := ts.Client().Do(req)
	if err != nil {
		t.Fatalf("GET /liveview: %v", err)
	}
	defer resp.Body.Close()

	mr := multipart.NewReader(resp.Body, "frame")
	part, err := mr.NextPart()
	if err != nil {
		t.Fatalf("NextPart: %v", err)
	}
	got := make([]byte, len(want))
	if _, err := io.ReadFull(part, got); err != nil {
		t.Fatalf("read part: %v", err)
	}
	if !bytes.Equal(got, want) {
		t.Fatalf("frame bytes mismatch: got %x want %x", got, want)
	}
	cancel()
}
