using System.Text.Json;
using System.Text.Json.Nodes;

namespace Leafmark;

/// <summary>Where Leafmark keeps its own files: %APPDATA%\Leafmark (settings, drafts) and %LOCALAPPDATA%\Leafmark (web view cache).</summary>
static class Storage
{
    public static string Root { get; } = Ensure(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "Leafmark"));
    public static string Drafts { get; } = Ensure(Path.Combine(Root, "Drafts"));
    public static string WebData { get; } = Ensure(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Leafmark", "WebView"));

    static string SettingsFile => Path.Combine(Root, "settings.json");
    static string RecentsFile => Path.Combine(Root, "recent.json");
    static string SessionFile => Path.Combine(Root, "session.json");
    static string WindowFile => Path.Combine(Root, "window.json");
    static string AutoNamedFile => Path.Combine(Root, "auto-named.json");
    static string ErrorLog => Path.Combine(Root, "errors.log");

    static readonly JsonSerializerOptions Json = new() { WriteIndented = true };

    static string Ensure(string dir)
    {
        try { Directory.CreateDirectory(dir); } catch (Exception) { }
        return dir;
    }

    public static void Log(Exception ex)
    {
        try { File.AppendAllText(ErrorLog, $"{DateTime.Now:yyyy-MM-dd HH:mm:ss} {ex}\n\n"); } catch (Exception) { }
    }

    // ---- Settings: owned by the interface, stored here as plain JSON.

    public static JsonNode? LoadSettings() => ReadJson(SettingsFile);
    public static void SaveSettings(JsonNode settings) => WriteText(SettingsFile, settings.ToJsonString(Json));

    public static string? SettingString(string name)
    {
        try { return LoadSettings()?[name]?.GetValue<string>(); } catch (Exception) { return null; }
    }

    // ---- Recently opened files (not drafts), newest first.

    public static List<string> Recents()
    {
        var list = ReadList(RecentsFile);
        return list.Where(File.Exists).Take(12).ToList();
    }

    public static void AddRecent(string path)
    {
        if (Leafmark.Drafts.IsDraft(path)) return;
        var list = ReadList(RecentsFile);
        list.RemoveAll(p => string.Equals(p, path, StringComparison.OrdinalIgnoreCase));
        list.Insert(0, path);
        WriteList(RecentsFile, list.Take(20).ToList());
    }

    public static void ClearRecents() => WriteList(RecentsFile, new List<string>());

    // ---- Open tabs, reopened at the next start.

    public static (List<string> Paths, int Active) Session()
    {
        try
        {
            var node = ReadJson(SessionFile);
            var paths = node?["paths"]?.AsArray().Select(n => n?.GetValue<string>() ?? "").Where(File.Exists).ToList() ?? new();
            var active = node?["active"]?.GetValue<int>() ?? 0;
            return (paths, active);
        }
        catch (Exception) { return (new(), 0); }
    }

    public static void SaveSession(IEnumerable<string> paths, int active)
    {
        var node = new JsonObject { ["paths"] = new JsonArray(paths.Select(p => (JsonNode?)JsonValue.Create(p)).ToArray()), ["active"] = active };
        WriteText(SessionFile, node.ToJsonString(Json));
    }

    // ---- Window size and place.

    public static Rectangle? WindowBounds(out bool maximized)
    {
        maximized = false;
        try
        {
            var n = ReadJson(WindowFile);
            if (n is null) return null;
            maximized = n["maximized"]?.GetValue<bool>() ?? false;
            return new Rectangle(n["x"]!.GetValue<int>(), n["y"]!.GetValue<int>(), n["w"]!.GetValue<int>(), n["h"]!.GetValue<int>());
        }
        catch (Exception) { return null; }
    }

    public static void SaveWindowBounds(Rectangle r, bool maximized)
    {
        var node = new JsonObject { ["x"] = r.X, ["y"] = r.Y, ["w"] = r.Width, ["h"] = r.Height, ["maximized"] = maximized };
        WriteText(WindowFile, node.ToJsonString(Json));
    }

    // ---- Drafts whose names Leafmark chose (a draft renamed by hand is never renamed again).

    public static HashSet<string> AutoNamed() => new(ReadList(AutoNamedFile), StringComparer.OrdinalIgnoreCase);
    public static void SaveAutoNamed(HashSet<string> names) => WriteList(AutoNamedFile, names.ToList());

    // ---- Helpers

    static JsonNode? ReadJson(string file)
    {
        try { return File.Exists(file) ? JsonNode.Parse(File.ReadAllText(file)) : null; }
        catch (Exception) { return null; }
    }

    static List<string> ReadList(string file)
    {
        try { return File.Exists(file) ? JsonSerializer.Deserialize<List<string>>(File.ReadAllText(file)) ?? new() : new(); }
        catch (Exception) { return new(); }
    }

    static void WriteList(string file, List<string> list) => WriteText(file, JsonSerializer.Serialize(list, Json));

    static void WriteText(string file, string text)
    {
        try
        {
            var temp = file + ".tmp";
            File.WriteAllText(temp, text);
            File.Move(temp, file, overwrite: true);
        }
        catch (Exception ex) { Log(ex); }
    }
}
