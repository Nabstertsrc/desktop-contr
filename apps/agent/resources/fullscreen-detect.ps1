# Detects whether the foreground window is fullscreen (a common proxy for a
# running game). Writes "FULLSCREEN:yes" / "FULLSCREEN:no" to stdout on change.
# Spawn with: powershell.exe -NoProfile -STA -NonInteractive -ExecutionPolicy Bypass -File fullscreen-detect.ps1

$ErrorActionPreference = 'SilentlyContinue'

$src = @"
using System;
using System.Runtime.InteropServices;
public static class FsWin {
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
    [DllImport("user32.dll")] public static extern int GetSystemMetrics(int nIndex);
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
}
"@
Add-Type -TypeDefinition $src

$out = New-Object System.IO.StreamWriter([Console]::OpenStandardOutput())
$out.AutoFlush = $true
$out.WriteLine("READY")

$last = ""
while ($true) {
    $state = "no"
    try {
        $hwnd = [FsWin]::GetForegroundWindow()
        if ($hwnd -ne [IntPtr]::Zero) {
            $rect = New-Object 'FsWin+RECT'
            [FsWin]::GetWindowRect($hwnd, [ref]$rect) | Out-Null
            $sw = [FsWin]::GetSystemMetrics(0)  # SM_CXSCREEN
            $sh = [FsWin]::GetSystemMetrics(1)  # SM_CYSCREEN
            $w = $rect.Right - $rect.Left
            $h = $rect.Bottom - $rect.Top
            # A true fullscreen window covers the whole screen including the
            # taskbar area; a maximized window leaves the taskbar visible.
            if ($w -ge $sw -and $h -ge $sh) { $state = "yes" }
        }
    }
    catch { $state = "no" }

    if ($state -ne $last) {
        $last = $state
        $out.WriteLine("FULLSCREEN:" + $state)
    }
    Start-Sleep -Milliseconds 500
}
