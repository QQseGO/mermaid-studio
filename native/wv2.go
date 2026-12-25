//go:build windows

package main

import (
	"fmt"
	"sync"
	"syscall"
	"unsafe"

	"github.com/jchv/go-webview2/webviewloader"
	"golang.org/x/sys/windows"
)

type comProc uintptr

func (p comProc) call(args ...uintptr) uintptr {
	r, _, _ := syscall.SyscallN(uintptr(p), args...)
	return r
}

func newComProc(fn interface{}) comProc {
	return comProc(syscall.NewCallback(fn))
}

type iUnknownVtbl struct {
	queryInterface comProc
	addRef         comProc
	release        comProc
}

type eventRegistrationToken struct {
	value int64
}

type coreWebView2EnvVtbl struct {
	iUnknownVtbl
	createCoreWebView2Controller     comProc
	createWebResourceResponse        comProc
	getBrowserVersionString          comProc
	addNewBrowserVersionAvailable    comProc
	removeNewBrowserVersionAvailable comProc
}

type coreWebView2Env struct {
	vtbl *coreWebView2EnvVtbl
}

type coreWebView2ControllerVtbl struct {
	iUnknownVtbl
	getIsVisible                      comProc
	putIsVisible                      comProc
	getBounds                         comProc
	putBounds                         comProc
	getZoomFactor                     comProc
	putZoomFactor                     comProc
	addZoomFactorChanged              comProc
	removeZoomFactorChanged           comProc
	setBoundsAndZoomFactor            comProc
	moveFocus                         comProc
	addMoveFocusRequested             comProc
	removeMoveFocusRequested          comProc
	addGotFocus                       comProc
	removeGotFocus                    comProc
	addLostFocus                      comProc
	removeLostFocus                   comProc
	addAcceleratorKeyPressed          comProc
	removeAcceleratorKeyPressed       comProc
	getParentWindow                   comProc
	putParentWindow                   comProc
	notifyParentWindowPositionChanged comProc
	close                             comProc
	getCoreWebView2                   comProc
}

type coreWebView2Controller struct {
	vtbl *coreWebView2ControllerVtbl
}

type coreWebView2SettingsVtbl struct {
	iUnknownVtbl
	getIsScriptEnabled                  comProc
	putIsScriptEnabled                  comProc
	getIsWebMessageEnabled              comProc
	putIsWebMessageEnabled              comProc
	getAreDefaultScriptDialogsEnabled   comProc
	putAreDefaultScriptDialogsEnabled   comProc
	getIsStatusBarEnabled               comProc
	putIsStatusBarEnabled               comProc
	getAreDevToolsEnabled               comProc
	putAreDevToolsEnabled               comProc
	getAreDefaultContextMenusEnabled    comProc
	putAreDefaultContextMenusEnabled    comProc
}

type coreWebView2Settings struct {
	vtbl *coreWebView2SettingsVtbl
}

type coreWebView2Vtbl struct {
	iUnknownVtbl
	getSettings                            comProc
	getSource                              comProc
	navigate                               comProc
	navigateToString                       comProc
	addNavigationStarting                  comProc
	removeNavigationStarting               comProc
	addContentLoading                      comProc
	removeContentLoading                   comProc
	addSourceChanged                       comProc
	removeSourceChanged                    comProc
	addHistoryChanged                      comProc
	removeHistoryChanged                   comProc
	addNavigationCompleted                 comProc
	removeNavigationCompleted              comProc
	addFrameNavigationStarting             comProc
	removeFrameNavigationStarting          comProc
	addFrameNavigationCompleted            comProc
	removeFrameNavigationCompleted         comProc
	addScriptDialogOpening                 comProc
	removeScriptDialogOpening              comProc
	addPermissionRequested                 comProc
	removePermissionRequested              comProc
	addProcessFailed                       comProc
	removeProcessFailed                    comProc
	addScriptToExecuteOnDocumentCreated    comProc
	removeScriptToExecuteOnDocumentCreated comProc
	executeScript                          comProc
	capturePreview                         comProc
	reload                                 comProc
	postWebMessageAsJSON                   comProc
	postWebMessageAsString                 comProc
	addWebMessageReceived                  comProc
	removeWebMessageReceived               comProc
	callDevToolsProtocolMethod             comProc
}

type coreWebView2 struct {
	vtbl *coreWebView2Vtbl
}

type webMessageArgsVtbl struct {
	iUnknownVtbl
	getSource                comProc
	getWebMessageAsJSON      comProc
	tryGetWebMessageAsString comProc
}

type webMessageArgs struct {
	vtbl *webMessageArgsVtbl
}

type navCompletedArgsVtbl struct {
	iUnknownVtbl
	getIsSuccess      comProc
	getWebErrorStatus comProc
	getNavigationID   comProc
}

type navCompletedArgs struct {
	vtbl *navCompletedArgsVtbl
}

type handlerVtbl struct {
	iUnknownVtbl
	invoke comProc
}

// Keep callback structs alive until WebView2 finishes invoking them.
var (
	handlerMu      sync.Mutex
	activeHandlers = map[uintptr]interface{}{}
)

func pinHandler(ptr uintptr, h interface{}) {
	handlerMu.Lock()
	activeHandlers[ptr] = h
	handlerMu.Unlock()
}

func unpinHandler(ptr uintptr) {
	handlerMu.Lock()
	delete(activeHandlers, ptr)
	handlerMu.Unlock()
}

type envCompletedHandler struct {
	vtbl *handlerVtbl
	cb   func(hr uintptr, env *coreWebView2Env)
}

var envCompletedVtbl = handlerVtbl{
	iUnknownVtbl: iUnknownVtbl{
		queryInterface: newComProc(func(this, refiid, obj uintptr) uintptr { return 0 }),
		addRef:         newComProc(func(this uintptr) uintptr { return 1 }),
		release:        newComProc(func(this uintptr) uintptr { return 1 }),
	},
	invoke: newComProc(func(this, hr uintptr, env *coreWebView2Env) uintptr {
		h := (*envCompletedHandler)(unsafe.Pointer(this))
		unpinHandler(this)
		if h.cb != nil {
			h.cb(hr, env)
		}
		return 0
	}),
}

type ctrlCompletedHandler struct {
	vtbl *handlerVtbl
	cb   func(hr uintptr, ctrl *coreWebView2Controller)
}

var ctrlCompletedVtbl = handlerVtbl{
	iUnknownVtbl: iUnknownVtbl{
		queryInterface: newComProc(func(this, refiid, obj uintptr) uintptr { return 0 }),
		addRef:         newComProc(func(this uintptr) uintptr { return 1 }),
		release:        newComProc(func(this uintptr) uintptr { return 1 }),
	},
	invoke: newComProc(func(this, hr uintptr, ctrl *coreWebView2Controller) uintptr {
		h := (*ctrlCompletedHandler)(unsafe.Pointer(this))
		unpinHandler(this)
		if h.cb != nil {
			h.cb(hr, ctrl)
		}
		return 0
	}),
}

type cdpCompletedHandler struct {
	vtbl *handlerVtbl
	cb   func(hr uintptr, jsonRes string)
}

var cdpCompletedVtbl = handlerVtbl{
	iUnknownVtbl: iUnknownVtbl{
		queryInterface: newComProc(func(this, refiid, obj uintptr) uintptr { return 0 }),
		addRef:         newComProc(func(this uintptr) uintptr { return 1 }),
		release:        newComProc(func(this uintptr) uintptr { return 1 }),
	},
	invoke: newComProc(func(this, hr uintptr, resultPtr *uint16) uintptr {
		h := (*cdpCompletedHandler)(unsafe.Pointer(this))
		unpinHandler(this)
		res := ""
		if resultPtr != nil {
			res = windows.UTF16PtrToString(resultPtr)
		}
		if h.cb != nil {
			h.cb(hr, res)
		}
		return 0
	}),
}

type navCompletedHandler struct {
	vtbl *handlerVtbl
	cb   func(success bool)
}

var navCompletedVtbl = handlerVtbl{
	iUnknownVtbl: iUnknownVtbl{
		queryInterface: newComProc(func(this, refiid, obj uintptr) uintptr { return 0 }),
		addRef:         newComProc(func(this uintptr) uintptr { return 1 }),
		release:        newComProc(func(this uintptr) uintptr { return 1 }),
	},
	invoke: newComProc(func(this, sender uintptr, args *navCompletedArgs) uintptr {
		h := (*navCompletedHandler)(unsafe.Pointer(this))
		ok := true
		if args != nil {
			var b int32
			args.vtbl.getIsSuccess.call(uintptr(unsafe.Pointer(args)), uintptr(unsafe.Pointer(&b)))
			ok = b != 0
		}
		if h.cb != nil {
			h.cb(ok)
		}
		return 0
	}),
}

type webMsgHandler struct {
	vtbl *handlerVtbl
	cb   func(msg string)
}

var webMsgVtbl = handlerVtbl{
	iUnknownVtbl: iUnknownVtbl{
		queryInterface: newComProc(func(this, refiid, obj uintptr) uintptr { return 0 }),
		addRef:         newComProc(func(this uintptr) uintptr { return 1 }),
		release:        newComProc(func(this uintptr) uintptr { return 1 }),
	},
	invoke: newComProc(func(this, sender uintptr, args *webMessageArgs) uintptr {
		h := (*webMsgHandler)(unsafe.Pointer(this))
		if args != nil {
			var ptr *uint16
			args.vtbl.tryGetWebMessageAsString.call(uintptr(unsafe.Pointer(args)), uintptr(unsafe.Pointer(&ptr)))
			if ptr != nil {
				s := windows.UTF16PtrToString(ptr)
				windows.CoTaskMemFree(unsafe.Pointer(ptr))
				if h.cb != nil {
					h.cb(s)
				}
			}
		}
		return 0
	}),
}

func createEnv(dataPath string, cb func(env *coreWebView2Env, err error)) error {
	h := &envCompletedHandler{
		vtbl: &envCompletedVtbl,
		cb: func(hr uintptr, env *coreWebView2Env) {
			if int32(hr) < 0 || env == nil {
				cb(nil, fmt.Errorf("CreateCoreWebView2Environment failed: 0x%08X", uint32(hr)))
				return
			}
			env.vtbl.addRef.call(uintptr(unsafe.Pointer(env)))
			cb(env, nil)
		},
	}
	pinHandler(uintptr(unsafe.Pointer(h)), h)
	dp, err := windows.UTF16PtrFromString(dataPath)
	if err != nil {
		unpinHandler(uintptr(unsafe.Pointer(h)))
		return err
	}
	hr, err := webviewloader.CreateCoreWebView2EnvironmentWithOptions(nil, dp, 0, uintptr(unsafe.Pointer(h)))
	if err != nil {
		unpinHandler(uintptr(unsafe.Pointer(h)))
		return err
	}
	if int32(hr) < 0 {
		unpinHandler(uintptr(unsafe.Pointer(h)))
		return fmt.Errorf("WebView2Loader HRESULT: 0x%08X", uint32(hr))
	}
	return nil
}

func (e *coreWebView2Env) createController(hwnd uintptr, cb func(ctrl *coreWebView2Controller, wv *coreWebView2, err error)) {
	h := &ctrlCompletedHandler{
		vtbl: &ctrlCompletedVtbl,
		cb: func(hr uintptr, ctrl *coreWebView2Controller) {
			if int32(hr) < 0 || ctrl == nil {
				cb(nil, nil, fmt.Errorf("CreateCoreWebView2Controller failed: 0x%08X", uint32(hr)))
				return
			}
			ctrl.vtbl.addRef.call(uintptr(unsafe.Pointer(ctrl)))
			var wv *coreWebView2
			ctrl.vtbl.getCoreWebView2.call(uintptr(unsafe.Pointer(ctrl)), uintptr(unsafe.Pointer(&wv)))
			if wv != nil {
				wv.vtbl.addRef.call(uintptr(unsafe.Pointer(wv)))
			}
			cb(ctrl, wv, nil)
		},
	}
	pinHandler(uintptr(unsafe.Pointer(h)), h)
	hr := e.vtbl.createCoreWebView2Controller.call(uintptr(unsafe.Pointer(e)), hwnd, uintptr(unsafe.Pointer(h)))
	if int32(hr) < 0 {
		unpinHandler(uintptr(unsafe.Pointer(h)))
		cb(nil, nil, fmt.Errorf("CreateCoreWebView2Controller invoke HRESULT: 0x%08X", uint32(hr)))
	}
}

func (e *coreWebView2Env) release() {
	if e != nil && e.vtbl != nil {
		e.vtbl.release.call(uintptr(unsafe.Pointer(e)))
	}
}

func (c *coreWebView2Controller) setBounds(x, y, w, h int32) {
	rc := rect{left: x, top: y, right: x + w, bottom: y + h}
	c.vtbl.putBounds.call(uintptr(unsafe.Pointer(c)), uintptr(unsafe.Pointer(&rc)))
}

func (c *coreWebView2Controller) setVisible(v bool) {
	var b uintptr
	if v {
		b = 1
	}
	c.vtbl.putIsVisible.call(uintptr(unsafe.Pointer(c)), b)
}

func (c *coreWebView2Controller) notifyPosChanged() {
	c.vtbl.notifyParentWindowPositionChanged.call(uintptr(unsafe.Pointer(c)))
}

func (c *coreWebView2Controller) close() {
	c.vtbl.close.call(uintptr(unsafe.Pointer(c)))
}

func (c *coreWebView2Controller) release() {
	if c != nil && c.vtbl != nil {
		c.vtbl.release.call(uintptr(unsafe.Pointer(c)))
	}
}

func (w *coreWebView2) release() {
	if w != nil && w.vtbl != nil {
		w.vtbl.release.call(uintptr(unsafe.Pointer(w)))
	}
}

func (w *coreWebView2) navigate(url string) {
	u, _ := windows.UTF16PtrFromString(url)
	w.vtbl.navigate.call(uintptr(unsafe.Pointer(w)), uintptr(unsafe.Pointer(u)))
}

func (w *coreWebView2) getSource() string {
	if w == nil || w.vtbl == nil {
		return ""
	}
	var ptr *uint16
	hr := w.vtbl.getSource.call(uintptr(unsafe.Pointer(w)), uintptr(unsafe.Pointer(&ptr)))
	if int32(hr) < 0 || ptr == nil {
		if ptr != nil {
			windows.CoTaskMemFree(unsafe.Pointer(ptr))
		}
		return ""
	}
	s := windows.UTF16PtrToString(ptr)
	windows.CoTaskMemFree(unsafe.Pointer(ptr))
	return s
}

func (w *coreWebView2) executeScript(script string) {
	u, _ := windows.UTF16PtrFromString(script)
	w.vtbl.executeScript.call(uintptr(unsafe.Pointer(w)), uintptr(unsafe.Pointer(u)), 0)
}

func (w *coreWebView2) callCDP(method, paramsJSON string, cb func(resJSON string, err error)) {
	h := &cdpCompletedHandler{
		vtbl: &cdpCompletedVtbl,
		cb: func(hr uintptr, jsonRes string) {
			if int32(hr) < 0 {
				cb("", fmt.Errorf("CDP %s failed: 0x%08X %s", method, uint32(hr), jsonRes))
				return
			}
			cb(jsonRes, nil)
		},
	}
	pinHandler(uintptr(unsafe.Pointer(h)), h)
	m, _ := windows.UTF16PtrFromString(method)
	p, _ := windows.UTF16PtrFromString(paramsJSON)
	hr := w.vtbl.callDevToolsProtocolMethod.call(
		uintptr(unsafe.Pointer(w)),
		uintptr(unsafe.Pointer(m)),
		uintptr(unsafe.Pointer(p)),
		uintptr(unsafe.Pointer(h)),
	)
	if int32(hr) < 0 {
		unpinHandler(uintptr(unsafe.Pointer(h)))
		cb("", fmt.Errorf("CDP %s invoke HRESULT: 0x%08X", method, uint32(hr)))
	}
}

func (w *coreWebView2) onNavCompleted(cb func(success bool)) {
	h := &navCompletedHandler{vtbl: &navCompletedVtbl, cb: cb}
	pinHandler(uintptr(unsafe.Pointer(h)), h)
	var tok eventRegistrationToken
	w.vtbl.addNavigationCompleted.call(uintptr(unsafe.Pointer(w)), uintptr(unsafe.Pointer(h)), uintptr(unsafe.Pointer(&tok)))
}

func (w *coreWebView2) onWebMessage(cb func(msg string)) {
	h := &webMsgHandler{vtbl: &webMsgVtbl, cb: cb}
	pinHandler(uintptr(unsafe.Pointer(h)), h)
	var tok eventRegistrationToken
	w.vtbl.addWebMessageReceived.call(uintptr(unsafe.Pointer(w)), uintptr(unsafe.Pointer(h)), uintptr(unsafe.Pointer(&tok)))
}

func (w *coreWebView2) configureSettings(devTools bool) {
	var s *coreWebView2Settings
	w.vtbl.getSettings.call(uintptr(unsafe.Pointer(w)), uintptr(unsafe.Pointer(&s)))
	if s == nil {
		return
	}
	var dt uintptr
	if devTools {
		dt = 1
	}
	s.vtbl.putIsStatusBarEnabled.call(uintptr(unsafe.Pointer(s)), 0)
	s.vtbl.putAreDevToolsEnabled.call(uintptr(unsafe.Pointer(s)), dt)
	s.vtbl.putAreDefaultContextMenusEnabled.call(uintptr(unsafe.Pointer(s)), dt)
	s.vtbl.release.call(uintptr(unsafe.Pointer(s)))
}
