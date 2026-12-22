import AppKit
import SwiftUI

@main
struct LeafmarkApp: App {
    @NSApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate

    var body: some Scene {
        DocumentGroup(newDocument: MarkdownDocument()) { file in
            DocumentView(document: file.$document, fileURL: file.fileURL)
        }
        .commands { LeafmarkCommands() }

        Settings {
            SettingsView()
        }
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate {
    func applicationWillFinishLaunching(_ notification: Notification) {
        // Start with a draft rather than the system Open panel.
        UserDefaults.standard.register(defaults: ["NSShowAppCentricOpenPanelInsteadOfUntitledFile": false])
        AppAppearance.applyCurrent()
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        if SelfCheck.isRunning {
            DispatchQueue.main.asyncAfter(deadline: .now() + 1) {
                MainActor.assumeIsolated { SelfCheck.start() }
            }
            return
        }
        guard DraftStore.isEnabled else { return }
        // Give window restoration and Finder "open file" requests a moment first.
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.8) {
            MainActor.assumeIsolated {
                if NSDocumentController.shared.documents.isEmpty {
                    DraftStore.shared.openFreshDraft()
                }
            }
        }
        // Tidy up empty drafts left from earlier sessions.
        DispatchQueue.main.asyncAfter(deadline: .now() + 3) {
            MainActor.assumeIsolated { DraftStore.shared.removeUnopenedEmptyDrafts() }
        }
    }

    func applicationShouldOpenUntitledFile(_ sender: NSApplication) -> Bool {
        !DraftStore.isEnabled && !SelfCheck.isRunning
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        guard DraftStore.isEnabled, !flag else { return true }
        MainActor.assumeIsolated { DraftStore.shared.openFreshDraft() }
        return false
    }

    func applicationWillTerminate(_ notification: Notification) {
        MainActor.assumeIsolated { DraftStore.shared.removeEmptyDrafts() }
    }
}

struct LeafmarkCommands: Commands {
    @FocusedValue(\.viewMode) private var mode
    @FocusedValue(\.documentActions) private var actions
    @AppStorage(Keys.previewOnLeft) private var previewOnLeft = false

    var body: some Commands {
        CommandGroup(replacing: .newItem) {
            Button("New") {
                if DraftStore.isEnabled {
                    DraftStore.shared.createAndOpen()
                } else {
                    NSDocumentController.shared.newDocument(nil)
                }
            }
            .keyboardShortcut("n")
            // Note: nothing here may touch NSDocumentController while the menu is being built —
            // SwiftUI creates its own document controller during launch, after this runs.
            Button("Open…") { NSDocumentController.shared.openDocument(nil) }
                .keyboardShortcut("o")
        }

        CommandGroup(after: .saveItem) {
            Divider()
            Button("Export as HTML…") { actions?.preview.exportHTML(named: actions?.exportName ?? "Untitled") }
                .keyboardShortcut("e", modifiers: [.command, .shift])
                .disabled(actions == nil)
            Button("Export as PDF…") { actions?.preview.exportPDF(named: actions?.exportName ?? "Untitled") }
                .disabled(actions == nil)
        }

        CommandGroup(replacing: .printItem) {
            Button("Print…") { actions?.preview.printDocument() }
                .keyboardShortcut("p")
                .disabled(actions == nil)
        }

        CommandGroup(before: .toolbar) {
            ForEach(ViewMode.allCases) { m in
                Button {
                    mode?.wrappedValue = m
                } label: {
                    if mode?.wrappedValue == m {
                        Label(m.title, systemImage: "checkmark")
                    } else {
                        Text(m.title)
                    }
                }
                .keyboardShortcut(m.shortcut)
                .disabled(mode == nil)
            }
            Divider()
            Button("Swap Editor and Preview") { previewOnLeft.toggle() }
                .disabled(mode?.wrappedValue != .split)
            Divider()
            Button("Actual Size") { TextZoom.reset() }
                .keyboardShortcut("0")
            Button("Make Text Bigger") { TextZoom.bigger() }
                .keyboardShortcut("+")
            Button("Make Text Smaller") { TextZoom.smaller() }
                .keyboardShortcut("-")
            Divider()
        }

        CommandGroup(replacing: .help) {
            Button("Markdown Syntax Showcase") { HelpFiles.open("Syntax-Showcase.md") }
            Button("Open-Source Licenses") { HelpFiles.open("THIRD_PARTY_NOTICES.md") }
        }
    }
}

/// Opens a bundled read-only help file by copying it to a temporary folder first,
/// so the signed app bundle is never edited.
enum HelpFiles {
    static func open(_ name: String) {
        guard let source = Bundle.main.url(forResource: name, withExtension: nil) else {
            NSSound.beep()
            return
        }
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("Leafmark Help", isDirectory: true)
        let target = dir.appendingPathComponent(name)
        do {
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            if FileManager.default.fileExists(atPath: target.path) {
                try FileManager.default.removeItem(at: target)
            }
            try FileManager.default.copyItem(at: source, to: target)
            NSDocumentController.shared.openDocument(withContentsOf: target, display: true) { _, _, _ in }
        } catch {
            NSAlert(error: error).runModal()
        }
    }
}
