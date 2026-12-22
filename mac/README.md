# Leafmark for Mac

A SwiftUI document app. The editor is a plain `NSTextView` with Markdown colouring; the preview is a `WKWebView` showing the shared renderer from [`../renderer`](../renderer).

## Build

Needs macOS 14 or later and Xcode 15 or later (or the Command Line Tools).

```bash
cd mac
./build.sh            # build into build/Leafmark.app
./build.sh --run      # build and open it
./build.sh --install  # build, copy to /Applications and open it
./build.sh --zip      # build and make ../dist/Leafmark-<version>-mac.zip
```

`LEAFMARK_UNIVERSAL=1` builds for both Apple silicon and Intel (used for releases; needs full Xcode). `LEAFMARK_VERSION=1.2.0` overrides the version in `Resources/Info.plist`. `SIGN_IDENTITY="Developer ID Application: …"` signs with a real certificate; otherwise the app is signed ad-hoc.

To work in Xcode, open `Package.swift`. Run from there and the app finds the renderer in `../renderer/dist` by itself.

`build/Leafmark.app/Contents/MacOS/Leafmark --self-check <folder>` opens the syntax showcase, waits for its diagrams and maths, saves a picture and a short report in the folder, and quits with code 0 if everything rendered. The GitHub build runs it as a check.

## Layout

| File | What it does |
|---|---|
| `LeafmarkApp.swift` | App entry, menus, launch behaviour (opens a draft when nothing else is open) |
| `DocumentView.swift` | A document window: editor, divider, preview, toolbar, status bar, window settings |
| `EditorController.swift` | The text view, Markdown colouring, scroll sync, auto-save |
| `PreviewController.swift` | The web view, links, find, export and print |
| `WebAssets.swift` | Serves the renderer (`lm-app://`) and images next to the document (`lm-doc://`) |
| `DraftStore.swift` | Drafts folder: listing, naming after the first line, cleanup |
| `SidebarView.swift`, `Outline.swift` | Sidebar with drafts, recent files and the outline |
| `SettingsView.swift`, `Settings.swift`, `Theme.swift` | Settings window, stored settings, colours |
| `FileDrop.swift` | Opening Markdown files dropped on the window |
| `SelfCheck.swift` | The `--self-check` launch check |
