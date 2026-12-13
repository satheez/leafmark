using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Text;

namespace Leafmark;

/// <summary>Passes files from a second Leafmark start to the one already running.</summary>
static class SingleInstance
{
    static string PipeName => "Leafmark-" + Environment.UserName;

    /// <summary>Sends the paths (one per line). An empty list just brings the window forward.</summary>
    public static bool Send(string[] files)
    {
        try
        {
            AllowSetForegroundWindow(-1); // let the running Leafmark come to the front
            using var pipe = new NamedPipeClientStream(".", PipeName, PipeDirection.Out);
            pipe.Connect(2000);
            var bytes = Encoding.UTF8.GetBytes(string.Join('\n', files));
            pipe.Write(bytes, 0, bytes.Length);
            pipe.Flush();
            return true;
        }
        catch (Exception)
        {
            return false; // no answer: start normally
        }
    }

    public static void Listen(Action<string[]> received)
    {
        var thread = new Thread(() =>
        {
            while (true)
            {
                try
                {
                    using var pipe = new NamedPipeServerStream(PipeName, PipeDirection.In, 1, PipeTransmissionMode.Byte);
                    pipe.WaitForConnection();
                    using var reader = new StreamReader(pipe, Encoding.UTF8);
                    var text = reader.ReadToEnd();
                    var files = text.Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
                    received(files);
                }
                catch (Exception ex)
                {
                    Storage.Log(ex);
                    Thread.Sleep(500);
                }
            }
        }) { IsBackground = true, Name = "Leafmark single instance" };
        thread.Start();
    }

    [DllImport("user32.dll")]
    static extern bool AllowSetForegroundWindow(int processId);
}
