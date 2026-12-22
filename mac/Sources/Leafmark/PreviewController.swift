import AppKit
import SwiftUI
import UniformTypeIdentifiers
import WebKit

/// Owns the preview web view for one document window and everything it can do:
/// rendering, link handling, find, export and print.
@MainActor
final class PreviewController: NSObject, ObservableObject {
    struct Options: Equatable {
        var theme = "light"
        var fontSize = Defaults.previewFontSize
        var width = PreviewWidth.comfortable.rawValue
        var font = PreviewFont.system.rawValue
        var baseURL = ""

        var dictionary: [String: Any] {
            ["theme": theme, "fontSize": fontSize, "width": width, "font": font, "baseURL": baseURL]
        }
    }

    let webView: PreviewWebView

    /// Every open preview (used by the self-check run).
    private static let registry = NSHashTable<PreviewController>.weakObjects()
    static var live: [PreviewController] { registry.allObjects }

    /// Called when a task-list checkbox is clicked: (0-based source line, checked).
    var onToggleTask: ((Int, Bool) -> Void)?
    /// Called as the preview scrolls, with the source line at the top of the view.
    var onScrollLine: ((Int) -> Void)?

    var documentURL: URL? {
        didSet {
            guard documentURL != oldValue else { return }
            options.baseURL = Self.baseURL(for: documentURL)
            renderNow()
        }
    }

    @Published var isFindVisible = false
    @Published var findText = ""
    @Published var findHasNoMatch = false

    private var isReady = false
    private var source = ""
    private var options = Options()
    private var renderWork: DispatchWorkItem?
    private var themeBeforePrint: String?

    override init() {
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(AppSchemeHandler(), forURLScheme: AppSchemeHandler.scheme)
        config.setURLSchemeHandler(DocumentSchemeHandler(), forURLScheme: DocumentSchemeHandler.scheme)
        config.preferences.isElementFullscreenEnabled = false
        config.suppressesIncrementalRendering = false
        webView = PreviewWebView(frame: .zero, configuration: config)
        super.init()
        Self.registry.add(self)

        webView.configuration.userContentController.add(WeakMessageHandler(self), name: "leafmark")
        webView.controller = self
        webView.navigationDelegate = self
        webView.allowsMagnification = true
        webView.allowsBackForwardNavigationGestures = false
        webView.setValue(false, forKey: "drawsBackground")
        webView.load(URLRequest(url: URL(string: "\(AppSchemeHandler.scheme)://app/index.html")!))
    }

    // MARK: Rendering

    func update(source newSource: String) {
        guard newSource != source else { return }
        source = newSource
        renderWork?.cancel()
        // Small debounce keeps typing smooth on large documents.
        let delay = newSource.utf16.count > 200_000 ? 0.35 : 0.08
        let work = DispatchWorkItem { [weak self] in self?.renderNow() }
        renderWork = work
        DispatchQueue.main.asyncAfter(deadline: .now() + delay, execute: work)
    }

    func update(options newOptions: Options) {
        var merged = newOptions
        merged.baseURL = options.baseURL
        guard merged != options else { return }
        options = merged
        guard isReady else { return }
        webView.callAsyncJavaScript("Leafmark.setOptions(opts); return null;",
                                    arguments: ["opts": options.dictionary], in: nil, in: .page) { _ in }
    }

    func renderNow() {
        renderWork?.cancel()
        guard isReady else { return }
        webView.callAsyncJavaScript("Leafmark.render(src, opts); return null;",
                                    arguments: ["src": source, "opts": options.dictionary],
                                    in: nil, in: .page) { _ in }
    }

    func scrollTo(line: Int) {
        guard isReady else { return }
        webView.evaluateJavaScript("Leafmark.scrollToLine(\(line))", completionHandler: nil)
    }

    private static func baseURL(for url: URL?) -> String {
        guard let dir = url?.deletingLastPathComponent().path else { return "" }
        let encoded = dir.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? dir
        return "\(DocumentSchemeHandler.scheme)://local\(encoded.hasSuffix("/") ? encoded : encoded + "/")"
    }

    // MARK: Links

    private func open(href: String) {
        if let url = URL(string: href), let scheme = url.scheme?.lowercased(), scheme != "file" {
            NSWorkspace.shared.open(url)
            return
        }
        // Local path, relative to the document.
        let parts = href.split(separator: "#", maxSplits: 1, omittingEmptySubsequences: false)
        let rawPath = String(parts.first ?? "")
        let path = rawPath.removingPercentEncoding ?? rawPath
        guard !path.isEmpty else { return }
        let base = documentURL?.deletingLastPathComponent()
        let target: URL
        if href.lowercased().hasPrefix("file:"), let url = URL(string: rawPath) {
            target = url
        } else if path.hasPrefix("/") {
            target = URL(fileURLWithPath: path)
        } else if path.hasPrefix("~") {
            target = URL(fileURLWithPath: (path as NSString).expandingTildeInPath)
        } else if let base {
            target = base.appendingPathComponent(path).standardizedFileURL
        } else {
            NSSound.beep()
            return
        }
        guard FileManager.default.fileExists(atPath: target.path) else {
            NSSound.beep()
            return
        }
        if MarkdownFiles.isMarkdown(target) {
            NSDocumentController.shared.openDocument(withContentsOf: target, display: true) { _, _, _ in }
        } else {
            NSWorkspace.shared.open(target)
        }
    }

    // MARK: Find

    func showFind() {
        isFindVisible = true
    }

    func hideFind() {
        isFindVisible = false
        findHasNoMatch = false
        webView.window?.makeFirstResponder(webView)
    }

    func find(backwards: Bool = false) {
        guard !findText.isEmpty else { return }
        let config = WKFindConfiguration()
        config.backwards = backwards
        config.wraps = true
        config.caseSensitive = false
        let text = findText
        // A long document is added to the page in parts; make sure all of it is there first.
        webView.evaluateJavaScript("window.Leafmark && Leafmark.flush && Leafmark.flush(); null") { [weak self] _, _ in
            self?.webView.find(text, configuration: config) { [weak self] result in
                self?.findHasNoMatch = !result.matchFound
            }
        }
    }

    // MARK: Export & print

    func exportHTML(named name: String) {
        webView.callAsyncJavaScript("return Leafmark.exportHTML(title);", arguments: ["title": name],
                                    in: nil, in: .page) { [weak self] result in
            guard case let .success(value) = result, let html = value as? String else {
                NSSound.beep()
                return
            }
            let panel = NSSavePanel()
            panel.allowedContentTypes = [.html]
            panel.nameFieldStringValue = name + ".html"
            panel.canCreateDirectories = true
            self?.present(panel) { url in
                do {
                    try html.write(to: url, atomically: true, encoding: .utf8)
                } catch {
                    NSAlert(error: error).runModal()
                }
            }
        }
    }

    func exportPDF(named name: String) {
        let panel = NSSavePanel()
        panel.allowedContentTypes = [.pdf]
        panel.nameFieldStringValue = name + ".pdf"
        panel.canCreateDirectories = true
        present(panel) { [weak self] url in
            self?.printDocument(saveTo: url)
        }
    }

    func printDocument(saveTo url: URL? = nil) {
        Task { @MainActor in
            // The whole document must be on the page, and paper is white, so print with the light theme.
            _ = try? await webView.callAsyncJavaScript(
                "if (window.Leafmark && Leafmark.flush) Leafmark.flush(); return null;",
                arguments: [:], in: nil, contentWorld: .page)
            if options.theme != "light" {
                themeBeforePrint = options.theme
                _ = try? await webView.callAsyncJavaScript(
                    "await Leafmark.setOptions({theme: 'light'}); return null;",
                    arguments: [:], in: nil, contentWorld: .page)
            }
            let info = (NSPrintInfo.shared.copy() as? NSPrintInfo) ?? NSPrintInfo()
            info.topMargin = 40
            info.bottomMargin = 40
            info.leftMargin = 40
            info.rightMargin = 40
            info.horizontalPagination = .fit
            info.verticalPagination = .automatic
            info.isHorizontallyCentered = false
            info.isVerticallyCentered = false
            if let url {
                info.jobDisposition = .save
                info.dictionary()[NSPrintInfo.AttributeKey.jobSavingURL.rawValue] = url
            }
            let operation = webView.printOperation(with: info)
            operation.showsPrintPanel = url == nil
            operation.showsProgressPanel = true
            operation.jobTitle = documentURL?.deletingPathExtension().lastPathComponent ?? "Untitled"
            // Without a frame WebKit prints blank pages.
            operation.view?.frame = NSRect(origin: .zero, size: info.paperSize)
            if let window = webView.window {
                operation.runModal(for: window, delegate: self,
                                   didRun: #selector(printOperationDidRun(_:success:contextInfo:)),
                                   contextInfo: nil)
            } else {
                operation.run()
                restoreThemeAfterPrint()
            }
        }
    }

    @objc private func printOperationDidRun(_ operation: NSPrintOperation, success: Bool,
                                            contextInfo: UnsafeMutableRawPointer?) {
        restoreThemeAfterPrint()
    }

    private func restoreThemeAfterPrint() {
        guard let theme = themeBeforePrint else { return }
        themeBeforePrint = nil
        webView.callAsyncJavaScript("Leafmark.setOptions({theme: t}); return null;",
                                    arguments: ["t": theme], in: nil, in: .page) { _ in }
    }

    private func present(_ panel: NSSavePanel, then handler: @escaping (URL) -> Void) {
        let completion: (NSApplication.ModalResponse) -> Void = { response in
            guard response == .OK, let url = panel.url else { return }
            handler(url)
        }
        if let window = webView.window ?? NSApp.keyWindow {
            panel.beginSheetModal(for: window, completionHandler: completion)
        } else {
            completion(panel.runModal())
        }
    }
}

// MARK: - Messages from the page

extension PreviewController: WKScriptMessageHandler {
    func userContentController(_ userContentController: WKUserContentController,
                               didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let type = body["type"] as? String else { return }
        switch type {
        case "ready":
            isReady = true
            renderNow()
        case "openLink":
            if let href = body["href"] as? String { open(href: href) }
        case "copy":
            if let text = body["text"] as? String {
                NSPasteboard.general.clearContents()
                NSPasteboard.general.setString(text, forType: .string)
            }
        case "scrolled":
            if let line = (body["line"] as? NSNumber)?.intValue { onScrollLine?(line) }
        case "toggleTask":
            if let line = (body["line"] as? NSNumber)?.intValue, line >= 0 {
                onToggleTask?(line, (body["checked"] as? Bool) ?? false)
            }
        default:
            break
        }
    }
}

// MARK: - Navigation

extension PreviewController: WKNavigationDelegate {
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard let url = navigationAction.request.url else { return .cancel }
        if url.scheme == AppSchemeHandler.scheme { return .allow }
        if navigationAction.navigationType == .linkActivated { NSWorkspace.shared.open(url) }
        return .cancel
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        isReady = false
        webView.reload()
    }
}

/// Avoids a retain cycle between the web view's content controller and its handler.
private final class WeakMessageHandler: NSObject, WKScriptMessageHandler {
    weak var target: WKScriptMessageHandler?
    init(_ target: WKScriptMessageHandler) { self.target = target }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        target?.userContentController(controller, didReceive: message)
    }
}

/// The preview web view. Routes Edit ▸ Find commands to the preview's find bar,
/// and opens Markdown files dropped onto it.
final class PreviewWebView: WKWebView {
    weak var controller: PreviewController?

    override func draggingEntered(_ sender: NSDraggingInfo) -> NSDragOperation {
        MarkdownFiles.urls(in: sender.draggingPasteboard).isEmpty ? [] : .copy
    }

    override func draggingUpdated(_ sender: NSDraggingInfo) -> NSDragOperation {
        MarkdownFiles.urls(in: sender.draggingPasteboard).isEmpty ? [] : .copy
    }

    override func performDragOperation(_ sender: NSDraggingInfo) -> Bool {
        let urls = MarkdownFiles.urls(in: sender.draggingPasteboard)
        guard !urls.isEmpty else { return false }
        MarkdownFiles.open(urls)
        return true
    }

    @objc override func performTextFinderAction(_ sender: Any?) {
        handleFind(tag: (sender as? NSValidatedUserInterfaceItem)?.tag ?? 1)
    }

    @objc func performFindPanelAction(_ sender: Any?) {
        handleFind(tag: (sender as? NSValidatedUserInterfaceItem)?.tag ?? 1)
    }

    private func handleFind(tag: Int) {
        guard let controller else { return }
        switch NSTextFinder.Action(rawValue: tag) {
        case .nextMatch?:
            if controller.isFindVisible { controller.find() } else { controller.showFind() }
        case .previousMatch?:
            if controller.isFindVisible { controller.find(backwards: true) } else { controller.showFind() }
        case .hideFindInterface?:
            controller.hideFind()
        default:
            controller.showFind()
        }
    }

    override func validateUserInterfaceItem(_ item: NSValidatedUserInterfaceItem) -> Bool {
        if item.action == #selector(performTextFinderAction(_:)) || item.action == #selector(performFindPanelAction(_:)) {
            return true
        }
        return super.validateUserInterfaceItem(item)
    }
}
