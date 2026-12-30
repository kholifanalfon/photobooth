package server

import (
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	"photobooth-camera-agent/internal/events"
	"photobooth-camera-agent/internal/printer"
)

func (s *Server) handleLegacyPrinters(w http.ResponseWriter, r *http.Request) {
	setCORS(w, "GET, OPTIONS")
	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	p := s.osPrinter
	if p == nil {
		p = printer.NewOSPrinter(s.cfg.PrinterName, s.bus)
	}
	names := printer.ListPrintersWithFallback(r.Context(), p, s.cfg.PrinterName)
	writeJSON(w, http.StatusOK, map[string]any{
		"printers": names,
	})
}

func (s *Server) handleLegacyPrint(w http.ResponseWriter, r *http.Request) {
	setCORS(w, "POST, OPTIONS")
	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	if r.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	var req struct {
		ImageDataURL string `json:"imageDataUrl"`
		PrinterName  string `json:"printerName"`
		PaperSize    string `json:"paperSize"`
		Copies       int    `json:"copies"`
		Orientation  string `json:"orientation"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 25<<20)).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"success": false, "error": "Invalid JSON payload"})
		return
	}
	data, ext, err := printer.DecodeImageDataURL(req.ImageDataURL)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"success": false, "error": err.Error()})
		return
	}
	target := strings.TrimSpace(req.PrinterName)
	if target == "" {
		target = s.cfg.PrinterName
	}
	tmpFile := filepath.Join(os.TempDir(), fmt.Sprintf("photobooth_legacy_%d.%s", time.Now().UnixNano(), ext))
	if err := os.WriteFile(tmpFile, data, 0o600); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"success": false, "error": err.Error()})
		return
	}
	defer os.Remove(tmpFile)

	p := s.osPrinter
	if p == nil {
		p = printer.NewOSPrinter(s.cfg.PrinterName, s.bus)
	}
	if err := p.Print(r.Context(), printer.Job{
		ID:          fmt.Sprintf("legacy-%d", time.Now().UnixMilli()),
		FilePath:    tmpFile,
		PrinterName: target,
		PaperSize:   req.PaperSize,
		Copies:      req.Copies,
		Orientation: req.Orientation,
	}); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"success": false, "error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"success": true,
		"output":  "sent",
	})
}

func (s *Server) handleLocalPrinters(w http.ResponseWriter, r *http.Request) {
	setCORS(w, "GET, POST, OPTIONS")
	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	p := s.printer
	if p == nil {
		p = printer.NewPrinter(s.cfg.PrintDryRun, s.cfg.PrinterName, s.bus)
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"printers":       printer.ListPrintersWithFallback(r.Context(), p, s.cfg.PrinterName),
		"defaultPrinter": s.cfg.PrinterName,
	})
}

func (s *Server) handleLocalPrint(w http.ResponseWriter, r *http.Request) {
	setCORS(w, "GET, POST, OPTIONS")
	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}
	var req struct {
		ImageDataURL string `json:"imageDataUrl"`
		PrinterName  string `json:"printerName"`
		PaperSize    string `json:"paperSize"`
		Copies       int    `json:"copies"`
		Orientation  string `json:"orientation"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 25<<20)).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"success": false, "error": "Invalid JSON payload"})
		return
	}
	target := strings.TrimSpace(req.PrinterName)
	if target == "" {
		target = s.cfg.PrinterName
	}
	paperSize := strings.TrimSpace(req.PaperSize)
	if paperSize == "" {
		paperSize = "4R"
	}
	copies := req.Copies
	if copies < 1 {
		copies = 1
	}
	orientation := strings.TrimSpace(req.Orientation)
	if orientation == "" {
		orientation = "portrait"
	}

	data, ext, err := printer.DecodeImageDataURL(req.ImageDataURL)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"success": false, "error": err.Error()})
		return
	}

	jobID := fmt.Sprintf("local-%d", time.Now().UnixMilli())
	if s.simStore != nil && (s.cfg.PrintDryRun || runtime.GOOS != "windows") {
		if _, err := s.simStore.Save(jobID, target, paperSize, copies, orientation, data, ext); err != nil && s.bus != nil {
			s.bus.Log("print", events.LevelWarn, fmt.Sprintf("sim save failed (%s): %v", jobID, err))
		}
	}

	tmpFile := filepath.Join(os.TempDir(), fmt.Sprintf("photobooth_%d.%s", time.Now().UnixNano(), ext))
	if err := os.WriteFile(tmpFile, data, 0o600); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"success": false, "error": err.Error()})
		return
	}
	defer os.Remove(tmpFile)

	p := s.printer
	if p == nil {
		p = printer.NewPrinter(s.cfg.PrintDryRun, s.cfg.PrinterName, s.bus)
	}
	if err := p.Print(r.Context(), printer.Job{
		ID:          jobID,
		FilePath:    tmpFile,
		PrinterName: target,
		PaperSize:   paperSize,
		Copies:      copies,
		Orientation: orientation,
	}); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"success": false, "error": err.Error()})
		return
	}
	if s.bus != nil {
		s.bus.Emit(events.Event{Kind: events.KindPrintOK})
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"success":     true,
		"jobId":       jobID,
		"status":      "COMPLETED",
		"printerName": target,
		"paperSize":   paperSize,
		"copies":      copies,
		"orientation": orientation,
		"message":     "Printed via local photobooth-agent",
	})
}
