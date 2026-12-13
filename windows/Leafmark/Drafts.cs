using System.Text;
using System.Text.RegularExpressions;
using Microsoft.VisualBasic.FileIO;

namespace Leafmark;

/// <summary>
/// Drafts are ordinary .md files in %APPDATA%\Leafmark\Drafts. They save as you type, so nothing is
/// lost when a tab is closed, and they are named after their first line.
/// </summary>
static partial class Drafts
{
    public record Draft(string Path, string Title, string Snippet, DateTime Modified, bool IsEmpty);

    static string Dir => Storage.Drafts;

    public static bool IsDraft(string? path)
    {
        if (string.IsNullOrEmpty(path)) return false;
        try
        {
            var dir = System.IO.Path.GetDirectoryName(System.IO.Path.GetFullPath(path));
            return string.Equals(dir?.TrimEnd('\\'), Dir.TrimEnd('\\'), StringComparison.OrdinalIgnoreCase);
        }
        catch (Exception) { return false; }
    }

    public static List<Draft> List()
    {
        var list = new List<Draft>();
        foreach (var file in Directory.EnumerateFiles(Dir, "*.md"))
        {
            try
            {
                var text = ReadStart(file);
                var (title, snippet) = Summary(text);
                list.Add(new Draft(file, title, snippet, File.GetLastWriteTime(file), string.IsNullOrWhiteSpace(text)));
            }
            catch (Exception) { }
        }
        return list.OrderByDescending(d => d.Modified).ToList();
    }

    public static string Create()
    {
        var path = Unique("Untitled", null);
        File.WriteAllText(path, "");
        return path;
    }

    /// <summary>Renames an auto-named draft after its first line. Returns the new path, or null if unchanged.</summary>
    public static string? AutoName(string path, string text)
    {
        if (!IsDraft(path) || !File.Exists(path)) return null;
        var current = System.IO.Path.GetFileNameWithoutExtension(path);
        var autoNamed = Storage.AutoNamed();
        if (!UntitledPattern().IsMatch(current) && !autoNamed.Contains(current)) return null;

        var (title, _) = Summary(text.Length > 4000 ? text[..4000] : text);
        if (title == "New draft") return null;
        var name = FileName(title);
        if (name.Length == 0) return null;
        if (string.Equals(current, name, StringComparison.OrdinalIgnoreCase) ||
            Regex.IsMatch(current, "^" + Regex.Escape(name) + @" \d+$", RegexOptions.IgnoreCase)) return null;

        var target = Unique(name, path);
        File.Move(path, target);
        Files.Moved(path, target);
        autoNamed.Remove(current);
        autoNamed.Add(System.IO.Path.GetFileNameWithoutExtension(target));
        Storage.SaveAutoNamed(autoNamed);
        return target;
    }

    /// <summary>Moves a draft to the Recycle Bin.</summary>
    public static void Trash(string path)
    {
        if (!IsDraft(path) || !File.Exists(path)) return;
        FileSystem.DeleteFile(path, UIOption.OnlyErrorDialogs, RecycleOption.SendToRecycleBin);
        Files.Forget(path);
    }

    /// <summary>Removes a draft that is still empty (closed without typing anything).</summary>
    public static void DiscardIfEmpty(string path)
    {
        try
        {
            if (IsDraft(path) && File.Exists(path) && string.IsNullOrWhiteSpace(File.ReadAllText(path)))
            {
                File.Delete(path);
                Files.Forget(path);
            }
        }
        catch (Exception ex) { Storage.Log(ex); }
    }

    /// <summary>Removes empty drafts that aren't open, left over from earlier sessions.</summary>
    public static void RemoveEmpty(IEnumerable<string> open)
    {
        var keep = new HashSet<string>(open, StringComparer.OrdinalIgnoreCase);
        foreach (var d in List().Where(d => d.IsEmpty && !keep.Contains(d.Path))) DiscardIfEmpty(d.Path);
    }

    // ---- Titles and names

    /// <summary>Title = first meaningful line without Markdown symbols; snippet = the next one.</summary>
    public static (string Title, string Snippet) Summary(string text)
    {
        var lines = new List<string>();
        var inFrontMatter = false;
        var index = 0;
        foreach (var raw in text.Split('\n'))
        {
            var line = raw.Trim();
            if (index++ == 0 && line == "---") { inFrontMatter = true; continue; }
            if (inFrontMatter) { if (line is "---" or "...") inFrontMatter = false; continue; }
            if (line.StartsWith("```") || line.StartsWith("~~~")) continue;
            var cleaned = Clean(line);
            if (cleaned.Length > 0) lines.Add(cleaned);
            if (lines.Count == 2) break;
        }
        var title = lines.Count > 0 ? Cut(lines[0], 80) : "New draft";
        var snippet = lines.Count > 1 ? Cut(lines[1], 120) : "";
        return (title, snippet);
    }

    static string Clean(string line)
    {
        var s = line.TrimStart('#', '>', '-', '*', '+', ' ', '\t');
        if (s.StartsWith("[ ] ") || s.StartsWith("[x] ") || s.StartsWith("[X] ")) s = s[4..];
        foreach (var token in new[] { "**", "__", "`", "~~", "==" }) s = s.Replace(token, "");
        return s.Trim();
    }

    static string Cut(string s, int max) => s.Length > max ? s[..max] : s;

    /// <summary>A safe Windows file name from a title.</summary>
    public static string FileName(string title)
    {
        var bad = System.IO.Path.GetInvalidFileNameChars();
        var sb = new StringBuilder();
        foreach (var c in title) sb.Append(bad.Contains(c) ? '-' : c);
        var name = Regex.Replace(sb.ToString(), @"\s+", " ").Trim().TrimStart('.');
        if (name.Length > 60)
        {
            name = name[..60];
            var space = name.LastIndexOf(' ');
            if (space > 30) name = name[..space];
        }
        name = name.Trim(' ', '.', '-', ',', ';');
        if (ReservedPattern().IsMatch(name)) name += "_";
        return name;
    }

    static string Unique(string name, string? current)
    {
        for (var n = 1; ; n++)
        {
            var path = System.IO.Path.Combine(Dir, (n == 1 ? name : $"{name} {n}") + ".md");
            if (string.Equals(path, current, StringComparison.OrdinalIgnoreCase) || !File.Exists(path)) return path;
        }
    }

    static string ReadStart(string file)
    {
        using var stream = File.OpenRead(file);
        var buffer = new byte[4096];
        var count = stream.Read(buffer, 0, buffer.Length);
        return Encoding.UTF8.GetString(buffer, 0, count).TrimStart('﻿').Replace("\r\n", "\n");
    }

    [GeneratedRegex(@"^Untitled( \d+)?$", RegexOptions.IgnoreCase)]
    private static partial Regex UntitledPattern();

    [GeneratedRegex(@"^(CON|PRN|AUX|NUL|COM\d|LPT\d)$", RegexOptions.IgnoreCase)]
    private static partial Regex ReservedPattern();
}
