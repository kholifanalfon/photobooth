package server

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"sync"
	"time"

	"photobooth-camera-agent/internal/camera"
	"photobooth-camera-agent/internal/config"
	"photobooth-camera-agent/internal/events"
	"photobooth-camera-agent/internal/liveview"
	"photobooth-camera-agent/internal/printer"
)

// Option configures a Server instance via functional options.
type Option func(*Server)

func WithEventBus(b *events.Bus) Option          { return func(s *Server) { s.bus = b } }
func WithSSE(h *SSEHub) Option                   { return func(s *Server) { s.hub = h } }
func WithCamera(c camera.Backend) Option         { return func(s *Server) { s.camera = c } }
func WithModeState(m *camera.ModeState) Option   { return func(s *Server) { s.modeState = m } }
func WithPTPIPSim(p *camera.PTPIPSim) Option     { return func(s *Server) { s.ptpipSim = p } }
func WithWatcher(w *camera.Watcher) Option       { return func(s *Server) { s.watcher = w } }
func WithLiveView(lv *liveview.Service) Option   { return func(s *Server) { s.liveview = lv } }
func WithPrinter(p printer.Printer) Option       { return func(s *Server) { s.printer = p } }
func WithOSPrinter(p printer.Printer) Option     { return func(s *Server) { s.osPrinter = p } }
func WithSimStore(st *printer.SimStore) Option   { return func(s *Server) { s.simStore = st } }
func WithHTTPClient(c *http.Client) Option       { return func(s *Server) { s.httpClient = c } }
func WithLocalIP(ip string) Option               { return func(s *Server) { s.localIP = ip } }
func WithServiceContext(ctx context.Context) Option {
	return func(s *Server) { s.serviceCtx = ctx }
}

// Server serves the photobooth-agent local HTTP/HTTPS API, SSE stream, and simulator pages.
type Server struct {
	cfg        config.Config
	bus        *events.Bus
	hub        *SSEHub
	camera     camera.Backend
	modeState  *camera.ModeState
	ptpipSim   *camera.PTPIPSim
	watcher    *camera.Watcher
	liveview   *liveview.Service
	printer    printer.Printer
	osPrinter  printer.Printer
	simStore   *printer.SimStore
	httpClient *http.Client
	localIP    string
	serviceCtx context.Context

	triggerMu     sync.Mutex
	lastTriggerAt time.Time

	simMu               sync.Mutex
	lastSimShotID       string
	lastRemoteTriggerAt time.Time

	handler http.Handler
}

// New constructs a Server with the given config snapshot and optional collaborators.
func New(cfg config.Config, opts ...Option) *Server {
	s := &Server{
		cfg:        cfg,
		hub:        NewSSEHub(),
		httpClient: &http.Client{Timeout: 30 * time.Second},
		localIP:    "127.0.0.1",
	}
	for _, opt := range opts {
		if opt != nil {
			opt(s)
		}
	}
	if s.ptpipSim == nil {
		s.ptpipSim = camera.NewPTPIPSim("", s.bus, nil)
	}
	if s.liveview == nil {
		s.liveview = liveview.NewService(s.bus)
	}
	if s.simStore == nil {
		s.simStore = printer.NewSimStore("./simulated-prints")
	}
	s.handler = s.buildRouter()
	return s
}

// Handler returns the server's HTTP handler for testing or embedding.
func (s *Server) Handler() http.Handler {
	return s.handler
}

func (s *Server) buildRouter() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/" {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		_, _ = w.Write([]byte(simulatorHTML))
	})
	mux.HandleFunc("/events", s.handleSSE)
	mux.HandleFunc("/photos/latest", s.handlePhotosLatest)
	mux.HandleFunc("/photos/", s.handlePhotosFile)
	mux.HandleFunc("/trigger-camera", s.handleTriggerCamera)
	mux.HandleFunc("/sim/trigger", s.handleSimTrigger)
	mux.HandleFunc("/sim/countdown", s.handleSimCountdown)
	mux.HandleFunc("/sim/upload", s.handleSimUpload)
	mux.HandleFunc("/api/sim/profile", s.handleSimProfile)
	mux.HandleFunc("/camera-sim", camera.HandleCameraSimPage(s.localIP, s.bus, s.ptpipSim))
	mux.HandleFunc("/liveview", s.liveview.HandleLiveView)
	mux.HandleFunc("/sim/liveview", s.liveview.HandlePush)
	mux.HandleFunc("/ws/sim-liveview", s.liveview.HandleWS)
	mux.HandleFunc("/print-sim", s.simStore.HandlePage)
	mux.HandleFunc("/api/print-sim/jobs", s.simStore.HandleJobs)
	mux.HandleFunc("/print-sim/files/", s.simStore.HandleFile)
	mux.HandleFunc("/printers", s.handleLegacyPrinters)
	mux.HandleFunc("/print", s.handleLegacyPrint)
	mux.HandleFunc("/api/printers", s.handleLocalPrinters)
	mux.HandleFunc("/api/print", s.handleLocalPrint)
	return mux
}

func (s *Server) handleSSE(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	flusher, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "streaming unsupported", http.StatusInternalServerError)
		return
	}
	ch := s.hub.Add()
	defer s.hub.Remove(ch)

	_, _ = w.Write([]byte("event: ping\ndata: {}\n\n"))
	flusher.Flush()

	ticker := time.NewTicker(15 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-r.Context().Done():
			return
		case msg, ok := <-ch:
			if !ok {
				return
			}
			_, _ = w.Write([]byte(msg))
			flusher.Flush()
		case <-ticker.C:
			_, _ = w.Write([]byte("event: ping\ndata: {}\n\n"))
			flusher.Flush()
		}
	}
}

func (s *Server) handleSimProfile(w http.ResponseWriter, r *http.Request) {
	setCORS(w, "GET, POST, OPTIONS")
	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	if r.Method == http.MethodPost {
		var body struct {
			ID string `json:"id"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil && !errors.Is(err, io.EOF) {
			writeJSON(w, http.StatusBadRequest, map[string]any{"error": "invalid json", "profiles": s.ptpipSim.Profiles()})
			return
		}
		p, ok := s.ptpipSim.SetActiveProfile(body.ID)
		if !ok {
			writeJSON(w, http.StatusBadRequest, map[string]any{"error": "unknown camera profile", "profiles": s.ptpipSim.Profiles()})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"active": p, "profiles": s.ptpipSim.Profiles()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"active": s.ptpipSim.ActiveProfile(), "profiles": s.ptpipSim.Profiles()})
}

// Run starts the HTTP or HTTPS listener and shuts it down gracefully when ctx is cancelled.
func (s *Server) Run(ctx context.Context) error {
	s.serviceCtx = ctx
	addr := fmt.Sprintf(":%s", s.cfg.SimPort)
	httpSrv := &http.Server{
		Addr:    addr,
		Handler: s.handler,
	}

	errCh := make(chan error, 1)
	go func() {
		var err error
		if s.cfg.UseHTTPS {
			if certErr := EnsureSelfSignedCert(s.cfg.TLSCert, s.cfg.TLSKey, s.localIP); certErr != nil {
				errCh <- certErr
				return
			}
			if s.bus != nil {
				s.bus.Log("http", events.LevelInfo, fmt.Sprintf("HTTPS server listening on https://%s:%s", s.localIP, s.cfg.SimPort))
			}
			err = httpSrv.ListenAndServeTLS(s.cfg.TLSCert, s.cfg.TLSKey)
		} else {
			if s.bus != nil {
				s.bus.Log("http", events.LevelInfo, fmt.Sprintf("HTTP server listening on http://%s:%s", s.localIP, s.cfg.SimPort))
			}
			err = httpSrv.ListenAndServe()
		}
		if err != nil && !errors.Is(err, http.ErrServerClosed) {
			errCh <- err
			return
		}
		errCh <- nil
	}()

	select {
	case <-ctx.Done():
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = httpSrv.Shutdown(shutdownCtx)
		return <-errCh
	case err := <-errCh:
		return err
	}
}

func setCORS(w http.ResponseWriter, methods string) {
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.Header().Set("Access-Control-Allow-Methods", methods)
	w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}
