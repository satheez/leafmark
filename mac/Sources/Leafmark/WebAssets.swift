import Foundation
import UniformTypeIdentifiers
import WebKit

/// Locates the bundled preview renderer (Contents/Resources/web).
enum WebAssets {
    static let directory: URL = {
        if let url = Bundle.main.url(forResource: "web", withExtension: nil) {
            return url
        }
        // Development fallback (`swift run` in mac/): <repo>/renderer/dist
        var dir = URL(fileURLWithPath: #filePath)
        for _ in 0..<4 { dir.deleteLastPathComponent() }
        return dir.appendingPathComponent("renderer/dist", isDirectory: true)
    }()

    static func mimeType(for url: URL) -> String {
        switch url.pathExtension.lowercased() {
        case "html", "htm": return "text/html"
        case "js", "mjs": return "text/javascript"
        case "css": return "text/css"
        case "svg": return "image/svg+xml"
        case "json": return "application/json"
        default:
            return UTType(filenameExtension: url.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
        }
    }
}

/// Serves the renderer from the app bundle at lm-app://app/…
final class AppSchemeHandler: NSObject, WKURLSchemeHandler {
    static let scheme = "lm-app"

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else {
            task.didFailWithError(URLError(.badURL))
            return
        }
        let root = WebAssets.directory.standardizedFileURL
        var path = url.path
        if path.isEmpty || path == "/" { path = "/index.html" }
        let file = root.appendingPathComponent(String(path.dropFirst())).standardizedFileURL
        guard file.path.hasPrefix(root.path + "/"), let data = try? Data(contentsOf: file) else {
            task.didFailWithError(URLError(.fileDoesNotExist))
            return
        }
        let response = URLResponse(url: url, mimeType: WebAssets.mimeType(for: file),
                                   expectedContentLength: data.count, textEncodingName: "utf-8")
        task.didReceive(response)
        task.didReceive(data)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

/// Serves images and media next to the open document at lm-doc://local/<absolute path>.
/// Only media files are served, so a document cannot read arbitrary files.
final class DocumentSchemeHandler: NSObject, WKURLSchemeHandler {
    static let scheme = "lm-doc"

    private static let allowed: Set<String> = [
        "png", "jpg", "jpeg", "gif", "webp", "svg", "avif", "bmp", "tif", "tiff", "heic", "ico",
        "mp4", "m4v", "mov", "webm", "mp3", "m4a", "wav", "ogg",
    ]

    private var active = Set<ObjectIdentifier>()

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else {
            task.didFailWithError(URLError(.badURL))
            return
        }
        let file = URL(fileURLWithPath: url.path).standardizedFileURL
        guard Self.allowed.contains(file.pathExtension.lowercased()) else {
            task.didFailWithError(URLError(.noPermissionsToReadFile))
            return
        }
        let id = ObjectIdentifier(task)
        active.insert(id)
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            let data = try? Data(contentsOf: file, options: .mappedIfSafe)
            DispatchQueue.main.async {
                guard let self, self.active.remove(id) != nil else { return }
                guard let data else {
                    task.didFailWithError(URLError(.fileDoesNotExist))
                    return
                }
                // CORS header: lets HTML export embed the image (fetch from the page's own origin).
                let response: URLResponse = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: [
                    "Content-Type": WebAssets.mimeType(for: file),
                    "Content-Length": String(data.count),
                    "Access-Control-Allow-Origin": "*",
                ]) ?? URLResponse(url: url, mimeType: WebAssets.mimeType(for: file),
                                  expectedContentLength: data.count, textEncodingName: nil)
                task.didReceive(response)
                task.didReceive(data)
                task.didFinish()
            }
        }
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {
        active.remove(ObjectIdentifier(task))
    }
}
