using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace Leafmark;

/// <summary>The window: a web view showing the interface (web\index.html) with the preview in a frame (web\preview\).</summary>
sealed class MainForm : Form
{
    /// <summary>The interface's own address. It maps to the web folder next to Leafmark.exe and nothing else.</summary>
    public const string Host = "app.leafmark.example";
    public const string Origin = "https://" + Host;

    public WebView2 Web { get; } = new() { Dock = DockStyle.Fill };
    public CoreWebView2Environment? Environment { get; private set; }
    public string[] InitialFiles { get; private set; }

    readonly Bridge bridge;
    readonly string? screenshotsFolder;
    bool closing, closeNow;

    static readonly JsonSerializerOptions Json = new() { PropertyNamingPolicy = JsonNamingPolicy.CamelCase };

    public MainForm(string[] files, string? screenshotsFolder)
    {
        InitialFiles = files;
        this.screenshotsFolder = screenshotsFolder;
        Text = "Leafmark";
        try { Icon = Icon.ExtractAssociatedIcon(System.Environment.ProcessPath ?? Application.ExecutablePath); } catch (Exception) { }
        MinimumSize = new Size(640, 420);
        Size = new Size(1280, 820);
        StartPosition = FormStartPosition.CenterScreen;
        Controls.Add(Web);
        bridge = new Bridge(this);

        if (screenshotsFolder is null) RestorePlace();
        else { StartPosition = FormStartPosition.Manual; Location = new Point(0, 0); Size = new Size(1400, 900); }

        var dark = IsDark(Storage.SettingString("appearance"));
        BackColor = dark ? Color.FromArgb(32, 32, 32) : Color.FromArgb(243, 243, 243);
        Web.DefaultBackgroundColor = BackColor;

        Load += async (_, _) => await Start();
        FormClosing += OnClosing;
    }

    static string? FindPage()
    {
        var page = Path.Combine(AppContext.BaseDirectory, "web", "index.html");
        return File.Exists(page) ? page : null;
    }

    async Task Start()
    {
        var page = FindPage();
        if (page is null)
        {
            MessageBox.Show(this, "Its interface is missing. Download Leafmark again and keep the web folder next to Leafmark.exe.",
                "Leafmark is incomplete", MessageBoxButtons.OK, MessageBoxIcon.Error);
            closeNow = true;
            Close();
            return;
        }
        try
        {
            Environment = await CoreWebView2Environment.CreateAsync(null, Storage.WebData);
            await Web.EnsureCoreWebView2Async(Environment);
        }
        catch (WebView2RuntimeNotFoundException)
        {
            var go = MessageBox.Show(this,
                "Leafmark needs the Microsoft Edge WebView2 Runtime, which comes with Windows 11 and most Windows 10 computers. Open Microsoft’s download page?",
                "Leafmark needs WebView2", MessageBoxButtons.YesNo, MessageBoxIcon.Information);
            if (go == DialogResult.Yes) OpenLink("https://developer.microsoft.com/microsoft-edge/webview2/");
            closeNow = true;
            Close();
            return;
        }

        var core = Web.CoreWebView2;
        var s = core.Settings;
#if DEBUG
        s.AreDevToolsEnabled = true;
#else
        s.AreDevToolsEnabled = false;
#endif
        s.AreBrowserAcceleratorKeysEnabled = false; // so Ctrl+F, Ctrl+P, Ctrl+N and the like reach the interface
        s.IsStatusBarEnabled = false;
        s.IsZoomControlEnabled = false;
        s.AreHostObjectsAllowed = false;
        s.IsGeneralAutofillEnabled = false;
        s.IsPasswordAutosaveEnabled = false;
        s.IsSwipeNavigationEnabled = false;
        s.IsWebMessageEnabled = true;

        core.SetVirtualHostNameToFolderMapping(Host, Path.GetDirectoryName(page)!, CoreWebView2HostResourceAccessKind.Deny);
        DocumentFiles.Attach(core, Environment);
        core.WebMessageReceived += bridge.Receive;
        core.NavigationStarting += (_, e) =>
        {
            if (e.Uri.StartsWith(Origin + "/", StringComparison.Ordinal)) return;
            e.Cancel = true;
            if (e.IsUserInitiated) OpenLink(e.Uri);
        };
        core.FrameNavigationStarting += (_, e) =>
        {
            if (!e.Uri.StartsWith(Origin + "/", StringComparison.Ordinal) && e.Uri != "about:blank") e.Cancel = true;
        };
        core.NewWindowRequested += (_, e) =>
        {
            e.Handled = true;
            OpenLink(e.Uri);
        };
        core.ContextMenuRequested += (_, e) =>
        {
            // Keep the editing items (cut, copy, paste, spelling); drop browser ones.
            var hidden = new HashSet<string> { "back", "forward", "reload", "saveAs", "print", "inspectElement", "createQrCode",
                "share", "webCapture", "openLinkInNewWindow", "saveLinkAs", "saveImageAs", "copyImageLocation", "openImageInNewWindow",
                "other" };
            for (var i = e.MenuItems.Count - 1; i >= 0; i--)
                if (hidden.Contains(e.MenuItems[i].Name)) e.MenuItems.RemoveAt(i);
            // Remove separators left at the ends or doubled up.
            for (var i = e.MenuItems.Count - 1; i >= 0; i--)
            {
                var sep = e.MenuItems[i].Kind == CoreWebView2ContextMenuItemKind.Separator;
                var edge = i == 0 || i == e.MenuItems.Count - 1;
                var dup = i > 0 && e.MenuItems[i - 1].Kind == CoreWebView2ContextMenuItemKind.Separator;
                if (sep && (edge || dup)) e.MenuItems.RemoveAt(i);
            }
        };
        core.ProcessFailed += (_, e) =>
        {
            if (e.ProcessFailedKind is CoreWebView2ProcessFailedKind.RenderProcessExited or CoreWebView2ProcessFailedKind.RenderProcessUnresponsive)
                core.Reload();
        };
        SetTheme(Storage.SettingString("appearance") ?? "system");
        core.Navigate(Origin + "/index.html" + (screenshotsFolder is null ? "" : "?screenshots"));
    }

    // ---- Talking to the interface

    public void Post(object message)
    {
        if (Web.CoreWebView2 is null || IsDisposed) return;
        Web.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(message, Json));
    }

    /// <summary>Files from a second start of Leafmark (on its pipe thread).</summary>
    public void OpenFromOtherInstance(string[] files)
    {
        if (IsDisposed) return;
        BeginInvoke(() =>
        {
            if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
            Activate();
            BringToFront();
            bridge.OpenPaths(files);
        });
    }

    /// <summary>The interface finished loading.</summary>
    public void Ready()
    {
        if (screenshotsFolder is not null) _ = Screenshots.Take(this, screenshotsFolder);
        Web.Focus();
    }

    // ---- Closing: the interface saves everything first.

    void OnClosing(object? sender, FormClosingEventArgs e)
    {
        if (closeNow || Web.CoreWebView2 is null)
        {
            SavePlace();
            return;
        }
        e.Cancel = true;
        if (closing) return;
        closing = true;
        Post(new { @event = "closeRequested" });
        // If the interface doesn't answer, close anyway.
        var timer = new System.Windows.Forms.Timer { Interval = 5000 };
        timer.Tick += (_, _) => { timer.Stop(); CloseNow(); };
        timer.Start();
    }

    public void CloseNow()
    {
        closeNow = true;
        BeginInvoke(() => Close());
    }

    public void CancelClose() => closing = false;

    // ---- Theme

    static bool IsDark(string? appearance) => appearance switch
    {
        "dark" => true,
        "light" => false,
        _ => Microsoft.Win32.Registry.GetValue(@"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize", "AppsUseLightTheme", 1) is int light && light == 0,
    };

    public void SetTheme(string appearance)
    {
        if (Web.CoreWebView2 is { } core)
        {
            core.Profile.PreferredColorScheme = appearance switch
            {
                "dark" => CoreWebView2PreferredColorScheme.Dark,
                "light" => CoreWebView2PreferredColorScheme.Light,
                _ => CoreWebView2PreferredColorScheme.Auto,
            };
        }
        SetDarkTitleBar(IsDark(appearance));
    }

    public void SetDarkTitleBar(bool dark)
    {
        if (!IsHandleCreated) return;
        var value = dark ? 1 : 0;
        DwmSetWindowAttribute(Handle, 20, ref value, sizeof(int)); // DWMWA_USE_IMMERSIVE_DARK_MODE
        BackColor = dark ? Color.FromArgb(32, 32, 32) : Color.FromArgb(243, 243, 243);
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        SetDarkTitleBar(IsDark(Storage.SettingString("appearance")));
    }

    [DllImport("dwmapi.dll")]
    static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int value, int size);

    // ---- Window size and place

    void RestorePlace()
    {
        var bounds = Storage.WindowBounds(out var maximized);
        if (bounds is not { } r || r.Width < MinimumSize.Width || r.Height < MinimumSize.Height) return;
        if (!Screen.AllScreens.Any(s => s.WorkingArea.IntersectsWith(r))) return;
        StartPosition = FormStartPosition.Manual;
        Bounds = r;
        if (maximized) WindowState = FormWindowState.Maximized;
    }

    void SavePlace()
    {
        if (screenshotsFolder is not null) return;
        var r = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
        Storage.SaveWindowBounds(r, WindowState == FormWindowState.Maximized);
    }

    // ---- Links

    public static void OpenLink(string url)
    {
        if (!Uri.TryCreate(url, UriKind.Absolute, out var uri)) return;
        if (uri.Scheme is not ("http" or "https" or "mailto")) return;
        try { Process.Start(new ProcessStartInfo(uri.AbsoluteUri) { UseShellExecute = true }); } catch (Exception) { }
    }
}

/// <summary>
/// Serves images and media next to open documents at https://doc.leafmark.example/C:/path/to/file.png.
/// Only media files are served, so a document cannot read other files.
/// </summary>
static class DocumentFiles
{
    public const string Host = "doc.leafmark.example";

    static readonly Dictionary<string, string> Types = new(StringComparer.OrdinalIgnoreCase)
    {
        [".png"] = "image/png", [".jpg"] = "image/jpeg", [".jpeg"] = "image/jpeg", [".gif"] = "image/gif",
        [".webp"] = "image/webp", [".svg"] = "image/svg+xml", [".avif"] = "image/avif", [".bmp"] = "image/bmp",
        [".ico"] = "image/x-icon", [".tif"] = "image/tiff", [".tiff"] = "image/tiff",
        [".mp4"] = "video/mp4", [".m4v"] = "video/mp4", [".mov"] = "video/quicktime", [".webm"] = "video/webm",
        [".mp3"] = "audio/mpeg", [".m4a"] = "audio/mp4", [".wav"] = "audio/wav", [".ogg"] = "audio/ogg",
    };

    public static void Attach(CoreWebView2 core, CoreWebView2Environment env)
    {
        core.AddWebResourceRequestedFilter($"https://{Host}/*", CoreWebView2WebResourceContext.All,
            CoreWebView2WebResourceRequestSourceKinds.All);
        core.WebResourceRequested += (_, e) =>
        {
            try
            {
                var uri = new Uri(e.Request.Uri);
                if (!string.Equals(uri.Host, Host, StringComparison.OrdinalIgnoreCase)) return;
                var path = Uri.UnescapeDataString(uri.AbsolutePath);
                // "/C:/x/y.png" → "C:\x\y.png"; "//server/share/y.png" → "\\server\share\y.png"
                path = path.StartsWith("//") ? path.Replace('/', '\\') : path.TrimStart('/').Replace('/', '\\');
                if (Types.TryGetValue(Path.GetExtension(path), out var type) && File.Exists(path))
                {
                    var stream = new MemoryStream(File.ReadAllBytes(path));
                    e.Response = env.CreateWebResourceResponse(stream, 200, "OK",
                        $"Content-Type: {type}\r\nAccess-Control-Allow-Origin: *\r\nCache-Control: no-cache");
                }
                else
                {
                    e.Response = env.CreateWebResourceResponse(null, 404, "Not Found", "");
                }
            }
            catch (Exception ex)
            {
                Storage.Log(ex);
            }
        };
    }
}
