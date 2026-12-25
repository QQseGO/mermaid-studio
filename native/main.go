//go:build windows

package main

import (
	_ "embed"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"syscall"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

//go:embed dist.zip
var embeddedDistZip []byte

const maxTextureDim = 16000.0

type saveExportRequest struct {
	Format          string  `json:"format"`
	SuggestedName   string  `json:"suggestedName"`
	Html            string  `json:"html"`
	SvgContent      string  `json:"svgContent"`
	Scale           float64 `json:"scale"`
	Quality         float64 `json:"quality"`
	Transparent     bool    `json:"transparent"`
	BackgroundColor string  `json:"backgroundColor"`
}

type copyPngRequest struct {
	Html            string  `json:"html"`
	Scale           float64 `json:"scale"`
	Transparent     bool    `json:"transparent"`
	BackgroundColor string  `json:"backgroundColor"`
}

type exportOutcome struct {
	data             []byte
	width            int
	height           int
	pixelWidth       int
	pixelHeight      int
	effectiveScale   float64
	clampedFromScale float64
	err              error
}

type activeExportJob struct {
	url             string
	isPdf           bool
	format          string
	scale           float64
	quality         int
	transparent     bool
	backgroundColor string
	done            chan exportOutcome
	finished        bool
}

type studioApp struct {
	mainHwnd   uintptr
	exportHwnd uintptr
	env        *coreWebView2Env
	mainCtrl   *coreWebView2Controller
	mainWv     *coreWebView2
	expCtrl    *coreWebView2Controller
	expWv      *coreWebView2
	expReady    bool
	expCreating bool
	expWaiters  []func(error)
	server      *localServer

	stateMu       sync.Mutex
	lastExportDir string
	fontsOnce     sync.Once
	cachedFonts   []string

	dispatchMu sync.Mutex
	dispatchQ  []func()

	exportMu   sync.Mutex
	currentJob *activeExportJob
	resetTimer *time.Timer
	startTime  time.Time
}

var globalApp *studioApp

func init() {
	runtime.LockOSThread()
}

func (a *studioApp) dispatch(fn func()) {
	a.dispatchMu.Lock()
	a.dispatchQ = append(a.dispatchQ, fn)
	a.dispatchMu.Unlock()
	procPostMessageW.Call(a.mainHwnd, wmAppDispatch, 0, 0)
}

func (a *studioApp) flushDispatch() {
	for {
		a.dispatchMu.Lock()
		if len(a.dispatchQ) == 0 {
			a.dispatchMu.Unlock()
			return
		}
		q := a.dispatchQ
		a.dispatchQ = nil
		a.dispatchMu.Unlock()
		for _, fn := range q {
			fn()
		}
	}
}

func (a *studioApp) runOnUI(fn func(hwnd uintptr) (string, bool)) (string, bool) {
	type res struct {
		path     string
		canceled bool
	}
	ch := make(chan res, 1)
	a.dispatch(func() {
		p, c := fn(a.mainHwnd)
		ch <- res{path: p, canceled: c}
	})
	r := <-ch
	return r.path, r.canceled
}

func (a *studioApp) statePath() string {
	appData := os.Getenv("APPDATA")
	if appData == "" {
		appData, _ = os.UserConfigDir()
	}
	return filepath.Join(appData, "mermaid-studio", "state.json")
}

func (a *studioApp) loadState() interface{} {
	data, err := os.ReadFile(a.statePath())
	if err != nil {
		return nil
	}
	var parsed map[string]interface{}
	if err := json.Unmarshal(data, &parsed); err != nil {
		return nil
	}
	if dir, ok := parsed["lastExportDir"].(string); ok {
		a.stateMu.Lock()
		a.lastExportDir = dir
		a.stateMu.Unlock()
	}
	return parsed
}

func (a *studioApp) saveState(state map[string]interface{}) bool {
	a.stateMu.Lock()
	dir := a.lastExportDir
	a.stateMu.Unlock()
	if state == nil {
		state = map[string]interface{}{}
	}
	state["lastExportDir"] = dir
	p := a.statePath()
	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		return false
	}
	b, err := json.MarshalIndent(state, "", "  ")
	if err != nil {
		return false
	}
	tmp := p + ".tmp"
	if err := os.WriteFile(tmp, b, 0o644); err != nil {
		return false
	}
	return os.Rename(tmp, p) == nil
}

func (a *studioApp) getLastExportDir() string {
	a.stateMu.Lock()
	defer a.stateMu.Unlock()
	if a.lastExportDir != "" {
		return a.lastExportDir
	}
	home, _ := os.UserHomeDir()
	dl := filepath.Join(home, "Downloads")
	if fi, err := os.Stat(dl); err == nil && fi.IsDir() {
		return dl
	}
	return home
}

func (a *studioApp) setLastExportDir(dir string) {
	a.stateMu.Lock()
	a.lastExportDir = dir
	a.stateMu.Unlock()
}

func (a *studioApp) getFonts() []string {
	a.fontsOnce.Do(func() {
		a.cachedFonts = listWindowsFonts()
	})
	return a.cachedFonts
}

func getFiltersForFormat(format string) []fileFilter {
	switch format {
	case "pdf":
		return []fileFilter{{Name: "PDF 矢量文档", Extensions: []string{"pdf"}}}
	case "png":
		return []fileFilter{{Name: "PNG 图片", Extensions: []string{"png"}}}
	case "jpg":
		return []fileFilter{{Name: "JPG 图片", Extensions: []string{"jpg", "jpeg"}}}
	case "webp":
		return []fileFilter{{Name: "WebP 图片", Extensions: []string{"webp"}}}
	case "svg":
		return []fileFilter{{Name: "SVG 矢量图", Extensions: []string{"svg"}}}
	default:
		return []fileFilter{{Name: "所有文件", Extensions: []string{"*"}}}
	}
}

func parseHexRGBA(hex string) (r, g, b int, a float64) {
	clean := strings.TrimPrefix(strings.TrimSpace(hex), "#")
	r, g, b, a = 255, 255, 255, 1.0
	if len(clean) == 3 {
		fmt.Sscanf(string([]byte{clean[0], clean[0], clean[1], clean[1], clean[2], clean[2]}), "%02x%02x%02x", &r, &g, &b)
		return
	}
	if len(clean) >= 6 {
		fmt.Sscanf(clean[:6], "%02x%02x%02x", &r, &g, &b)
		if len(clean) == 8 {
			var ai int
			fmt.Sscanf(clean[6:8], "%02x", &ai)
			a = float64(ai) / 255.0
		}
	}
	return
}

func (a *studioApp) notifyExportWaiters(err error) {
	waiters := a.expWaiters
	a.expWaiters = nil
	a.expCreating = false
	for _, w := range waiters {
		w(err)
	}
}

func (a *studioApp) cancelResetTimer() {
	if a.resetTimer != nil {
		a.resetTimer.Stop()
		a.resetTimer = nil
	}
}

func (a *studioApp) scheduleResetExportView() {
	a.cancelResetTimer()
	a.resetTimer = time.AfterFunc(800*time.Millisecond, func() {
		a.dispatch(func() {
			a.resetTimer = nil
			a.resetExportView()
		})
	})
}

func (a *studioApp) resetExportView() {
	if a.currentJob != nil || a.expWv == nil {
		return
	}
	a.expWv.callCDP("Emulation.clearDeviceMetricsOverride", "{}", func(string, error) {})
	a.expWv.callCDP("Emulation.setDefaultBackgroundColorOverride", "{}", func(string, error) {})
	if a.expCtrl != nil {
		a.expCtrl.setBounds(0, 0, 64, 64)
	}
	a.expWv.navigate("about:blank")
}

func (a *studioApp) ensureExportView(ready func(err error)) {
	if a.expReady && a.expWv != nil {
		ready(nil)
		return
	}
	a.expWaiters = append(a.expWaiters, ready)
	if a.expCreating {
		return
	}
	if a.env == nil {
		a.notifyExportWaiters(fmt.Errorf("WebView2 environment not ready"))
		return
	}
	a.expCreating = true
	a.env.createController(a.exportHwnd, func(ctrl *coreWebView2Controller, wv *coreWebView2, err error) {
		if err != nil {
			a.notifyExportWaiters(err)
			return
		}
		a.expCtrl = ctrl
		a.expWv = wv
		wv.configureSettings(false)
		ctrl.setBounds(0, 0, 1280, 720)
		// Keep visible on an off-screen tool window so Chromium's compositor always paints frames.
		ctrl.setVisible(true)
		wv.onNavCompleted(func(success bool) {
			job := a.currentJob
			if job == nil || job.finished {
				return
			}
			// Ignore stray NavigationCompleted events (e.g. an aborted about:blank idle reset).
			if job.url != "" {
				if src := a.expWv.getSource(); src != "" && src != job.url {
					return
				}
			}
			if !success {
				a.finishJob(exportOutcome{err: fmt.Errorf("导出页面加载失败")})
				return
			}
			// Wait for fonts & short settle delay, then report root rect via WebMessage.
			script := `(async () => {
				try {
					if (document.fonts && document.fonts.ready) { await document.fonts.ready; }
				} catch (e) {}
				setTimeout(() => {
					const root = document.getElementById('export-root');
					const r = root ? root.getBoundingClientRect() : { width: 800, height: 600 };
					window.chrome.webview.postMessage(JSON.stringify({
						type: 'measured',
						w: Math.max(16, Math.ceil(r.width)),
						h: Math.max(16, Math.ceil(r.height))
					}));
				}, 40);
			})()`
			a.expWv.executeScript(script)
		})
		wv.onWebMessage(func(raw string) {
			var msgObj struct {
				Type string `json:"type"`
				W    int    `json:"w"`
				H    int    `json:"h"`
			}
			if err := json.Unmarshal([]byte(raw), &msgObj); err != nil || msgObj.Type != "measured" {
				return
			}
			a.onExportMeasured(msgObj.W, msgObj.H)
		})
		a.expReady = true
		a.notifyExportWaiters(nil)
	})
}

func (a *studioApp) finishJob(out exportOutcome) {
	job := a.currentJob
	if job == nil || job.finished {
		return
	}
	job.finished = true
	a.currentJob = nil
	a.scheduleResetExportView()
	job.done <- out
}

func (a *studioApp) onExportMeasured(w, h int) {
	job := a.currentJob
	if job == nil || job.finished || a.expWv == nil {
		return
	}
	if w < 16 {
		w = 16
	}
	if h < 16 {
		h = 16
	}

	if job.isPdf {
		cssScript := fmt.Sprintf(`(() => {
			const s = document.createElement('style');
			s.textContent = %q;
			document.head.appendChild(s);
		})()`, fmt.Sprintf(`
			@page { size: %dpx %dpx; margin: 0 !important; }
			html, body { width: %dpx !important; height: %dpx !important; margin: 0 !important; padding: 0 !important; overflow: hidden !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
			#export-root { width: %dpx !important; height: %dpx !important; overflow: hidden !important; break-inside: avoid !important; page-break-inside: avoid !important; page-break-after: avoid !important; }
		`, w, h, w, h, w, h))
		a.expWv.executeScript(cssScript)
		time.AfterFunc(70*time.Millisecond, func() {
			a.dispatch(func() {
				if a.currentJob != job || job.finished {
					return
				}
				params, _ := json.Marshal(map[string]interface{}{
					"landscape":           false,
					"displayHeaderFooter": false,
					"printBackground":     true,
					"preferCSSPageSize":   true,
					"paperWidth":          math.Max(1.0, float64(w)/96.0),
					"paperHeight":         math.Max(1.0, float64(h)/96.0),
					"marginTop":           0,
					"marginBottom":        0,
					"marginLeft":          0,
					"marginRight":         0,
					"pageRanges":          "1",
				})
				a.expWv.callCDP("Page.printToPDF", string(params), func(resJSON string, err error) {
					if err != nil {
						a.finishJob(exportOutcome{err: err})
						return
					}
					var parsed struct {
						Data string `json:"data"`
					}
					if err := json.Unmarshal([]byte(resJSON), &parsed); err != nil || parsed.Data == "" {
						a.finishJob(exportOutcome{err: fmt.Errorf("PDF 生成结果为空")})
						return
					}
					pdfBytes, err := base64.StdEncoding.DecodeString(parsed.Data)
					if err != nil {
						a.finishJob(exportOutcome{err: err})
						return
					}
					a.finishJob(exportOutcome{
						data:           pdfBytes,
						width:          w,
						height:         h,
						pixelWidth:     w,
						pixelHeight:    h,
						effectiveScale: 1,
					})
				})
			})
		})
		return
	}

	// Raster export via CDP
	reqScale := job.scale
	if reqScale < 0.5 {
		reqScale = 2
	}
	if reqScale > 6 {
		reqScale = 6
	}
	maxDim := float64(w)
	if float64(h) > maxDim {
		maxDim = float64(h)
	}
	effScale := reqScale
	clampedFrom := 0.0
	if maxDim*reqScale > maxTextureDim {
		effScale = math.Max(0.5, math.Floor((maxTextureDim/maxDim)*100)/100)
		clampedFrom = reqScale
	}

	var bgParams string
	if job.transparent && job.format != "jpg" {
		bgParams = `{"color":{"r":0,"g":0,"b":0,"a":0}}`
	} else {
		r, g, b, al := parseHexRGBA(job.backgroundColor)
		bgParams = fmt.Sprintf(`{"color":{"r":%d,"g":%d,"b":%d,"a":%.3f}}`, r, g, b, al)
	}

	a.expWv.callCDP("Emulation.setDefaultBackgroundColorOverride", bgParams, func(_ string, err error) {
		if a.currentJob != job || job.finished {
			return
		}
		if err != nil {
			a.finishJob(exportOutcome{err: err})
			return
		}
		metrics, _ := json.Marshal(map[string]interface{}{
			"width":             w,
			"height":            h,
			"deviceScaleFactor": effScale,
			"mobile":            false,
		})
		a.expWv.callCDP("Emulation.setDeviceMetricsOverride", string(metrics), func(_ string, err error) {
			if a.currentJob != job || job.finished {
				return
			}
			if err != nil {
				a.finishJob(exportOutcome{err: err})
				return
			}
			time.AfterFunc(110*time.Millisecond, func() {
				a.dispatch(func() {
					if a.currentJob != job || job.finished {
						return
					}
					cdpFmt := job.format
					if cdpFmt == "jpg" {
						cdpFmt = "jpeg"
					}
					shotParams := map[string]interface{}{
						"format":                cdpFmt,
						"fromSurface":           true,
						"captureBeyondViewport": true,
						"clip": map[string]interface{}{
							"x":      0,
							"y":      0,
							"width":  w,
							"height": h,
							"scale":  1,
						},
					}
					if cdpFmt != "png" {
						q := job.quality
						if q < 10 {
							q = 92
						}
						if q > 100 {
							q = 100
						}
						shotParams["quality"] = q
					}
					pBytes, _ := json.Marshal(shotParams)
					a.expWv.callCDP("Page.captureScreenshot", string(pBytes), func(resJSON string, err error) {
						if err != nil {
							a.finishJob(exportOutcome{err: err})
							return
						}
						var parsed struct {
							Data string `json:"data"`
						}
						if err := json.Unmarshal([]byte(resJSON), &parsed); err != nil || parsed.Data == "" {
							a.finishJob(exportOutcome{err: fmt.Errorf("截图返回结果为空")})
							return
						}
						imgBytes, err := base64.StdEncoding.DecodeString(parsed.Data)
						if err != nil {
							a.finishJob(exportOutcome{err: err})
							return
						}
						a.finishJob(exportOutcome{
							data:             imgBytes,
							width:            w,
							height:           h,
							pixelWidth:       int(math.Round(float64(w) * effScale)),
							pixelHeight:      int(math.Round(float64(h) * effScale)),
							effectiveScale:   effScale,
							clampedFromScale: clampedFrom,
						})
					})
				})
			})
		})
	})
}

func (a *studioApp) runExport(html string, job *activeExportJob) exportOutcome {
	a.exportMu.Lock()
	defer a.exportMu.Unlock()

	jobId := a.server.registerExportHtml(html)
	defer a.server.removeExportHtml(jobId)

	job.url = fmt.Sprintf("%s/__export/%s", a.server.addr, jobId)
	job.done = make(chan exportOutcome, 1)
	a.dispatch(func() {
		a.cancelResetTimer()
		a.ensureExportView(func(err error) {
			if err != nil {
				job.done <- exportOutcome{err: err}
				return
			}
			a.currentJob = job
			if a.expCtrl != nil {
				a.expCtrl.setBounds(0, 0, 1280, 720)
			}
			a.expWv.navigate(job.url)
		})
	})

	select {
	case out := <-job.done:
		return out
	case <-time.After(30 * time.Second):
		a.dispatch(func() {
			if a.currentJob == job {
				a.currentJob = nil
				job.finished = true
				a.scheduleResetExportView()
			}
		})
		return exportOutcome{err: fmt.Errorf("导出渲染超时（请尝试降低倍率）")}
	}
}

func (a *studioApp) handleSaveExport(req saveExportRequest) map[string]interface{} {
	ext := strings.ToLower(strings.TrimSpace(req.Format))
	if ext == "" {
		ext = "pdf"
	}
	name := strings.TrimSpace(req.SuggestedName)
	if name == "" {
		name = "mermaid-diagram"
	}
	if !strings.HasSuffix(strings.ToLower(name), "."+ext) {
		name = name + "." + ext
	}

	savedPath, canceled := a.runOnUI(func(hwnd uintptr) (string, bool) {
		return showSaveDialog(hwnd, "导出 "+strings.ToUpper(ext), a.getLastExportDir(), name, ext, getFiltersForFormat(ext))
	})
	if canceled || savedPath == "" {
		return map[string]interface{}{"canceled": true}
	}
	a.setLastExportDir(filepath.Dir(savedPath))

	if ext == "svg" {
		b := []byte(req.SvgContent)
		if err := os.WriteFile(savedPath, b, 0o644); err != nil {
			return map[string]interface{}{"canceled": false, "error": err.Error()}
		}
		return map[string]interface{}{
			"canceled":  false,
			"savedPath": savedPath,
			"fileSize":  len(b),
		}
	}

	job := &activeExportJob{
		isPdf:           ext == "pdf",
		format:          ext,
		scale:           req.Scale,
		quality:         int(req.Quality),
		transparent:     req.Transparent,
		backgroundColor: req.BackgroundColor,
	}
	if job.backgroundColor == "" {
		job.backgroundColor = "#ffffff"
	}
	out := a.runExport(req.Html, job)
	if out.err != nil {
		return map[string]interface{}{"canceled": false, "error": out.err.Error()}
	}
	if err := os.WriteFile(savedPath, out.data, 0o644); err != nil {
		return map[string]interface{}{"canceled": false, "error": err.Error()}
	}
	res := map[string]interface{}{
		"canceled":       false,
		"savedPath":      savedPath,
		"width":          out.width,
		"height":         out.height,
		"pixelWidth":     out.pixelWidth,
		"pixelHeight":    out.pixelHeight,
		"effectiveScale": out.effectiveScale,
		"fileSize":       len(out.data),
	}
	if out.clampedFromScale > 0 {
		res["clampedFromScale"] = out.clampedFromScale
	}
	return res
}

func (a *studioApp) handleCopyPng(req copyPngRequest) map[string]interface{} {
	job := &activeExportJob{
		isPdf:           false,
		format:          "png",
		scale:           req.Scale,
		quality:         100,
		transparent:     req.Transparent,
		backgroundColor: req.BackgroundColor,
	}
	if job.backgroundColor == "" {
		job.backgroundColor = "#ffffff"
	}
	out := a.runExport(req.Html, job)
	if out.err != nil {
		return map[string]interface{}{"ok": false, "error": out.err.Error()}
	}
	clipErr := make(chan error, 1)
	a.dispatch(func() {
		clipErr <- writePngToClipboard(a.mainHwnd, out.data)
	})
	if err := <-clipErr; err != nil {
		return map[string]interface{}{"ok": false, "error": err.Error()}
	}
	res := map[string]interface{}{
		"ok":             true,
		"width":          out.width,
		"height":         out.height,
		"pixelWidth":     out.pixelWidth,
		"pixelHeight":    out.pixelHeight,
		"effectiveScale": out.effectiveScale,
	}
	if out.clampedFromScale > 0 {
		res["clampedFromScale"] = out.clampedFromScale
	}
	return res
}

func wndProc(hwnd, uMsg, wParam, lParam uintptr) uintptr {
	a := globalApp
	if a != nil && hwnd == a.mainHwnd {
		switch uMsg {
		case wmAppDispatch:
			a.flushDispatch()
			return 0
		case wmSize:
			if a.mainCtrl != nil {
				w, h := getClientSize(hwnd)
				a.mainCtrl.setBounds(0, 0, w, h)
			}
		case wmMove, wmMoving:
			if a.mainCtrl != nil {
				a.mainCtrl.notifyPosChanged()
			}
		case wmActivate:
			if wParam != waInactive && a.mainHwnd != 0 {
				procSetFocus.Call(a.mainHwnd)
			}
		case wmGetMinMaxInfo:
			mmi := (*minMaxInfo)(unsafe.Pointer(lParam))
			scale := getWindowScale(hwnd)
			mmi.ptMinTrackSize.x = int32(1080 * scale)
			mmi.ptMinTrackSize.y = int32(680 * scale)
			return 0
		case wmClose:
			a.cancelResetTimer()
			if a.currentJob != nil && !a.currentJob.finished {
				a.currentJob.finished = true
				a.currentJob.done <- exportOutcome{err: fmt.Errorf("窗口已关闭")}
				a.currentJob = nil
			}
			a.notifyExportWaiters(fmt.Errorf("窗口已关闭"))
			if a.expCtrl != nil {
				a.expCtrl.close()
			}
			if a.expWv != nil {
				a.expWv.release()
				a.expWv = nil
			}
			if a.expCtrl != nil {
				a.expCtrl.release()
				a.expCtrl = nil
			}
			if a.mainCtrl != nil {
				a.mainCtrl.close()
			}
			if a.mainWv != nil {
				a.mainWv.release()
				a.mainWv = nil
			}
			if a.mainCtrl != nil {
				a.mainCtrl.release()
				a.mainCtrl = nil
			}
			if a.env != nil {
				a.env.release()
				a.env = nil
			}
			if a.exportHwnd != 0 {
				procDestroyWindow.Call(a.exportHwnd)
				a.exportHwnd = 0
			}
			procDestroyWindow.Call(hwnd)
			return 0
		case wmDestroy:
			procPostQuitMessage.Call(0)
			return 0
		}
	}
	r, _, _ := procDefWindowProcW.Call(hwnd, uMsg, wParam, lParam)
	return r
}

func showErrorBox(title, body string) {
	uTitle, _ := windows.UTF16PtrFromString(title)
	uBody, _ := windows.UTF16PtrFromString(body)
	mb := user32.NewProc("MessageBoxW")
	mb.Call(0, uintptr(unsafe.Pointer(uBody)), uintptr(unsafe.Pointer(uTitle)), 0x10)
}

func main() {
	startTime := time.Now()
	enableDpiAwareness()
	procCoInitializeEx.Call(0, 2)
	defer procCoUninitialize.Call()

	assets, err := loadEmbeddedAssets(embeddedDistZip)
	if err != nil {
		showErrorBox("Mermaid Studio", "加载内置资源失败: "+err.Error())
		return
	}

	app := &studioApp{startTime: startTime}
	globalApp = app

	srv, err := startLocalServer(assets, app)
	if err != nil {
		showErrorBox("Mermaid Studio", "启动本地服务失败: "+err.Error())
		return
	}
	app.server = srv

	hInst, _, _ := procGetModuleHandleW.Call(0)
	bigIcon, smallIcon := loadAppIcons(hInst)
	cursor, _, _ := procLoadCursorW.Call(0, idcArrow)
	bgBrush, _, _ := procCreateSolidBrush.Call(0x00F6F4F3) // BGR for #f3f4f6

	className, _ := windows.UTF16PtrFromString("MermaidStudioMainWnd")
	wc := wndClassExW{
		cbSize:        uint32(unsafe.Sizeof(wndClassExW{})),
		lpfnWndProc:   syscall.NewCallback(wndProc),
		hInstance:     hInst,
		hIcon:         bigIcon,
		hIconSm:       smallIcon,
		hCursor:       cursor,
		hbrBackground: bgBrush,
		lpszClassName: className,
	}
	procRegisterClassExW.Call(uintptr(unsafe.Pointer(&wc)))

	// Initial window size centered on primary monitor
	sx, _, _ := procGetSystemMetrics.Call(smCxScreen)
	sy, _, _ := procGetSystemMetrics.Call(smCyScreen)
	winW := int32(1460)
	winH := int32(920)
	if int32(sx) > 0 && winW > int32(sx)-80 {
		winW = int32(sx) - 80
	}
	if int32(sy) > 0 && winH > int32(sy)-80 {
		winH = int32(sy) - 80
	}
	posX := (int32(sx) - winW) / 2
	posY := (int32(sy) - winH) / 2
	if posX < 0 {
		posX = 20
	}
	if posY < 0 {
		posY = 20
	}

	titlePtr, _ := windows.UTF16PtrFromString("Mermaid Studio")
	hwnd, _, _ := procCreateWindowExW.Call(
		0,
		uintptr(unsafe.Pointer(className)),
		uintptr(unsafe.Pointer(titlePtr)),
		wsOverlappedWindow|wsClipChildren,
		uintptr(posX), uintptr(posY), uintptr(winW), uintptr(winH),
		0, 0, hInst, 0,
	)
	if hwnd == 0 {
		showErrorBox("Mermaid Studio", "创建主窗口失败")
		return
	}
	app.mainHwnd = hwnd
	if bigIcon != 0 {
		procSendMessageW.Call(hwnd, wmSetIcon, iconBig, bigIcon)
	}
	if smallIcon != 0 {
		procSendMessageW.Call(hwnd, wmSetIcon, iconSmall, smallIcon)
	}

	// Hidden off-screen host window for zero-flicker PDF / Raster CDP export
	expTitle, _ := windows.UTF16PtrFromString("MSExportHost")
	offX := int32(-32000)
	expHwnd, _, _ := procCreateWindowExW.Call(
		wsExToolWindow|wsExNoActivate,
		uintptr(unsafe.Pointer(className)),
		uintptr(unsafe.Pointer(expTitle)),
		wsPopup,
		uintptr(offX),
		uintptr(offX),
		1280, 720,
		0, 0, hInst, 0,
	)
	app.exportHwnd = expHwnd
	procShowWindow.Call(expHwnd, swShowNoActivate)

	procShowWindow.Call(hwnd, swShow)
	procUpdateWindow.Call(hwnd)

	// Reuse persistent WebView2 profile under %LOCALAPPDATA% for ultra-fast warm starts
	localData := os.Getenv("LOCALAPPDATA")
	if localData == "" {
		localData, _ = os.UserCacheDir()
	}
	wvDataDir := filepath.Join(localData, "MermaidStudio", "WebView2")
	_ = os.MkdirAll(wvDataDir, 0o755)

	err = createEnv(wvDataDir, func(env *coreWebView2Env, err error) {
		if err != nil {
			showErrorBox("Mermaid Studio", "需要系统已安装 Microsoft Edge WebView2 运行时。\n错误详情: "+err.Error())
			procPostQuitMessage.Call(1)
			return
		}
		app.env = env
		env.createController(hwnd, func(ctrl *coreWebView2Controller, wv *coreWebView2, err error) {
			if err != nil {
				showErrorBox("Mermaid Studio", "初始化 WebView2 视图失败: "+err.Error())
				procPostQuitMessage.Call(1)
				return
			}
			app.mainCtrl = ctrl
			app.mainWv = wv
			wv.configureSettings(os.Getenv("MS_DEBUG") == "1")
			w, h := getClientSize(hwnd)
			ctrl.setBounds(0, 0, w, h)
			ctrl.setVisible(true)
			wv.onNavCompleted(func(_ bool) {
				if logFile := os.Getenv("MS_BENCH_LOG"); logFile != "" {
					_ = os.WriteFile(logFile, []byte(fmt.Sprintf("nav_completed_ms=%d\n", time.Since(app.startTime).Milliseconds())), 0o644)
				}
				// Warm up hidden export WebView2 on idle so the first export feels instantaneous.
				time.AfterFunc(1200*time.Millisecond, func() {
					app.dispatch(func() {
						if !app.expReady {
							app.ensureExportView(func(error) {})
						}
					})
				})
			})
			wv.navigate(srv.addr + "/")
		})
	})
	if err != nil {
		showErrorBox("Mermaid Studio", "初始化 WebView2 失败: "+err.Error())
		return
	}

	var m msg
	for {
		r, _, _ := procGetMessageW.Call(uintptr(unsafe.Pointer(&m)), 0, 0, 0)
		if r == 0 || int32(r) == -1 {
			break
		}
		procTranslateMessage.Call(uintptr(unsafe.Pointer(&m)))
		procDispatchMessageW.Call(uintptr(unsafe.Pointer(&m)))
	}
	_ = srv.httpServer.Close()
}
