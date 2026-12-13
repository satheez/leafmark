namespace Leafmark;

static class Program
{
    [STAThread]
    static void Main(string[] args)
    {
        // CI and README pictures: Leafmark.exe --screenshots <folder>
        if (args.Length > 0 && args[0] == "--screenshots")
        {
            var folder = args.Length > 1 ? args[1] : Path.Combine(Environment.CurrentDirectory, "screenshots");
            ApplicationConfiguration.Initialize();
            Application.Run(new MainForm(Array.Empty<string>(), folder));
            return;
        }

        var files = args.Where(a => !a.StartsWith("--", StringComparison.Ordinal))
                        .Select(FullPath).Where(p => p is not null).Cast<string>().ToArray();

        // One Leafmark at a time: a second start hands its files to the first one (as new tabs).
        using var only = new Mutex(true, @"Local\Leafmark-" + Environment.UserName, out var first);
        if (!first && SingleInstance.Send(files)) return;

        ApplicationConfiguration.Initialize();
        var form = new MainForm(files, null);
        if (first) SingleInstance.Listen(form.OpenFromOtherInstance);
        Application.Run(form);
    }

    static string? FullPath(string path)
    {
        try { return Path.GetFullPath(path); } catch (Exception) { return null; }
    }
}
