//go:build !windows

package camera

import "os/exec"

func configureDaemonCmd(cmd *exec.Cmd) {}
