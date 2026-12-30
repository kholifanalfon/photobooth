package main

import (
	"photobooth-camera-agent/internal/config"
)

func defaultConfigStore() (config.Store, error) {
	path, err := config.DefaultPath()
	if err != nil {
		return nil, err
	}
	return config.NewFileStore(path), nil
}

func loadPersistedConfig(cfg *Config) error {
	store, err := defaultConfigStore()
	if err != nil {
		return err
	}
	p, err := store.Load()
	if err != nil {
		return err
	}
	applyPersistedConfig(cfg, p)
	return nil
}

func savePersistedConfig(cfg *Config) error {
	store, err := defaultConfigStore()
	if err != nil {
		return err
	}
	return store.Save(toPersistedConfig(cfg))
}

func applyPersistedConfig(cfg *Config, p config.Persisted) {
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
}

func toPersistedConfig(cfg *Config) config.Persisted {
	useHTTPS := cfg.UseHTTPS
	enablePrint := cfg.EnablePrint
	printDryRun := cfg.PrintDryRun
	return config.Persisted{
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
}
