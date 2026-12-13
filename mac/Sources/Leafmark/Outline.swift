import Foundation
import SwiftUI

/// A heading in the current document.
struct OutlineItem: Identifiable, Hashable {
    let line: Int      // 0-based source line
    let level: Int     // 1…6
    let title: String
    var id: Int { line }
}

enum Outline {
    /// Headings in document order. Skips code fences and front matter; handles
    /// ATX (`## Title`) and setext (`Title` underlined with === or ---) headings.
    static func parse(_ text: String) -> [OutlineItem] {
        var items: [OutlineItem] = []
        var fence: (char: Character, count: Int)?
        var inFrontMatter = false
        var previous: (line: Int, text: String)?
        var index = 0

        text.enumerateLines { raw, _ in
            defer { index += 1 }
            let trimmed = raw.trimmingCharacters(in: .whitespaces)
            let indent = raw.prefix { $0 == " " }.count

            if index == 0 && trimmed == "---" { inFrontMatter = true; return }
            if inFrontMatter {
                if trimmed == "---" || trimmed == "..." { inFrontMatter = false }
                return
            }
            if let open = fence {
                let run = trimmed.prefix { $0 == open.char }.count
                if run >= open.count && run == trimmed.count { fence = nil }
                return
            }
            if let first = trimmed.first, first == "`" || first == "~" {
                let run = trimmed.prefix { $0 == first }.count
                if run >= 3 { fence = (first, run); previous = nil; return }
            }
            guard indent < 4 else { previous = nil; return }

            // ATX heading
            if trimmed.hasPrefix("#") {
                let hashes = trimmed.prefix { $0 == "#" }.count
                let rest = trimmed.dropFirst(hashes)
                if hashes <= 6, rest.isEmpty || rest.first == " " || rest.first == "\t" {
                    var title = rest.trimmingCharacters(in: .whitespaces)
                    while title.hasSuffix("#") { title.removeLast() }
                    let clean = cleanTitle(title)
                    if !clean.isEmpty { items.append(OutlineItem(line: index, level: hashes, title: clean)) }
                    previous = nil
                    return
                }
            }

            // Setext heading: underline below a paragraph line
            if let prev = previous, !trimmed.isEmpty,
               trimmed.allSatisfy({ $0 == "=" }) || trimmed.allSatisfy({ $0 == "-" }) {
                let level = trimmed.first == "=" ? 1 : 2
                let clean = cleanTitle(prev.text)
                if !clean.isEmpty { items.append(OutlineItem(line: prev.line, level: level, title: clean)) }
                previous = nil
                return
            }

            let isListOrQuote = trimmed.hasPrefix(">") || trimmed.hasPrefix("- ") || trimmed.hasPrefix("* ")
                || trimmed.hasPrefix("+ ") || trimmed.first?.isNumber == true && trimmed.contains(". ")
            previous = trimmed.isEmpty || isListOrQuote ? nil : (index, trimmed)
        }
        return items
    }

    /// Removes inline Markdown so titles read cleanly.
    static func cleanTitle(_ s: String) -> String {
        var t = s
        // [text](url) → text
        if let regex = try? NSRegularExpression(pattern: #"!?\[([^\]]*)\]\([^)]*\)"#) {
            t = regex.stringByReplacingMatches(in: t, range: NSRange(t.startIndex..., in: t), withTemplate: "$1")
        }
        for token in ["**", "__", "`", "~~", "=="] { t = t.replacingOccurrences(of: token, with: "") }
        return t.trimmingCharacters(in: .whitespaces)
    }

    /// The heading whose section contains `line`.
    static func active(in items: [OutlineItem], at line: Int) -> OutlineItem? {
        items.last { $0.line <= line } ?? items.first
    }
}

/// The source line at the top of the view, shared with the sidebar only
/// (so scrolling doesn't redraw the whole window).
@MainActor
final class ScrollState: ObservableObject {
    @Published var topLine = 0
}
