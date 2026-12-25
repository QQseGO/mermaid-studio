import AppKit
import Foundation
import WebKit

struct ExportOutcome {
    let data: Data
    let width: Int
    let height: Int
    let pixelWidth: Int
    let pixelHeight: Int
    let effectiveScale: Double
    let clampedFromScale: Double?
}

enum ExportError: LocalizedError {
    case message(String)

    var errorDescription: String? {
        switch self {
        case .message(let text):
            return text
        }
    }
}

private final class OffscreenExportWindow: NSWindow {
    override func constrainFrameRect(_ frameRect: NSRect, to screen: NSScreen?) -> NSRect {
        return frameRect
    }
}

final class ExportManager: NSObject, WKNavigationDelegate {
    private struct Job {
        let id: UUID
        let html: String
        let isPdf: Bool
        let format: String
        let scale: Double
        let quality: Double
        let transparent: Bool
        let completion: (Result<ExportOutcome, Error>) -> Void
    }

    private let maxTextureDim: Double = 16000.0
    private let timeoutSeconds: TimeInterval = 30.0

    private let exportWindow: NSWindow
    private let exportWebView: WKWebView
    private weak var mainWebView: WKWebView?

    private var queue: [Job] = []
    private var activeJob: Job?
    private var activeNavigation: WKNavigation?
    private var activeCompleted = false
    private var isShutDown = false
    private var timeoutWorkItem: DispatchWorkItem?

    init(configuration: WKWebViewConfiguration, mainWebView: WKWebView?) {
        self.mainWebView = mainWebView

        let initialRect = NSRect(x: -20000, y: -20000, width: 1280, height: 720)
        let win = OffscreenExportWindow(
            contentRect: initialRect,
            styleMask: [.borderless],
            backing: .buffered,
            defer: false
        )
        win.isOpaque = false
        win.backgroundColor = .clear
        win.alphaValue = 0
        win.ignoresMouseEvents = true
        win.hasShadow = false
        win.collectionBehavior = [.transient, .ignoresCycle]
        win.setFrameOrigin(NSPoint(x: -20000, y: -20000))
        win.orderBack(nil)

        let wv = WKWebView(frame: NSRect(x: 0, y: 0, width: 1280, height: 720), configuration: configuration)
        wv.setValue(true, forKey: "drawsBackground")
        win.contentView = wv

        self.exportWindow = win
        self.exportWebView = wv
        super.init()
        wv.navigationDelegate = self
    }

    func updateMainWebView(_ webView: WKWebView) {
        self.mainWebView = webView
    }

    func renderPdf(html: String, completion: @escaping (Result<ExportOutcome, Error>) -> Void) {
        let job = Job(
            id: UUID(),
            html: html,
            isPdf: true,
            format: "pdf",
            scale: 1.0,
            quality: 100.0,
            transparent: false,
            completion: completion
        )
        enqueue(job)
    }

    func renderRaster(
        html: String,
        format: String,
        scale: Double,
        quality: Double,
        transparent: Bool,
        completion: @escaping (Result<ExportOutcome, Error>) -> Void
    ) {
        let normalizedFmt = format.lowercased()
        let job = Job(
            id: UUID(),
            html: html,
            isPdf: false,
            format: normalizedFmt,
            scale: scale,
            quality: quality,
            transparent: normalizedFmt != "jpg" && transparent,
            completion: completion
        )
        enqueue(job)
    }

    func writePngToClipboard(_ pngData: Data) -> Bool {
        return autoreleasepool {
            let pasteboard = NSPasteboard.general
            pasteboard.clearContents()
            let pngOK = pasteboard.setData(pngData, forType: .png)
            if let image = NSImage(data: pngData), let tiffData = image.tiffRepresentation {
                pasteboard.setData(tiffData, forType: .tiff)
            }
            return pngOK
        }
    }

    private func resetExportSurface() {
        exportWindow.setFrame(NSRect(x: -20000, y: -20000, width: 1, height: 1), display: false)
        exportWebView.frame = NSRect(x: 0, y: 0, width: 1, height: 1)
        exportWebView.loadHTMLString("", baseURL: nil)
    }

    func shutdown() {
        isShutDown = true
        timeoutWorkItem?.cancel()
        timeoutWorkItem = nil

        let pendingActive = activeJob
        let wasCompleted = activeCompleted
        activeJob = nil
        activeNavigation = nil
        activeCompleted = true
        let pendingQueue = queue
        queue.removeAll()

        let closedError = ExportError.message("窗口已关闭")
        if let job = pendingActive, !wasCompleted {
            job.completion(.failure(closedError))
        }
        for job in pendingQueue {
            job.completion(.failure(closedError))
        }

        exportWebView.navigationDelegate = nil
        resetExportSurface()
        exportWindow.orderOut(nil)
        exportWindow.close()
    }

    private func enqueue(_ job: Job) {
        DispatchQueue.main.async {
            guard !self.isShutDown else {
                job.completion(.failure(ExportError.message("窗口已关闭")))
                return
            }
            self.queue.append(job)
            self.startNextIfIdle()
        }
    }

    private func startNextIfIdle() {
        guard activeJob == nil, !queue.isEmpty else { return }
        let job = queue.removeFirst()
        activeJob = job
        activeCompleted = false

        let timeout = DispatchWorkItem { [weak self] in
            self?.finishActive(jobId: job.id, result: .failure(ExportError.message("导出渲染超时（请尝试降低倍率）")))
        }
        timeoutWorkItem = timeout
        DispatchQueue.main.asyncAfter(deadline: .now() + timeoutSeconds, execute: timeout)

        let drawsBg = job.isPdf ? true : !job.transparent
        exportWebView.setValue(drawsBg, forKey: "drawsBackground")
        exportWindow.setFrame(NSRect(x: -20000, y: -20000, width: 1400, height: 900), display: false)
        exportWebView.frame = NSRect(x: 0, y: 0, width: 1400, height: 900)
        exportWindow.orderBack(nil)

        activeNavigation = exportWebView.loadHTMLString(job.html, baseURL: URL(string: "app://localhost/"))
    }

    private func finishActive(jobId: UUID, result: Result<ExportOutcome, Error>) {
        DispatchQueue.main.async {
            guard let job = self.activeJob, job.id == jobId, !self.activeCompleted else { return }
            self.activeCompleted = true
            self.timeoutWorkItem?.cancel()
            self.timeoutWorkItem = nil
            self.activeJob = nil
            self.activeNavigation = nil
            job.completion(result)
            if self.queue.isEmpty {
                self.resetExportSurface()
            } else {
                self.startNextIfIdle()
            }
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard let job = activeJob,
              !activeCompleted,
              let expectedNav = activeNavigation,
              navigation === expectedNav else { return }
        let jobId = job.id

        let measureScript = """
        if (document.fonts && document.fonts.ready) {
          await document.fonts.ready;
        }
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const root = document.getElementById('export-root');
        if (!root) {
          return { width: 800, height: 600 };
        }
        const rect = root.getBoundingClientRect();
        return {
          width: Math.max(16, Math.ceil(rect.width)),
          height: Math.max(16, Math.ceil(rect.height)),
        };
        """

        webView.callAsyncJavaScript(measureScript, arguments: [:], in: nil, in: .page) { [weak self] result in
            guard let self = self, let current = self.activeJob, current.id == jobId, !self.activeCompleted else {
                return
            }
            var w = 800
            var h = 600
            if case .success(let value) = result, let dict = value as? [String: Any] {
                if let rw = (dict["width"] as? NSNumber)?.doubleValue {
                    w = max(16, Int(ceil(rw)))
                }
                if let rh = (dict["height"] as? NSNumber)?.doubleValue {
                    h = max(16, Int(ceil(rh)))
                }
            }

            // Resize off-screen window and web view to exact diagram dimensions so WebKit paints all tiles.
            self.exportWindow.setFrame(
                NSRect(x: -20000, y: -20000, width: CGFloat(w), height: CGFloat(h)),
                display: true
            )
            self.exportWebView.frame = NSRect(x: 0, y: 0, width: CGFloat(w), height: CGFloat(h))
            self.exportWindow.orderBack(nil)

            DispatchQueue.main.asyncAfter(deadline: .now() + 0.06) { [weak self] in
                guard let self = self, let active = self.activeJob, active.id == jobId, !self.activeCompleted else {
                    return
                }
                if active.isPdf {
                    self.capturePdf(job: active, width: w, height: h)
                } else {
                    self.captureRaster(job: active, width: w, height: h)
                }
            }
        }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        guard let job = activeJob,
              !activeCompleted,
              let expectedNav = activeNavigation,
              navigation === expectedNav else { return }
        finishActive(jobId: job.id, result: .failure(ExportError.message("导出页面加载失败：\(error.localizedDescription)")))
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        guard let job = activeJob,
              !activeCompleted,
              let expectedNav = activeNavigation,
              navigation === expectedNav else { return }
        finishActive(jobId: job.id, result: .failure(ExportError.message("导出页面加载失败：\(error.localizedDescription)")))
    }

    private func capturePdf(job: Job, width: Int, height: Int) {
        let pdfConfig = WKPDFConfiguration()
        pdfConfig.rect = CGRect(x: 0, y: 0, width: CGFloat(width), height: CGFloat(height))
        exportWebView.createPDF(configuration: pdfConfig) { [weak self] result in
            guard let self = self else { return }
            switch result {
            case .success(let data):
                self.finishActive(
                    jobId: job.id,
                    result: .success(
                        ExportOutcome(
                            data: data,
                            width: width,
                            height: height,
                            pixelWidth: width,
                            pixelHeight: height,
                            effectiveScale: 1.0,
                            clampedFromScale: nil
                        )
                    )
                )
            case .failure(let error):
                self.finishActive(jobId: job.id, result: .failure(ExportError.message("PDF 生成失败：\(error.localizedDescription)")))
            }
        }
    }

    private func captureRaster(job: Job, width: Int, height: Int) {
        let requestedScale = max(0.5, min(6.0, job.scale > 0 ? job.scale : 2.0))
        let maxDim = Double(max(width, height))
        let effectiveScale: Double
        let clampedFrom: Double?
        if maxDim * requestedScale > maxTextureDim {
            effectiveScale = max(0.5, floor((maxTextureDim / maxDim) * 100.0) / 100.0)
            clampedFrom = requestedScale
        } else {
            effectiveScale = requestedScale
            clampedFrom = nil
        }

        let screenScale = max(1.0, Double(exportWindow.backingScaleFactor))
        let snapConfig = WKSnapshotConfiguration()
        snapConfig.rect = CGRect(x: 0, y: 0, width: CGFloat(width), height: CGFloat(height))
        snapConfig.afterScreenUpdates = true
        snapConfig.snapshotWidth = NSNumber(value: (Double(width) * effectiveScale) / screenScale)

        exportWebView.takeSnapshot(with: snapConfig) { [weak self] image, error in
            guard let self = self else { return }
            if let error = error {
                self.finishActive(jobId: job.id, result: .failure(ExportError.message("截图失败：\(error.localizedDescription)")))
                return
            }
            guard let image = image else {
                self.finishActive(jobId: job.id, result: .failure(ExportError.message("截图返回为空")))
                return
            }
            let clampedQuality = max(10.0, min(100.0, job.quality > 0 ? job.quality : 92.0))
            var pixelW = 0
            var pixelH = 0
            let encodedResult: Result<Data, Error> = autoreleasepool {
                var proposedRect = CGRect(origin: .zero, size: image.size)
                guard let cgImage = image.cgImage(forProposedRect: &proposedRect, context: nil, hints: nil) else {
                    return .failure(ExportError.message("无法提取位图数据"))
                }
                pixelW = cgImage.width
                pixelH = cgImage.height
                let rep = NSBitmapImageRep(cgImage: cgImage)
                if job.format == "jpg" || job.format == "jpeg" {
                    let props: [NSBitmapImageRep.PropertyKey: Any] = [
                        .compressionFactor: NSNumber(value: clampedQuality / 100.0),
                    ]
                    guard let jpegData = rep.representation(using: .jpeg, properties: props) else {
                        return .failure(ExportError.message("JPG 编码失败"))
                    }
                    return .success(jpegData)
                }
                guard let pngData = rep.representation(using: .png, properties: [:]) else {
                    return .failure(ExportError.message("PNG 编码失败"))
                }
                return .success(pngData)
            }

            switch encodedResult {
            case .failure(let encodeErr):
                self.finishActive(jobId: job.id, result: .failure(encodeErr))
                return
            case .success(let encodedData):
                if job.format == "webp" {
                    self.encodeWebp(pngData: encodedData, quality: Int(round(clampedQuality))) { webpResult in
                        switch webpResult {
                        case .success(let webpData):
                            self.finishActive(
                                jobId: job.id,
                                result: .success(
                                    ExportOutcome(
                                        data: webpData,
                                        width: width,
                                        height: height,
                                        pixelWidth: pixelW,
                                        pixelHeight: pixelH,
                                        effectiveScale: effectiveScale,
                                        clampedFromScale: clampedFrom
                                    )
                                )
                            )
                        case .failure(let webpErr):
                            self.finishActive(jobId: job.id, result: .failure(webpErr))
                        }
                    }
                    return
                }

                self.finishActive(
                    jobId: job.id,
                    result: .success(
                        ExportOutcome(
                            data: encodedData,
                            width: width,
                            height: height,
                            pixelWidth: pixelW,
                            pixelHeight: pixelH,
                            effectiveScale: effectiveScale,
                            clampedFromScale: clampedFrom
                        )
                    )
                )
            }
        }
    }

    private func encodeWebp(pngData: Data, quality: Int, completion: @escaping (Result<Data, Error>) -> Void) {
        if let cwebpPath = Self.findCwebpExecutable() {
            DispatchQueue.global(qos: .userInitiated).async {
                let result = Self.runCwebp(executable: cwebpPath, pngData: pngData, quality: quality)
                DispatchQueue.main.async {
                    completion(result)
                }
            }
            return
        }

        guard let mainWV = mainWebView else {
            completion(.failure(ExportError.message("WebP 编码器不可用：主视图未就绪")))
            return
        }

        let b64 = pngData.base64EncodedString()
        let script = """
        if (typeof window.__msEncodeWebpFromPngBase64 !== 'function') {
          throw new Error('内置 WebP WASM 编码器未初始化');
        }
        return await window.__msEncodeWebpFromPngBase64(pngBase64, quality);
        """
        mainWV.callAsyncJavaScript(
            script,
            arguments: ["pngBase64": b64, "quality": quality],
            in: nil,
            in: .page
        ) { result in
            switch result {
            case .success(let value):
                guard let webpB64 = value as? String,
                      let webpData = Data(base64Encoded: webpB64),
                      !webpData.isEmpty else {
                    completion(.failure(ExportError.message("WebP WASM 编码返回空数据")))
                    return
                }
                completion(.success(webpData))
            case .failure(let error):
                completion(.failure(ExportError.message("WebP 编码失败：\(error.localizedDescription)")))
            }
        }
    }

    private static func findCwebpExecutable() -> String? {
        let candidates = ["/opt/homebrew/bin/cwebp", "/usr/local/bin/cwebp"]
        return candidates.first { FileManager.default.isExecutableFile(atPath: $0) }
    }

    private static func runCwebp(executable: String, pngData: Data, quality: Int) -> Result<Data, Error> {
        let fm = FileManager.default
        let tempDir = fm.temporaryDirectory.appendingPathComponent("ms-webp-\(UUID().uuidString)", isDirectory: true)
        do {
            try fm.createDirectory(at: tempDir, withIntermediateDirectories: true)
            defer { try? fm.removeItem(at: tempDir) }

            let inputURL = tempDir.appendingPathComponent("in.png")
            let outputURL = tempDir.appendingPathComponent("out.webp")
            try pngData.write(to: inputURL)

            let process = Process()
            process.executableURL = URL(fileURLWithPath: executable)
            var args = ["-quiet", "-q", String(max(1, min(100, quality)))]
            if quality >= 100 {
                args.append("-lossless")
            }
            args.append(contentsOf: [inputURL.path, "-o", outputURL.path])
            process.arguments = args

            let errPipe = Pipe()
            process.standardError = errPipe
            try process.run()
            // Drain stderr pipe before waiting so large stderr output cannot deadlock the child process.
            let errData = errPipe.fileHandleForReading.readDataToEndOfFile()
            process.waitUntilExit()

            guard process.terminationStatus == 0 else {
                let errText = String(data: errData, encoding: .utf8) ?? "cwebp exit \(process.terminationStatus)"
                return .failure(ExportError.message("cwebp 编码失败：\(errText)"))
            }
            let outData = try Data(contentsOf: outputURL)
            return .success(outData)
        } catch {
            return .failure(ExportError.message("cwebp 执行失败：\(error.localizedDescription)"))
        }
    }
}
