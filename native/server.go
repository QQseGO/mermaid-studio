//go:build windows

package main

import (
	"archive/zip"
	"bytes"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"mime"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
)

type assetStore struct {
	files map[string]assetEntry
}

type assetEntry struct {
	data        []byte
	contentType string
}

func loadEmbeddedAssets(zipBytes []byte) (*assetStore, error) {
	zr, err := zip.NewReader(bytes.NewReader(zipBytes), int64(len(zipBytes)))
	if err != nil {
		return nil, err
	}
	store := &assetStore{files: make(map[string]assetEntry, len(zr.File))}
	for _, f := range zr.File {
		if f.FileInfo().IsDir() {
			continue
		}
		rc, err := f.Open()
		if err != nil {
			return nil, err
		}
		data, err := io.ReadAll(rc)
		rc.Close()
		if err != nil {
			return nil, err
		}
		key := "/" + strings.TrimPrefix(strings.ReplaceAll(f.Name, "\\", "/"), "/")
		ct := mimeTypeFor(key)
		store.files[key] = assetEntry{data: data, contentType: ct}
	}
	return store, nil
}

func mimeTypeFor(p string) string {
	ext := strings.ToLower(filepath.Ext(p))
	switch ext {
	case ".html":
		return "text/html; charset=utf-8"
	case ".js", ".mjs":
		return "application/javascript; charset=utf-8"
	case ".css":
		return "text/css; charset=utf-8"
	case ".json":
		return "application/json; charset=utf-8"
	case ".svg":
		return "image/svg+xml"
	case ".png":
		return "image/png"
	case ".jpg", ".jpeg":
		return "image/jpeg"
	case ".webp":
		return "image/webp"
	case ".ico":
		return "image/x-icon"
	case ".woff2":
		return "font/woff2"
	case ".ttf":
		return "font/ttf"
	default:
		if mt := mime.TypeByExtension(ext); mt != "" {
			return mt
		}
		return "application/octet-stream"
	}
}

type localServer struct {
	addr         string
	port         int
	token        string
	assets       *assetStore
	app          *studioApp
	exportJobsMu sync.Mutex
	exportJobs   map[string][]byte
	listener     net.Listener
	httpServer   *http.Server
}

func newToken() string {
	var b [16]byte
	_, _ = rand.Read(b[:])
	return hex.EncodeToString(b[:])
}

func startLocalServer(assets *assetStore, app *studioApp) (*localServer, error) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return nil, err
	}
	port := ln.Addr().(*net.TCPAddr).Port
	s := &localServer{
		addr:       fmt.Sprintf("http://127.0.0.1:%d", port),
		port:       port,
		token:      newToken(),
		assets:     assets,
		app:        app,
		exportJobs: make(map[string][]byte),
		listener:   ln,
	}

	mux := http.NewServeMux()
	mux.HandleFunc("/__export/", s.handleExportHtml)
	mux.HandleFunc("/api/", s.handleApi)
	mux.HandleFunc("/", s.handleStatic)

	s.httpServer = &http.Server{Handler: mux}
	go func() { _ = s.httpServer.Serve(ln) }()
	return s, nil
}

func (s *localServer) registerExportHtml(html string) string {
	id := newToken()
	s.exportJobsMu.Lock()
	s.exportJobs[id] = []byte(html)
	s.exportJobsMu.Unlock()
	return id
}

func (s *localServer) removeExportHtml(id string) {
	s.exportJobsMu.Lock()
	delete(s.exportJobs, id)
	s.exportJobsMu.Unlock()
}

func (s *localServer) handleExportHtml(w http.ResponseWriter, r *http.Request) {
	id := strings.TrimPrefix(r.URL.Path, "/__export/")
	s.exportJobsMu.Lock()
	data, ok := s.exportJobs[id]
	s.exportJobsMu.Unlock()
	if !ok {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	_, _ = w.Write(data)
}

func (s *localServer) handleStatic(w http.ResponseWriter, r *http.Request) {
	p := r.URL.Path
	if p == "/" || p == "" {
		p = "/index.html"
		http.SetCookie(w, &http.Cookie{
			Name:     "ms_token",
			Value:    s.token,
			Path:     "/",
			HttpOnly: true,
			SameSite: http.SameSiteStrictMode,
		})
	}
	entry, ok := s.assets.files[p]
	if !ok {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", entry.contentType)
	if strings.HasPrefix(p, "/assets/") {
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	} else {
		w.Header().Set("Cache-Control", "no-store")
	}
	_, _ = w.Write(entry.data)
}

func (s *localServer) authOK(r *http.Request) bool {
	c, err := r.Cookie("ms_token")
	return err == nil && c.Value == s.token
}

func writeJSON(w http.ResponseWriter, v interface{}) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	_ = json.NewEncoder(w).Encode(v)
}

func (s *localServer) handleApi(w http.ResponseWriter, r *http.Request) {
	if !s.authOK(r) {
		http.Error(w, "unauthorized", http.StatusForbidden)
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 64<<20)

	switch r.URL.Path {
	case "/api/state":
		if r.Method == http.MethodGet {
			writeJSON(w, s.app.loadState())
			return
		}
		if r.Method == http.MethodPost {
			var state map[string]interface{}
			if err := json.NewDecoder(r.Body).Decode(&state); err != nil {
				writeJSON(w, map[string]bool{"ok": false})
				return
			}
			ok := s.app.saveState(state)
			writeJSON(w, map[string]bool{"ok": ok})
			return
		}
	case "/api/fonts":
		writeJSON(w, s.app.getFonts())
		return
	case "/api/export/save":
		var req saveExportRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeJSON(w, map[string]interface{}{"canceled": false, "error": err.Error()})
			return
		}
		writeJSON(w, s.app.handleSaveExport(req))
		return
	case "/api/export/copy-png":
		var req copyPngRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeJSON(w, map[string]interface{}{"ok": false, "error": err.Error()})
			return
		}
		writeJSON(w, s.app.handleCopyPng(req))
		return
	case "/api/file/open":
		var req struct {
			Filters []fileFilter `json:"filters"`
		}
		_ = json.NewDecoder(r.Body).Decode(&req)
		filePath, canceled := s.app.runOnUI(func(hwnd uintptr) (string, bool) {
			return showOpenDialog(hwnd, "打开文件", req.Filters)
		})
		if canceled || filePath == "" {
			writeJSON(w, map[string]interface{}{"canceled": true})
			return
		}
		data, err := os.ReadFile(filePath)
		if err != nil {
			writeJSON(w, map[string]interface{}{"canceled": false, "error": err.Error()})
			return
		}
		writeJSON(w, map[string]interface{}{"canceled": false, "filePath": filePath, "content": string(data)})
		return
	case "/api/file/save":
		var req struct {
			SuggestedName string       `json:"suggestedName"`
			Content       string       `json:"content"`
			Filters       []fileFilter `json:"filters"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeJSON(w, map[string]interface{}{"canceled": false, "error": err.Error()})
			return
		}
		defExt := ""
		if len(req.Filters) > 0 && len(req.Filters[0].Extensions) > 0 {
			defExt = req.Filters[0].Extensions[0]
		}
		filePath, canceled := s.app.runOnUI(func(hwnd uintptr) (string, bool) {
			return showSaveDialog(hwnd, "保存文件", s.app.getLastExportDir(), req.SuggestedName, defExt, req.Filters)
		})
		if canceled || filePath == "" {
			writeJSON(w, map[string]interface{}{"canceled": true})
			return
		}
		if err := os.WriteFile(filePath, []byte(req.Content), 0o644); err != nil {
			writeJSON(w, map[string]interface{}{"canceled": false, "error": err.Error()})
			return
		}
		writeJSON(w, map[string]interface{}{"canceled": false, "savedPath": filePath})
		return
	case "/api/shell/show":
		var req struct {
			FilePath string `json:"filePath"`
		}
		_ = json.NewDecoder(r.Body).Decode(&req)
		revealInExplorer(req.FilePath)
		writeJSON(w, map[string]bool{"ok": true})
		return
	}
	http.NotFound(w, r)
}
