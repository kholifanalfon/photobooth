package main

import (
	"context"
	"flag"
	"fmt"
	"log"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"photobooth-camera-agent/internal/camera"
	"photobooth-camera-agent/internal/config"
	"photobooth-camera-agent/internal/events"
	"photobooth-camera-agent/internal/server"
	fyneui "photobooth-camera-agent/internal/ui/fyne"
	"photobooth-camera-agent/internal/updater"
)

func main() {
	if exePath, err := os.Executable(); err == nil {
		_ = os.Chdir(filepath.Dir(exePath))
	}
	initConsole()

	serverURL := flag.String("server", config.EnvOrDefault("SERVER_URL", "https://photobooth-3e1s.onrender.com"), "Cloud server URL")
	agentKey := flag.String("key", config.EnvOrDefault("CAMERA_AGENT_KEY", ""), "Shared agent API key")
	eventID := flag.String("event", config.EnvOrDefault("EVENT_ID", ""), "Target event ID")
	watchDir := flag.String("watch", config.EnvOrDefault("WATCH_DIR", "./tether-inbox"), "Directory to watch for photos")
	simPort := flag.String("sim-port", config.EnvOrDefault("SIM_PORT", "8088"), "Local HTTP/HTTPS port")
	cameraMode := flag.String("camera-mode", config.EnvOrDefault("CAMERA_MODE", "ftp"), "Camera mode: ftp | ptpip | hybrid")
	cameraIP := flag.String("camera-ip", config.EnvOrDefault("CAMERA_IP", ""), "Camera Wi-Fi IP for PTP/IP")
	useHTTPS := flag.Bool("https", true, "Enable HTTPS with self-signed TLS cert")
	tlsCert := flag.String("cert", config.EnvOrDefault("TLS_CERT", "./cert.pem"), "TLS certificate path")
	tlsKey := flag.String("key-file", config.EnvOrDefault("TLS_KEY", "./key.pem"), "TLS private key path")
	enablePrint := flag.Bool("print", true, "Enable WebSocket auto-print agent")
	printDryRun := flag.Bool("print-dry-run", false, "Simulate printing without physical printer")
	printerName := flag.String("printer", config.EnvOrDefault("PRINTER_NAME", "EPSON L3250 Series"), "Default printer name")
	useGUI := flag.Bool("gui", fyneui.DefaultEnabled, "Launch Fyne desktop GUI")
	headless := flag.Bool("headless", false, "Run headless without GUI")
	guiPage := flag.String("gui-page", "dashboard", "Initial GUI page: dashboard | camera | printer | logs | settings")
	doUpdate := flag.Bool("update", false, "Check and install latest agent release from GitHub")
	flag.Parse()

	setFlags := map[string]bool{}
	flag.Visit(func(f *flag.Flag) {
		setFlags[f.Name] = true
	})
	if setFlags["headless"] && *headless {
		*useGUI = false
	}

	updater.CleanupOldBinary()
	if *doUpdate {
		if err := updater.RunSelfUpdate(); err != nil {
			fmt.Fprintf(os.Stderr, "Update gagal: %v\n", err)
			os.Exit(1)
		}
		return
	}

	defaults := config.Config{
		ServerURL:      config.EnvOrDefault("SERVER_URL", "https://photobooth-3e1s.onrender.com"),
		AgentKey:       config.EnvOrDefault("CAMERA_AGENT_KEY", ""),
		EventID:        config.EnvOrDefault("EVENT_ID", ""),
		WatchDir:       config.EnvOrDefault("WATCH_DIR", "./tether-inbox"),
		SimPort:        config.EnvOrDefault("SIM_PORT", "8088"),
		CameraMode:     config.EnvOrDefault("CAMERA_MODE", "ftp"),
		CameraIP:       config.EnvOrDefault("CAMERA_IP", ""),
		UseHTTPS:       true,
		TLSCert:        config.EnvOrDefault("TLS_CERT", "./cert.pem"),
		TLSKey:         config.EnvOrDefault("TLS_KEY", "./key.pem"),
		PollInterval:   250 * time.Millisecond,
		EnablePrint:    true,
		PrintWSURL:     config.EnvOrDefault("PRINT_WS_URL", ""),
		PrintToken:     config.EnvOrDefault("PRINT_AGENT_TOKEN", ""),
		PrinterName:    config.EnvOrDefault("PRINTER_NAME", "EPSON L3250 Series"),
		PrintAgentName: config.EnvOrDefault("PRINT_AGENT_NAME", ""),
		PrintCA:        config.EnvOrDefault("PRINT_CA", ""),
		PrintDryRun:    false,
	}

	var store config.Store
	var persisted config.Persisted
	if cfgPath, err := config.DefaultPath(); err == nil {
		store = config.NewFileStore(cfgPath)
		if p, loadErr := store.Load(); loadErr == nil {
			persisted = p
		}
	}

	flagValues := config.Config{
		ServerURL:   *serverURL,
		AgentKey:    *agentKey,
		EventID:     *eventID,
		WatchDir:    *watchDir,
		SimPort:     *simPort,
		CameraMode:  *cameraMode,
		CameraIP:    *cameraIP,
		UseHTTPS:    *useHTTPS,
		TLSCert:     *tlsCert,
		TLSKey:      *tlsKey,
		EnablePrint: *enablePrint,
		PrintDryRun: *printDryRun,
		PrinterName: *printerName,
	}

	cfg := config.Merge(defaults, persisted, flagValues, setFlags)
	if !*useGUI || strings.TrimSpace(cfg.HomeDir) != "" {
		if err := config.ResolvePaths(&cfg); err != nil {
			fmt.Fprintf(os.Stderr, "Gagal menyiapkan folder kerja: %v\n", err)
			os.Exit(1)
		}
	}

	localIP := server.GetLocalIP()
	bus := events.NewBus()

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	rt := newAgentRuntime(ctx, localIP, bus)
	if !*useGUI || strings.TrimSpace(cfg.HomeDir) != "" {
		rt.Start(cfg)
	}
	defer rt.Stop()
	defer camera.StopGphotoDaemon()

	if *useGUI {
		log.SetOutput(events.LogWriter{Bus: bus})
		cb := fyneui.Callbacks{
			OnApplyRestart: func(updated config.Config) {
				if err := config.ResolvePaths(&updated); err != nil {
					bus.Log("cfg", events.LevelError, fmt.Sprintf("gagal menyiapkan folder kerja: %v", err))
					return
				}
				cfg = updated
				rt.Restart(updated)
			},
			OnHomeDirSaved: func(updated config.Config) {
				if err := config.ResolvePaths(&updated); err != nil {
					bus.Log("cfg", events.LevelError, fmt.Sprintf("gagal menyiapkan folder kerja: %v", err))
					return
				}
				cfg = updated
				rt.Restart(updated)
			},
			OnRelaunch:         updater.ReexecSelf,
			OnSimTest:          rt.BroadcastSimTest,
			OnWatchDirChange:   rt.SetWatchDir,
			OnCameraModeChange: rt.SetCameraMode,
			GetSimProfile:      rt.GetSimProfile,
			OnSetSimProfile:    rt.SetSimProfile,
		}
		if err := fyneui.Run(&cfg, store, localIP, bus, cb, parseGUIPage(*guiPage)); err != nil {
			fmt.Fprintf(os.Stderr, "GUI error: %v\n", err)
			os.Exit(1)
		}
		return
	}

	scheme := "http"
	if cfg.UseHTTPS {
		scheme = "https"
	}
	fmt.Printf("Photobooth Camera Agent (headless)\n")
	fmt.Printf("  Server  : %s://%s:%s\n", scheme, localIP, cfg.SimPort)
	fmt.Printf("  FTP     : %s:2121 (user=photobooth pass=1234)\n", localIP)
	fmt.Printf("  Camera  : mode=%s watch=%s\n", cfg.CameraMode, cfg.WatchDir)
	<-ctx.Done()
}

func parseGUIPage(s string) fyneui.Page {
	switch strings.ToLower(strings.TrimSpace(s)) {
	case "camera":
		return fyneui.PageCamera
	case "printer":
		return fyneui.PagePrinter
	case "logs":
		return fyneui.PageLogs
	case "settings":
		return fyneui.PageSettings
	default:
		return fyneui.PageDashboard
	}
}
