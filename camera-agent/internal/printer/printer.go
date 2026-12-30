package printer

import (
	"context"
	"runtime"

	"photobooth-camera-agent/internal/events"
)

// Job represents a single print request dispatched to a Printer backend.
type Job struct {
	ID          string
	FilePath    string
	PrinterName string
	PaperSize   string
	Copies      int
	Orientation string
}

// Printer abstracts OS printer discovery and job submission.
type Printer interface {
	List(ctx context.Context) ([]string, error)
	Print(ctx context.Context, job Job) error
}

// NewOSPrinter returns the platform-native Printer backend (cups, windows, or dryrun fallback).
func NewOSPrinter(defaultPrinter string, bus *events.Bus) Printer {
	switch runtime.GOOS {
	case "darwin", "linux":
		return &cupsPrinter{defaultPrinter: defaultPrinter, bus: bus}
	case "windows":
		return &windowsPrinter{defaultPrinter: defaultPrinter}
	default:
		return &dryRunPrinter{defaultPrinter: defaultPrinter, bus: bus}
	}
}

// NewPrinter returns a dry-run Printer when dryRun is true, otherwise the OS backend.
func NewPrinter(dryRun bool, defaultPrinter string, bus *events.Bus) Printer {
	if dryRun {
		return &dryRunPrinter{defaultPrinter: defaultPrinter, bus: bus}
	}
	return NewOSPrinter(defaultPrinter, bus)
}

// ListPrintersWithFallback returns discovered printer names or a sensible default fallback.
func ListPrintersWithFallback(ctx context.Context, p Printer, defaultPrinter string) []string {
	fallback := []string{defaultPrinter}
	if defaultPrinter == "" {
		fallback = []string{"EPSON L3250 Series"}
	}
	if p == nil {
		return fallback
	}
	names, err := p.List(ctx)
	if err != nil || len(names) == 0 {
		return fallback
	}
	return names
}

func normalizeJob(job Job) Job {
	if job.PaperSize == "" {
		job.PaperSize = "4R"
	}
	if job.Copies < 1 {
		job.Copies = 1
	}
	if job.Copies > 10 {
		job.Copies = 10
	}
	if job.Orientation == "" {
		job.Orientation = "portrait"
	}
	return job
}
