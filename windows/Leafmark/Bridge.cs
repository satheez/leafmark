using System.Diagnostics;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Web.WebView2.Core;

namespace Leafmark;

/// <summary>
/// Requests from the interface: {id, cmd, args}. Each gets a reply {reply: id, ok, result | error}.
/// Leafmark also sends events: {event: "open", docs} and {event: "closeRequested"}.
/// </summary>
sealed class Bridge
{
    readonly MainForm form;

    public Bridge(MainForm form) => this.form = form;

    public async void Receive(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        JsonElement message;
        try { message = JsonDocument.Parse(e.WebMessageAsJson).RootElement; }
        catch (Exception) { return; }

        // Files dropped on the window arrive with their paths attached.
        if (message.ValueKind == JsonValueKind.String && message.GetString() == "drop")
        {
            var paths = new List<string>();
            if (e.AdditionalObjects is { } objects)
                foreach (var item in objects)
                    if (item is CoreWebView2File file) paths.Add(file.Path);
            OpenPaths(paths);
            return;
        }
        if (message.ValueKind != JsonValueKind.Object) return;

        var id = message.TryGetProperty("id", out var i) && i.ValueKind == JsonValueKind.Number ? i.GetInt32() : 0;
        var cmd = message.TryGetProperty("cmd", out var c) ? c.GetString() ?? "" : "";
        var args = message.TryGetProperty("args", out var a) ? a : default;
        try
        {
            var result = await Handle(cmd, args);
            if (id != 0) form.Post(new { reply = id, ok = true, result });
        }
        catch (Exception ex)
        {
            Storage.Log(ex);
            if (id != 0) form.Post(new { reply = id, ok = false, error = ex.Message });
        }
    }

    /// <summary>Opens Markdown and text files as tabs (from a second start, Explorer or a drop).</summary>
    public void OpenPaths(IEnumerable<string> paths)
    {
        var docs = new List<DocInfo>();
        foreach (var path in paths)
        {
            try
            {
                if (File.Exists(path) && Files.IsText(path)) docs.Add(Files.Open(path));
            }
            catch (Exception ex) { Storage.Log(ex); }
        }
        if (docs.Count > 0) form.Post(new { @event = "open", docs });
    }

    static string Str(JsonElement args, string name) =>
        args.ValueKind == JsonValueKind.Object && args.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() ?? "" : "";

    async Task<object?> Handle(string cmd, JsonElement args)
    {
        switch (cmd)
        {
            case "ready":
            {
                form.Ready();
                var docs = new List<DocInfo>();
                var files = form.InitialFiles.Length > 0 ? form.InitialFiles.ToList() : Storage.Session().Paths;
                foreach (var f in files)
                {
                    try { if (File.Exists(f)) docs.Add(Files.Open(f)); } catch (Exception ex) { Storage.Log(ex); }
                }
                var active = form.InitialFiles.Length > 0 ? docs.Count - 1 : Storage.Session().Active;
                Drafts.RemoveEmpty(docs.Select(d => d.Path));
                return new
                {
                    settings = Storage.LoadSettings(),
                    docs,
                    active,
                    drafts = Drafts.List(),
                    recents = Storage.Recents(),
                    version = Application.ProductVersion.Split('+')[0],
                    draftsFolder = Storage.Drafts,
                };
            }

            case "read":
                return Files.Open(Str(args, "path"));

            case "openDialog":
            {
                using var dialog = new OpenFileDialog
                {
                    Title = "Open",
                    Multiselect = true,
                    Filter = "Markdown files|*.md;*.markdown;*.mdown;*.mkd;*.mkdn;*.mdwn;*.mdtxt;*.mdtext|Text files|*.txt|All files|*.*",
                };
                if (dialog.ShowDialog(form) != DialogResult.OK) return Array.Empty<DocInfo>();
                return dialog.FileNames.Select(Files.Open).ToArray();
            }

            case "save":
            {
                var path = Str(args, "path");
                Files.Save(path, Str(args, "text"));
                return true;
            }

            case "saveAs":
            {
                var old = Str(args, "path");
                using var dialog = new SaveFileDialog
                {
                    Title = "Save As",
                    FileName = (Str(args, "name") is { Length: > 0 } n ? n : "Untitled") + ".md",
                    Filter = "Markdown file|*.md|Text file|*.txt|All files|*.*",
                    AddExtension = true,
                    DefaultExt = "md",
                    OverwritePrompt = true,
                };
                if (!string.IsNullOrEmpty(old) && !Drafts.IsDraft(old)) dialog.InitialDirectory = Path.GetDirectoryName(old);
                else dialog.InitialDirectory = Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);
                if (dialog.ShowDialog(form) != DialogResult.OK) return null;
                var target = dialog.FileName;
                Files.Save(target, Str(args, "text"));
                // Saving a draft somewhere else moves it out of the drafts.
                if (Drafts.IsDraft(old) && File.Exists(old)) { File.Delete(old); Files.Forget(old); }
                Storage.AddRecent(target);
                return Files.Info(target, Str(args, "text"));
            }

            case "newDraft":
                return Files.Open(Drafts.Create());

            case "drafts":
                return Drafts.List();

            case "autoName":
            {
                var path = Str(args, "path");
                var renamed = Drafts.AutoName(path, Str(args, "text"));
                return renamed is null ? null : new { path = renamed, name = Path.GetFileNameWithoutExtension(renamed) };
            }

            case "deleteDraft":
                Drafts.Trash(Str(args, "path"));
                return true;

            case "discardIfEmpty":
                Drafts.DiscardIfEmpty(Str(args, "path"));
                return true;

            case "recents":
                return Storage.Recents();

            case "clearRecents":
                Storage.ClearRecents();
                return true;

            case "saveSettings":
            {
                var node = JsonNode.Parse(args.GetProperty("settings").GetRawText());
                if (node is not null) Storage.SaveSettings(node);
                form.SetTheme(node?["appearance"]?.GetValue<string>() ?? "system");
                return true;
            }

            case "theme":
                form.SetDarkTitleBar(args.TryGetProperty("dark", out var d) && d.ValueKind == JsonValueKind.True);
                return true;

            case "saveSession":
            {
                var paths = args.GetProperty("paths").EnumerateArray().Select(p => p.GetString() ?? "").Where(p => p.Length > 0);
                var active = args.TryGetProperty("active", out var act) && act.ValueKind == JsonValueKind.Number ? act.GetInt32() : 0;
                Storage.SaveSession(paths, active);
                return true;
            }

            case "setTitle":
                form.Text = Str(args, "title");
                return true;

            case "link":
                return OpenLink(Str(args, "href"), Str(args, "from"));

            case "openExternal":
                MainForm.OpenLink(Str(args, "url"));
                return true;

            case "reveal":
            {
                var path = Str(args, "path");
                if (File.Exists(path)) Process.Start("explorer.exe", $"/select,\"{path}\"");
                else if (Directory.Exists(path)) Process.Start("explorer.exe", $"\"{path}\"");
                return true;
            }

            case "revealDrafts":
                Process.Start("explorer.exe", $"\"{Storage.Drafts}\"");
                return true;

            case "copy":
                Clipboard.SetText(Str(args, "text"));
                return true;

            case "exportHtml":
            {
                using var dialog = new SaveFileDialog
                {
                    Title = "Export as HTML",
                    FileName = Str(args, "name") + ".html",
                    Filter = "Web page|*.html",
                    DefaultExt = "html",
                    AddExtension = true,
                };
                if (dialog.ShowDialog(form) != DialogResult.OK) return false;
                await File.WriteAllTextAsync(dialog.FileName, Str(args, "html"));
                return true;
            }

            case "exportPdf":
            {
                using var dialog = new SaveFileDialog
                {
                    Title = "Export as PDF",
                    FileName = Str(args, "name") + ".pdf",
                    Filter = "PDF document|*.pdf",
                    DefaultExt = "pdf",
                    AddExtension = true,
                };
                if (dialog.ShowDialog(form) != DialogResult.OK) return false;
                return await Exporter.ToPdf(form, Str(args, "html"), dialog.FileName);
            }

            case "help":
            {
                // Bundled files open from a temporary copy, so the app folder is never edited.
                var name = Path.GetFileName(Str(args, "name"));
                var source = Path.Combine(AppContext.BaseDirectory, name);
                if (!File.Exists(source)) return null;
                var dir = Path.Combine(Path.GetTempPath(), "Leafmark Help");
                Directory.CreateDirectory(dir);
                var target = Path.Combine(dir, name);
                File.Copy(source, target, overwrite: true);
                return Files.Open(target);
            }

            case "registerOpenWith":
                OpenWith.Register();
                return true;

            case "closeReady":
                form.CloseNow();
                return true;

            case "cancelClose":
                form.CancelClose();
                return true;

            default:
                throw new InvalidOperationException("Unknown request: " + cmd);
        }
    }

    /// <summary>A link clicked in the preview: web links open in the browser, Markdown files open as tabs.</summary>
    object OpenLink(string href, string from)
    {
        if (Uri.TryCreate(href, UriKind.Absolute, out var abs) && abs.Scheme is "http" or "https" or "mailto")
        {
            MainForm.OpenLink(href);
            return new { kind = "external" };
        }
        var raw = href.Split('#')[0];
        if (raw.Length == 0) return new { kind = "none" };
        string path;
        try
        {
            if (Uri.TryCreate(raw, UriKind.Absolute, out var u) && u.IsFile) path = u.LocalPath;
            else
            {
                var decoded = Uri.UnescapeDataString(raw).Replace('/', '\\');
                var baseDir = string.IsNullOrEmpty(from) ? Environment.CurrentDirectory : Path.GetDirectoryName(from)!;
                path = Path.GetFullPath(Path.IsPathRooted(decoded) ? decoded : Path.Combine(baseDir, decoded));
            }
        }
        catch (Exception) { return new { kind = "missing" }; }

        if (!File.Exists(path) && !Directory.Exists(path)) return new { kind = "missing" };
        if (File.Exists(path) && Files.IsText(path)) return new { kind = "doc", doc = Files.Open(path) };
        try { Process.Start(new ProcessStartInfo(path) { UseShellExecute = true }); } catch (Exception) { }
        return new { kind = "external" };
    }
}
