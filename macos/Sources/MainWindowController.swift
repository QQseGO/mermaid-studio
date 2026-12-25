import AppKit
import Foundation
import UniformTypeIdentifiers
import WebKit

private final class WeakScriptMessageHandler: NSObject, WKScriptMessageHandlerWithReply {
    weak var target: WKScriptMessageHandlerWithReply?

    init(_ target: WKScriptMessageHandlerWithReply) {
        self.target = target
        super.init()
    }

    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage,
        replyHandler: @escaping (Any?, String?) -> Void
    ) {
        guard let target = target else {
            replyHandler(nil, "窗口已关闭")
            return
        }
        target.userContentController(userContentController, didReceive: message, replyHandler: replyHandler)
    }
}

final class MainWindowController: NSObject, NSWindowDelegate, WKUIDelegate, WKScriptMessageHandlerWithReply {
    let window: NSWindow
    private let webView: WKWebView
    private let stateStore: StateStore
    private let schemeHandler: AppSchemeHandler
    private let exportManager: ExportManager
    private let handlerName = "mermaidStudio"

    init(stateStore: StateStore) {
        self.stateStore = stateStore

        let distURL = (Bundle.main.resourceURL ?? Bundle.main.bundleURL)
            .appendingPathComponent("dist", isDirectory: true)
        self.schemeHandler = AppSchemeHandler(distDirectory: distURL)

        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(schemeHandler, forURLScheme: "app")
        let prefs = WKWebpagePreferences()
        prefs.allowsContentJavaScript = true
        config.defaultWebpagePreferences = prefs
        if ProcessInfo.processInfo.environment["MS_DEBUG"] == "1" {
            config.preferences.setValue(true, forKey: "developerExtrasEnabled")
        }

        let exportConfig = WKWebViewConfiguration()
        exportConfig.setURLSchemeHandler(schemeHandler, forURLScheme: "app")
        let exportPrefs = WKWebpagePreferences()
        exportPrefs.allowsContentJavaScript = true
        exportConfig.defaultWebpagePreferences = exportPrefs

        // Compute centered initial window size bounded by the main screen's visible frame.
        let screenFrame = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1600, height: 1000)
        let targetW = min(1460, max(1080, screenFrame.width - 48))
        let targetH = min(920, max(680, screenFrame.height - 48))
        let originX = screenFrame.midX - targetW / 2
        let originY = screenFrame.midY - targetH / 2
        let winRect = NSRect(x: originX, y: originY, width: targetW, height: targetH)

        let win = NSWindow(
            contentRect: winRect,
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered,
            defer: false
        )
        win.title = "Mermaid Studio"
        win.minSize = NSSize(width: 1080, height: 680)
        win.collectionBehavior = [.fullScreenPrimary]
        win.backgroundColor = NSColor(calibratedRed: 0xF3 / 255.0, green: 0xF4 / 255.0, blue: 0xF6 / 255.0, alpha: 1.0)
        win.isReleasedWhenClosed = false

        let wv = WKWebView(frame: NSRect(x: 0, y: 0, width: targetW, height: targetH), configuration: config)
        wv.autoresizingMask = [.width, .height]
        win.contentView = wv

        self.window = win
        self.webView = wv
        self.exportManager = ExportManager(configuration: exportConfig, mainWebView: wv)

        super.init()

        config.userContentController.addScriptMessageHandler(
            WeakScriptMessageHandler(self),
            contentWorld: .page,
            name: handlerName
        )
        win.delegate = self
        wv.uiDelegate = self
        exportManager.updateMainWebView(wv)

        if let startURL = URL(string: "app://localhost/index.html") {
            wv.load(URLRequest(url: startURL))
        }
    }

    func show() {
        window.makeKeyAndOrderFront(nil)
    }

    func windowWillClose(_ notification: Notification) {
        webView.configuration.userContentController.removeScriptMessageHandler(forName: handlerName, contentWorld: .page)
        exportManager.shutdown()
    }

    // Open external links (target="_blank" / window.open) in the default system browser.
    func webView(
        _ webView: WKWebView,
        createWebViewWith configuration: WKWebViewConfiguration,
        for navigationAction: WKNavigationAction,
        windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        if let url = navigationAction.request.url,
           let scheme = url.scheme?.lowercased(),
           scheme == "http" || scheme == "https" {
            NSWorkspace.shared.open(url)
        }
        return nil
    }

    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage,
        replyHandler: @escaping (Any?, String?) -> Void
    ) {
        guard let body = message.body as? [String: Any],
              let method = body["method"] as? String else {
            replyHandler(nil, "Invalid bridge message")
            return
        }
        let payload = body["payload"]

        switch method {
        case "loadState":
            if let state = stateStore.loadState() {
                replyHandler(state, nil)
            } else {
                replyHandler(NSNull(), nil)
            }

        case "saveState":
            if let state = payload as? [String: Any] {
                replyHandler(stateStore.saveState(state), nil)
            } else {
                replyHandler(false, nil)
            }

        case "getSystemFonts":
            replyHandler(stateStore.listMacFonts(), nil)

        case "saveExport":
            handleSaveExport(payload as? [String: Any] ?? [:], replyHandler: replyHandler)

        case "copyPng":
            handleCopyPng(payload as? [String: Any] ?? [:], replyHandler: replyHandler)

        case "openTextFile":
            handleOpenTextFile(payload as? [String: Any] ?? [:], replyHandler: replyHandler)

        case "saveTextFile":
            handleSaveTextFile(payload as? [String: Any] ?? [:], replyHandler: replyHandler)

        case "showInFolder":
            if let dict = payload as? [String: Any],
               let filePath = dict["filePath"] as? String,
               !filePath.isEmpty {
                NSWorkspace.shared.activateFileViewerSelecting([URL(fileURLWithPath: filePath)])
            }
            replyHandler(NSNull(), nil)

        default:
            replyHandler(nil, "Unknown method: \(method)")
        }
    }

    private func handleSaveExport(_ payload: [String: Any], replyHandler: @escaping (Any?, String?) -> Void) {
        let formatRaw = (payload["format"] as? String ?? "pdf").trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let ext = formatRaw.isEmpty ? "pdf" : formatRaw
        let suggestedRaw = (payload["suggestedName"] as? String ?? "mermaid-diagram").trimmingCharacters(in: .whitespacesAndNewlines)
        let baseName = suggestedRaw.isEmpty ? "mermaid-diagram" : suggestedRaw
        let finalName = baseName.lowercased().hasSuffix(".\(ext)") ? baseName : "\(baseName).\(ext)"

        let savePanel = NSSavePanel()
        savePanel.title = "导出 \(ext.uppercased())"
        savePanel.nameFieldStringValue = finalName
        savePanel.directoryURL = stateStore.getDefaultExportDir()
        savePanel.canCreateDirectories = true
        savePanel.allowsOtherFileTypes = false
        if let utType = utTypeForExportFormat(ext) {
            savePanel.allowedContentTypes = [utType]
        }

        savePanel.beginSheetModal(for: window) { [weak self] response in
            guard let self = self else {
                replyHandler(["canceled": true], nil)
                return
            }
            guard response == .OK, let targetURL = savePanel.url else {
                replyHandler(["canceled": true], nil)
                return
            }

            self.stateStore.setLastExportDir(targetURL.deletingLastPathComponent().path)

            if ext == "svg" {
                let svgText = payload["svgContent"] as? String ?? ""
                let data = Data(svgText.utf8)
                do {
                    try data.write(to: targetURL, options: .atomic)
                    replyHandler([
                        "canceled": false,
                        "savedPath": targetURL.path,
                        "fileSize": data.count,
                    ], nil)
                } catch {
                    replyHandler([
                        "canceled": false,
                        "error": error.localizedDescription,
                    ], nil)
                }
                return
            }

            let html = payload["html"] as? String ?? ""
            if ext == "pdf" {
                self.exportManager.renderPdf(html: html) { result in
                    switch result {
                    case .success(let outcome):
                        do {
                            try outcome.data.write(to: targetURL, options: .atomic)
                            replyHandler([
                                "canceled": false,
                                "savedPath": targetURL.path,
                                "width": outcome.width,
                                "height": outcome.height,
                                "pixelWidth": outcome.pixelWidth,
                                "pixelHeight": outcome.pixelHeight,
                                "effectiveScale": 1,
                                "fileSize": outcome.data.count,
                            ], nil)
                        } catch {
                            replyHandler(["canceled": false, "error": error.localizedDescription], nil)
                        }
                    case .failure(let error):
                        replyHandler(["canceled": false, "error": error.localizedDescription], nil)
                    }
                }
                return
            }

            let scale = (payload["scale"] as? NSNumber)?.doubleValue ?? 2.0
            let quality = (payload["quality"] as? NSNumber)?.doubleValue ?? 92.0
            let transparent = (payload["transparent"] as? Bool) ?? false

            self.exportManager.renderRaster(
                html: html,
                format: ext,
                scale: scale,
                quality: quality,
                transparent: transparent
            ) { result in
                switch result {
                case .success(let outcome):
                    do {
                        try outcome.data.write(to: targetURL, options: .atomic)
                        var reply: [String: Any] = [
                            "canceled": false,
                            "savedPath": targetURL.path,
                            "width": outcome.width,
                            "height": outcome.height,
                            "pixelWidth": outcome.pixelWidth,
                            "pixelHeight": outcome.pixelHeight,
                            "effectiveScale": outcome.effectiveScale,
                            "fileSize": outcome.data.count,
                        ]
                        if let clamped = outcome.clampedFromScale {
                            reply["clampedFromScale"] = clamped
                        }
                        replyHandler(reply, nil)
                    } catch {
                        replyHandler(["canceled": false, "error": error.localizedDescription], nil)
                    }
                case .failure(let error):
                    replyHandler(["canceled": false, "error": error.localizedDescription], nil)
                }
            }
        }
    }

    private func handleCopyPng(_ payload: [String: Any], replyHandler: @escaping (Any?, String?) -> Void) {
        let html = payload["html"] as? String ?? ""
        let scale = (payload["scale"] as? NSNumber)?.doubleValue ?? 2.0
        let transparent = (payload["transparent"] as? Bool) ?? false

        exportManager.renderRaster(
            html: html,
            format: "png",
            scale: scale,
            quality: 100.0,
            transparent: transparent
        ) { [weak self] result in
            guard let self = self else {
                replyHandler(["ok": false, "error": "窗口已关闭"], nil)
                return
            }
            switch result {
            case .success(let outcome):
                let ok = self.exportManager.writePngToClipboard(outcome.data)
                if !ok {
                    replyHandler(["ok": false, "error": "写入剪贴板失败"], nil)
                    return
                }
                var reply: [String: Any] = [
                    "ok": true,
                    "width": outcome.width,
                    "height": outcome.height,
                    "pixelWidth": outcome.pixelWidth,
                    "pixelHeight": outcome.pixelHeight,
                    "effectiveScale": outcome.effectiveScale,
                ]
                if let clamped = outcome.clampedFromScale {
                    reply["clampedFromScale"] = clamped
                }
                replyHandler(reply, nil)
            case .failure(let error):
                replyHandler(["ok": false, "error": error.localizedDescription], nil)
            }
        }
    }

    private func handleOpenTextFile(_ payload: [String: Any], replyHandler: @escaping (Any?, String?) -> Void) {
        let panel = NSOpenPanel()
        panel.title = "打开文件"
        panel.canChooseFiles = true
        panel.canChooseDirectories = false
        panel.allowsMultipleSelection = false

        let exts = extractExtensions(from: payload["filters"])
        // Custom extensions like .mmd/.mermaid often resolve to dynamic UTTypes that macOS greys out;
        // only enforce allowedContentTypes when all extensions are standard registered types.
        if !exts.isEmpty && !exts.contains("*") && !exts.contains("mmd") && !exts.contains("mermaid") {
            let types = exts.compactMap { UTType(filenameExtension: $0) }
            if !types.isEmpty {
                panel.allowedContentTypes = types
            }
        }

        panel.beginSheetModal(for: window) { response in
            guard response == .OK, let url = panel.url else {
                replyHandler(["canceled": true], nil)
                return
            }
            do {
                let text = try String(contentsOf: url, encoding: .utf8)
                replyHandler([
                    "canceled": false,
                    "filePath": url.path,
                    "content": text,
                ], nil)
            } catch {
                replyHandler([
                    "canceled": false,
                    "error": error.localizedDescription,
                ], nil)
            }
        }
    }

    private func handleSaveTextFile(_ payload: [String: Any], replyHandler: @escaping (Any?, String?) -> Void) {
        let suggested = payload["suggestedName"] as? String ?? "mermaid-diagram.mmd"
        let content = payload["content"] as? String ?? ""

        let panel = NSSavePanel()
        panel.title = "保存文件"
        panel.nameFieldStringValue = suggested
        panel.directoryURL = stateStore.getDefaultExportDir()
        panel.canCreateDirectories = true
        panel.allowsOtherFileTypes = true

        let exts = extractExtensions(from: payload["filters"])
        if !exts.isEmpty && !exts.contains("*") && !exts.contains("mmd") && !exts.contains("mermaid") {
            let types = exts.compactMap { UTType(filenameExtension: $0) }
            if !types.isEmpty {
                panel.allowedContentTypes = types
            }
        }

        panel.beginSheetModal(for: window) { response in
            guard response == .OK, let url = panel.url else {
                replyHandler(["canceled": true], nil)
                return
            }
            do {
                try Data(content.utf8).write(to: url, options: .atomic)
                replyHandler([
                    "canceled": false,
                    "savedPath": url.path,
                ], nil)
            } catch {
                replyHandler([
                    "canceled": false,
                    "error": error.localizedDescription,
                ], nil)
            }
        }
    }

    private func utTypeForExportFormat(_ ext: String) -> UTType? {
        switch ext.lowercased() {
        case "pdf":
            return .pdf
        case "png":
            return .png
        case "jpg", "jpeg":
            return .jpeg
        case "webp":
            return UTType(filenameExtension: "webp") ?? .webP
        case "svg":
            return .svg
        default:
            return UTType(filenameExtension: ext)
        }
    }

    private func extractExtensions(from raw: Any?) -> [String] {
        guard let filters = raw as? [[String: Any]] else { return [] }
        var exts: [String] = []
        for f in filters {
            if let list = f["extensions"] as? [String] {
                for item in list {
                    let clean = item.trimmingCharacters(in: CharacterSet(charactersIn: ". ")).lowercased()
                    if !clean.isEmpty {
                        exts.append(clean)
                    }
                }
            }
        }
        return exts
    }
}
