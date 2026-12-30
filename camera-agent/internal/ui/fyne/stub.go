//go:build !gui

package fyneui

import (
	"errors"

	"photobooth-camera-agent/internal/camera"
	"photobooth-camera-agent/internal/config"
	"photobooth-camera-agent/internal/events"
)

// DefaultEnabled indicates whether the Fyne GUI is compiled into this binary.
const DefaultEnabled = false

// Page identifies a top-level navigation page in the GUI.
type Page int

const (
	PageDashboard Page = iota
	PageCamera
	PagePrinter
	PageLogs
	PageSettings
)

// Callbacks wires GUI actions back into the runtime orchestrator.
type Callbacks struct {
	OnApplyRestart     func(config.Config)
	OnRelaunch         func() error
	OnSimTest          func()
	OnWatchDirChange   func(string)
	OnCameraModeChange func(string)
	GetSimProfile      func() camera.SimProfile
	OnSetSimProfile    func(id string) (camera.SimProfile, bool)
	OnHomeDirSaved     func(config.Config)
}

// Run returns an error when the binary was built without -tags gui.
func Run(_ *config.Config, _ config.Store, _ string, _ *events.Bus, _ Callbacks, _ Page) error {
	return errors.New("GUI support not compiled in; rebuild with: go build -tags gui ./cmd/photobooth-agent")
}
