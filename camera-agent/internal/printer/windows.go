package printer

import (
	"bytes"
	"context"
	_ "embed"
	"fmt"
	"os"
	"os/exec"
	"strconv"
	"strings"
)

//go:embed print-windows.ps1
var embeddedPrintPS1 []byte

type windowsPrinter struct {
	defaultPrinter string
}

func (w *windowsPrinter) List(ctx context.Context) ([]string, error) {
	cmd := exec.CommandContext(ctx, "powershell.exe", "-NoProfile", "-Command", "Get-Printer | Select-Object -ExpandProperty Name")
	out, err := cmd.Output()
	if err != nil {
		return nil, fmt.Errorf("Get-Printer: %w", err)
	}
	var names []string
	for _, line := range strings.Split(string(out), "\n") {
		name := strings.TrimSpace(line)
		if name != "" {
			names = append(names, name)
		}
	}
	return names, nil
}

func (w *windowsPrinter) Print(ctx context.Context, job Job) error {
	job = normalizeJob(job)
	psFile, err := os.CreateTemp("", "photobooth-print-*.ps1")
	if err != nil {
		return fmt.Errorf("create temp ps1: %w", err)
	}
	psPath := psFile.Name()
	defer os.Remove(psPath)
	if _, err := psFile.Write(embeddedPrintPS1); err != nil {
		_ = psFile.Close()
		return fmt.Errorf("write temp ps1: %w", err)
	}
	_ = psFile.Close()

	args := []string{
		"-NoProfile",
		"-ExecutionPolicy", "Bypass",
		"-File", psPath,
		"-ImagePath", job.FilePath,
		"-PrinterName", job.PrinterName,
		"-PaperSize", job.PaperSize,
		"-Copies", strconv.Itoa(job.Copies),
		"-Orientation", job.Orientation,
	}
	cmd := exec.CommandContext(ctx, "powershell.exe", args...)
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		msg := strings.TrimSpace(stderr.String())
		if msg == "" {
			msg = err.Error()
		}
		return fmt.Errorf("windows print error: %s", msg)
	}
	return nil
}
