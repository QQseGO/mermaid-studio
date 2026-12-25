//go:build windows

package main

import (
	"bytes"
	"encoding/binary"
	"errors"
	"fmt"
	"image/png"
	"os/exec"
	"path/filepath"
	"sort"
	"strings"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
)

var (
	user32   = windows.NewLazySystemDLL("user32.dll")
	kernel32 = windows.NewLazySystemDLL("kernel32.dll")
	comdlg32 = windows.NewLazySystemDLL("comdlg32.dll")
	ole32    = windows.NewLazySystemDLL("ole32.dll")
	gdi32    = windows.NewLazySystemDLL("gdi32.dll")

	procRegisterClassExW              = user32.NewProc("RegisterClassExW")
	procCreateWindowExW               = user32.NewProc("CreateWindowExW")
	procDefWindowProcW                = user32.NewProc("DefWindowProcW")
	procDestroyWindow                 = user32.NewProc("DestroyWindow")
	procShowWindow                    = user32.NewProc("ShowWindow")
	procUpdateWindow                  = user32.NewProc("UpdateWindow")
	procGetMessageW                   = user32.NewProc("GetMessageW")
	procTranslateMessage              = user32.NewProc("TranslateMessage")
	procDispatchMessageW              = user32.NewProc("DispatchMessageW")
	procPostMessageW                  = user32.NewProc("PostMessageW")
	procPostQuitMessage               = user32.NewProc("PostQuitMessage")
	procGetClientRect                 = user32.NewProc("GetClientRect")
	procGetSystemMetrics              = user32.NewProc("GetSystemMetrics")
	procLoadCursorW                   = user32.NewProc("LoadCursorW")
	procLoadImageW                    = user32.NewProc("LoadImageW")
	procSendMessageW                  = user32.NewProc("SendMessageW")
	procSetProcessDpiAwarenessContext = user32.NewProc("SetProcessDpiAwarenessContext")
	procOpenClipboard                 = user32.NewProc("OpenClipboard")
	procCloseClipboard                = user32.NewProc("CloseClipboard")
	procEmptyClipboard                = user32.NewProc("EmptyClipboard")
	procSetClipboardData              = user32.NewProc("SetClipboardData")
	procRegisterClipboardFormatW      = user32.NewProc("RegisterClipboardFormatW")
	procGetDpiForWindow               = user32.NewProc("GetDpiForWindow")
	procSetFocus                      = user32.NewProc("SetFocus")

	procGetModuleHandleW = kernel32.NewProc("GetModuleHandleW")
	procGlobalAlloc      = kernel32.NewProc("GlobalAlloc")
	procGlobalLock       = kernel32.NewProc("GlobalLock")
	procGlobalUnlock     = kernel32.NewProc("GlobalUnlock")
	procGlobalFree       = kernel32.NewProc("GlobalFree")

	procGetOpenFileNameW = comdlg32.NewProc("GetOpenFileNameW")
	procGetSaveFileNameW = comdlg32.NewProc("GetSaveFileNameW")

	procCoInitializeEx   = ole32.NewProc("CoInitializeEx")
	procCoUninitialize   = ole32.NewProc("CoUninitialize")
	procCreateSolidBrush = gdi32.NewProc("CreateSolidBrush")
)

const (
	wsOverlappedWindow = 0x00CF0000
	wsClipChildren     = 0x02000000
	wsPopup            = 0x80000000
	wsExToolWindow     = 0x00000080
	wsExNoActivate     = 0x08000000

	swShow           = 5
	swShowNoActivate = 4
	swHide           = 0

	wmDestroy       = 0x0002
	wmMove          = 0x0003
	wmSize          = 0x0005
	wmActivate      = 0x0006
	wmClose         = 0x0010
	wmGetMinMaxInfo = 0x0024
	wmMoving        = 0x0216
	wmSetIcon       = 0x0080
	wmAppDispatch   = 0x8001

	waInactive = 0
	iconSmall  = 0
	iconBig    = 1
	imageIcon  = 1
	lrShared   = 0x00008000

	idcArrow = 32512

	smCxScreen = 0
	smCyScreen = 1

	cfDib        = 8
	gmemMoveable = 0x0002

	ofnOverwritePrompt = 0x00000002
	ofnNoChangeDir     = 0x00000008
	ofnPathMustExist   = 0x00000800
	ofnFileMustExist   = 0x00001000
	ofnExplorer        = 0x00080000

	dpiAwarenessContextPerMonitorAwareV2 = ^uintptr(3) // (DPI_AWARENESS_CONTEXT)-4
)

type wndClassExW struct {
	cbSize        uint32
	style         uint32
	lpfnWndProc   uintptr
	cbClsExtra    int32
	cbWndExtra    int32
	hInstance     uintptr
	hIcon         uintptr
	hCursor       uintptr
	hbrBackground uintptr
	lpszMenuName  *uint16
	lpszClassName *uint16
	hIconSm       uintptr
}

type rect struct {
	left   int32
	top    int32
	right  int32
	bottom int32
}

type point struct {
	x int32
	y int32
}

type msg struct {
	hwnd    uintptr
	message uint32
	wParam  uintptr
	lParam  uintptr
	time    uint32
	pt      point
}

type minMaxInfo struct {
	ptReserved     point
	ptMaxSize      point
	ptMaxPosition  point
	ptMinTrackSize point
	ptMaxTrackSize point
}

type openFileNameW struct {
	lStructSize       uint32
	hwndOwner         uintptr
	hInstance         uintptr
	lpstrFilter       *uint16
	lpstrCustomFilter *uint16
	nMaxCustFilter    uint32
	nFilterIndex      uint32
	lpstrFile         *uint16
	nMaxFile          uint32
	lpstrFileTitle    *uint16
	nMaxFileTitle     uint32
	lpstrInitialDir   *uint16
	lpstrTitle        *uint16
	flags             uint32
	nFileOffset       uint16
	nFileExtension    uint16
	lpstrDefExt       *uint16
	lCustData         uintptr
	lpfnHook          uintptr
	lpTemplateName    *uint16
	pvReserved        uintptr
	dwReserved        uint32
	flagsEx           uint32
}

func enableDpiAwareness() {
	if procSetProcessDpiAwarenessContext.Find() == nil {
		procSetProcessDpiAwarenessContext.Call(dpiAwarenessContextPerMonitorAwareV2)
	}
}

func getWindowScale(hwnd uintptr) float64 {
	if procGetDpiForWindow.Find() == nil && hwnd != 0 {
		dpi, _, _ := procGetDpiForWindow.Call(hwnd)
		if dpi > 0 {
			return float64(dpi) / 96.0
		}
	}
	return 1.0
}

func loadAppIcons(hInst uintptr) (bigIcon, smallIcon uintptr) {
	if hInst == 0 {
		return 0, 0
	}
	// Resource ID 1 from winres .syso
	bigIcon, _, _ = procLoadImageW.Call(hInst, 1, imageIcon, 64, 64, lrShared)
	smallIcon, _, _ = procLoadImageW.Call(hInst, 1, imageIcon, 16, 16, lrShared)
	return bigIcon, smallIcon
}

func getClientSize(hwnd uintptr) (w, h int32) {
	var rc rect
	procGetClientRect.Call(hwnd, uintptr(unsafe.Pointer(&rc)))
	return rc.right - rc.left, rc.bottom - rc.top
}

type fileFilter struct {
	Name       string   `json:"name"`
	Extensions []string `json:"extensions"`
}

func buildFilterUTF16(filters []fileFilter) []uint16 {
	var buf []uint16
	if len(filters) == 0 {
		filters = []fileFilter{{Name: "所有文件", Extensions: []string{"*"}}}
	}
	for _, f := range filters {
		patterns := make([]string, 0, len(f.Extensions))
		for _, ext := range f.Extensions {
			e := strings.TrimPrefix(strings.TrimSpace(ext), ".")
			if e == "" {
				continue
			}
			patterns = append(patterns, "*."+e)
		}
		if len(patterns) == 0 {
			patterns = []string{"*.*"}
		}
		pat := strings.Join(patterns, ";")
		label := fmt.Sprintf("%s (%s)", f.Name, pat)
		u1, _ := windows.UTF16FromString(label)
		u2, _ := windows.UTF16FromString(pat)
		buf = append(buf, u1...)
		buf = append(buf, u2...)
	}
	buf = append(buf, 0)
	return buf
}

func showSaveDialog(owner uintptr, title, defaultDir, defaultName, defExt string, filters []fileFilter) (string, bool) {
	fileBuf := make([]uint16, 32768)
	if defaultName != "" {
		u, _ := windows.UTF16FromString(defaultName)
		copy(fileBuf, u)
	}
	fltBuf := buildFilterUTF16(filters)

	var ofn openFileNameW
	ofn.lStructSize = uint32(unsafe.Sizeof(ofn))
	ofn.hwndOwner = owner
	ofn.lpstrFilter = &fltBuf[0]
	ofn.nFilterIndex = 1
	ofn.lpstrFile = &fileBuf[0]
	ofn.nMaxFile = uint32(len(fileBuf))
	ofn.flags = ofnOverwritePrompt | ofnNoChangeDir | ofnPathMustExist | ofnExplorer

	if defaultDir != "" {
		ofn.lpstrInitialDir, _ = windows.UTF16PtrFromString(defaultDir)
	}
	if title != "" {
		ofn.lpstrTitle, _ = windows.UTF16PtrFromString(title)
	}
	if defExt != "" {
		ofn.lpstrDefExt, _ = windows.UTF16PtrFromString(strings.TrimPrefix(defExt, "."))
	}

	r, _, _ := procGetSaveFileNameW.Call(uintptr(unsafe.Pointer(&ofn)))
	if r == 0 {
		return "", true
	}
	return windows.UTF16ToString(fileBuf), false
}

func showOpenDialog(owner uintptr, title string, filters []fileFilter) (string, bool) {
	fileBuf := make([]uint16, 32768)
	fltBuf := buildFilterUTF16(filters)

	var ofn openFileNameW
	ofn.lStructSize = uint32(unsafe.Sizeof(ofn))
	ofn.hwndOwner = owner
	ofn.lpstrFilter = &fltBuf[0]
	ofn.nFilterIndex = 1
	ofn.lpstrFile = &fileBuf[0]
	ofn.nMaxFile = uint32(len(fileBuf))
	ofn.flags = ofnFileMustExist | ofnPathMustExist | ofnNoChangeDir | ofnExplorer
	if title != "" {
		ofn.lpstrTitle, _ = windows.UTF16PtrFromString(title)
	}

	r, _, _ := procGetOpenFileNameW.Call(uintptr(unsafe.Pointer(&ofn)))
	if r == 0 {
		return "", true
	}
	return windows.UTF16ToString(fileBuf), false
}

func revealInExplorer(filePath string) {
	if filePath == "" {
		return
	}
	abs, err := filepath.Abs(filePath)
	if err != nil {
		abs = filePath
	}
	cmd := exec.Command("explorer.exe", "/select,"+abs)
	if err := cmd.Start(); err == nil {
		// Reap the spawned process asynchronously so Go releases the Windows process HANDLE.
		go func() {
			_ = cmd.Wait()
		}()
	}
}

var defaultFonts = []string{
	"Microsoft YaHei UI",
	"Microsoft YaHei",
	"PingFang SC",
	"Noto Sans SC",
	"Source Han Sans SC",
	"SimHei",
	"SimSun",
	"KaiTi",
	"FangSong",
	"Segoe UI",
	"Inter",
	"Arial",
	"Helvetica",
	"Consolas",
	"JetBrains Mono",
	"Cascadia Code",
	"Courier New",
}

func readFontsFromKey(root registry.Key, subPath string, out map[string]struct{}) {
	k, err := registry.OpenKey(root, subPath, registry.READ)
	if err != nil {
		return
	}
	defer k.Close()
	names, err := k.ReadValueNames(-1)
	if err != nil {
		return
	}
	for _, n := range names {
		clean := strings.TrimSpace(n)
		for _, suffix := range []string{" (TrueType)", " (OpenType)", " (All res)"} {
			clean = strings.TrimSuffix(clean, suffix)
		}
		// Split TTC multi-face names like "Microsoft YaHei & Microsoft YaHei UI"
		for _, part := range strings.Split(clean, "&") {
			fam := strings.TrimSpace(part)
			if fam == "" || strings.HasPrefix(fam, "@") {
				continue
			}
			// Strip common style suffixes for cleaner CSS family names
			for _, st := range []string{" Bold Italic", " Regular", " Bold", " Italic", " Light", " Medium", " Semibold", " Semilight"} {
				if strings.HasSuffix(fam, st) && len(fam) > len(st)+2 {
					fam = strings.TrimSpace(strings.TrimSuffix(fam, st))
					break
				}
			}
			out[fam] = struct{}{}
		}
	}
}

func listWindowsFonts() []string {
	found := make(map[string]struct{}, 256)
	readFontsFromKey(registry.LOCAL_MACHINE, `SOFTWARE\Microsoft\Windows NT\CurrentVersion\Fonts`, found)
	readFontsFromKey(registry.CURRENT_USER, `SOFTWARE\Microsoft\Windows NT\CurrentVersion\Fonts`, found)

	result := make([]string, 0, len(found)+len(defaultFonts))
	seen := make(map[string]struct{}, len(found)+len(defaultFonts))
	for _, f := range defaultFonts {
		if _, ok := found[f]; ok {
			result = append(result, f)
			seen[f] = struct{}{}
		}
	}
	var rest []string
	for f := range found {
		if _, ok := seen[f]; !ok {
			rest = append(rest, f)
		}
	}
	sort.Strings(rest)
	result = append(result, rest...)
	if len(result) == 0 {
		return defaultFonts
	}
	return result
}

func allocAndCopyGlobal(data []byte) (uintptr, error) {
	hMem, _, err := procGlobalAlloc.Call(gmemMoveable, uintptr(len(data)))
	if hMem == 0 {
		return 0, fmt.Errorf("GlobalAlloc failed: %v", err)
	}
	ptr, _, _ := procGlobalLock.Call(hMem)
	if ptr == 0 {
		procGlobalFree.Call(hMem)
		return 0, errors.New("GlobalLock failed")
	}
	dst := unsafe.Slice((*byte)(unsafe.Pointer(ptr)), len(data))
	copy(dst, data)
	procGlobalUnlock.Call(hMem)
	return hMem, nil
}

// buildDibFromPng decodes PNG bytes into a 32-bit bottom-up CF_DIB (blending alpha onto white).
func buildDibFromPng(pngBytes []byte) ([]byte, error) {
	img, err := png.Decode(bytes.NewReader(pngBytes))
	if err != nil {
		return nil, err
	}
	b := img.Bounds()
	w, h := b.Dx(), b.Dy()
	if w <= 0 || h <= 0 {
		return nil, errors.New("invalid image dimensions")
	}
	buf := make([]byte, 40+w*h*4)
	binary.LittleEndian.PutUint32(buf[0:4], 40)         // biSize
	binary.LittleEndian.PutUint32(buf[4:8], uint32(w))  // biWidth
	binary.LittleEndian.PutUint32(buf[8:12], uint32(h)) // biHeight (bottom-up)
	binary.LittleEndian.PutUint16(buf[12:14], 1)        // biPlanes
	binary.LittleEndian.PutUint16(buf[14:16], 32)       // biBitCount
	binary.LittleEndian.PutUint32(buf[16:20], 0)        // BI_RGB
	binary.LittleEndian.PutUint32(buf[20:24], uint32(w*h*4))

	off := 40
	for y := h - 1; y >= 0; y-- {
		for x := 0; x < w; x++ {
			r16, g16, b16, a16 := img.At(b.Min.X+x, b.Min.Y+y).RGBA()
			a := float64(a16) / 65535.0
			// RGBA() returns premultiplied values; composite onto white
			r := (float64(r16)/65535.0 + (1.0 - a)) * 255.0
			g := (float64(g16)/65535.0 + (1.0 - a)) * 255.0
			bl := (float64(b16)/65535.0 + (1.0 - a)) * 255.0
			buf[off] = byte(clampByte(bl))
			buf[off+1] = byte(clampByte(g))
			buf[off+2] = byte(clampByte(r))
			buf[off+3] = 255
			off += 4
		}
	}
	return buf, nil
}

func clampByte(v float64) int {
	if v < 0 {
		return 0
	}
	if v > 255 {
		return 255
	}
	return int(v + 0.5)
}

func writePngToClipboard(hwnd uintptr, pngBytes []byte) error {
	r, _, err := procOpenClipboard.Call(hwnd)
	if r == 0 {
		return fmt.Errorf("OpenClipboard failed: %v", err)
	}
	defer procCloseClipboard.Call()
	procEmptyClipboard.Call()

	// 1. Registered "PNG" format preserves lossless alpha for modern apps
	pngFmtName, _ := windows.UTF16PtrFromString("PNG")
	pngFmt, _, _ := procRegisterClipboardFormatW.Call(uintptr(unsafe.Pointer(pngFmtName)))
	if pngFmt != 0 {
		if hMem, err := allocAndCopyGlobal(pngBytes); err == nil {
			res, _, _ := procSetClipboardData.Call(pngFmt, hMem)
			if res == 0 {
				procGlobalFree.Call(hMem)
			}
		}
	}

	// 2. CF_DIB fallback for legacy Win32 apps (Paint, WeChat, etc.)
	dib, err := buildDibFromPng(pngBytes)
	if err != nil {
		return err
	}
	hDib, err := allocAndCopyGlobal(dib)
	if err != nil {
		return err
	}
	res, _, _ := procSetClipboardData.Call(cfDib, hDib)
	if res == 0 {
		procGlobalFree.Call(hDib)
		return errors.New("SetClipboardData(CF_DIB) failed")
	}
	return nil
}

func memcpyIgnoreUnused() {
	_ = syscall.Errno(0)
}
