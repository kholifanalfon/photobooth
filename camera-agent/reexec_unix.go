//go:build !windows

package main

import (
	"os"
	"syscall"
)

func reexecSelf() error {
	exePath, err := os.Executable()
	if err != nil {
		return err
	}
	args := append([]string{exePath}, os.Args[1:]...)
	return syscall.Exec(exePath, args, os.Environ())
}
