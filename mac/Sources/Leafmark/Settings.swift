import AppKit
import SwiftUI

/// UserDefaults keys. Everything the user can change lives here.
enum Keys {
    static let appearance = "appearance"
    static let openMode = "openMode"
    static let editorFontSize = "editorFontSize"
    static let editorWrap = "editorWrap"
    static let editorSpellCheck = "editorSpellCheck"
    static let previewFontSize = "previewFontSize"
    static let previewWidth = "previewWidth"
    static let previewFont = "previewFont"
    static let syncScroll = "syncScroll"
    static let previewOnLeft = "previewOnLeft"
    static let splitFraction = "splitFraction"
    static let draftsEnabled = "draftsEnabled"
    static let openInTabs = "openInTabs"
    static let sidebarVisible = "sidebarVisible"
}

enum Defaults {
    static let editorFontSize = 13.0
    static let previewFontSize = 16.0
    static let fontSizeRange = 10.0...28.0
}

/// Text size for both editor and preview (toolbar buttons and ⌘+ / ⌘− / ⌘0).
enum TextZoom {
    private static var defaults: UserDefaults { .standard }

    private static func value(_ key: String, _ fallback: Double) -> Double {
        defaults.object(forKey: key) as? Double ?? fallback
    }

    static var previewSize: Double { value(Keys.previewFontSize, Defaults.previewFontSize) }
    static var editorSize: Double { value(Keys.editorFontSize, Defaults.editorFontSize) }

    static var canMakeBigger: Bool { previewSize < Defaults.fontSizeRange.upperBound }
    static var canMakeSmaller: Bool { previewSize > Defaults.fontSizeRange.lowerBound }
    static var isDefault: Bool {
        previewSize == Defaults.previewFontSize && editorSize == Defaults.editorFontSize
    }

    static func bigger() { adjust(by: 1) }
    static func smaller() { adjust(by: -1) }

    static func reset() {
        defaults.set(Defaults.previewFontSize, forKey: Keys.previewFontSize)
        defaults.set(Defaults.editorFontSize, forKey: Keys.editorFontSize)
    }

    private static func adjust(by delta: Double) {
        let range = Defaults.fontSizeRange
        defaults.set(min(range.upperBound, max(range.lowerBound, previewSize + delta)), forKey: Keys.previewFontSize)
        defaults.set(min(range.upperBound, max(range.lowerBound, editorSize + delta)), forKey: Keys.editorFontSize)
    }
}

enum AppAppearance: String, CaseIterable, Identifiable {
    case system, light, dark
    var id: String { rawValue }

    var title: String {
        switch self {
        case .system: "System"
        case .light: "Light"
        case .dark: "Dark"
        }
    }

    var nsAppearance: NSAppearance? {
        switch self {
        case .system: nil
        case .light: NSAppearance(named: .aqua)
        case .dark: NSAppearance(named: .darkAqua)
        }
    }

    static var current: AppAppearance {
        AppAppearance(rawValue: UserDefaults.standard.string(forKey: Keys.appearance) ?? "") ?? .system
    }

    static func applyCurrent() {
        NSApplication.shared.appearance = current.nsAppearance
    }
}

enum ViewMode: String, CaseIterable, Identifiable {
    case preview, split, editor
    var id: String { rawValue }

    var title: String {
        switch self {
        case .preview: "Preview"
        case .split: "Editor and Preview"
        case .editor: "Editor"
        }
    }

    var shortTitle: String {
        switch self {
        case .preview: "Preview"
        case .split: "Split"
        case .editor: "Editor"
        }
    }

    var symbol: String {
        switch self {
        case .preview: "doc.richtext"
        case .split: "rectangle.split.2x1"
        case .editor: "chevron.left.forwardslash.chevron.right"
        }
    }

    var shortcut: KeyEquivalent {
        switch self {
        case .preview: "1"
        case .split: "2"
        case .editor: "3"
        }
    }
}

enum PreviewWidth: String, CaseIterable, Identifiable {
    case narrow, comfortable, full
    var id: String { rawValue }

    var title: String {
        switch self {
        case .narrow: "Narrow"
        case .comfortable: "Medium"
        case .full: "Full Width"
        }
    }
}

enum PreviewFont: String, CaseIterable, Identifiable {
    case system, serif
    var id: String { rawValue }

    var title: String {
        switch self {
        case .system: "Sans Serif"
        case .serif: "Serif"
        }
    }
}
