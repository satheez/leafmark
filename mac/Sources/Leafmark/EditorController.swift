import AppKit
import SwiftUI
import UniformTypeIdentifiers

/// Owns the source editor (a plain NSTextView) for one document window.
@MainActor
final class EditorController: NSObject, ObservableObject {
    let scrollView: NSScrollView
    let textView: NSTextView

    /// Called after every user edit with the full text.
    var onTextChange: ((String) -> Void)?
    /// Called when the first visible source line changes (0-based).
    var onScrollLine: ((Int) -> Void)?

    /// Left text inset, published so overlays (the placeholder) can line up with the text.
    @Published private(set) var textInset: CGFloat = 22

    private static let minInset: CGFloat = 22
    /// Comfortable line length for the centred column in Editor-only mode.
    private static let readableWidth: CGFloat = 780
    private var isCentered = false

    private let highlighter = MarkdownHighlighter()
    private var isApplyingExternalText = false
    private var lineStarts: [Int] = [0]
    private var lineStartsValid = false
    private var lastReportedLine = -1
    private var fullHighlightWork: DispatchWorkItem?
    private var wraps = true

    override init() {
        let storage = NSTextStorage()
        let layout = NSLayoutManager()
        storage.addLayoutManager(layout)
        let container = NSTextContainer(containerSize: NSSize(width: 0, height: CGFloat.greatestFiniteMagnitude))
        container.widthTracksTextView = true
        layout.addTextContainer(container)

        textView = EditorTextView(frame: .zero, textContainer: container)
        scrollView = NSScrollView()
        super.init()

        textView.isRichText = false
        textView.importsGraphics = false
        textView.allowsUndo = true
        textView.usesFindBar = true
        textView.isIncrementalSearchingEnabled = true
        textView.isAutomaticQuoteSubstitutionEnabled = false
        textView.isAutomaticDashSubstitutionEnabled = false
        textView.isAutomaticTextReplacementEnabled = false
        textView.isAutomaticSpellingCorrectionEnabled = false
        textView.isAutomaticLinkDetectionEnabled = false
        textView.smartInsertDeleteEnabled = false
        textView.isVerticallyResizable = true
        textView.isHorizontallyResizable = false
        textView.autoresizingMask = [.width]
        textView.minSize = .zero
        textView.maxSize = NSSize(width: CGFloat.greatestFiniteMagnitude, height: CGFloat.greatestFiniteMagnitude)
        textView.textContainerInset = NSSize(width: Self.minInset, height: 18)
        textView.drawsBackground = true
        textView.backgroundColor = .textBackgroundColor
        textView.insertionPointColor = .leaf
        textView.delegate = self
        storage.delegate = self

        scrollView.documentView = textView
        scrollView.hasVerticalScroller = true
        scrollView.autohidesScrollers = true
        scrollView.drawsBackground = true
        scrollView.backgroundColor = .textBackgroundColor
        scrollView.borderType = .noBorder
        scrollView.contentView.postsBoundsChangedNotifications = true
        scrollView.postsFrameChangedNotifications = true
        NotificationCenter.default.addObserver(self, selector: #selector(resized(_:)),
                                               name: NSView.frameDidChangeNotification,
                                               object: scrollView)
        NotificationCenter.default.addObserver(self, selector: #selector(scrolled(_:)),
                                               name: NSView.boundsDidChangeNotification,
                                               object: scrollView.contentView)
        applyFont(size: Defaults.editorFontSize)
        NotificationCenter.default.addObserver(self, selector: #selector(appWillResignActive(_:)),
                                               name: NSApplication.willResignActiveNotification, object: nil)
    }

    @objc private func appWillResignActive(_ note: Notification) {
        saveNow()
    }

    // MARK: Configuration

    /// In Editor-only mode the text sits in a centred column instead of spanning the window.
    func setCentered(_ centered: Bool) {
        isCentered = centered
        updateInset()
    }

    @objc private func resized(_ note: Notification) {
        updateInset()
    }

    private func updateInset() {
        let width = scrollView.contentSize.width
        let inset = isCentered && wraps ? max(Self.minInset, ((width - Self.readableWidth) / 2).rounded()) : Self.minInset
        guard inset != textView.textContainerInset.width else { return }
        textView.textContainerInset = NSSize(width: inset, height: 18)
        textInset = inset
    }

    func configure(fontSize: Double, wraps newWraps: Bool, spellCheck: Bool) {
        if highlighter.fontSize != fontSize {
            applyFont(size: fontSize)
        }
        if textView.isContinuousSpellCheckingEnabled != spellCheck {
            textView.isContinuousSpellCheckingEnabled = spellCheck
        }
        if wraps != newWraps {
            wraps = newWraps
            defer { updateInset() }
            let container = textView.textContainer!
            if newWraps {
                scrollView.hasHorizontalScroller = false
                textView.isHorizontallyResizable = false
                textView.autoresizingMask = [.width]
                container.widthTracksTextView = true
                container.containerSize = NSSize(width: scrollView.contentSize.width, height: CGFloat.greatestFiniteMagnitude)
                textView.frame.size.width = scrollView.contentSize.width
            } else {
                scrollView.hasHorizontalScroller = true
                textView.isHorizontallyResizable = true
                textView.autoresizingMask = []
                container.widthTracksTextView = false
                container.containerSize = NSSize(width: CGFloat.greatestFiniteMagnitude, height: CGFloat.greatestFiniteMagnitude)
            }
        }
    }

    private func applyFont(size: Double) {
        highlighter.fontSize = size
        textView.font = highlighter.baseFont
        textView.typingAttributes = highlighter.baseAttributes
        highlightAll()
    }

    // MARK: Text

    /// Applies text that changed outside the editor (file reload, new document).
    func setText(_ text: String) {
        guard textView.string != text else { return }
        isApplyingExternalText = true
        let selection = textView.selectedRanges
        textView.string = text
        textView.undoManager?.removeAllActions(withTarget: textView)
        textView.undoManager?.removeAllActions(withTarget: textView.textStorage!)
        let length = (text as NSString).length
        textView.selectedRanges = selection.map { value in
            let r = value.rangeValue
            let loc = min(r.location, length)
            return NSValue(range: NSRange(location: loc, length: min(r.length, length - loc)))
        }
        isApplyingExternalText = false
        lineStartsValid = false
        highlightAll()
    }

    /// Toggles "- [ ]" / "- [x]" on a 0-based line as an undoable edit.
    @discardableResult
    func toggleTask(line: Int, checked: Bool) -> Bool {
        guard let lineRange = range(ofLine: line) else { return false }
        let ns = textView.string as NSString
        let lineText = ns.substring(with: lineRange)
        let pattern = #"^([\s>]*(?:[-*+]|\d+[.)])\s+\[)([ xX])\]"#
        guard let regex = try? NSRegularExpression(pattern: pattern),
              let match = regex.firstMatch(in: lineText, range: NSRange(location: 0, length: (lineText as NSString).length))
        else { return false }
        let markRange = match.range(at: 2)
        let target = NSRange(location: lineRange.location + markRange.location, length: 1)
        let replacement = checked ? "x" : " "
        guard ns.substring(with: target) != replacement || !checked else { return true }
        if textView.shouldChangeText(in: target, replacementString: replacement) {
            textView.textStorage?.replaceCharacters(in: target, with: replacement)
            textView.didChangeText()
            textView.undoManager?.setActionName(checked ? "Check Task" : "Uncheck Task")
        }
        return true
    }

    /// Scrolls so `line` (0-based) is at the top and puts the cursor there.
    func reveal(line: Int) {
        guard let range = range(ofLine: line),
              let layout = textView.layoutManager, let container = textView.textContainer else { return }
        let glyphCount = layout.numberOfGlyphs
        layout.ensureLayout(for: container)
        let glyph = layout.glyphIndexForCharacter(at: range.location)
        let rect = glyph < glyphCount
            ? layout.lineFragmentRect(forGlyphAt: glyph, effectiveRange: nil)
            : layout.extraLineFragmentRect
        let y = max(0, rect.minY + textView.textContainerInset.height - 8)
        scrollView.contentView.scroll(to: NSPoint(x: scrollView.contentView.bounds.minX, y: y))
        scrollView.reflectScrolledClipView(scrollView.contentView)
        textView.setSelectedRange(NSRange(location: range.location, length: 0))
    }

    private func range(ofLine line: Int) -> NSRange? {
        rebuildLineStartsIfNeeded()
        guard line >= 0, line < lineStarts.count else { return nil }
        let ns = textView.string as NSString
        let start = lineStarts[line]
        let end = line + 1 < lineStarts.count ? lineStarts[line + 1] - 1 : ns.length
        return NSRange(location: start, length: max(0, end - start))
    }

    private func rebuildLineStartsIfNeeded() {
        guard !lineStartsValid else { return }
        var starts = [0]
        let utf16 = Array(textView.string.utf16)
        starts.reserveCapacity(utf16.count / 40 + 1)
        for (i, unit) in utf16.enumerated() where unit == 10 {
            starts.append(i + 1)
        }
        lineStarts = starts
        lineStartsValid = true
    }

    private func lineNumber(at index: Int) -> Int {
        rebuildLineStartsIfNeeded()
        var lo = 0, hi = lineStarts.count - 1
        while lo < hi {
            let mid = (lo + hi + 1) / 2
            if lineStarts[mid] <= index { lo = mid } else { hi = mid - 1 }
        }
        return lo
    }

    // MARK: Scroll sync

    @objc private func scrolled(_ note: Notification) {
        guard onScrollLine != nil, !scrollView.isHidden,
              let layout = textView.layoutManager, let container = textView.textContainer,
              textView.string.utf16.count > 0 else { return }
        let top = scrollView.contentView.bounds.minY - textView.textContainerInset.height + 4
        let glyph = layout.glyphIndex(for: NSPoint(x: 0, y: max(0, top)), in: container)
        let index = layout.characterIndexForGlyph(at: glyph)
        let line = lineNumber(at: index)
        if line != lastReportedLine {
            lastReportedLine = line
            onScrollLine?(line)
        }
    }

    // MARK: Saving

    private var saveWork: DispatchWorkItem?

    /// The document shown in this editor's window.
    var document: NSDocument? {
        guard let window = textView.window else { return nil }
        return NSDocumentController.shared.document(for: window)
    }

    /// Saves shortly after typing stops, so the file on disk is always current
    /// and closing or quitting never asks "Save changes?".
    func scheduleSave() {
        saveWork?.cancel()
        let work = DispatchWorkItem { [weak self] in self?.saveNow() }
        saveWork = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.6, execute: work)
    }

    func saveNow() {
        saveWork?.cancel()
        guard let document, document.isDocumentEdited else { return }
        guard let url = document.fileURL else {
            if DraftStore.isEnabled { DraftStore.shared.adopt(document) }
            return
        }
        let type = document.fileType ?? UTType.markdownText.identifier
        document.save(to: url, ofType: type, for: .saveOperation) { _ in }
    }

    // MARK: Highlighting

    private func highlightAll() {
        guard let storage = textView.textStorage else { return }
        highlighter.highlight(storage, in: NSRange(location: 0, length: storage.length))
    }

    fileprivate func scheduleFullHighlight() {
        fullHighlightWork?.cancel()
        // Very large files only get the quick per-line pass while typing.
        guard (textView.textStorage?.length ?? 0) < 400_000 else { return }
        let work = DispatchWorkItem { [weak self] in self?.highlightAll() }
        fullHighlightWork = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.3, execute: work)
    }
}

extension EditorController: NSTextViewDelegate {
    func textDidChange(_ notification: Notification) {
        lineStartsValid = false
        guard !isApplyingExternalText else { return }
        onTextChange?(textView.string)
    }
}

extension EditorController: @preconcurrency NSTextStorageDelegate {
    func textStorage(_ textStorage: NSTextStorage, didProcessEditing editedMask: NSTextStorageEditActions,
                     range editedRange: NSRange, changeInLength delta: Int) {
        guard editedMask.contains(.editedCharacters) else { return }
        // Quick pass over the edited lines now; a full pass (for code fences) shortly after.
        let ns = textStorage.string as NSString
        let lines = ns.lineRange(for: NSRange(location: min(editedRange.location, ns.length),
                                              length: min(editedRange.length, ns.length - min(editedRange.location, ns.length))))
        highlighter.highlight(textStorage, in: lines, quick: true)
        scheduleFullHighlight()
    }
}

/// Lightweight Markdown syntax colouring for the editor.
@MainActor
final class MarkdownHighlighter {
    var fontSize: Double = Defaults.editorFontSize {
        didSet { makeFonts() }
    }

    private(set) var baseFont = NSFont.monospacedSystemFont(ofSize: Defaults.editorFontSize, weight: .regular)
    private var boldFont = NSFont.monospacedSystemFont(ofSize: Defaults.editorFontSize, weight: .bold)
    private var italicFont = NSFont.monospacedSystemFont(ofSize: Defaults.editorFontSize, weight: .regular)

    var baseAttributes: [NSAttributedString.Key: Any] {
        [.font: baseFont, .foregroundColor: NSColor.labelColor, .paragraphStyle: paragraph]
    }

    private let paragraph: NSParagraphStyle = {
        let p = NSMutableParagraphStyle()
        p.lineHeightMultiple = 1.18
        return p
    }()

    private let accent = NSColor.leaf
    private let codeColor = NSColor(name: nil) { appearance in
        appearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
            ? NSColor(srgbRed: 1.00, green: 0.60, blue: 0.72, alpha: 1)
            : NSColor(srgbRed: 0.72, green: 0.12, blue: 0.36, alpha: 1)
    }
    private let linkColor = NSColor(name: nil) { appearance in
        appearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
            ? NSColor(srgbRed: 0.36, green: 0.76, blue: 0.88, alpha: 1)
            : NSColor(srgbRed: 0.04, green: 0.43, blue: 0.54, alpha: 1)
    }

    private struct Rule {
        let regex: NSRegularExpression
        let apply: (NSTextStorage, NSTextCheckingResult) -> Void
    }

    private lazy var rules: [Rule] = makeRules()

    init() { makeFonts() }

    private func makeFonts() {
        let size = CGFloat(fontSize)
        baseFont = NSFont.monospacedSystemFont(ofSize: size, weight: .regular)
        boldFont = NSFont.monospacedSystemFont(ofSize: size, weight: .bold)
        let descriptor = baseFont.fontDescriptor.withSymbolicTraits(.italic)
        italicFont = NSFont(descriptor: descriptor, size: size) ?? baseFont
        rules = makeRules()
    }

    private func re(_ pattern: String, _ options: NSRegularExpression.Options = [.anchorsMatchLines]) -> NSRegularExpression {
        // Patterns are constants, so a failure here is a programming error.
        try! NSRegularExpression(pattern: pattern, options: options)
    }

    private func makeRules() -> [Rule] {
        let secondary = NSColor.secondaryLabelColor
        let tertiary = NSColor.tertiaryLabelColor
        let bold = boldFont, italic = italicFont, accent = accent, code = codeColor, link = linkColor
        return [
            // Headings
            Rule(regex: re(#"^ {0,3}(#{1,6})[ \t].*$"#)) { s, m in
                s.addAttribute(.font, value: bold, range: m.range)
                s.addAttribute(.foregroundColor, value: accent, range: m.range(at: 1))
            },
            Rule(regex: re(#"^ {0,3}(=+|-+)[ \t]*$"#)) { s, m in
                s.addAttribute(.foregroundColor, value: tertiary, range: m.range)
            },
            // Block quotes, list markers, rules
            Rule(regex: re(#"^ {0,3}>.*$"#)) { s, m in
                s.addAttribute(.foregroundColor, value: secondary, range: m.range)
            },
            Rule(regex: re(#"^[ \t]*([-*+]|\d{1,9}[.)])(?=[ \t])"#)) { s, m in
                s.addAttribute(.foregroundColor, value: accent, range: m.range(at: 1))
            },
            Rule(regex: re(#"^[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+(\[[ xX]\])"#)) { s, m in
                s.addAttribute(.foregroundColor, value: accent, range: m.range(at: 1))
            },
            // Emphasis
            Rule(regex: re(#"(\*\*|__)(?=\S)(.+?)(?<=\S)\1"#)) { s, m in
                s.addAttribute(.font, value: bold, range: m.range)
            },
            Rule(regex: re(#"(?<![*_\w])([*_])(?=\S)([^*_\n]+?)(?<=\S)\1(?![*_\w])"#)) { s, m in
                s.addAttribute(.font, value: italic, range: m.range)
            },
            Rule(regex: re(#"~~(?=\S).+?(?<=\S)~~"#)) { s, m in
                s.addAttribute(.strikethroughStyle, value: NSUnderlineStyle.single.rawValue, range: m.range)
                s.addAttribute(.foregroundColor, value: secondary, range: m.range)
            },
            Rule(regex: re(#"==(?=\S).+?(?<=\S)=="#)) { s, m in
                s.addAttribute(.backgroundColor, value: NSColor.systemYellow.withAlphaComponent(0.25), range: m.range)
            },
            // Links and images
            Rule(regex: re(#"!?\[([^\]\n]*)\]\(([^)\n]*)\)"#)) { s, m in
                s.addAttribute(.foregroundColor, value: link, range: m.range(at: 1))
                s.addAttribute(.foregroundColor, value: tertiary, range: m.range(at: 2))
            },
            Rule(regex: re(#"\[\[[^\]\n]+\]\]"#)) { s, m in
                s.addAttribute(.foregroundColor, value: link, range: m.range)
            },
            Rule(regex: re(#"<https?://[^>\s]+>"#)) { s, m in
                s.addAttribute(.foregroundColor, value: link, range: m.range)
            },
            // HTML tags & comments
            Rule(regex: re(#"</?[A-Za-z][A-Za-z0-9-]*(?:\s[^<>]*)?/?>|<!--[\s\S]*?-->"#, [])) { s, m in
                s.addAttribute(.foregroundColor, value: tertiary, range: m.range)
            },
            // Inline math and code
            Rule(regex: re(#"\$(?=\S)[^$\n]+?(?<=\S)\$"#)) { s, m in
                s.addAttribute(.foregroundColor, value: code, range: m.range)
            },
            Rule(regex: re(#"(`+)(?!`).+?(?<!`)\1(?!`)"#)) { s, m in
                s.addAttribute(.foregroundColor, value: code, range: m.range)
            },
            // Footnote references and definitions
            Rule(regex: re(#"\[\^[^\]\s]+\]"#)) { s, m in
                s.addAttribute(.foregroundColor, value: accent, range: m.range)
            },
        ]
    }

    /// Re-colours `range`. A full pass also marks fenced code, math blocks and front matter.
    func highlight(_ storage: NSTextStorage, in range: NSRange, quick: Bool = false) {
        guard range.length > 0 else { return }
        let string = storage.string as NSString
        // The quick pass runs inside the text storage's own editing session.
        if !quick { storage.beginEditing() }
        storage.setAttributes(baseAttributes, range: range)
        for rule in rules {
            rule.regex.enumerateMatches(in: storage.string, range: range) { match, _, _ in
                if let match { rule.apply(storage, match) }
            }
        }
        if !quick {
            markBlocks(storage, string: string)
            storage.endEditing()
        }
    }

    /// Fenced code, $$ math blocks and front matter are coloured as a whole.
    private func markBlocks(_ storage: NSTextStorage, string: NSString) {
        var location = 0
        var fence: (char: Character, count: Int)?
        var blockStart = 0
        var lineIndex = 0
        var inFrontMatter = false
        let length = string.length
        while location < length {
            let lineRange = string.lineRange(for: NSRange(location: location, length: 0))
            let line = string.substring(with: lineRange).trimmingCharacters(in: .whitespacesAndNewlines)
            if lineIndex == 0 && line == "---" {
                inFrontMatter = true
                blockStart = lineRange.location
            } else if inFrontMatter {
                if line == "---" || line == "..." {
                    colorBlock(storage, NSRange(location: blockStart, length: NSMaxRange(lineRange) - blockStart),
                               color: .secondaryLabelColor)
                    inFrontMatter = false
                }
            } else if let open = fence {
                let run = line.prefix { $0 == open.char }.count
                if run >= open.count && run == line.count {
                    colorBlock(storage, NSRange(location: blockStart, length: NSMaxRange(lineRange) - blockStart),
                               color: codeColor)
                    fence = nil
                }
            } else if let first = line.first, first == "`" || first == "~" || first == "$" {
                let run = line.prefix { $0 == first }.count
                let isFence = first == "$" ? (run == 2 && line.count == 2) : run >= 3
                if isFence {
                    fence = (first, run)
                    blockStart = lineRange.location
                }
            }
            location = NSMaxRange(lineRange)
            lineIndex += 1
        }
        if fence != nil {
            colorBlock(storage, NSRange(location: blockStart, length: length - blockStart), color: codeColor)
        }
    }

    private func colorBlock(_ storage: NSTextStorage, _ range: NSRange, color: NSColor) {
        storage.addAttribute(.foregroundColor, value: color, range: range)
        storage.addAttribute(.font, value: baseFont, range: range)
        storage.removeAttribute(.strikethroughStyle, range: range)
        storage.removeAttribute(.backgroundColor, range: range)
    }
}
