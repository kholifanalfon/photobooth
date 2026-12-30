package events

import (
	"fmt"
	"testing"
)

func TestLogWriterParsesTagsAndLevels(t *testing.T) {
	b := NewBus()
	w := LogWriter{Bus: b}

	input := "" +
		"[ftp] received file.jpg\n" +
		"[camera] error timeout\n" +
		"[gphoto] retry 1\n" +
		"[print-agent] warning dry-run\n" +
		"detected shot.jpg -> local instant trigger\n" +
		"HD photo uploaded to cloud\n" +
		"removed from work dir\n" +
		"[somethinglong] hi\n"

	n, err := w.Write([]byte(input))
	if err != nil {
		t.Fatalf("Write returned error: %v", err)
	}
	if n != len(input) {
		t.Fatalf("Write returned %d, want %d", n, len(input))
	}

	// Blank/whitespace writes append nothing.
	if n, err := w.Write([]byte("   \n\t\n")); err != nil || n != 6 {
		t.Fatalf("blank Write returned (%d, %v), want (6, nil)", n, err)
	}

	logs, _ := b.Snapshot()
	want := []struct {
		tag string
		lvl Level
	}{
		{"ftp", LevelInfo},
		{"cam", LevelError},
		{"gphoto", LevelWarn},
		{"print", LevelWarn},
		{"shot", LevelInfo},
		{"cloud", LevelInfo},
		{"clean", LevelInfo},
		{"somethin", LevelInfo},
	}
	if len(logs) != len(want) {
		t.Fatalf("got %d logs, want %d: %+v", len(logs), len(want), logs)
	}
	for i, exp := range want {
		if logs[i].Tag != exp.tag || logs[i].Level != exp.lvl {
			t.Errorf("log[%d] = (%q, %q), want (%q, %q)", i, logs[i].Tag, logs[i].Level, exp.tag, exp.lvl)
		}
	}
}

func TestLogWriterRespectsMaxLogEntries(t *testing.T) {
	b := NewBus()
	w := LogWriter{Bus: b}

	for i := 1; i <= MaxLogEntries+25; i++ {
		if _, err := fmt.Fprintf(w, "line %d\n", i); err != nil {
			t.Fatalf("Write %d failed: %v", i, err)
		}
	}
	logs, _ := b.Snapshot()
	if len(logs) != MaxLogEntries {
		t.Fatalf("got %d logs, want %d", len(logs), MaxLogEntries)
	}
	if logs[0].Message != "line 26" {
		t.Fatalf("oldest kept log = %q, want %q", logs[0].Message, "line 26")
	}
}
