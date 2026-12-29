<p align="center">
  <img src="assets/AppIcon.png" width="128" height="128" alt="Leafmark icon">
</p>

<h1 align="center">Leafmark</h1>

<p align="center">
  A clean, free Markdown viewer and editor for Mac and Windows.<br>
  Diagrams, math, callouts, footnotes and tables render properly, so a <code>.md</code> file looks the way it was meant to.<br>
  No accounts, no cloud, nothing to set up.
</p>

<p align="center">
  Website: <a href="https://satheez.dev/apps/leafmark/">https://satheez.dev/apps/leafmark/</a>
</p>

<p align="center">
  <a href="https://github.com/satheez/leafmark/releases/latest"><img src="https://img.shields.io/github/v/release/satheez/leafmark?label=download" alt="Latest release"></a>
  <a href="https://github.com/satheez/leafmark/actions/workflows/ci.yml"><img src="https://github.com/satheez/leafmark/actions/workflows/ci.yml/badge.svg" alt="Build"></a>
  <img src="https://img.shields.io/badge/macOS-14%2B-black" alt="macOS 14 or later">
  <img src="https://img.shields.io/badge/Windows-10%20%7C%2011-0067C0" alt="Windows 10 or 11">
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-MIT-green" alt="MIT licence"></a>
</p>

<p align="center">
  <img src="docs/images/mac-split-dark.png" width="860" alt="Leafmark on a Mac: the document outline, rendered math and diagrams, and the Markdown source side by side">
</p>

## Why Leafmark

Most Markdown viewers handle headings and lists, then give up on the rest: a Mermaid diagram shows up as a code block, math stays as dollar signs, and GitHub's `> [!NOTE]` callouts look like ordinary quotes. Leafmark renders all of it, the way GitHub, Obsidian and modern editors do, in a small native app.

- **Opens fast, reads well.** Double-click a `.md` file and it opens as a clean, readable page. Switch to the editor when you want to change something.
- **Everything renders.** Diagrams, math, callouts, footnotes, task lists, tables, front matter and more. See the [syntax showcase](docs/Syntax-Showcase.md).
- **Nothing gets lost.** New documents are drafts that save as you type. Close them, quit, and they're still there next time.
- **Private.** Your files stay on your computer. Leafmark has no account, no tracking and needs no internet connection.

## Features

| | Mac | Windows |
|---|:---:|:---:|
| GitHub-style Markdown: tables, task lists, strikethrough, autolinks | ✓ | ✓ |
| Mermaid diagrams: flowcharts, sequence, class, state, ER, Gantt, pie and more | ✓ | ✓ |
| Math with KaTeX (`$…$`, `$$…$$`, ` ```math `) and chemistry (`\ce{}`) | ✓ | ✓ |
| Callouts: `> [!NOTE]`, `[!TIP]`, `[!WARNING]`…, Obsidian-style titles and folding | ✓ | ✓ |
| Footnotes, front matter, `[[toc]]`, `==highlight==`, `:emoji:`, `[[wiki links]]` | ✓ | ✓ |
| Syntax highlighting for about 190 languages, with a copy button | ✓ | ✓ |
| Preview, Split and Editor views; swap sides; drag the divider | ✓ | ✓ |
| Tabs; links to other `.md` files open as tabs | ✓ | ✓ |
| Drafts: saved as you type, named after their first line, listed in the sidebar | ✓ | ✓ |
| Files save automatically: no "Save changes?" when you close | ✓ | ✓ |
| Outline of the document's headings; click to jump | ✓ | ✓ |
| Tick a task's checkbox in the preview to tick it in the file | ✓ | ✓ |
| Drag Markdown files onto the window to open them | ✓ | ✓ |
| Find in the preview or the editor | ✓ | ✓ |
| Export to HTML or PDF, or print | ✓ | ✓ |
| Light and dark themes, text size buttons, serif or sans serif | ✓ | ✓ |
| Remembers the window size, split position and open documents | ✓ | ✓ |

### Screenshots

**Mac**

<table>
  <tr>
    <td width="62%"><img src="docs/images/mac-preview-dark.png" alt="Leafmark on a Mac showing Mermaid diagrams in dark mode, with the outline"><br><sub>Mermaid diagrams, with the outline</sub></td>
    <td width="38%"><img src="docs/images/mac-settings.png" alt="Leafmark settings on a Mac"><br><sub>Settings, grouped by topic</sub></td>
  </tr>
</table>

**Windows**

<table>
  <tr>
    <td width="50%"><img src="docs/images/windows-split-light.png" alt="Leafmark on Windows: editor and preview side by side"><br><sub>Editor and preview side by side</sub></td>
    <td width="50%"><img src="docs/images/windows-outline-light.png" alt="Callouts in Leafmark on Windows, with the outline"><br><sub>Callouts, with the outline</sub></td>
  </tr>
  <tr>
    <td><img src="docs/images/windows-preview-dark.png" alt="Leafmark on Windows in dark mode, showing diagrams"><br><sub>Diagrams in dark mode</sub></td>
    <td><img src="docs/images/windows-settings-light.png" alt="Leafmark settings on Windows"><br><sub>Settings</sub></td>
  </tr>
</table>

## Install

Download the latest version from the [Releases page](https://github.com/satheez/leafmark/releases/latest).

Leafmark isn't signed with a paid Apple or Microsoft certificate, so both systems show a warning the first time you open it. The steps below get past it. The full source code is here, so you can also build it yourself.

### On a Mac

Needs **macOS 14 Sonoma or later**. Works on Apple silicon and Intel Macs.

**With Homebrew:**

```bash
brew install --cask satheez/tap/leafmark
```

Homebrew keeps Leafmark up to date with `brew upgrade`. The first time you open it, follow step 4 below.

**By hand:**

1. Download `Leafmark-<version>-mac.zip` and double-click it to unzip.
2. Drag **Leafmark** into your **Applications** folder.
3. Open Leafmark. macOS says it can't check the app for malicious software. Click **Done**.
4. Open **System Settings → Privacy & Security**, scroll down to the message about Leafmark, and click **Open Anyway**. Confirm with your password or Touch ID. (On macOS 14 you can instead Control-click the app and choose **Open**.)

If step 4 doesn't show **Open Anyway**, remove the download warning in Terminal instead:

```bash
xattr -dr com.apple.quarantine /Applications/Leafmark.app
```

To open every `.md` file with Leafmark, choose **Leafmark → Settings → General → Use Leafmark for Markdown Files**.

### On Windows

Needs **Windows 10 or 11**. Leafmark uses the Microsoft Edge WebView2 Runtime, which comes with Windows 11 and most Windows 10 computers; if yours doesn't have it, Leafmark offers to open Microsoft's download page.

1. Download `Leafmark-<version>-windows-x64.zip` (or `-arm64` for Windows on Arm, such as a Surface Pro X).
2. Right-click the zip and choose **Extract All…**. Put the folder somewhere permanent, for example your Documents folder. Keep the `web` folder next to `Leafmark.exe`.
3. Open the **Leafmark** folder and double-click **Leafmark.exe**.
4. If Windows says "Windows protected your PC", click **More info**, then **Run anyway**.

To open `.md` files with Leafmark by double-clicking, open **Menu → Settings → General → Open Markdown files with Leafmark**, click **Set up…**, then choose Leafmark for `.md` on the Default apps page that opens. To add it to the Start menu, right-click **Leafmark.exe** and choose **Pin to Start**.

To update, extract the new version over the old folder.

### Checking the download

Each release includes `SHA256SUMS.txt` with a checksum for each file. To compare, run `shasum -a 256 Leafmark-*.zip` on a Mac, or `Get-FileHash Leafmark-*.zip` in PowerShell on Windows.

## Getting started

### Views

Files open as a clean, readable page (**Preview**). Switch with the buttons at the top, or the keyboard:

| | Mac | Windows |
|---|---|---|
| Preview | ⌘1 | Ctrl+1 |
| Editor and preview side by side | ⌘2 | Ctrl+2 |
| Editor | ⌘3 | Ctrl+3 |

In the side-by-side view, the preview scrolls with the editor. Drag the line between them to resize, double-click it to reset, and use **⇄** to swap sides. In the Editor view, the text sits in a comfortable centred column.

### Drafts

Press **⌘N** (Mac) or **Ctrl+N** (Windows) for a new draft. It saves as you type, takes its name from its first line ("Untitled" becomes "Trip to Kandy"), and appears in the sidebar under **Drafts**. Close it whenever you like; it's still there when you come back. Drafts you close while still empty are removed.

Drafts live in Leafmark's own folder (`~/Library/Application Support/Leafmark/Drafts` on a Mac, `%APPDATA%\Leafmark\Drafts` on Windows). To keep one somewhere else, use **File → Move To…** (Mac) or **Menu → Save As…** (Windows). Delete a draft from the sidebar: it goes to the Trash or Recycle Bin.

Your own files save automatically too, a moment after you stop typing.

### Sidebar and outline

The button at the top left shows the sidebar. **Files** lists your drafts and recently opened files. **Outline** lists the headings of the current document: click one to jump to it. The section you're reading is highlighted as you scroll.

### Shortcuts

| | Mac | Windows |
|---|---|---|
| New draft | ⌘N | Ctrl+N |
| Open | ⌘O | Ctrl+O |
| Close tab | ⌘W | Ctrl+W |
| Find | ⌘F, then ⌘G / ⇧⌘G | Ctrl+F, then F3 / Shift+F3 |
| Bigger, smaller, actual text size | ⌘+ ⌘− ⌘0 | Ctrl+= Ctrl+− Ctrl+0 |
| Export as HTML | ⇧⌘E | Ctrl+Shift+E |
| Print | ⌘P | Ctrl+P |
| Settings | ⌘, | Ctrl+, |
| Show or hide the sidebar | ⌃⌘S | Ctrl+\ |

### What renders

Everything in [docs/Syntax-Showcase.md](docs/Syntax-Showcase.md), which is also in the app under **Help** (Mac) or **Menu** (Windows). Scripts inside documents never run, and a document can load images and media from your computer but no other files.

## Building from source

The apps live side by side in this repository and share one Markdown renderer:

```
mac/        Swift and SwiftUI app (WebKit for the preview)
windows/    C# app on .NET 10 with WebView2; its interface is in windows/Leafmark/ui
renderer/   The Markdown renderer both apps use (markdown-it, Mermaid, KaTeX, highlight.js), built into renderer/dist
docs/       Syntax showcase and screenshots
assets/     App icon
scripts/    Helper scripts, such as collecting the third-party notices
```

- **Mac:** needs Xcode 15 or later (or the Command Line Tools) on macOS 14 or later. Run `cd mac && ./build.sh --install`. See [mac/README.md](mac/README.md).
- **Windows:** needs the .NET 10 SDK. Run `./windows/build.ps1 -Run`. See [windows/README.md](windows/README.md).
- **Renderer:** already built into `renderer/dist`. Rebuild it only after changing `renderer/src`: `cd renderer && npm install && npm run build`.

Every push is built on GitHub for both systems. Both apps are then started and must render the syntax showcase, and the preview has to pass its tests in a browser. Pushing a tag such as `v1.0.0` builds both apps and creates a draft release with the zip files and checksums.

## Help and feedback

Found a bug or have an idea? [Open an issue](https://github.com/satheez/leafmark/issues). Please include your system version and, if you can, a small Markdown file that shows the problem. On Windows, any error details are in `%APPDATA%\Leafmark\errors.log`.

Contributions are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md). To report a security problem privately, see [SECURITY.md](SECURITY.md).

## Licence

Leafmark is free and open source under the [MIT licence](LICENSE). It uses open source libraries listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
