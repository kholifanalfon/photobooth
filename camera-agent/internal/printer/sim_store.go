package printer

import (
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

const maxSimJobs = 50

// SimJob records a simulated print job displayed on /print-sim.
type SimJob struct {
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

// SimStore owns simulated print job history and serves /print-sim endpoints.
type SimStore struct {
	dir string

	mu   sync.Mutex
	jobs []SimJob
}

// NewSimStore creates a SimStore saving preview files into dir.
func NewSimStore(dir string) *SimStore {
	return &SimStore{dir: dir}
}

// Save writes a simulated print artifact to disk and records it (capped at 50 entries).
func (s *SimStore) Save(jobID, printer, paperSize string, copies int, orientation string, data []byte, ext string) (SimJob, error) {
	if err := os.MkdirAll(s.dir, 0o755); err != nil {
		return SimJob{}, fmt.Errorf("create sim print dir %q: %w", s.dir, err)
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
	fullPath := filepath.Join(s.dir, filename)
	if err := os.WriteFile(fullPath, data, 0o644); err != nil {
		return SimJob{}, fmt.Errorf("write sim print %q: %w", fullPath, err)
	}

	job := SimJob{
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

	s.mu.Lock()
	s.jobs = append([]SimJob{job}, s.jobs...)
	if len(s.jobs) > maxSimJobs {
		s.jobs = s.jobs[:maxSimJobs]
	}
	s.mu.Unlock()
	return job, nil
}

// Jobs returns a copy of recorded simulated jobs (newest first).
func (s *SimStore) Jobs() []SimJob {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make([]SimJob, len(s.jobs))
	copy(out, s.jobs)
	return out
}

// HandleJobs serves GET /api/print-sim/jobs.
func (s *SimStore) HandleJobs(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{
		"jobs": s.Jobs(),
	})
}

// HandleFile serves GET /print-sim/files/<name>, rejecting path traversal.
func (s *SimStore) HandleFile(w http.ResponseWriter, r *http.Request) {
	name := filepath.Base(strings.TrimPrefix(r.URL.Path, "/print-sim/files/"))
	if name == "." || name == "/" || name == "" {
		http.NotFound(w, r)
		return
	}
	fullPath := filepath.Join(s.dir, name)
	if _, err := os.Stat(fullPath); err != nil {
		http.NotFound(w, r)
		return
	}
	http.ServeFile(w, r, fullPath)
}

// HandlePage serves the HTML print simulator viewer page.
func (s *SimStore) HandlePage(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	_, _ = w.Write([]byte(printSimHTML))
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
        el.innerHTML = jobs.map(j => {
          return '<div class="card">' +
            '<div class="thumb"><img src="' + j.url + '" alt="print preview" /></div>' +
            '<div class="meta">' +
              '<div class="row"><span class="label">Job</span><span>' + j.id + '</span></div>' +
              '<div class="row"><span class="label">Printer</span><span>' + j.printer + '</span></div>' +
              '<div class="row"><span class="label">Ukuran</span><span>' + j.paperSize + ' · ' + j.copies + 'x</span></div>' +
              '<div class="row"><span class="label">Waktu</span><span>' + j.timestamp + '</span></div>' +
              '<a class="btn" href="' + j.url + '" target="_blank">Buka File</a>' +
            '</div>' +
          '</div>';
        }).join('');
      } catch (e) {}
    }
    refresh();
    setInterval(refresh, 2000);
  </script>
</body>
</html>`
