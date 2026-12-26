package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"
)

const simPrintDir = "./simulated-prints"

type simPrintJob struct {
	ID          string `json:"id"`
	Printer     string `json:"printer"`
	PaperSize   string `json:"paperSize"`
	Copies      int    `json:"copies"`
	Orientation string `json:"orientation"`
	Status      string `json:"status"`
	Filename    string `json:"filename"`
	URL         string `json:"url"`
	Timestamp   string `json:"timestamp"`
}

var (
	simPrintMu   sync.Mutex
	simPrintJobs []simPrintJob
)

func saveSimulatedPrint(jobID, printer, paperSize string, copies int, orientation string, data []byte, ext string) (simPrintJob, error) {
	if err := os.MkdirAll(simPrintDir, 0o755); err != nil {
		return simPrintJob{}, err
	}
	if ext == "" {
		ext = "png"
	}
	safeID := strings.ReplaceAll(jobID, "/", "_")
	safeID = strings.ReplaceAll(safeID, "\\", "_")
	if safeID == "" {
		safeID = fmt.Sprintf("%d", time.Now().UnixMilli())
	}
	filename := fmt.Sprintf("print_%d_%s.%s", time.Now().UnixMilli(), safeID, ext)
	fullPath := filepath.Join(simPrintDir, filename)
	if err := os.WriteFile(fullPath, data, 0o644); err != nil {
		return simPrintJob{}, err
	}

	job := simPrintJob{
		ID:          jobID,
		Printer:     printer,
		PaperSize:   paperSize,
		Copies:      copies,
		Orientation: orientation,
		Status:      "COMPLETED",
		Filename:    filename,
		URL:         "/print-sim/files/" + filename,
		Timestamp:   time.Now().Format("15:04:05"),
	}

	simPrintMu.Lock()
	simPrintJobs = append([]simPrintJob{job}, simPrintJobs...)
	if len(simPrintJobs) > 50 {
		simPrintJobs = simPrintJobs[:50]
	}
	simPrintMu.Unlock()
	return job, nil
}

func handlePrintSimJobs(w http.ResponseWriter, r *http.Request) {
	simPrintMu.Lock()
	items := make([]simPrintJob, len(simPrintJobs))
	copy(items, simPrintJobs)
	simPrintMu.Unlock()

	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{
		"jobs": items,
	})
}

func handlePrintSimFile(w http.ResponseWriter, r *http.Request) {
	name := filepath.Base(strings.TrimPrefix(r.URL.Path, "/print-sim/files/"))
	if name == "." || name == "/" || name == "" {
		http.NotFound(w, r)
		return
	}
	http.ServeFile(w, r, filepath.Join(simPrintDir, name))
}

func handlePrintSimPage(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	_, _ = w.Write([]byte(printSimHTML))
}

func setLocalCORS(w http.ResponseWriter) {
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
	w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
}

func handleLocalPrinters(defaultPrinter string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		setLocalCORS(w)
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"printers":       listWindowsPrinters(defaultPrinter),
			"defaultPrinter": defaultPrinter,
		})
	}
}

func handleLocalPrint(defaultPrinter string, dryRun bool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		setLocalCORS(w)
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
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusBadRequest)
			_ = json.NewEncoder(w).Encode(map[string]any{"success": false, "error": "Invalid JSON payload"})
			return
		}

		printer := strings.TrimSpace(req.PrinterName)
		if printer == "" {
			printer = defaultPrinter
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

		data, ext, err := decodeImageDataURL(req.ImageDataURL)
		if err != nil {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusBadRequest)
			_ = json.NewEncoder(w).Encode(map[string]any{"success": false, "error": err.Error()})
			return
		}

		jobID := fmt.Sprintf("local-%d", time.Now().UnixMilli())
		if dryRun || runtime.GOOS != "windows" {
			_, _ = saveSimulatedPrint(jobID, printer, paperSize, copies, orientation, data, ext)
		}

		tmpFile := filepath.Join(os.TempDir(), fmt.Sprintf("photobooth_%d.%s", time.Now().UnixNano(), ext))
		if err := os.WriteFile(tmpFile, data, 0o600); err != nil {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusInternalServerError)
			_ = json.NewEncoder(w).Encode(map[string]any{"success": false, "error": err.Error()})
			return
		}
		defer os.Remove(tmpFile)

		if err := printImageOnWindows(tmpFile, printer, paperSize, copies, orientation, dryRun); err != nil {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusInternalServerError)
			_ = json.NewEncoder(w).Encode(map[string]any{"success": false, "error": err.Error()})
			return
		}

		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"success":     true,
			"jobId":       jobID,
			"status":      "COMPLETED",
			"printerName": printer,
			"paperSize":   paperSize,
			"copies":      copies,
			"orientation": orientation,
			"message":     "Printed via local photobooth-agent",
		})
	}
}

const printSimHTML = `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Photobooth Agent — Simulasi Printer</title>
  <style>
    :root { color-scheme: dark; }
    body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #0f172a; color: #f1f5f9; }
    header { padding: 16px 24px; background: #1e293b; border-bottom: 1px solid #334155; display: flex; align-items: center; justify-content: space-between; gap: 12px; }
    h1 { margin: 0; font-size: 16px; }
    .sub { font-size: 12px; color: #94a3b8; }
    .badge { font-size: 11px; padding: 4px 10px; border-radius: 999px; background: #064e3b; color: #6ee7b7; font-weight: 600; }
    main { max-width: 1100px; margin: 0 auto; padding: 24px; }
    .empty { text-align: center; padding: 64px 16px; color: #94a3b8; border: 1px dashed #334155; border-radius: 12px; }
    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 16px; }
    .card { background: #1e293b; border: 1px solid #334155; border-radius: 12px; overflow: hidden; display: flex; flex-direction: column; }
    .thumb { background: #0b1120; aspect-ratio: 4 / 6; display: flex; align-items: center; justify-content: center; overflow: hidden; }
    .thumb img { width: 100%; height: 100%; object-fit: contain; }
    .meta { padding: 12px; font-size: 12px; display: flex; flex-direction: column; gap: 4px; }
    .row { display: flex; justify-content: space-between; gap: 8px; }
    .label { color: #94a3b8; }
    .btn { margin-top: 8px; display: inline-block; text-align: center; padding: 7px 10px; border-radius: 8px; background: #2563eb; color: #fff; text-decoration: none; font-size: 12px; font-weight: 600; }
  </style>
</head>
<body>
  <header>
    <div>
      <h1>Photobooth Agent — Simulasi Printer</h1>
      <div class="sub">Pratinjau real-time hasil cetak tanpa printer fisik (disimpan di ./simulated-prints)</div>
    </div>
    <span class="badge" id="count">0 job</span>
  </header>
  <main>
    <div id="content" class="empty">Menunggu print job masuk dari aplikasi Photobooth...</div>
  </main>
  <script>
    async function refresh() {
      try {
        const res = await fetch('/api/print-sim/jobs');
        const data = await res.json();
        const jobs = data.jobs || [];
        document.getElementById('count').textContent = jobs.length + ' job';
        const el = document.getElementById('content');
        if (!jobs.length) {
          el.className = 'empty';
          el.textContent = 'Menunggu print job masuk dari aplikasi Photobooth...';
          return;
        }
        el.className = 'grid';
        el.innerHTML = jobs.map(j => ` + "`" + `
          <div class="card">
            <div class="thumb"><img src="${j.url}" alt="Print preview" /></div>
            <div class="meta">
              <div class="row"><span class="label">Printer</span><strong>${j.printer}</strong></div>
              <div class="row"><span class="label">Kertas</span><span>${j.paperSize} (${j.orientation})</span></div>
              <div class="row"><span class="label">Copies</span><span>${j.copies}x</span></div>
              <div class="row"><span class="label">Waktu</span><span>${j.timestamp}</span></div>
              <a class="btn" href="${j.url}" download="${j.filename}">Download</a>
            </div>
          </div>
        ` + "`" + `).join('');
      } catch (e) {}
    }
    refresh();
    setInterval(refresh, 2000);
  </script>
</body>
</html>
`
