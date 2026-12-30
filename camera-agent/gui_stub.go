//go:build !gui

package main

import "errors"

const guiDefaultEnabled = false

type guiPage int

const (
	pageDashboard guiPage = iota
	pageCamera
	pagePrinter
	pageLogs
	pageSettings
)

func runGUI(_ *Config, _ string, _ *EventBus, _ func(*Config), _ func()) error {
	return errors.New("GUI support not compiled in; rebuild with: go build -tags gui .")
}

func runGUIAtPage(_ *Config, _ string, _ *EventBus, _ func(*Config), _ func(), _ guiPage) error {
	return errors.New("GUI support not compiled in; rebuild with: go build -tags gui .")
}
