package main

import (
	"encoding/json"
	"os"
	"path/filepath"
)

type persistedConfig struct {
	HomeDir     string `json:"homeDir,omitempty"`
	Gphoto2Path string `json:"gphoto2Path,omitempty"`
	ServerURL   string `json:"serverUrl,omitempty"`
	EventID     string `json:"eventId,omitempty"`
	WatchDir    string `json:"watchDir,omitempty"`
	SimPort     string `json:"simPort,omitempty"`
	CameraMode  string `json:"cameraMode,omitempty"`
	CameraIP    string `json:"cameraIp,omitempty"`
	UseHTTPS    *bool  `json:"useHttps,omitempty"`
	TLSCert     string `json:"tlsCert,omitempty"`
	TLSKey      string `json:"tlsKey,omitempty"`
	EnablePrint *bool  `json:"enablePrint,omitempty"`
	PrintDryRun *bool  `json:"printDryRun,omitempty"`
	PrinterName string `json:"printerName,omitempty"`
}

func configFilePath() (string, error) {
	base, err := os.UserConfigDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(base, "photobooth-agent", "config.json"), nil
}

func loadPersistedConfig(cfg *Config) error {
	path, err := configFilePath()
	if err != nil {
		return err
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	var p persistedConfig
	if err := json.Unmarshal(data, &p); err != nil {
		return err
	}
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
		cfg.CameraMode = p.CameraMode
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
	return nil
}

func savePersistedConfig(cfg *Config) error {
	path, err := configFilePath()
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	useHTTPS := cfg.UseHTTPS
	enablePrint := cfg.EnablePrint
	printDryRun := cfg.PrintDryRun
	p := persistedConfig{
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
	}
	data, err := json.MarshalIndent(p, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(path, data, 0o600)
}
