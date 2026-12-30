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

func TestApplyAndToPersistedRoundTrip(t *testing.T) {
	useHTTPS := false
	enablePrint := true
	printDryRun := true

	cfg := Config{
		UseHTTPS:    true,
		EnablePrint: false,
		PrintDryRun: false,
		CameraMode:  "ftp",
		ServerURL:   "https://default.example",
	}

	p := Persisted{
		HomeDir:     "/tmp/home",
		Gphoto2Path: "/usr/bin/gphoto2",
		ServerURL:   "https://saved.example/",
		EventID:     "evt-1",
		WatchDir:    "/tmp/home/tether-inbox",
		SimPort:     "9099",
		CameraMode:  "  HYBRID  ",
		CameraIP:    "192.168.1.50",
		UseHTTPS:    &useHTTPS,
		TLSCert:     "/tmp/cert.pem",
		TLSKey:      "/tmp/key.pem",
		EnablePrint: &enablePrint,
		PrintDryRun: &printDryRun,
		PrinterName: "EPSON L3250",
	}

	Apply(&cfg, p)
	if cfg.UseHTTPS != false || cfg.EnablePrint != true || cfg.PrintDryRun != true {
		t.Fatalf("bool pointer fields not applied: %+v", cfg)
	}
	if cfg.CameraMode != "hybrid" {
		t.Fatalf("expected normalized CameraMode=hybrid, got %q", cfg.CameraMode)
	}
	if cfg.ServerURL != "https://saved.example/" {
		t.Fatalf("unexpected ServerURL: %q", cfg.ServerURL)
	}

	// Nil bool pointers should leave existing booleans untouched.
	Apply(&cfg, Persisted{PrinterName: "Canon"})
	if cfg.UseHTTPS != false || cfg.EnablePrint != true || cfg.PrintDryRun != true {
		t.Fatalf("nil bool pointers mutated config: %+v", cfg)
	}
	if cfg.PrinterName != "Canon" {
		t.Fatalf("expected PrinterName=Canon, got %q", cfg.PrinterName)
	}

	back := ToPersisted(cfg)
	if back.HomeDir != p.HomeDir || back.EventID != p.EventID || back.SimPort != p.SimPort {
		t.Fatalf("ToPersisted mismatch: got %+v", back)
	}
	if back.UseHTTPS == nil || *back.UseHTTPS != false {
		t.Fatalf("expected UseHTTPS=false, got %v", back.UseHTTPS)
	}
	if back.EnablePrint == nil || *back.EnablePrint != true {
		t.Fatalf("expected EnablePrint=true, got %v", back.EnablePrint)
	}
	if back.PrintDryRun == nil || *back.PrintDryRun != true {
		t.Fatalf("expected PrintDryRun=true, got %v", back.PrintDryRun)
	}
}

func TestMergePrecedence(t *testing.T) {
	defaults := Config{
		UseHTTPS:   true,
		SimPort:    "8088",
		CameraMode: "ftp",
		WatchDir:   "./tether-inbox",
	}
	enablePrint := true
	persisted := Persisted{
		UseHTTPS:    boolPtr(false),
		SimPort:     "9099",
		CameraMode:  "hybrid",
		EnablePrint: &enablePrint,
	}
	flagValues := Config{
		SimPort:    "7777",
		UseHTTPS:   true,
		CameraMode: "ptpip",
	}
	setFlags := map[string]bool{
		"sim-port": true,
		"https":    true,
	}

	got := Merge(defaults, persisted, flagValues, setFlags)
	if got.SimPort != "7777" {
		t.Fatalf("expected SimPort=7777, got %q", got.SimPort)
	}
	if !got.UseHTTPS {
		t.Fatalf("expected UseHTTPS=true from explicit flag, got false")
	}
	if got.CameraMode != "hybrid" {
		t.Fatalf("expected CameraMode=hybrid from persisted, got %q", got.CameraMode)
	}
	if !got.EnablePrint {
		t.Fatalf("expected EnablePrint=true from persisted, got false")
	}
}

func TestResolvePathsDerivesCertAndKey(t *testing.T) {
	base := t.TempDir()
	watchDir := filepath.Join(base, "tether-inbox")
	cfg := Config{
		WatchDir: watchDir,
		TLSCert:  "./cert.pem",
		TLSKey:   "./key.pem",
	}
	if err := ResolvePaths(&cfg); err != nil {
		t.Fatalf("ResolvePaths failed: %v", err)
	}
	wantCert := filepath.Join(base, "cert.pem")
	wantKey := filepath.Join(base, "key.pem")
	if cfg.TLSCert != wantCert || cfg.TLSKey != wantKey {
		t.Fatalf("got cert=%q key=%q, want cert=%q key=%q", cfg.TLSCert, cfg.TLSKey, wantCert, wantKey)
	}

	custom := Config{
		WatchDir: watchDir,
		TLSCert:  "/custom/cert.pem",
		TLSKey:   "/custom/key.pem",
	}
	if err := ResolvePaths(&custom); err != nil {
		t.Fatalf("ResolvePaths custom failed: %v", err)
	}
	if custom.TLSCert != "/custom/cert.pem" || custom.TLSKey != "/custom/key.pem" {
		t.Fatalf("custom cert/key paths should be preserved: got %q %q", custom.TLSCert, custom.TLSKey)
	}
}

func boolPtr(v bool) *bool { return &v }
