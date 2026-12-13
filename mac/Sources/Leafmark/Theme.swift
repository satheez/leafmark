import AppKit
import SwiftUI

/// Leafmark's colours. The leaf green matches the app icon.
extension NSColor {
    static let leaf = NSColor(name: "LeafmarkAccent") { appearance in
        appearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
            ? NSColor(srgbRed: 0.30, green: 0.79, blue: 0.63, alpha: 1)
            : NSColor(srgbRed: 0.05, green: 0.48, blue: 0.37, alpha: 1)
    }
}

extension Color {
    static let leaf = Color(nsColor: .leaf)
}
