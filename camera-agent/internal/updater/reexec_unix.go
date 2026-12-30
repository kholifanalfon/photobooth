//go:build !windows

package updater

import (
	"os"
	"syscall"
)

// ReexecSelf replaces the current process with the executable on disk.
func ReexecSelf() error {
	exePath, err := os.Executable()
	if err != nil {
		return err
	}
	args := append([]string{exePath}, os.Args[1:]...)
	return syscall.Exec(exePath, args, os.Environ())
}
