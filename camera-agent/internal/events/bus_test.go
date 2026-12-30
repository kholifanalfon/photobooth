package events

import "testing"

func TestBusEmitAndSnapshot(t *testing.T) {
	b := NewBus()
	received := 0
	b.SetSender(func(_ Event) { received++ })

	b.Log("camera", LevelInfo, "ready")
	b.Emit(Event{Kind: KindShot})
	b.Emit(Event{Kind: KindUploadOK})
	b.Emit(Event{Kind: KindPrintOK})

	logs, stats := b.Snapshot()
	if len(logs) != 1 || logs[0].Tag != "camera" || logs[0].Message != "ready" {
		t.Fatalf("unexpected logs: %+v", logs)
	}
	if stats.Shots != 1 || stats.Uploaded != 1 || stats.Printed != 1 {
		t.Fatalf("unexpected stats: %+v", stats)
	}
	if received != 4 {
		t.Fatalf("expected 4 callbacks, got %d", received)
	}

	b.ClearLogs()
	logs, _ = b.Snapshot()
	if len(logs) != 0 {
		t.Fatalf("expected empty logs after clear, got %d", len(logs))
	}
}
