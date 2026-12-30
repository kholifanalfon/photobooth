package config

import (
	"path/filepath"
	"testing"
)

func TestFileStoreRoundTrip(t *testing.T) {
	dir := t.TempDir()
	store := NewFileStore(filepath.Join(dir, "photobooth-agent", "config.json"))

	useHTTPS := true
	enablePrint := false
	in := Persisted{
		HomeDir:     "/tmp/photobooth",
		Gphoto2Path: "/usr/bin/gphoto2",
		WatchDir:    "/tmp/photobooth/tether-inbox",
		SimPort:     "8088",
		CameraMode:  "hybrid",
		CameraIP:    "127.0.0.1",
		UseHTTPS:    &useHTTPS,
		EnablePrint: &enablePrint,
		PrinterName: "EPSON L3250 Series",
	}

	if err := store.Save(in); err != nil {
		t.Fatalf("Save failed: %v", err)
	}

	out, err := store.Load()
	if err != nil {
		t.Fatalf("Load failed: %v", err)
	}

	if out.HomeDir != in.HomeDir || out.CameraMode != in.CameraMode || out.Gphoto2Path != in.Gphoto2Path {
		t.Fatalf("round-trip mismatch: got %+v want %+v", out, in)
	}
	if out.UseHTTPS == nil || !*out.UseHTTPS {
		t.Fatalf("expected UseHTTPS=true, got %v", out.UseHTTPS)
	}
	if out.EnablePrint == nil || *out.EnablePrint {
		t.Fatalf("expected EnablePrint=false, got %v", out.EnablePrint)
	}
}
