# Dependency-free, ultra-low-latency Windows input injector.
# Compiles a tight C# stdin loop once at startup (no per-frame PowerShell/JSON overhead)
# and enables Per-Monitor DPI awareness so SetCursorPos reaches every corner accurately.
# Spawn with: powershell.exe -NoProfile -STA -NonInteractive -ExecutionPolicy Bypass -File inject.ps1

$ErrorActionPreference = 'SilentlyContinue'

$src = @"
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Web.Script.Serialization;
using System.Collections.Generic;
using System.Windows.Forms;

public static class InputApi {
    [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
    [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, int dx, int dy, int dwData, UIntPtr dwExtraInfo);
    [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
    [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr dpiContext);
    [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }

    private static int GetInt(Dictionary<string, object> d, string k, int defVal) {
        object v;
        if (d.TryGetValue(k, out v) && v != null) return Convert.ToInt32(v);
        return defVal;
    }

    private static void MouseDown(int btn) {
        uint f = btn == 1 ? 0x20u : (btn == 2 ? 0x08u : 0x02u);
        mouse_event(f, 0, 0, 0, UIntPtr.Zero);
    }

    private static void MouseUp(int btn) {
        uint f = btn == 1 ? 0x40u : (btn == 2 ? 0x10u : 0x04u);
        mouse_event(f, 0, 0, 0, UIntPtr.Zero);
    }

    private static void PasteText(string text) {
        if (string.IsNullOrEmpty(text)) return;
        try { Clipboard.SetText(text); } catch { return; }
        keybd_event(0x11, 0, 0, UIntPtr.Zero);      // Ctrl down
        keybd_event(0x56, 0, 0, UIntPtr.Zero);      // V down
        keybd_event(0x56, 0, 0x0002, UIntPtr.Zero); // V up
        keybd_event(0x11, 0, 0x0002, UIntPtr.Zero); // Ctrl up
    }

    public static void Run() {
        // Per-Monitor DPI Aware v2 (-4) so physical pixel coords reach all corners on scaled screens.
        try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch { }

        var js = new JavaScriptSerializer();
        Console.WriteLine("READY");
        Console.Out.Flush();

        string line;
        while ((line = Console.ReadLine()) != null) {
            if (line.Length == 0) continue;
            try {
                char c0 = line[0];
                if (c0 != '{') {
                    // Ultra-fast compact protocol: M x y | R dx dy | D btn | U btn | S dx dy | K vk 1|0
                    string[] p = line.Split(' ');
                    if (c0 == 'M' && p.Length >= 3) {
                        SetCursorPos(int.Parse(p[1]), int.Parse(p[2]));
                    } else if (c0 == 'R' && p.Length >= 3) {
                        POINT pt;
                        if (GetCursorPos(out pt)) SetCursorPos(pt.X + int.Parse(p[1]), pt.Y + int.Parse(p[2]));
                    } else if (c0 == 'D' && p.Length >= 2) {
                        MouseDown(int.Parse(p[1]));
                    } else if (c0 == 'U' && p.Length >= 2) {
                        MouseUp(int.Parse(p[1]));
                    } else if (c0 == 'S' && p.Length >= 3) {
                        int dx = int.Parse(p[1]);
                        int dy = int.Parse(p[2]);
                        if (dy != 0) mouse_event(0x0800, 0, 0, dy * 120, UIntPtr.Zero);
                        if (dx != 0) mouse_event(0x1000, 0, 0, dx * 120, UIntPtr.Zero);
                    } else if (c0 == 'K' && p.Length >= 3) {
                        uint fl = p[2] == "1" ? 0u : 0x0002u;
                        keybd_event((byte)int.Parse(p[1]), 0, fl, UIntPtr.Zero);
                    }
                    continue;
                }

                // JSON fallback (mouse, key, text)
                var d = js.Deserialize<Dictionary<string, object>>(line);
                if (d == null) continue;
                string kind = d.ContainsKey("kind") ? Convert.ToString(d["kind"]) : "";
                if (kind == "mouse") {
                    string action = d.ContainsKey("action") ? Convert.ToString(d["action"]) : "";
                    if (action == "move") {
                        if (d.ContainsKey("dx") || d.ContainsKey("dy")) {
                            POINT pt;
                            if (GetCursorPos(out pt)) SetCursorPos(pt.X + GetInt(d, "dx", 0), pt.Y + GetInt(d, "dy", 0));
                        } else {
                            SetCursorPos(GetInt(d, "x", 0), GetInt(d, "y", 0));
                        }
                    } else if (action == "down") {
                        MouseDown(GetInt(d, "button", 0));
                    } else if (action == "up") {
                        MouseUp(GetInt(d, "button", 0));
                    } else if (action == "scroll") {
                        int dy = GetInt(d, "dy", 0);
                        int dx = GetInt(d, "dx", 0);
                        if (dy != 0) mouse_event(0x0800, 0, 0, dy * 120, UIntPtr.Zero);
                        if (dx != 0) mouse_event(0x1000, 0, 0, dx * 120, UIntPtr.Zero);
                    }
                } else if (kind == "key") {
                    string action = d.ContainsKey("action") ? Convert.ToString(d["action"]) : "";
                    uint fl = action == "down" ? 0u : 0x0002u;
                    keybd_event((byte)GetInt(d, "keyCode", 0), 0, fl, UIntPtr.Zero);
                } else if (kind == "text") {
                    PasteText(d.ContainsKey("value") ? Convert.ToString(d["value"]) : "");
                }
            } catch (Exception ex) {
                Console.Error.WriteLine(ex.Message);
            }
        }
    }
}
"@

Add-Type -TypeDefinition $src -ReferencedAssemblies System.Web.Extensions, System.Windows.Forms
[InputApi]::Run()
