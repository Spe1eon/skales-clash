// Built with the Windows .NET Framework compiler. No shell or script host is
// involved at update time. The running copy lives outside resources.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Security.Cryptography;
using System.Threading;

internal static class Updater
{
    const string Exe = "Skales Clash.exe";
    static readonly HashSet<string> Allowed = new HashSet<string>(StringComparer.OrdinalIgnoreCase) {
        Exe, "PORTABLE", "resources", "locales", "LICENSE", "LICENSE.electron.txt",
        "LICENSES.chromium.html", "README.ru.txt", "chrome_100_percent.pak", "chrome_200_percent.pak",
        "d3dcompiler_47.dll", "dxcompiler.dll", "ffmpeg.dll", "icudtl.dat", "resources.pak",
        "snapshot_blob.bin", "v8_context_snapshot.bin", "vk_swiftshader.dll",
        "vk_swiftshader_icd.json", "vulkan-1.dll", "dxil.dll", "Skales Clash_wer.dll"
    };

    static void Extract(string stage, string next, string version, string digest)
    {
        using (var stream = File.OpenRead(Path.Combine(stage, "release.zip")))
        using (var sha = SHA256.Create())
        {
            string hash = BitConverter.ToString(sha.ComputeHash(stream)).Replace("-", "");
            if (!String.Equals(hash, digest, StringComparison.OrdinalIgnoreCase))
                throw new InvalidDataException("SHA-256 mismatch");
            stream.Position = 0;
            using (var zip = new ZipArchive(stream, ZipArchiveMode.Read))
            {
                foreach (var entry in zip.Entries)
                {
                    var parts = entry.FullName.Replace('\\', '/').Split('/');
                    if (!Allowed.Contains(parts[0]) || Array.IndexOf(parts, "..") >= 0 ||
                        entry.FullName.Contains(":"))
                        throw new InvalidDataException("Unexpected archive entry: " + entry.FullName);
                }
                zip.ExtractToDirectory(next);
            }
        }
        foreach (string file in new [] { Exe, "PORTABLE", "resources/app.asar",
            "resources/sidecar/mihomo.exe", "resources/zapret/skales-zapret-supervisor.exe",
            "locales/en-US.pak", "resources.pak" })
            if (!File.Exists(Path.Combine(next, file))) throw new InvalidDataException("Missing: " + file);
        var product = FileVersionInfo.GetVersionInfo(Path.Combine(next, Exe)).ProductVersion;
        if (product != version && product != version + ".0")
            throw new InvalidDataException("Unexpected EXE version: " + product);
    }

    static void Move(string from, string to)
    {
        for (int attempt = 0; ; attempt++)
        {
            try
            {
                if (Directory.Exists(from)) Directory.Move(from, to);
                else File.Move(from, to);
                return;
            }
            catch (Exception e)
            {
                if (attempt >= 40 || !(e is IOException || e is UnauthorizedAccessException)) throw;
                Thread.Sleep(250);
            }
        }
    }

    static void Start(string root)
    {
        using (var client = Process.Start(new ProcessStartInfo(Path.Combine(root, Exe), "--koala-wake")
            { WorkingDirectory = root, UseShellExecute = false }))
        {
            if (client == null) throw new IOException("Could not start " + Exe);
        }
    }

    static int Main(string[] args)
    {
        // args: application PID, staging directory name, version and GitHub digest
        if (args.Length != 4 || !System.Text.RegularExpressions.Regex.IsMatch(args[1],
            @"^\.skales-update-[a-zA-Z0-9]{6}$")) return 2;
        string root = Directory.GetParent(AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\')).FullName;
        string stage = Path.Combine(root, args[1]);
        string next = Path.Combine(stage, "next");
        string backup = Path.Combine(stage, "backup");
        string report = Path.Combine(stage, "error");
        try
        {
            using (var parent = Process.GetProcessById(Int32.Parse(args[0])))
            {
                if (!File.Exists(Path.Combine(root, "PORTABLE")) || !Directory.Exists(stage))
                    throw new IOException("Invalid portable directory: " + root);
                Extract(stage, next, args[2], args[3]);
                Directory.CreateDirectory(backup);
                File.WriteAllText(Path.Combine(stage, "ready"), "ready");
                if (!parent.WaitForExit(120000)) throw new TimeoutException("Shutdown timed out");
                if (!File.Exists(Path.Combine(stage, "commit"))) return 3;
            }
        }
        catch (Exception error)
        {
            try { File.WriteAllText(report, error.Message + " (0x" + error.HResult.ToString("X8") + ")"); }
            catch { return 4; }
            return 1;
        }

        // Record both halves of each swap. Never discard an incomplete rollback.
        var undo = new Stack<Action>();
        try
        {
            foreach (string item in Directory.GetFileSystemEntries(next))
            {
                string name = Path.GetFileName(item);
                if (!Allowed.Contains(name)) throw new InvalidDataException(name);
                string live = Path.Combine(root, name);
                string old = Path.Combine(backup, name);
                if (Directory.Exists(live) || File.Exists(live))
                {
                    Move(live, old);
                    undo.Push(() => Move(old, live));
                }
                string staged = item;
                Move(staged, live);
                undo.Push(() => Move(live, staged));
            }
            Start(root);
        }
        catch (Exception failure)
        {
            string message = failure.Message;
            bool restored = true;
            while (undo.Count > 0)
            {
                try { undo.Pop()(); }
                catch (Exception e) { restored = false; message += Environment.NewLine + e.Message; }
            }
            if (!restored) message += Environment.NewLine + backup;
            try { File.WriteAllText(Path.Combine(root, "skales-update-error.txt"), message); }
            catch { /* A report must not prevent restarting the restored client. */ }
            if (!restored) return 5;
            try { Start(root); } catch { return 6; }
        }
        try { Directory.Delete(stage, true); } catch { return 7; }
        return 0;
    }
}
