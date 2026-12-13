using System.Diagnostics;
using System.Runtime.InteropServices;
using Microsoft.Win32;

namespace Leafmark;

/// <summary>
/// Adds Leafmark to "Open with" for Markdown files (for this user only). Windows lets the user pick
/// the default app themselves, so afterwards the Default apps page is opened.
/// </summary>
static class OpenWith
{
    const string ProgId = "Leafmark.Markdown";

    public static void Register()
    {
        var exe = Environment.ProcessPath ?? Application.ExecutablePath;
        var command = $"\"{exe}\" \"%1\"";
        using var classes = Registry.CurrentUser.CreateSubKey(@"Software\Classes");

        using (var prog = classes.CreateSubKey(ProgId))
        {
            prog.SetValue("", "Markdown document");
            prog.SetValue("FriendlyTypeName", "Markdown document");
            using (var icon = prog.CreateSubKey("DefaultIcon")) icon.SetValue("", $"\"{exe}\",0");
            using (var open = prog.CreateSubKey(@"shell\open\command")) open.SetValue("", command);
        }

        using (var app = classes.CreateSubKey(@"Applications\Leafmark.exe"))
        {
            app.SetValue("FriendlyAppName", "Leafmark");
            using (var open = app.CreateSubKey(@"shell\open\command")) open.SetValue("", command);
            using var types = app.CreateSubKey("SupportedTypes");
            foreach (var ext in Files.MarkdownExtensions) types.SetValue(ext, "");
        }

        foreach (var ext in Files.MarkdownExtensions)
        {
            using var key = classes.CreateSubKey($@"{ext}\OpenWithProgids");
            key.SetValue(ProgId, Array.Empty<byte>(), RegistryValueKind.None);
        }

        SHChangeNotify(0x08000000, 0, IntPtr.Zero, IntPtr.Zero); // SHCNE_ASSOCCHANGED
        try { Process.Start(new ProcessStartInfo("ms-settings:defaultapps") { UseShellExecute = true }); } catch (Exception) { }
    }

    [DllImport("shell32.dll")]
    static extern void SHChangeNotify(int eventId, int flags, IntPtr item1, IntPtr item2);
}
