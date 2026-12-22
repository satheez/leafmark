import AppKit
import WebKit

/// `Leafmark --self-check <folder>` opens the syntax showcase, waits until the preview has drawn its
/// diagrams and maths, saves a picture of it and a short report, then quits: exit code 0 when
/// everything rendered, 1 when it did not. The GitHub build runs it on every push.
@MainActor
enum SelfCheck {
    nonisolated static var folder: URL? {
        let args = CommandLine.arguments
        guard let i = args.firstIndex(of: "--self-check") else { return nil }
        let path = i + 1 < args.count ? args[i + 1] : NSTemporaryDirectory() + "leafmark-self-check"
        return URL(fileURLWithPath: path, isDirectory: true)
    }

    nonisolated static var isRunning: Bool { folder != nil }

    private static var log: [String] = []
    private static let started = Date()

    static func start() {
        guard let folder else { return }
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        note("Leafmark \(Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "?")")
        HelpFiles.open("Syntax-Showcase.md")
        poll(folder: folder)
    }

    private static func note(_ line: String) {
        let seconds = String(format: "%5.1fs", Date().timeIntervalSince(started))
        log.append("\(seconds)  \(line)")
    }

    private static let probe = """
        (() => {
          const c = document.getElementById('content');
          if (!c || !window.Leafmark) return null;
          return {
            headings: c.querySelectorAll('h1,h2,h3').length,
            diagrams: c.querySelectorAll('.mermaid-block svg').length,
            waiting: c.querySelectorAll('.mermaid-block:not(.rendered)').length,
            maths: c.querySelectorAll('.katex').length,
            callouts: c.querySelectorAll('.alert').length,
            code: c.querySelectorAll('.hljs-keyword').length,
          };
        })()
        """

    private static func poll(folder: URL, attempt: Int = 0) {
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) {
            MainActor.assumeIsolated {
                guard let preview = PreviewController.live.first(where: { $0.documentURL?.lastPathComponent == "Syntax-Showcase.md" }) else {
                    if attempt > 30 { finish(folder: folder, ok: false, reason: "no document window opened") }
                    else { poll(folder: folder, attempt: attempt + 1) }
                    return
                }
                preview.webView.evaluateJavaScript(probe) { result, _ in
                    MainActor.assumeIsolated {
                        let counts = result as? [String: Int] ?? [:]
                        let done = (counts["headings"] ?? 0) > 5 && (counts["diagrams"] ?? 0) > 0
                            && counts["waiting"] == 0 && (counts["maths"] ?? 0) > 0
                        if done {
                            note("rendered: " + counts.sorted { $0.key < $1.key }.map { "\($0.key) \($0.value)" }.joined(separator: ", "))
                            snapshot(preview, folder: folder) { finish(folder: folder, ok: true, reason: nil) }
                        } else if attempt > 60 {
                            note("last state: \(counts)")
                            snapshot(preview, folder: folder) {
                                finish(folder: folder, ok: false, reason: "the preview did not finish rendering in time")
                            }
                        } else {
                            poll(folder: folder, attempt: attempt + 1)
                        }
                    }
                }
            }
        }
    }

    private static func snapshot(_ preview: PreviewController, folder: URL, then: @escaping () -> Void) {
        preview.webView.takeSnapshot(with: nil) { image, error in
            MainActor.assumeIsolated {
                let file = folder.appendingPathComponent("mac-showcase.png")
                if let image, let tiff = image.tiffRepresentation,
                   let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:]) {
                    do {
                        try png.write(to: file)
                        note("saved \(file.lastPathComponent), \(png.count) bytes")
                    } catch {
                        note("could not save the picture: \(error.localizedDescription)")
                    }
                } else {
                    note("no picture: \(error?.localizedDescription ?? "empty snapshot")")
                }
                then()
            }
        }
    }

    private static func finish(folder: URL, ok: Bool, reason: String?) {
        note(ok ? "OK" : "FAILED: \(reason ?? "unknown")")
        let text = log.joined(separator: "\n") + "\n"
        try? text.write(to: folder.appendingPathComponent("self-check.log"), atomically: true, encoding: .utf8)
        print(text, terminator: "")
        exit(ok ? 0 : 1)
    }
}
