package server

import (
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"photobooth-camera-agent/internal/camera"
)

func (s *Server) currentWatchDir() string {
	if s.watcher != nil {
		return s.watcher.WatchDir()
	}
	return s.cfg.WatchDir
}

func (s *Server) handlePhotosLatest(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Access-Control-Allow-Origin", "*")
	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	dir := s.currentWatchDir()
	entries, err := os.ReadDir(dir)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	type item struct {
		name    string
		modTime int64
	}
	var imgs []item
	for _, e := range entries {
		if e.IsDir() || !camera.IsImageFile(e.Name()) {
			continue
		}
		info, err := e.Info()
		if err != nil {
			continue
		}
		imgs = append(imgs, item{name: e.Name(), modTime: info.ModTime().UnixNano()})
	}
	if len(imgs) == 0 {
		http.NotFound(w, r)
		return
	}
	sort.Slice(imgs, func(i, j int) bool { return imgs[i].modTime > imgs[j].modTime })
	http.ServeFile(w, r, filepath.Join(dir, imgs[0].name))
}

func (s *Server) handlePhotosFile(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Access-Control-Allow-Origin", "*")
	name := filepath.Base(strings.TrimPrefix(r.URL.Path, "/photos/"))
	if name == "" || name == "." || name == "/" {
		http.NotFound(w, r)
		return
	}
	fullPath := filepath.Join(s.currentWatchDir(), name)
	if _, err := os.Stat(fullPath); err != nil {
		http.NotFound(w, r)
		return
	}
	http.ServeFile(w, r, fullPath)
}
