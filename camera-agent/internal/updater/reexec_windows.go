//go:build windows

package updater

import (
	"os"
	"os/exec"
)

// ReexecSelf starts a new instance of the executable on Windows.
func ReexecSelf() error {
	exePath, err := os.Executable()
	if err != nil {
		return err
	}
	cmd := exec.Command(exePath, os.Args[1:]...)
	cmd.Stdin = os.Stdin
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr
	return cmd.Start()
}
