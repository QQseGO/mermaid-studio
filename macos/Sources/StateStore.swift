import AppKit
import Foundation

final class StateStore {
    private let fileManager = FileManager.default
    private let stateURL: URL
    private var lastExportDir: String = ""
    private var cachedFonts: [String]?

    init() {
        let appSupport = fileManager.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? fileManager.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support", isDirectory: true)
        let dir = appSupport.appendingPathComponent("MermaidStudio", isDirectory: true)
        self.stateURL = dir.appendingPathComponent("state.json")
    }

    func loadState() -> [String: Any]? {
        guard let data = try? Data(contentsOf: stateURL),
              let obj = try? JSONSerialization.jsonObject(with: data, options: []),
              let dict = obj as? [String: Any] else {
            return nil
        }
        if let dir = dict["lastExportDir"] as? String, !dir.isEmpty {
            lastExportDir = dir
        }
        return dict
    }

    func saveState(_ state: [String: Any]) -> Bool {
        var copy = state
        copy["lastExportDir"] = lastExportDir

        let parent = stateURL.deletingLastPathComponent()
        do {
            try fileManager.createDirectory(at: parent, withIntermediateDirectories: true)
            let data = try JSONSerialization.data(withJSONObject: copy, options: [.prettyPrinted])
            let tmpURL = parent.appendingPathComponent("state.json.tmp")
            try data.write(to: tmpURL, options: .atomic)
            if fileManager.fileExists(atPath: stateURL.path) {
                _ = try fileManager.replaceItemAt(stateURL, withItemAt: tmpURL)
            } else {
                try fileManager.moveItem(at: tmpURL, to: stateURL)
            }
            return true
        } catch {
            return false
        }
    }

    func setLastExportDir(_ path: String) {
        if !path.isEmpty {
            lastExportDir = path
        }
    }

    func getDefaultExportDir() -> URL {
        if !lastExportDir.isEmpty {
            var isDir: ObjCBool = false
            if fileManager.fileExists(atPath: lastExportDir, isDirectory: &isDir), isDir.boolValue {
                return URL(fileURLWithPath: lastExportDir, isDirectory: true)
            }
        }
        if let downloads = fileManager.urls(for: .downloadsDirectory, in: .userDomainMask).first {
            return downloads
        }
        return fileManager.homeDirectoryForCurrentUser
    }

    func listMacFonts() -> [String] {
        if let cached = cachedFonts {
            return cached
        }
        let curated = [
            "PingFang SC",
            "Hiragino Sans GB",
            "Songti SC",
            "Kaiti SC",
            "Heiti SC",
            "STHeiti",
            "Noto Sans SC",
            "SF Pro Text",
            "Helvetica Neue",
            "Menlo",
            "SF Mono",
            "JetBrains Mono",
            "Monaco",
        ]
        let available = NSFontManager.shared.availableFontFamilies
        let availableSet = Set(available)

        var seen = Set<String>()
        var result: [String] = []

        for name in curated where availableSet.contains(name) {
            if seen.insert(name).inserted {
                result.append(name)
            }
        }
        let remaining = available
            .filter { !$0.hasPrefix(".") && !seen.contains($0) }
            .sorted { $0.localizedStandardCompare($1) == .orderedAscending }
        result.append(contentsOf: remaining)

        if result.isEmpty {
            result = curated
        }
        cachedFonts = result
        return result
    }
}
