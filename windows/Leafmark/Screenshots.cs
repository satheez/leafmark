using Microsoft.Web.WebView2.Core;

namespace Leafmark;

/// <summary>
/// Leafmark.exe --screenshots &lt;folder&gt; shows the syntax showcase in a few layouts, saves a PNG of each,
/// then quits. The GitHub build runs it as a smoke test and keeps the pictures.
/// </summary>
static class Screenshots
{
    static readonly string[] Steps = { "split-light", "preview-dark", "outline-light", "settings-light" };

    public static async Task Take(MainForm form, string folder)
    {
        var log = new List<string>();
        try
        {
            Directory.CreateDirectory(folder);
            await Task.Delay(1500);
            foreach (var step in Steps)
            {
                var result = await form.Web.CoreWebView2.ExecuteScriptAsync($"window.leafmarkDemo && window.leafmarkDemo('{step}')");
                await Task.Delay(3500); // rendering, diagrams and math
                var file = Path.Combine(folder, $"windows-{step}.png");
                await using (var stream = File.Create(file))
                    await form.Web.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, stream);
                log.Add($"{step}: {new FileInfo(file).Length} bytes");
            }
            log.Add("OK");
        }
        catch (Exception ex)
        {
            log.Add("FAILED: " + ex);
            Environment.ExitCode = 1;
        }
        finally
        {
            try { File.WriteAllLines(Path.Combine(folder, "screenshots.log"), log); } catch (Exception) { }
            form.CloseNow();
        }
    }
}
