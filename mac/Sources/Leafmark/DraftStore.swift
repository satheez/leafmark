import AppKit
import SwiftUI
import UniformTypeIdentifiers

/// Drafts are ordinary .md files kept in Leafmark's own folder:
/// ~/Library/Application Support/Leafmark/Drafts
/// They save automatically like any document, so closing never asks to save.
@MainActor
final class DraftStore: ObservableObject {
    static let shared = DraftStore()

    struct Draft: Identifiable, Hashable {
        let url: URL
        var title: String
        var snippet: String
        var modified: Date
        var isEmpty: Bool
        var id: URL { url }
    }

    struct RecentFile: Identifiable, Hashable {
        let url: URL
        var id: URL { url }
        var name: String { url.deletingPathExtension().lastPathComponent }
        var folder: String { url.deletingLastPathComponent().lastPathComponent }
    }

    @Published private(set) var drafts: [Draft] = []
    @Published private(set) var recents: [RecentFile] = []

    nonisolated static let directory: URL = {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? URL(fileURLWithPath: NSHomeDirectory()).appendingPathComponent("Library/Application Support")
        return base.appendingPathComponent("Leafmark/Drafts", isDirectory: true)
    }()

    nonisolated static var isEnabled: Bool {
        UserDefaults.standard.object(forKey: Keys.draftsEnabled) as? Bool ?? true
    }

    nonisolated static func isDraft(_ url: URL?) -> Bool {
        guard let url else { return false }
        return url.deletingLastPathComponent().standardizedFileURL.path == directory.standardizedFileURL.path
    }

    private var watcher: DispatchSourceFileSystemObject?
    private var pendingTextUpdates: [URL: DispatchWorkItem] = [:]

    private init() {
        try? FileManager.default.createDirectory(at: Self.directory, withIntermediateDirectories: true)
        reload()
        watchFolder()
        // Recents are loaded by the sidebar once the app has launched.
    }

    // MARK: Listing

    func reload() {
        let fm = FileManager.default
        let keys: [URLResourceKey] = [.contentModificationDateKey, .fileSizeKey]
        let urls = (try? fm.contentsOfDirectory(at: Self.directory, includingPropertiesForKeys: keys,
                                                options: [.skipsHiddenFiles])) ?? []
        drafts = urls
            .filter { $0.pathExtension.lowercased() == "md" }
            .map { url in
                let values = try? url.resourceValues(forKeys: Set(keys))
                let text = Self.readPrefix(of: url)
                let summary = Self.summary(of: text)
                return Draft(url: url, title: summary.title, snippet: summary.snippet,
                             modified: values?.contentModificationDate ?? .distantPast,
                             isEmpty: text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
            .sorted { $0.modified > $1.modified }
    }

    func refreshRecents() {
        recents = NSDocumentController.shared.recentDocumentURLs
            .filter { !Self.isDraft($0) && FileManager.default.fileExists(atPath: $0.path) }
            .prefix(8)
            .map { RecentFile(url: $0) }
    }

    /// Updates a draft's title/snippet while it is being typed in (before the next autosave).
    func noteTextChanged(_ text: String, for url: URL) {
        pendingTextUpdates[url]?.cancel()
        let work = DispatchWorkItem { [weak self] in
            guard let self, let index = self.drafts.firstIndex(where: { $0.url == url }) else { return }
            let summary = Self.summary(of: String(text.prefix(4000)))
            self.drafts[index].title = summary.title
            self.drafts[index].snippet = summary.snippet
            self.drafts[index].isEmpty = text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            self.drafts[index].modified = Date()
            if index != 0 {
                let draft = self.drafts.remove(at: index)
                self.drafts.insert(draft, at: 0)
            }
        }
        pendingTextUpdates[url] = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.4, execute: work)
    }

    nonisolated private static func readPrefix(of url: URL) -> String {
        guard let handle = try? FileHandle(forReadingFrom: url) else { return "" }
        defer { try? handle.close() }
        let data = (try? handle.read(upToCount: 4096)) ?? Data()
        return String(decoding: data, as: UTF8.self)
    }

    /// Title = first meaningful line without Markdown symbols; snippet = the next one.
    nonisolated static func summary(of text: String) -> (title: String, snippet: String) {
        var lines: [String] = []
        var inFrontMatter = false
        for (index, raw) in text.split(separator: "\n", omittingEmptySubsequences: false).enumerated() {
            let line = raw.trimmingCharacters(in: .whitespaces)
            if index == 0 && line == "---" { inFrontMatter = true; continue }
            if inFrontMatter { if line == "---" || line == "..." { inFrontMatter = false }; continue }
            if line.hasPrefix("```") || line.hasPrefix("~~~") { continue }
            let cleaned = clean(line)
            if !cleaned.isEmpty { lines.append(cleaned) }
            if lines.count == 2 { break }
        }
        return (lines.first.map { String($0.prefix(80)) } ?? "New draft",
                lines.count > 1 ? String(lines[1].prefix(120)) : "")
    }

    nonisolated private static func clean(_ line: String) -> String {
        var s = line
        while let first = s.first, "#>-*+ \t".contains(first) { s.removeFirst() }
        if s.hasPrefix("[ ] ") || s.hasPrefix("[x] ") || s.hasPrefix("[X] ") { s.removeFirst(4) }
        for token in ["**", "__", "`", "~~", "=="] { s = s.replacingOccurrences(of: token, with: "") }
        return s.trimmingCharacters(in: .whitespaces)
    }

    private func watchFolder() {
        let fd = Darwin.open(Self.directory.path, O_EVTONLY)
        guard fd >= 0 else { return }
        let source = DispatchSource.makeFileSystemObjectSource(fileDescriptor: fd, eventMask: [.write, .rename, .delete],
                                                               queue: .main)
        source.setEventHandler { [weak self] in
            MainActor.assumeIsolated { self?.reload() }
        }
        source.setCancelHandler { Darwin.close(fd) }
        source.resume()
        watcher = source
    }

    // MARK: Actions

    /// Creates an empty draft file and opens it.
    func createAndOpen() {
        let url = nextDraftURL()
        do {
            try Data().write(to: url)
            open(url)
        } catch {
            NSAlert(error: error).runModal()
        }
    }

    /// Turns an untitled (unsaved) document into a draft file, so it is stored right away.
    func adopt(_ document: NSDocument) {
        guard document.fileURL == nil else { return }
        let url = nextDraftURL()
        let type = document.fileType ?? UTType.markdownText.identifier
        document.save(to: url, ofType: type, for: .saveAsOperation) { [weak self] _ in
            Task { @MainActor in self?.reload() }
        }
    }

    /// Reuses an empty, unopened draft if there is one; otherwise creates a new one.
    func openFreshDraft() {
        let openURLs = Set(NSDocumentController.shared.documents.compactMap { $0.fileURL?.standardizedFileURL })
        if let empty = drafts.first(where: { $0.isEmpty && !openURLs.contains($0.url.standardizedFileURL) }) {
            self.open(empty.url)
        } else {
            createAndOpen()
        }
    }

    func open(_ url: URL) {
        NSDocumentController.shared.openDocument(withContentsOf: url, display: true) { [weak self] _, _, _ in
            Task { @MainActor in self?.refreshRecents() }
        }
    }

    /// Closes the draft if it is open, then moves it to the Trash.
    func delete(_ draft: Draft) {
        let url = draft.url
        if let document = NSDocumentController.shared.document(for: url) {
            document.close()
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { [weak self] in
            do {
                try FileManager.default.trashItem(at: url, resultingItemURL: nil)
            } catch {
                try? FileManager.default.removeItem(at: url)
            }
            self?.reload()
        }
    }

    /// Removes a draft that was closed while still empty.
    func discardIfEmpty(_ url: URL) {
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.0) { [weak self] in
            guard Self.isDraft(url), NSDocumentController.shared.document(for: url) == nil else { return }
            let text = (try? String(contentsOf: url, encoding: .utf8)) ?? "x"
            if text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                try? FileManager.default.removeItem(at: url)
                self?.reload()
            }
        }
    }

    /// Called at quit: drop drafts that are still empty.
    func removeEmptyDrafts() {
        for draft in drafts where draft.isEmpty {
            let text = (try? String(contentsOf: draft.url, encoding: .utf8)) ?? "x"
            if text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                try? FileManager.default.removeItem(at: draft.url)
            }
        }
    }

    // MARK: Automatic names

    /// Draft files whose names Leafmark chose (so a manual rename is never overwritten).
    private var autoNamed: Set<String> {
        get { Set(UserDefaults.standard.stringArray(forKey: "autoNamedDrafts") ?? []) }
        set { UserDefaults.standard.set(Array(newValue), forKey: "autoNamedDrafts") }
    }

    private var pendingRenames: [ObjectIdentifier: DispatchWorkItem] = [:]

    /// Renames a draft after its first line ("Untitled 3" → "Consent withdrawal plan")
    /// once typing pauses. Drafts the user renamed by hand are left alone.
    func scheduleAutoName(_ document: NSDocument, text: String) {
        let key = ObjectIdentifier(document)
        pendingRenames[key]?.cancel()
        let work = DispatchWorkItem { [weak self, weak document] in
            guard let self, let document else { return }
            self.pendingRenames[key] = nil
            self.autoName(document, text: text)
        }
        pendingRenames[key] = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.5, execute: work)
    }

    private func autoName(_ document: NSDocument, text: String) {
        guard let url = document.fileURL, Self.isDraft(url) else { return }
        let current = url.deletingPathExtension().lastPathComponent
        let isUntitled = current.range(of: #"^Untitled( \d+)?$"#, options: .regularExpression) != nil
        guard isUntitled || autoNamed.contains(current) else { return }

        let summary = Self.summary(of: String(text.prefix(4000)))
        guard summary.title != "New draft" else { return }
        let base = Self.fileName(for: summary.title)
        guard !base.isEmpty else { return }
        // Already named after this title (possibly with a " 2" suffix)?
        if current == base || current.range(of: "^" + NSRegularExpression.escapedPattern(for: base) + #" \d+$"#,
                                            options: .regularExpression) != nil {
            return
        }
        let target = uniqueURL(named: base, excluding: url)
        document.move(to: target) { [weak self] error in
            Task { @MainActor in
                guard let self, error == nil else { return }
                var names = self.autoNamed
                names.remove(current)
                names.insert(target.deletingPathExtension().lastPathComponent)
                self.autoNamed = names
                self.reload()
            }
        }
    }

    /// A safe file name from a title.
    nonisolated static func fileName(for title: String) -> String {
        var name = title.replacingOccurrences(of: "/", with: "-")
            .replacingOccurrences(of: ":", with: "-")
            .replacingOccurrences(of: "\\", with: "-")
            .components(separatedBy: .newlines).joined(separator: " ")
        while name.hasPrefix(".") { name.removeFirst() }
        name = name.split(whereSeparator: { $0 == " " || $0 == "\t" }).joined(separator: " ")
        if name.count > 60 {
            name = String(name.prefix(60))
            if let space = name.lastIndex(of: " "), name.distance(from: name.startIndex, to: space) > 30 {
                name = String(name[..<space])
            }
        }
        return name.trimmingCharacters(in: CharacterSet(charactersIn: " .-,;"))
    }

    private func uniqueURL(named base: String, excluding current: URL) -> URL {
        var n = 1
        while true {
            let name = n == 1 ? base : "\(base) \(n)"
            let url = Self.directory.appendingPathComponent(name + ".md")
            if url.standardizedFileURL == current.standardizedFileURL
                || !FileManager.default.fileExists(atPath: url.path) { return url }
            n += 1
        }
    }

    // MARK: Cleanup

    /// Removes empty drafts that aren't open (e.g. left over from an earlier session).
    func removeUnopenedEmptyDrafts() {
        let open = Set(NSDocumentController.shared.documents.compactMap { $0.fileURL?.standardizedFileURL })
        for draft in drafts where draft.isEmpty && !open.contains(draft.url.standardizedFileURL) {
            let text = (try? String(contentsOf: draft.url, encoding: .utf8)) ?? "x"
            if text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                try? FileManager.default.removeItem(at: draft.url)
            }
        }
        reload()
    }

    func revealFolder() {
        NSWorkspace.shared.activateFileViewerSelecting([Self.directory])
    }

    private func nextDraftURL() -> URL {
        let fm = FileManager.default
        var n = 1
        while true {
            let name = n == 1 ? "Untitled.md" : "Untitled \(n).md"
            let url = Self.directory.appendingPathComponent(name)
            if !fm.fileExists(atPath: url.path) { return url }
            n += 1
        }
    }
}
