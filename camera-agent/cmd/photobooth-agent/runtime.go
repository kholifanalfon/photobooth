package main

import (
	"context"
	"fmt"
	"net/http"
	"sync"
	"time"

	"photobooth-camera-agent/internal/camera"
	"photobooth-camera-agent/internal/config"
	"photobooth-camera-agent/internal/events"
	"photobooth-camera-agent/internal/ftp"
	"photobooth-camera-agent/internal/liveview"
	"photobooth-camera-agent/internal/printer"
	"photobooth-camera-agent/internal/server"
)

type agentRuntime struct {
	parentCtx  context.Context
	localIP    string
	bus        *events.Bus
	httpClient *http.Client

	mu        sync.Mutex
	cancel    context.CancelFunc
	wg        sync.WaitGroup
	hub       *server.SSEHub
	modeState *camera.ModeState
	ptpipSim  *camera.PTPIPSim
	watcher   *camera.Watcher
	ftpSrv    *ftp.Server
}

func newAgentRuntime(parentCtx context.Context, localIP string, bus *events.Bus) *agentRuntime {
	return &agentRuntime{
		parentCtx:  parentCtx,
		localIP:    localIP,
		bus:        bus,
		httpClient: &http.Client{Timeout: 30 * time.Second},
	}
}

func (r *agentRuntime) Start(cfg config.Config) {
	runCtx, cancel := context.WithCancel(r.parentCtx)
	hub := server.NewSSEHub()
	modeState := camera.NewModeState(cfg.CameraMode)
	ptpipSim := camera.NewPTPIPSim(":15740", r.bus, func() {
		hub.Broadcast("remote-shutter", map[string]any{
			"shotId": fmt.Sprintf("shot_%d", time.Now().UnixMilli()),
			"source": "ptpip-sim",
		})
	})
	watcher := camera.NewWatcher(cfg, r.localIP, r.bus, r.httpClient, hub.Broadcast)
	ftpSrv := ftp.NewServer(":2121", cfg.WatchDir, r.localIP, r.bus)
	lv := liveview.NewService(r.bus, liveview.WithSourceProvider(func() liveview.SourceInfo {
		gp := cfg.Gphoto2Path
		if gp == "" {
			gp, _ = camera.ResolveGphoto2Path()
		}
		profile := ptpipSim.ActiveProfile()
		return liveview.SourceInfo{
			Mode:         modeState.Get(cfg.CameraMode),
			CameraIP:     cfg.CameraIP,
			Gphoto2Path:  gp,
			ProfileModel: profile.Model,
			PreviewFPS:   profile.PreviewFPS,
			GphotoEnv:    camera.GphotoEnv(gp),
		}
	}))
	ptpipSim.SetFrameProvider(func() []byte {
		frame, _, fresh := lv.LatestFrame(5 * time.Second)
		if !fresh {
			return nil
		}
		return frame
	})
	simStore := printer.NewSimStore("./simulated-prints")
	apiPrinter := printer.NewPrinter(cfg.PrintDryRun, cfg.PrinterName, r.bus)
	osPrinter := printer.NewOSPrinter(cfg.PrinterName, r.bus)
	httpSrv := server.New(cfg,
		server.WithEventBus(r.bus),
		server.WithSSE(hub),
		server.WithModeState(modeState),
		server.WithPTPIPSim(ptpipSim),
		server.WithWatcher(watcher),
		server.WithLiveView(lv),
		server.WithPrinter(apiPrinter),
		server.WithOSPrinter(osPrinter),
		server.WithSimStore(simStore),
		server.WithHTTPClient(r.httpClient),
		server.WithLocalIP(r.localIP),
		server.WithServiceContext(runCtx),
	)

	r.mu.Lock()
	r.cancel = cancel
	r.hub = hub
	r.modeState = modeState
	r.ptpipSim = ptpipSim
	r.watcher = watcher
	r.ftpSrv = ftpSrv
	r.mu.Unlock()

	start := func(fn func(context.Context) error) {
		r.wg.Add(1)
		go func() {
			defer r.wg.Done()
			if err := fn(runCtx); err != nil && r.bus != nil {
				r.bus.Log("agent", events.LevelError, err.Error())
			}
		}()
	}

	start(ptpipSim.Run)
	start(ftpSrv.Run)
	start(httpSrv.Run)
	start(watcher.Run)

	if cfg.EnablePrint && cfg.PrintWSURL != "" && cfg.PrintToken != "" {
		printAgent := printer.NewAgent(cfg, apiPrinter, simStore, r.bus)
		start(printAgent.Run)
	}
}

func (r *agentRuntime) Stop() {
	r.mu.Lock()
	cancel := r.cancel
	r.cancel = nil
	r.mu.Unlock()
	if cancel != nil {
		cancel()
	}
	r.wg.Wait()
}

func (r *agentRuntime) Restart(cfg config.Config) {
	if r.bus != nil {
		r.bus.Log("agent", events.LevelInfo, "restarting services...")
	}
	r.Stop()
	r.Start(cfg)
}

func (r *agentRuntime) BroadcastSimTest() {
	r.mu.Lock()
	hub := r.hub
	r.mu.Unlock()
	if hub != nil {
		hub.Broadcast("shutter-triggered", map[string]any{
			"shotId": fmt.Sprintf("sim_%d", time.Now().UnixMilli()),
			"source": "gui",
		})
	}
}

func (r *agentRuntime) SetWatchDir(dir string) {
	r.mu.Lock()
	w := r.watcher
	f := r.ftpSrv
	r.mu.Unlock()
	if w != nil {
		w.SetWatchDir(dir)
	}
	if f != nil {
		f.SetWatchDir(dir)
	}
}

func (r *agentRuntime) SetCameraMode(mode string) {
	r.mu.Lock()
	ms := r.modeState
	r.mu.Unlock()
	if ms != nil {
		ms.Set(mode)
	}
}

func (r *agentRuntime) GetSimProfile() camera.SimProfile {
	r.mu.Lock()
	sim := r.ptpipSim
	r.mu.Unlock()
	if sim != nil {
		return sim.ActiveProfile()
	}
	return camera.SimProfiles[0]
}

func (r *agentRuntime) SetSimProfile(id string) (camera.SimProfile, bool) {
	r.mu.Lock()
	sim := r.ptpipSim
	r.mu.Unlock()
	if sim != nil {
		return sim.SetActiveProfile(id)
	}
	return camera.SimProfiles[0], false
}
