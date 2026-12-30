//go:build windows

package camera

import (
	"os/exec"
	"syscall"
)

func configureDaemonCmd(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{
		HideWindow: true,
	}
}
