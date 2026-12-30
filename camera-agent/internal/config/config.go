package config

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// Config holds the runtime configuration for a photobooth-agent run.
type Config struct {
	ServerURL        string
	HomeDir          string
	Gphoto2Path      string
	AgentKey         string
	EventID          string
	WatchDir         string
	SimPort          string
	CameraMode       string
	CameraIP         string
	UseHTTPS         bool
	TLSCert          string
	TLSKey           string
	PollInterval     time.Duration
	EnablePrint      bool
	PrintWSURL       string
	PrintToken       string
	PrinterName      string
	PrintAgentName   string
	PrintCA          string
	PrintTLSInsecure bool
	PrintDryRun      bool
	Theme            string
	CameraHistory    []string
}

// EnvOrDefault returns the trimmed value of the environment variable key, or fallback if empty.
func EnvOrDefault(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}

// Apply overlays non-empty fields from Persisted onto cfg.
func Apply(cfg *Config, p Persisted) {
	if p.HomeDir != "" {
		cfg.HomeDir = p.HomeDir
	}
	if p.Gphoto2Path != "" {
		cfg.Gphoto2Path = p.Gphoto2Path
	}
	if p.ServerURL != "" {
		cfg.ServerURL = p.ServerURL
	}
	if p.EventID != "" {
		cfg.EventID = p.EventID
	}
	if p.WatchDir != "" {
		cfg.WatchDir = p.WatchDir
	}
	if p.SimPort != "" {
		cfg.SimPort = p.SimPort
	}
	if p.CameraMode != "" {
		cfg.CameraMode = strings.ToLower(strings.TrimSpace(p.CameraMode))
	}
	if p.CameraIP != "" {
		cfg.CameraIP = p.CameraIP
	}
	if p.UseHTTPS != nil {
		cfg.UseHTTPS = *p.UseHTTPS
	}
	if p.TLSCert != "" {
		cfg.TLSCert = p.TLSCert
	}
	if p.TLSKey != "" {
		cfg.TLSKey = p.TLSKey
	}
	if p.EnablePrint != nil {
		cfg.EnablePrint = *p.EnablePrint
	}
	if p.PrintDryRun != nil {
		cfg.PrintDryRun = *p.PrintDryRun
	}
	if p.PrinterName != "" {
		cfg.PrinterName = p.PrinterName
	}
	if p.Theme != "" {
		cfg.Theme = strings.ToLower(strings.TrimSpace(p.Theme))
	}
	if len(p.CameraHistory) > 0 {
		cfg.CameraHistory = append([]string(nil), p.CameraHistory...)
	}
}

// ToPersisted converts runtime Config fields into the Persisted JSON representation.
func ToPersisted(cfg Config) Persisted {
	useHTTPS := cfg.UseHTTPS
	enablePrint := cfg.EnablePrint
	printDryRun := cfg.PrintDryRun
	return Persisted{
		HomeDir:     cfg.HomeDir,
		Gphoto2Path: cfg.Gphoto2Path,
		ServerURL:   cfg.ServerURL,
		EventID:     cfg.EventID,
		WatchDir:    cfg.WatchDir,
		SimPort:     cfg.SimPort,
		CameraMode:  cfg.CameraMode,
		CameraIP:    cfg.CameraIP,
		UseHTTPS:    &useHTTPS,
		TLSCert:     cfg.TLSCert,
		TLSKey:      cfg.TLSKey,
		EnablePrint: &enablePrint,
		PrintDryRun: &printDryRun,
		PrinterName: cfg.PrinterName,
		Theme:         cfg.Theme,
		CameraHistory: cfg.CameraHistory,
	}
}

// Merge resolves configuration precedence: defaults/env -> persisted config.json -> explicit CLI flags.
func Merge(defaults Config, persisted Persisted, flagValues Config, setFlags map[string]bool) Config {
	out := defaults
	Apply(&out, persisted)

	if setFlags["server"] {
		out.ServerURL = flagValues.ServerURL
	}
	if setFlags["key"] {
		out.AgentKey = flagValues.AgentKey
	}
	if setFlags["event"] {
		out.EventID = flagValues.EventID
	}
	if setFlags["watch"] {
		out.WatchDir = flagValues.WatchDir
	}
	if setFlags["sim-port"] {
		out.SimPort = flagValues.SimPort
	}
	if setFlags["camera-mode"] {
		out.CameraMode = flagValues.CameraMode
	}
	if setFlags["camera-ip"] {
		out.CameraIP = flagValues.CameraIP
	}
	if setFlags["https"] {
		out.UseHTTPS = flagValues.UseHTTPS
	}
	if setFlags["cert"] {
		out.TLSCert = flagValues.TLSCert
	}
	if setFlags["key-file"] {
		out.TLSKey = flagValues.TLSKey
	}
	if setFlags["print"] {
		out.EnablePrint = flagValues.EnablePrint
	}
	if setFlags["print-dry-run"] {
		out.PrintDryRun = flagValues.PrintDryRun
	}
	if setFlags["printer"] {
		out.PrinterName = flagValues.PrinterName
	}

	out.ServerURL = strings.TrimRight(strings.TrimSpace(out.ServerURL), "/")
	out.AgentKey = strings.TrimSpace(out.AgentKey)
	out.EventID = strings.TrimSpace(out.EventID)
	out.WatchDir = strings.TrimSpace(out.WatchDir)
	out.SimPort = strings.TrimSpace(out.SimPort)
	out.CameraMode = strings.ToLower(strings.TrimSpace(out.CameraMode))
	out.CameraIP = strings.TrimSpace(out.CameraIP)
	out.TLSCert = strings.TrimSpace(out.TLSCert)
	out.TLSKey = strings.TrimSpace(out.TLSKey)
	out.PrinterName = strings.TrimSpace(out.PrinterName)
	return out
}

// ResolvePaths ensures WatchDir exists (deriving default relative paths from HomeDir when set,
// or falling back to ~/Pictures/Photobooth-Inbox if needed) and resolves default cert/key paths.
func ResolvePaths(cfg *Config) error {
	if cfg.HomeDir != "" {
		if cfg.WatchDir == "" || cfg.WatchDir == "./tether-inbox" || cfg.WatchDir == "tether-inbox" {
			cfg.WatchDir = filepath.Join(cfg.HomeDir, "tether-inbox")
		}
		if cfg.TLSCert == "" || cfg.TLSCert == "./cert.pem" || cfg.TLSCert == "cert.pem" {
			cfg.TLSCert = filepath.Join(cfg.HomeDir, "cert.pem")
		}
		if cfg.TLSKey == "" || cfg.TLSKey == "./key.pem" || cfg.TLSKey == "key.pem" {
			cfg.TLSKey = filepath.Join(cfg.HomeDir, "key.pem")
		}
	}
	if cfg.WatchDir == "" {
		cfg.WatchDir = "./tether-inbox"
	}
	if err := os.MkdirAll(cfg.WatchDir, 0o755); err != nil {
		home, homeErr := os.UserHomeDir()
		if homeErr != nil {
			return fmt.Errorf("create watch dir %q: %w", cfg.WatchDir, err)
		}
		fallback := filepath.Join(home, "Pictures", "Photobooth-Inbox")
		if mkErr := os.MkdirAll(fallback, 0o755); mkErr != nil {
			return fmt.Errorf("create watch dir %q (%v) and fallback %q: %w", cfg.WatchDir, err, fallback, mkErr)
		}
		cfg.WatchDir = fallback
	}
	if cfg.TLSCert == "./cert.pem" || cfg.TLSCert == "cert.pem" {
		cfg.TLSCert = filepath.Join(filepath.Dir(cfg.WatchDir), "cert.pem")
	}
	if cfg.TLSKey == "./key.pem" || cfg.TLSKey == "key.pem" {
		cfg.TLSKey = filepath.Join(filepath.Dir(cfg.WatchDir), "key.pem")
	}
	return nil
}
