package config

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
)

// Persisted holds user-editable Photobooth Agent settings saved to disk.
type Persisted struct {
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
	PrinterName   string   `json:"printerName,omitempty"`
	Theme         string   `json:"theme,omitempty"`
	CameraHistory []string `json:"cameraHistory,omitempty"`
}

// Store defines the minimal consumer-side persistence contract for agent settings.
type Store interface {
	Load() (Persisted, error)
	Save(Persisted) error
}

// FileStore persists agent configuration as JSON at an explicit file path.
type FileStore struct {
	path string
}

// NewFileStore creates a FileStore backed by the provided file path.
func NewFileStore(path string) *FileStore {
	return &FileStore{path: path}
}

// DefaultPath returns the OS-standard config.json path for photobooth-agent.
func DefaultPath() (string, error) {
	base, err := os.UserConfigDir()
	if err != nil {
		return "", fmt.Errorf("resolve user config dir: %w", err)
	}
	return filepath.Join(base, "photobooth-agent", "config.json"), nil
}

// Load reads and decodes the persisted JSON configuration.
func (s *FileStore) Load() (Persisted, error) {
	data, err := os.ReadFile(s.path)
	if err != nil {
		return Persisted{}, fmt.Errorf("read config %q: %w", s.path, err)
	}
	var p Persisted
	if err := json.Unmarshal(data, &p); err != nil {
		return Persisted{}, fmt.Errorf("decode config %q: %w", s.path, err)
	}
	return p, nil
}

// Save writes the persisted configuration as indented JSON with owner-only permissions.
func (s *FileStore) Save(p Persisted) error {
	if err := os.MkdirAll(filepath.Dir(s.path), 0o755); err != nil {
		return fmt.Errorf("create config dir for %q: %w", s.path, err)
	}
	data, err := json.MarshalIndent(p, "", "  ")
	if err != nil {
		return fmt.Errorf("encode config: %w", err)
	}
	if err := os.WriteFile(s.path, data, 0o600); err != nil {
		return fmt.Errorf("write config %q: %w", s.path, err)
	}
	return nil
}
