import Foundation
import WebKit

final class AppSchemeHandler: NSObject, WKURLSchemeHandler {
    private let rootURL: URL

    init(distDirectory: URL) {
        self.rootURL = distDirectory.standardizedFileURL
        super.init()
    }

    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        guard let url = urlSchemeTask.request.url else {
            let error = NSError(domain: NSURLErrorDomain, code: NSURLErrorBadURL, userInfo: nil)
            urlSchemeTask.didFailWithError(error)
            return
        }

        var relPath = url.path
        if relPath.isEmpty || relPath == "/" {
            relPath = "/index.html"
        }
        // Strip leading slash before appending to dist directory.
        let trimmed = relPath.hasPrefix("/") ? String(relPath.dropFirst()) : relPath
        let candidate = rootURL.appendingPathComponent(trimmed).standardizedFileURL

        let rootPrefix = rootURL.path.hasSuffix("/") ? rootURL.path : rootURL.path + "/"
        guard candidate.path.hasPrefix(rootPrefix) else {
            sendEmpty(url: url, statusCode: 403, task: urlSchemeTask)
            return
        }

        var isDir: ObjCBool = false
        guard FileManager.default.fileExists(atPath: candidate.path, isDirectory: &isDir),
              !isDir.boolValue,
              let data = try? Data(contentsOf: candidate) else {
            sendEmpty(url: url, statusCode: 404, task: urlSchemeTask)
            return
        }

        let cacheControl = relPath.hasPrefix("/assets/")
            ? "public, max-age=31536000, immutable"
            : "no-store"
        let headers: [String: String] = [
            "Content-Type": Self.mimeType(for: candidate.pathExtension),
            "Content-Length": String(data.count),
            "Cache-Control": cacheControl,
            "Access-Control-Allow-Origin": "app://localhost",
        ]

        if let response = HTTPURLResponse(
            url: url,
            statusCode: 200,
            httpVersion: "HTTP/1.1",
            headerFields: headers
        ) {
            urlSchemeTask.didReceive(response)
            urlSchemeTask.didReceive(data)
            urlSchemeTask.didFinish()
        } else {
            let error = NSError(domain: NSURLErrorDomain, code: NSURLErrorCannotParseResponse, userInfo: nil)
            urlSchemeTask.didFailWithError(error)
        }
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {
        // Responses are served synchronously in start(_:), so nothing to cancel.
    }

    private func sendEmpty(url: URL, statusCode: Int, task: WKURLSchemeTask) {
        let headers = [
            "Content-Type": "text/plain; charset=utf-8",
            "Content-Length": "0",
            "Cache-Control": "no-store",
        ]
        if let response = HTTPURLResponse(
            url: url,
            statusCode: statusCode,
            httpVersion: "HTTP/1.1",
            headerFields: headers
        ) {
            task.didReceive(response)
            task.didReceive(Data())
            task.didFinish()
        } else {
            let error = NSError(domain: NSURLErrorDomain, code: NSURLErrorResourceUnavailable, userInfo: nil)
            task.didFailWithError(error)
        }
    }

    private static func mimeType(for ext: String) -> String {
        switch ext.lowercased() {
        case "html":
            return "text/html; charset=utf-8"
        case "js", "mjs":
            return "application/javascript; charset=utf-8"
        case "css":
            return "text/css; charset=utf-8"
        case "json":
            return "application/json; charset=utf-8"
        case "svg":
            return "image/svg+xml"
        case "png":
            return "image/png"
        case "jpg", "jpeg":
            return "image/jpeg"
        case "webp":
            return "image/webp"
        case "ico":
            return "image/x-icon"
        case "wasm":
            return "application/wasm"
        case "woff2":
            return "font/woff2"
        case "ttf":
            return "font/ttf"
        default:
            return "application/octet-stream"
        }
    }
}
