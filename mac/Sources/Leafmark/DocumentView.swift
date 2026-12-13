import AppKit
import SwiftUI

/// One document window: editor, preview, or both side by side.
struct DocumentView: View {
    @Binding var document: MarkdownDocument
    let fileURL: URL?

    @StateObject private var preview = PreviewController()
    @StateObject private var editor = EditorController()
    @StateObject private var scrollState = ScrollState()
    @State private var mode: ViewMode
    @State private var dragStartFraction: Double?

    @Environment(\.colorScheme) private var colorScheme
    @AppStorage(Keys.editorFontSize) private var editorFontSize = Defaults.editorFontSize
    @AppStorage(Keys.editorWrap) private var editorWrap = true
    @AppStorage(Keys.editorSpellCheck) private var editorSpellCheck = false
    @AppStorage(Keys.previewFontSize) private var previewFontSize = Defaults.previewFontSize
    @AppStorage(Keys.previewWidth) private var previewWidth = PreviewWidth.comfortable.rawValue
    @AppStorage(Keys.previewFont) private var previewFont = PreviewFont.system.rawValue
    @AppStorage(Keys.syncScroll) private var syncScroll = true
    @AppStorage(Keys.previewOnLeft) private var previewOnLeft = false
    @AppStorage(Keys.splitFraction) private var splitFraction = 0.5
    @AppStorage(Keys.openInTabs) private var openInTabs = true
    @AppStorage(Keys.sidebarVisible) private var sidebarVisible = true
    @State private var columns: NavigationSplitViewVisibility = .all

    private static let handleWidth: CGFloat = 7

    init(document: Binding<MarkdownDocument>, fileURL: URL?) {
        _document = document
        self.fileURL = fileURL
        let preferred = ViewMode(rawValue: UserDefaults.standard.string(forKey: Keys.openMode) ?? "") ?? .preview
        // An empty document (new draft or untitled) starts with the editor visible.
        let isNew = document.wrappedValue.text.isEmpty
        _mode = State(initialValue: isNew && preferred == .preview ? .split : preferred)
    }

    var body: some View {
        NavigationSplitView(columnVisibility: $columns) {
            SidebarView(currentURL: fileURL, text: document.text, scroll: scrollState, onSelectHeading: jump(to:))
                .navigationSplitViewColumnWidth(min: 200, ideal: 250, max: 380)
        } detail: {
            withToolbar(
                VStack(spacing: 0) {
                    workspace
                    StatusBar(text: document.text, isDraft: isDraft, mode: mode)
                }
                .navigationSubtitle(isDraft ? "Draft" : "")
            )
        }
        .tint(.leaf)
        .opensDroppedMarkdownFiles()
        .background(WindowConfigurator(preferTabs: openInTabs, onAttach: windowAttached, onClose: windowWillClose))
        .onAppear {
            columns = sidebarVisible ? .all : .detailOnly
        }
        .onChange(of: columns) { _, newValue in sidebarVisible = newValue != .detailOnly }
        .focusedSceneValue(\.viewMode, $mode)
        .focusedSceneValue(\.documentActions, DocumentActions(preview: preview, exportName: exportName))
        .onAppear(perform: setUp)
        .onChange(of: document.text) { _, newValue in
            editor.setText(newValue)
            preview.update(source: newValue)
            if isDraft, let url = fileURL {
                DraftStore.shared.noteTextChanged(newValue, for: url)
                if let doc = editor.document { DraftStore.shared.scheduleAutoName(doc, text: newValue) }
            }
            editor.scheduleSave()
        }
        .onChange(of: fileURL) { _, newValue in preview.documentURL = newValue }
        .onChange(of: previewOptions) { _, newValue in preview.update(options: newValue) }
        .onChange(of: editorConfig) { _, _ in applyEditorConfig() }
        .onChange(of: mode) { _, newValue in
            editor.setCentered(newValue == .editor)
            focus(for: newValue)
        }
    }

    private var isDraft: Bool { DraftStore.isDraft(fileURL) }

    /// Editor, divider and preview.
    private var workspace: some View {
        GeometryReader { geo in
            let layout = paneLayout(total: geo.size.width)
            let height = geo.size.height
            // Both panes always stay in the view tree (only moved/hidden), so the
            // editor keeps its undo history and the preview never reloads.
            ZStack(alignment: .topLeading) {
                EditorPane(controller: editor, isHidden: mode == .preview)
                    .frame(width: layout.editorWidth, height: height)
                    .overlay(alignment: .topLeading) {
                        if document.text.isEmpty && mode != .preview {
                            Text("Start writing…")
                                .font(.system(size: editorFontSize, design: .monospaced))
                                .foregroundStyle(.tertiary)
                                .padding(.leading, editor.textInset + 5)
                                .padding(.top, 18)
                                .allowsHitTesting(false)
                        }
                    }
                    .padding(.leading, layout.editorX)
                PreviewPane(controller: preview, isHidden: mode == .editor)
                    .frame(width: layout.previewWidth, height: height)
                    .overlay(alignment: .topTrailing) {
                        if preview.isFindVisible && mode != .editor {
                            FindBar(controller: preview)
                                .padding(10)
                        }
                    }
                    .padding(.leading, layout.previewX)
                SplitHandle(
                    isHidden: mode != .split,
                    onDrag: { dx in drag(by: dx, total: geo.size.width) },
                    onDragEnd: { dragStartFraction = nil },
                    onDoubleClick: { splitFraction = 0.5 }
                )
                .frame(width: Self.handleWidth, height: height)
                .padding(.leading, layout.handleX)
            }
            .frame(width: geo.size.width, height: height, alignment: .topLeading)
        }
        .frame(minWidth: 420, minHeight: 300)
    }

    // MARK: Toolbar
    // Grouped by purpose: layout (centre) · text size and export (right edge).

    @ToolbarContentBuilder
    private var toolbarContent: some ToolbarContent {
        ToolbarItemGroup(placement: .principal) {
            modePicker
            if mode == .split { swapButton }
        }
        ToolbarItem(placement: .primaryAction) { textSizeControls }
        ToolbarItem(placement: .primaryAction) { exportMenu }
    }

    #if compiler(>=6.2)
    /// macOS 26+: spacers push the right-hand groups to the window edge and keep them apart.
    @available(macOS 26.0, *)
    @ToolbarContentBuilder
    private var glassToolbarContent: some ToolbarContent {
        ToolbarItemGroup(placement: .principal) {
            modePicker
            if mode == .split { swapButton }
        }
        ToolbarSpacer(.flexible)
        ToolbarItem { textSizeControls }
        ToolbarSpacer(.fixed)
        ToolbarItem { exportMenu }
    }
    #endif

    @ViewBuilder
    private func withToolbar<Content: View>(_ content: Content) -> some View {
        #if compiler(>=6.2)
        if #available(macOS 26.0, *) {
            content.toolbar { glassToolbarContent }
        } else {
            content.toolbar { toolbarContent }
        }
        #else
        content.toolbar { toolbarContent }
        #endif
    }

    private var modePicker: some View {
        Picker("View", selection: $mode) {
            ForEach(ViewMode.allCases) { m in
                Label(m.shortTitle, systemImage: m.symbol)
                    .help("\(m.title) (⌘\(String(m.shortcut.character)))")
                    .tag(m)
            }
        }
        .pickerStyle(.segmented)
        .labelStyle(.iconOnly)
    }

    private var swapButton: some View {
        Button {
            previewOnLeft.toggle()
        } label: {
            Label("Swap Sides", systemImage: "arrow.left.arrow.right")
        }
        .help("Swap editor and preview sides")
    }

    /// One bordered unit: A−  100%  A+
    private var textSizeControls: some View {
        HStack(spacing: 0) {
            Button(action: TextZoom.smaller) {
                Image(systemName: "textformat.size.smaller")
            }
            .help("Make text smaller (⌘−)")
            .disabled(previewFontSize <= Defaults.fontSizeRange.lowerBound)

            Divider().frame(height: 14)

            Button(action: TextZoom.reset) {
                Text("\(Int((previewFontSize / Defaults.previewFontSize * 100).rounded()))%")
                    .font(.system(size: 11, weight: .medium))
                    .monospacedDigit()
            }
            .help("Reset text size (⌘0)")

            Divider().frame(height: 14)

            Button(action: TextZoom.bigger) {
                Image(systemName: "textformat.size.larger")
            }
            .help("Make text bigger (⌘+)")
            .disabled(previewFontSize >= Defaults.fontSizeRange.upperBound)
        }
        .buttonStyle(SegmentButtonStyle())
        .padding(.horizontal, 2)
        .background(RoundedRectangle(cornerRadius: 7).fill(Color.primary.opacity(0.06)))
        .overlay(RoundedRectangle(cornerRadius: 7).strokeBorder(Color.primary.opacity(0.1)))
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Text Size")
    }

    private var exportMenu: some View {
        Menu {
            Button("Export as HTML…") { preview.exportHTML(named: exportName) }
            Button("Export as PDF…") { preview.exportPDF(named: exportName) }
            Divider()
            Button("Print…") { preview.printDocument() }
        } label: {
            Label("Export", systemImage: "square.and.arrow.up")
        }
        .help("Export or print")
    }

    // MARK: Layout

    private struct PaneLayout {
        var editorX: CGFloat = 0
        var editorWidth: CGFloat = 0
        var previewX: CGFloat = 0
        var previewWidth: CGFloat = 0
        var handleX: CGFloat = 0
    }

    private func paneLayout(total: CGFloat) -> PaneLayout {
        switch mode {
        case .editor:
            return PaneLayout(editorWidth: total, previewX: total, handleX: total)
        case .preview:
            return PaneLayout(previewWidth: total)
        case .split:
            let usable = max(0, total - Self.handleWidth)
            let editorWidth = (usable * CGFloat(splitFraction)).rounded()
            let previewWidth = usable - editorWidth
            if previewOnLeft {
                return PaneLayout(editorX: previewWidth + Self.handleWidth, editorWidth: editorWidth,
                                  previewX: 0, previewWidth: previewWidth, handleX: previewWidth)
            }
            return PaneLayout(editorX: 0, editorWidth: editorWidth,
                              previewX: editorWidth + Self.handleWidth, previewWidth: previewWidth,
                              handleX: editorWidth)
        }
    }

    /// `dx` is the horizontal distance dragged since the mouse went down.
    private func drag(by dx: CGFloat, total: CGFloat) {
        let usable = total - Self.handleWidth
        guard usable > 0 else { return }
        let start = dragStartFraction ?? splitFraction
        if dragStartFraction == nil { dragStartFraction = start }
        // splitFraction is the editor's share; when the editor is on the right, dragging right shrinks it.
        let change = Double(dx / usable) * (previewOnLeft ? -1 : 1)
        splitFraction = min(0.85, max(0.15, start + change))
    }

    // MARK: Wiring

    private var exportName: String {
        fileURL?.deletingPathExtension().lastPathComponent ?? "Untitled"
    }

    private var previewOptions: PreviewController.Options {
        PreviewController.Options(
            theme: colorScheme == .dark ? "dark" : "light",
            fontSize: previewFontSize,
            width: previewWidth,
            font: previewFont
        )
    }

    private struct EditorConfig: Equatable {
        var fontSize: Double
        var wrap: Bool
        var spellCheck: Bool
    }

    private var editorConfig: EditorConfig {
        EditorConfig(fontSize: editorFontSize, wrap: editorWrap, spellCheck: editorSpellCheck)
    }

    private func applyEditorConfig() {
        editor.configure(fontSize: editorFontSize, wraps: editorWrap, spellCheck: editorSpellCheck)
    }

    private func setUp() {
        applyEditorConfig()
        editor.setCentered(mode == .editor)
        editor.setText(document.text)
        editor.onTextChange = { text in
            if document.text != text { document.text = text }
        }
        editor.onScrollLine = { line in
            if mode == .split && syncScroll { preview.scrollTo(line: line) }
            if mode == .editor { scrollState.topLine = line }
        }
        preview.onScrollLine = { line in
            if mode != .editor { scrollState.topLine = line }
        }
        preview.onToggleTask = { line, checked in
            editor.toggleTask(line: line, checked: checked)
        }
        preview.documentURL = fileURL
        preview.update(options: previewOptions)
        preview.update(source: document.text)
        preview.renderNow()
        DispatchQueue.main.async { focus(for: mode) }
    }

    /// Jump to a heading picked in the outline.
    private func jump(to item: OutlineItem) {
        scrollState.topLine = item.line
        editor.reveal(line: item.line)
        preview.scrollTo(line: item.line)
    }

    /// Untitled windows (e.g. the one macOS opens at launch) become drafts immediately.
    private func windowAttached(_ window: NSWindow) {
        // The system adds newly opened files to Recents a moment after they open.
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) { DraftStore.shared.refreshRecents() }
        guard DraftStore.isEnabled, fileURL == nil else { return }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) {
            if let doc = NSDocumentController.shared.document(for: window), doc.fileURL == nil {
                DraftStore.shared.adopt(doc)
            }
        }
    }

    /// A draft closed while still empty is removed, so the sidebar only lists real drafts.
    private func windowWillClose() {
        guard isDraft, let url = fileURL, document.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
        DraftStore.shared.discardIfEmpty(url)
    }

    private func focus(for mode: ViewMode) {
        guard let window = editor.textView.window ?? preview.webView.window else { return }
        switch mode {
        case .preview:
            window.makeFirstResponder(preview.webView)
        case .split, .editor:
            window.makeFirstResponder(editor.textView)
        }
    }
}

/// Fixed-size, full-area click targets — the toolbar can't shrink these.
private struct SegmentButtonStyle: ButtonStyle {
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(size: 13))
            .frame(minWidth: 30, minHeight: 26)
            .padding(.horizontal, 2)
            .contentShape(Rectangle())
            .foregroundStyle(isEnabled ? Color.primary : Color.secondary.opacity(0.5))
            .background(
                RoundedRectangle(cornerRadius: 5)
                    .fill(Color.primary.opacity(configuration.isPressed ? 0.12 : 0))
            )
    }
}

// MARK: - Status bar

/// Quiet footer: word count, reading time and save state.
private struct StatusBar: View {
    let text: String
    let isDraft: Bool
    let mode: ViewMode

    var body: some View {
        let words = Self.wordCount(text)
        HStack(spacing: 14) {
            Text("\(words.formatted()) \(words == 1 ? "word" : "words")")
            Text("\(max(1, Int((Double(words) / 230).rounded(.up)))) min read")
            Spacer()
            if isDraft {
                Label("Draft · Saved automatically", systemImage: "checkmark.circle")
                    .foregroundStyle(Color.leaf)
            }
        }
        .font(.caption)
        .foregroundStyle(.secondary)
        .monospacedDigit()
        .padding(.horizontal, 12)
        .frame(height: 24)
        .background(.bar)
        .overlay(alignment: .top) { Divider() }
    }

    /// Fast word count without allocating substrings.
    static func wordCount(_ text: String) -> Int {
        var count = 0
        var inWord = false
        for scalar in text.unicodeScalars {
            let v = scalar.value
            let isSpace = v < 128 ? (v == 32 || (v >= 9 && v <= 13)) : scalar.properties.isWhitespace
            if isSpace {
                inWord = false
            } else if !inWord {
                inWord = true
                count += 1
            }
        }
        return count
    }
}

// MARK: - Window

/// Makes new document windows open as tabs, and reports when the window closes.
private struct WindowConfigurator: NSViewRepresentable {
    let preferTabs: Bool
    let onAttach: (NSWindow) -> Void
    let onClose: () -> Void

    func makeNSView(context: Context) -> WindowConfiguratorView {
        let view = WindowConfiguratorView()
        view.onAttach = onAttach
        return view
    }

    func updateNSView(_ view: WindowConfiguratorView, context: Context) {
        view.preferTabs = preferTabs
        view.onAttach = onAttach
        view.onClose = onClose
        view.configure()
    }
}

final class WindowConfiguratorView: NSView {
    var preferTabs = true
    var onAttach: ((NSWindow) -> Void)?
    var onClose: (() -> Void)?
    private var observers: [NSObjectProtocol] = []
    private weak var attachedWindow: NSWindow?
    private static let frameKey = "documentWindowFrame"

    override func viewWillMove(toWindow newWindow: NSWindow?) {
        super.viewWillMove(toWindow: newWindow)
        if let newWindow { configure(newWindow) }
    }

    override func viewDidMoveToWindow() {
        super.viewDidMoveToWindow()
        guard let window, window !== attachedWindow else { return }
        observers.forEach { NotificationCenter.default.removeObserver($0) }
        observers = []
        attachedWindow = window
        configure(window)
        restoreFrame(of: window)
        onAttach?(window)
        selectAsTab(window)

        let center = NotificationCenter.default
        observers.append(center.addObserver(forName: NSWindow.willCloseNotification, object: window, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.onClose?() }
        })
        for name in [NSWindow.didResizeNotification, NSWindow.didMoveNotification] {
            observers.append(center.addObserver(forName: name, object: window, queue: .main) { note in
                MainActor.assumeIsolated {
                    guard let w = note.object as? NSWindow, !w.styleMask.contains(.fullScreen) else { return }
                    UserDefaults.standard.set(NSStringFromRect(w.frame), forKey: Self.frameKey)
                }
            })
        }
    }

    /// A newly opened document becomes the selected tab (joining the existing
    /// window's tab group if macOS didn't already put it there).
    private func selectAsTab(_ window: NSWindow) {
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) { [weak self, weak window] in
            MainActor.assumeIsolated {
                guard let self, let window, window.isVisible else { return }
                if self.preferTabs, (window.tabbedWindows?.count ?? 1) <= 1,
                   let host = NSApp.orderedWindows.first(where: {
                       $0 !== window && $0.isVisible && $0.tabbingIdentifier == window.tabbingIdentifier
                   }) {
                    host.addTabbedWindow(window, ordered: .above)
                }
                window.makeKeyAndOrderFront(nil)
            }
        }
    }

    /// New windows open at the size and place the last one was left at.
    private func restoreFrame(of window: NSWindow) {
        guard let saved = UserDefaults.standard.string(forKey: Self.frameKey) else { return }
        let frame = NSRectFromString(saved)
        guard frame.width >= 420, frame.height >= 300,
              NSScreen.screens.contains(where: { $0.visibleFrame.intersects(frame) }) else { return }
        let apply = {
            // A window joining an existing tab group keeps the group's frame.
            guard (window.tabbedWindows?.count ?? 1) <= 1 else { return }
            window.setFrame(frame, display: true)
        }
        apply()
        DispatchQueue.main.async { apply() } // after SwiftUI's own initial sizing
    }

    func configure(_ target: NSWindow? = nil) {
        guard let window = target ?? window else { return }
        window.tabbingIdentifier = "LeafmarkDocument"
        window.tabbingMode = preferTabs ? .preferred : .automatic
    }

    deinit {
        observers.forEach { NotificationCenter.default.removeObserver($0) }
    }
}

// MARK: - Panes

private struct EditorPane: NSViewRepresentable {
    let controller: EditorController
    let isHidden: Bool

    func makeNSView(context: Context) -> NSScrollView { controller.scrollView }

    func updateNSView(_ view: NSScrollView, context: Context) {
        if view.isHidden != isHidden { view.isHidden = isHidden }
    }
}

private struct PreviewPane: NSViewRepresentable {
    let controller: PreviewController
    let isHidden: Bool

    func makeNSView(context: Context) -> PreviewWebView { controller.webView }

    func updateNSView(_ view: PreviewWebView, context: Context) {
        if view.isHidden != isHidden { view.isHidden = isHidden }
    }
}

/// The bar between editor and preview. An AppKit view, so it reliably gets the
/// mouse and the resize cursor even next to the text and web views.
private struct SplitHandle: NSViewRepresentable {
    let isHidden: Bool
    let onDrag: (CGFloat) -> Void
    let onDragEnd: () -> Void
    let onDoubleClick: () -> Void

    func makeNSView(context: Context) -> SplitHandleView { SplitHandleView() }

    func updateNSView(_ view: SplitHandleView, context: Context) {
        view.onDrag = onDrag
        view.onDragEnd = onDragEnd
        view.onDoubleClick = onDoubleClick
        if view.isHidden != isHidden { view.isHidden = isHidden }
    }
}

final class SplitHandleView: NSView {
    var onDrag: ((CGFloat) -> Void)?
    var onDragEnd: (() -> Void)?
    var onDoubleClick: (() -> Void)?
    private var dragStartX: CGFloat?

    override var mouseDownCanMoveWindow: Bool { false }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

    override func resetCursorRects() {
        addCursorRect(bounds, cursor: .resizeLeftRight)
    }

    override func mouseDown(with event: NSEvent) {
        if event.clickCount == 2 {
            onDoubleClick?()
            return
        }
        dragStartX = event.locationInWindow.x
    }

    override func mouseDragged(with event: NSEvent) {
        guard let start = dragStartX else { return }
        onDrag?(event.locationInWindow.x - start)
    }

    override func mouseUp(with event: NSEvent) {
        guard dragStartX != nil else { return }
        dragStartX = nil
        onDragEnd?()
    }

    override func draw(_ dirtyRect: NSRect) {
        NSColor.textBackgroundColor.setFill()
        bounds.fill()
        NSColor.separatorColor.setFill()
        NSRect(x: floor((bounds.width - 1) / 2), y: 0, width: 1, height: bounds.height).fill()
    }

    override func viewDidChangeEffectiveAppearance() {
        super.viewDidChangeEffectiveAppearance()
        needsDisplay = true
    }

    override func setFrameSize(_ newSize: NSSize) {
        super.setFrameSize(newSize)
        window?.invalidateCursorRects(for: self)
    }
}

/// Compact find bar for the preview (⌘F, ⌘G, ⇧⌘G, Esc).
private struct FindBar: View {
    @ObservedObject var controller: PreviewController
    @FocusState private var focused: Bool

    var body: some View {
        HStack(spacing: 6) {
            Image(systemName: "magnifyingglass")
                .foregroundStyle(.secondary)
            TextField("Find in preview", text: $controller.findText)
                .textFieldStyle(.plain)
                .frame(width: 180)
                .focused($focused)
                .onSubmit { controller.find() }
                .onChange(of: controller.findText) { _, _ in controller.find() }
            if controller.findHasNoMatch && !controller.findText.isEmpty {
                Text("No matches")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            Button { controller.find(backwards: true) } label: { Image(systemName: "chevron.up") }
                .help("Previous (⇧⌘G)")
            Button { controller.find() } label: { Image(systemName: "chevron.down") }
                .help("Next (⌘G)")
            Button { controller.hideFind() } label: { Image(systemName: "xmark.circle.fill") }
                .foregroundStyle(.secondary)
                .help("Close (Esc)")
                .keyboardShortcut(.cancelAction)
        }
        .buttonStyle(.borderless)
        .padding(.horizontal, 10)
        .padding(.vertical, 7)
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 9))
        .overlay(RoundedRectangle(cornerRadius: 9).strokeBorder(Color(nsColor: .separatorColor)))
        .shadow(color: .black.opacity(0.12), radius: 6, y: 2)
        .onAppear { focused = true }
    }
}

// MARK: - Menu command plumbing

struct DocumentActions {
    let preview: PreviewController
    let exportName: String
}

private struct ViewModeKey: FocusedValueKey { typealias Value = Binding<ViewMode> }
private struct DocumentActionsKey: FocusedValueKey { typealias Value = DocumentActions }

extension FocusedValues {
    var viewMode: Binding<ViewMode>? {
        get { self[ViewModeKey.self] }
        set { self[ViewModeKey.self] = newValue }
    }

    var documentActions: DocumentActions? {
        get { self[DocumentActionsKey.self] }
        set { self[DocumentActionsKey.self] = newValue }
    }
}
