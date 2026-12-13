using System.Text;

namespace Leafmark;

/// <summary>A document as the interface sees it.</summary>
record DocInfo(string Path, string Name, string Text, bool IsDraft);

/// <summary>Reads and writes Markdown files, keeping each file's encoding and line endings.</summary>
static class Files
{
    public static readonly string[] MarkdownExtensions = { ".md", ".markdown", ".mdown", ".mkd", ".mkdn", ".mdwn", ".mdtxt", ".mdtext" };

    public static bool IsMarkdown(string path) =>
        MarkdownExtensions.Contains(Path.GetExtension(path), StringComparer.OrdinalIgnoreCase);

    public static bool IsText(string path) =>
        IsMarkdown(path) || string.Equals(Path.GetExtension(path), ".txt", StringComparison.OrdinalIgnoreCase);

    record Format(Encoding Encoding, bool Crlf);

    static readonly Dictionary<string, Format> formats = new(StringComparer.OrdinalIgnoreCase);
    static readonly UTF8Encoding Utf8 = new(false);

    public static DocInfo Open(string path)
    {
        var full = Path.GetFullPath(path);
        var bytes = File.ReadAllBytes(full);
        var (text, encoding) = Decode(bytes);
        formats[full] = new Format(encoding, text.Contains("\r\n"));
        Storage.AddRecent(full);
        return Info(full, text.Replace("\r\n", "\n"));
    }

    public static DocInfo Info(string path, string text) =>
        new(path, System.IO.Path.GetFileNameWithoutExtension(path), text, Drafts.IsDraft(path));

    /// <summary>Saves safely: writes a temporary file next to it, then swaps it in.</summary>
    public static void Save(string path, string text)
    {
        var format = formats.TryGetValue(path, out var f) ? f : new Format(Utf8, false);
        if (format.Crlf) text = text.Replace("\r\n", "\n").Replace("\n", "\r\n");
        var temp = path + ".leafmark-saving";
        File.WriteAllText(temp, text, format.Encoding);
        if (File.Exists(path)) File.Replace(temp, path, null, ignoreMetadataErrors: true);
        else File.Move(temp, path);
    }

    public static void Forget(string path) => formats.Remove(path);

    public static void Moved(string from, string to)
    {
        if (formats.Remove(from, out var f)) formats[to] = f;
    }

    static (string Text, Encoding Encoding) Decode(byte[] bytes)
    {
        if (bytes.Length >= 3 && bytes[0] == 0xEF && bytes[1] == 0xBB && bytes[2] == 0xBF)
            return (Encoding.UTF8.GetString(bytes, 3, bytes.Length - 3), new UTF8Encoding(true));
        if (bytes.Length >= 2 && bytes[0] == 0xFF && bytes[1] == 0xFE)
            return (Encoding.Unicode.GetString(bytes, 2, bytes.Length - 2), Encoding.Unicode);
        if (bytes.Length >= 2 && bytes[0] == 0xFE && bytes[1] == 0xFF)
            return (Encoding.BigEndianUnicode.GetString(bytes, 2, bytes.Length - 2), Encoding.BigEndianUnicode);
        try { return (new UTF8Encoding(false, true).GetString(bytes), Utf8); }
        catch (DecoderFallbackException) { return (Encoding.Latin1.GetString(bytes), Encoding.Latin1); }
    }
}
