package camera

import (
	"context"
	"fmt"
	"os/exec"
	"path/filepath"
	"strings"
	"time"

	"photobooth-camera-agent/internal/events"
)

// TriggerRequest describes an incoming remote shutter trigger.
type TriggerRequest struct {
	ShotID   string
	CameraIP string
	WatchDir string
	OnError  func(shotID, message string)
}

// Backend abstracts camera shutter triggering strategies (ftp, ptpip, hybrid).
type Backend interface {
	Name() string
	Trigger(ctx context.Context, req TriggerRequest) (dispatched bool, err error)
}

// NewBackend returns the Backend strategy matching mode ("ftp", "ptpip", or "hybrid").
func NewBackend(mode, gphotoPath string, bus *events.Bus) Backend {
	switch strings.ToLower(strings.TrimSpace(mode)) {
	case "ptpip":
		return &gphotoBackend{mode: "ptpip", gphotoPath: gphotoPath, bus: bus}
	case "hybrid":
		return &gphotoBackend{mode: "hybrid", gphotoPath: gphotoPath, bus: bus}
	default:
		return &ftpBackend{}
	}
}

type ftpBackend struct{}

func (f *ftpBackend) Name() string { return "ftp" }

func (f *ftpBackend) Trigger(context.Context, TriggerRequest) (bool, error) {
	return false, nil
}

type gphotoBackend struct {
	mode       string
	gphotoPath string
	bus        *events.Bus
}

func (g *gphotoBackend) Name() string { return g.mode }

func (g *gphotoBackend) Trigger(ctx context.Context, req TriggerRequest) (bool, error) {
	if strings.TrimSpace(req.CameraIP) == "" {
		return false, nil
	}
	bin := strings.TrimSpace(g.gphotoPath)
	if bin == "" {
		bin, _ = ResolveGphoto2Path()
	}
	if bin == "" {
		if g.bus != nil {
			g.bus.Log("cam", events.LevelError, "gphoto2 not found in agent bin/ or PATH")
		}
		if req.OnError != nil {
			req.OnError(req.ShotID, "gphoto2 not found in agent bin/ or PATH")
		}
		return false, nil
	}

	outFile := filepath.Join(req.WatchDir, fmt.Sprintf("ptp_%d.jpg", time.Now().UnixMilli()))
	mode := g.mode
	cameraIP := req.CameraIP
	shotID := req.ShotID
	onError := req.OnError
	bus := g.bus

	go func() {
		if bus != nil {
			bus.Log("gphoto", events.LevelInfo, fmt.Sprintf("dispatching %s trigger (shot=%s ip=%s)", mode, shotID, cameraIP))
		}
		if TryGphotoDaemonCapture(mode, outFile) {
			if bus != nil {
				bus.Log("gphoto", events.LevelInfo, fmt.Sprintf("capture dispatched via gphoto-daemon (%s -> %s)", mode, filepath.Base(outFile)))
			}
			return
		}
		args := []string{"--port=ptpip:" + cameraIP}
		if mode == "hybrid" {
			args = append(args, "--trigger-capture")
		} else {
			args = append(args, "--capture-image-and-download", "--force-overwrite", "--filename="+outFile)
		}
		cmd := exec.CommandContext(ctx, bin, args...)
		cmd.Env = GphotoEnv(bin)
		out, err := cmd.CombinedOutput()
		if err != nil {
			if ctx.Err() != nil {
				return
			}
			msg := strings.TrimSpace(string(out))
			if msg == "" {
				msg = err.Error()
			}
			if bus != nil {
				bus.Log("gphoto", events.LevelError, fmt.Sprintf("trigger failed (%s): %s", mode, msg))
			}
			if onError != nil {
				onError(shotID, msg)
			}
			return
		}
		if bus != nil {
			bus.Log("gphoto", events.LevelInfo, fmt.Sprintf("capture complete (%s -> %s)", mode, filepath.Base(outFile)))
		}
	}()

	return true, nil
}
