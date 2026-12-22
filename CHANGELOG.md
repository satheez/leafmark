# Changelog

All notable changes to Leafmark. Versions follow [semantic versioning](https://semver.org).

## 1.0.1 – 2026-12-22

### Both

- Long documents are much faster. After an edit, only the changed part of the preview is redrawn, and diagrams that did not change stay as they are. On a 1 MB document the preview now shows in about a third of the time, and each edit takes about 0.2 seconds instead of nearly 4.
- Very long documents (5 MB and more) no longer stop the preview from working. They show their first part straight away and load the rest in the background.
- The outline follows the preview more smoothly on long documents, and no longer jumps when you scroll through footnotes.

### Mac

- Install with Homebrew: `brew install --cask satheez/tap/leafmark`.

## 1.0.0 – 2026-12-13

The first public release, for Mac and Windows.

### Both

- Renders GitHub-style Markdown, Mermaid diagrams, KaTeX math and chemistry, callouts (GitHub and Obsidian style), footnotes, front matter, `[[toc]]`, highlights, emoji shortcodes and wiki links, with syntax highlighting for about 190 languages.
- Preview, Split and Editor views. The preview follows the editor as you scroll; drag the divider or swap sides.
- Tabs. Links to other Markdown files open as tabs; relative images load.
- Drafts that save as you type, take their name from their first line and appear in the sidebar. Empty drafts are removed.
- Files save automatically a moment after you stop typing.
- Sidebar with drafts, recent files and an outline of the document's headings.
- Tick task checkboxes in the preview to update the file.
- Drag Markdown files onto the window to open them.
- Find in the preview and the editor.
- Export to HTML (images included) or PDF, and print.
- Light and dark themes, text size controls, serif or sans serif, three page widths.
- Remembers the window size, split position and open documents.

### Mac

- Native SwiftUI app for macOS 14 or later, with a one-click "Use Leafmark for Markdown Files" setting.

### Windows

- New Windows app for Windows 10 and 11 (x64 and Arm64), built on .NET 10 and WebView2.
- "Open Markdown files with Leafmark" adds Leafmark to Open with, so it can be chosen as the default app.
