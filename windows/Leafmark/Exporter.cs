using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace Leafmark;

/// <summary>Turns the exported page into a PDF with a hidden web view.</summary>
static class Exporter
{
    public static async Task<bool> ToPdf(MainForm owner, string html, string target)
    {
        if (owner.Environment is null) return false;
        var temp = Path.Combine(Path.GetTempPath(), $"Leafmark-export-{Guid.NewGuid():N}.html");
        await File.WriteAllTextAsync(temp, html);
        using var host = new Form
        {
            ShowInTaskbar = false,
            FormBorderStyle = FormBorderStyle.None,
            StartPosition = FormStartPosition.Manual,
            Location = new Point(-32000, -32000),
            Size = new Size(1000, 1400),
            Opacity = 0,
        };
        var web = new WebView2 { Dock = DockStyle.Fill };
        host.Controls.Add(web);
        host.Show(owner);
        try
        {
            await web.EnsureCoreWebView2Async(owner.Environment);
            var loaded = new TaskCompletionSource<bool>();
            web.CoreWebView2.NavigationCompleted += (_, e) => loaded.TrySetResult(e.IsSuccess);
            web.CoreWebView2.Navigate(new Uri(temp).AbsoluteUri);
            await loaded.Task;
            await Task.Delay(400); // fonts and images

            var settings = owner.Environment.CreatePrintSettings();
            settings.ShouldPrintBackgrounds = true;
            settings.ShouldPrintHeaderAndFooter = false;
            settings.MarginTop = settings.MarginBottom = 0.55;
            settings.MarginLeft = settings.MarginRight = 0.55;
            return await web.CoreWebView2.PrintToPdfAsync(target, settings);
        }
        finally
        {
            host.Close();
            try { File.Delete(temp); } catch (Exception) { }
        }
    }
}
