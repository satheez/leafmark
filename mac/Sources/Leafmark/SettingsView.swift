import AppKit
import SwiftUI
import UniformTypeIdentifiers

struct SettingsView: View {
    var body: some View {
        TabView {
            GeneralSettings()
                .tabItem { Label("General", systemImage: "gearshape") }
            EditorSettings()
                .tabItem { Label("Editor", systemImage: "character.cursor.ibeam") }
            PreviewSettings()
                .tabItem { Label("Preview", systemImage: "doc.richtext") }
        }
        .frame(width: 460)
    }
}

private struct GeneralSettings: View {
    @AppStorage(Keys.appearance) private var appearance = AppAppearance.system.rawValue
    @AppStorage(Keys.openMode) private var openMode = ViewMode.preview.rawValue
    @AppStorage(Keys.draftsEnabled) private var draftsEnabled = true
    @AppStorage(Keys.openInTabs) private var openInTabs = true
    @State private var defaultAppMessage: String?

    var body: some View {
        Form {
            Section {
                Picker("Appearance", selection: $appearance) {
                    ForEach(AppAppearance.allCases) { Text($0.title).tag($0.rawValue) }
                }
                .pickerStyle(.segmented)
                .onChange(of: appearance) { _, _ in AppAppearance.applyCurrent() }

                Picker("Open files in", selection: $openMode) {
                    ForEach(ViewMode.allCases) { Text($0.title).tag($0.rawValue) }
                }
                Toggle("Open documents in tabs", isOn: $openInTabs)
            }

            Section {
                Toggle("Keep new documents as drafts", isOn: $draftsEnabled)
                LabeledContent("Drafts folder") {
                    Button("Show in Finder") { DraftStore.shared.revealFolder() }
                }
            } header: {
                Text("Drafts")
            } footer: {
                Text("New documents save automatically and appear in the sidebar, so nothing is lost when you close them. Empty drafts are removed.")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }

            Section {
                LabeledContent("Default app") {
                    VStack(alignment: .trailing, spacing: 4) {
                        Button("Use Leafmark for Markdown Files") { makeDefault() }
                        if let defaultAppMessage {
                            Text(defaultAppMessage)
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                    }
                }
            } footer: {
                Text("Double-clicking any .md file will open it in Leafmark.")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
        }
        .formStyle(.grouped)
        .fixedSize(horizontal: false, vertical: true)
    }

    private func makeDefault() {
        let app = Bundle.main.bundleURL
        NSWorkspace.shared.setDefaultApplication(at: app, toOpen: .markdownText) { error in
            DispatchQueue.main.async {
                defaultAppMessage = error == nil ? "Leafmark is now the default." : "Couldn't change the default app."
            }
        }
    }
}

private struct EditorSettings: View {
    @AppStorage(Keys.editorFontSize) private var fontSize = Defaults.editorFontSize
    @AppStorage(Keys.editorWrap) private var wrap = true
    @AppStorage(Keys.editorSpellCheck) private var spellCheck = false

    var body: some View {
        Form {
            Section {
                Stepper(value: $fontSize, in: Defaults.fontSizeRange, step: 1) {
                    LabeledContent("Font size", value: "\(Int(fontSize)) pt")
                }
                Toggle("Wrap long lines", isOn: $wrap)
                Toggle("Check spelling while typing", isOn: $spellCheck)
            }
        }
        .formStyle(.grouped)
        .fixedSize(horizontal: false, vertical: true)
    }
}

private struct PreviewSettings: View {
    @AppStorage(Keys.previewFontSize) private var fontSize = Defaults.previewFontSize
    @AppStorage(Keys.previewWidth) private var width = PreviewWidth.comfortable.rawValue
    @AppStorage(Keys.previewFont) private var font = PreviewFont.system.rawValue
    @AppStorage(Keys.syncScroll) private var syncScroll = true
    @AppStorage(Keys.previewOnLeft) private var previewOnLeft = false

    var body: some View {
        Form {
            Section("Text") {
                Stepper(value: $fontSize, in: Defaults.fontSizeRange, step: 1) {
                    LabeledContent("Text size", value: "\(Int(fontSize)) pt")
                }
                Picker("Typeface", selection: $font) {
                    ForEach(PreviewFont.allCases) { Text($0.title).tag($0.rawValue) }
                }
                .pickerStyle(.segmented)
                Picker("Page width", selection: $width) {
                    ForEach(PreviewWidth.allCases) { Text($0.title).tag($0.rawValue) }
                }
                .pickerStyle(.segmented)
            }
            Section("Split view") {
                Picker("Preview side", selection: $previewOnLeft) {
                    Text("Left").tag(true)
                    Text("Right").tag(false)
                }
                .pickerStyle(.segmented)
                Toggle("Scroll preview with the editor", isOn: $syncScroll)
            }
        }
        .formStyle(.grouped)
        .fixedSize(horizontal: false, vertical: true)
    }
}
