package printer

import (
	"bytes"
	"context"
	"fmt"
	"os/exec"
	"runtime"
	"strconv"
	"strings"

	"photobooth-camera-agent/internal/events"
)

type cupsPrinter struct {
	defaultPrinter string
	bus            *events.Bus
}

func (c *cupsPrinter) List(ctx context.Context) ([]string, error) {
	cmd := exec.CommandContext(ctx, "lpstat", "-a")
	out, err := cmd.Output()
	if err != nil {
		return nil, fmt.Errorf("lpstat -a: %w", err)
	}
	var names []string
	for _, line := range strings.Split(string(out), "\n") {
		fields := strings.Fields(line)
		if len(fields) > 0 && fields[0] != "" {
			names = append(names, fields[0])
		}
	}
	return names, nil
}

func (c *cupsPrinter) Print(ctx context.Context, job Job) error {
	job = normalizeJob(job)
	var args []string
	if strings.TrimSpace(job.PrinterName) != "" {
		args = append(args, "-d", strings.TrimSpace(job.PrinterName))
	}
	args = append(args, "-n", strconv.Itoa(job.Copies), job.FilePath)

	cmd := exec.CommandContext(ctx, "lp", args...)
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		msg := strings.TrimSpace(stderr.String())
		if msg == "" {
			msg = err.Error()
		}
		return fmt.Errorf("cups print error (lp): %s", msg)
	}
	if c.bus != nil {
		c.bus.Log("print", events.LevelInfo, fmt.Sprintf("[%s] Sent to CUPS (lp): printer=%q copies=%d", runtime.GOOS, job.PrinterName, job.Copies))
	}
	return nil
}
