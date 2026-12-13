import AppKit
import SwiftUI

/// Dragging Markdown files onto a Leafmark window opens them (as tabs).
enum MarkdownFiles {
    static let extensions: Set<String> = ["md", "markdown", "mdown", "mkd", "mkdn", "mdwn", "mdtxt", "mdtext"]

    static func isMarkdown(_ url: URL) -> Bool {
        extensions.contains(url.pathExtension.lowercased())
    }

    /// Markdown file URLs on a pasteboard (e.g. a drag from Finder).
    static func urls(in pasteboard: NSPasteboard) -> [URL] {
        let objects = pasteboard.readObjects(forClasses: [NSURL.self],
                                             options: [.urlReadingFileURLsOnly: true]) ?? []
        return objects.compactMap { $0 as? URL }.filter(isMarkdown)
    }

    static func open(_ urls: [URL]) {
        for url in urls {
            NSDocumentController.shared.openDocument(withContentsOf: url, display: true) { _, _, _ in }
        }
    }
}

/// The editor's text view: dropped Markdown files open instead of pasting their path.
final class EditorTextView: NSTextView {
    override func draggingEntered(_ sender: NSDraggingInfo) -> NSDragOperation {
        MarkdownFiles.urls(in: sender.draggingPasteboard).isEmpty ? super.draggingEntered(sender) : .copy
    }

    override func draggingUpdated(_ sender: NSDraggingInfo) -> NSDragOperation {
        MarkdownFiles.urls(in: sender.draggingPasteboard).isEmpty ? super.draggingUpdated(sender) : .copy
    }

    override func performDragOperation(_ sender: NSDraggingInfo) -> Bool {
        let urls = MarkdownFiles.urls(in: sender.draggingPasteboard)
        guard !urls.isEmpty else { return super.performDragOperation(sender) }
        MarkdownFiles.open(urls)
        return true
    }
}

extension View {
    /// Drops of Markdown files anywhere else in the window (sidebar, status bar).
    func opensDroppedMarkdownFiles() -> some View {
        dropDestination(for: URL.self) { urls, _ in
            let markdown = urls.filter { $0.isFileURL && MarkdownFiles.isMarkdown($0) }
            guard !markdown.isEmpty else { return false }
            MarkdownFiles.open(markdown)
            return true
        }
    }
}
