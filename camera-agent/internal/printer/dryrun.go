package printer

import (
	"context"
	"fmt"

	"photobooth-camera-agent/internal/events"
)

type dryRunPrinter struct {
	defaultPrinter string
	bus            *events.Bus
}

func (d *dryRunPrinter) List(context.Context) ([]string, error) {
	if d.defaultPrinter == "" {
		return []string{"EPSON L3250 Series"}, nil
	}
	return []string{d.defaultPrinter}, nil
}

func (d *dryRunPrinter) Print(_ context.Context, job Job) error {
	job = normalizeJob(job)
	if d.bus != nil {
		d.bus.Log("print", events.LevelInfo, fmt.Sprintf("[DRY-RUN] Simulated silent print: file=%s printer=%q paper=%s copies=%d orientation=%s",
			job.FilePath, job.PrinterName, job.PaperSize, job.Copies, job.Orientation))
	}
	return nil
}
