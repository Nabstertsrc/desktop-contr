# Dependency-free Windows input injector.
# Reads one JSON command per line on stdin and dispatches to user32.
# Spawn with: powershell.exe -NoProfile -STA -NonInteractive -ExecutionPolicy Bypass -File inject.ps1

$ErrorActionPreference = 'SilentlyContinue'

$src = @"
using System;
using System.Runtime.InteropServices;
public static class InputApi {
    [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
    [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, uint dx, uint dy, uint dwData, UIntPtr dwExtraInfo);
    [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
    [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
}
"@
Add-Type -TypeDefinition $src

$out = New-Object System.IO.StreamWriter([Console]::OpenStandardOutput())
$out.AutoFlush = $true
$out.WriteLine("READY")

$reader = New-Object System.IO.StreamReader([Console]::OpenStandardInput())

while ($null -ne ($line = $reader.ReadLine())) {
    if ([string]::IsNullOrWhiteSpace($line)) { continue }
    try {
        $cmd = $line | ConvertFrom-Json

        if ($cmd.kind -eq 'mouse') {
            switch ($cmd.action) {
                'move' {
                    if ($null -ne $cmd.dx -or $null -ne $cmd.dy) {
                        # Relative move: exact 1:1 (bypasses pointer acceleration).
                        $dx = if ($null -ne $cmd.dx) { [int]$cmd.dx } else { 0 }
                        $dy = if ($null -ne $cmd.dy) { [int]$cmd.dy } else { 0 }
                        $pt = New-Object 'InputApi+POINT'
                        if ([InputApi]::GetCursorPos([ref]$pt)) {
                            [InputApi]::SetCursorPos(($pt.X + $dx), ($pt.Y + $dy)) | Out-Null
                        }
                    }
                    else {
                        [InputApi]::SetCursorPos([int]$cmd.x, [int]$cmd.y) | Out-Null
                    }
                }
                'down' {
                    $f = switch ([int]$cmd.button) { 0 { 0x02 } 1 { 0x20 } 2 { 0x08 } default { 0x02 } }
                    [InputApi]::mouse_event([uint32]$f, 0, 0, 0, [UIntPtr]::Zero)
                }
                'up' {
                    $f = switch ([int]$cmd.button) { 0 { 0x04 } 1 { 0x40 } 2 { 0x10 } default { 0x04 } }
                    [InputApi]::mouse_event([uint32]$f, 0, 0, 0, [UIntPtr]::Zero)
                }
                'scroll' {
                    if ($null -ne $cmd.dy) {
                        [InputApi]::mouse_event(0x0800, 0, 0, [uint32]([int]$cmd.dy * 120), [UIntPtr]::Zero)
                    }
                    if ($null -ne $cmd.dx) {
                        [InputApi]::mouse_event(0x1000, 0, 0, [uint32]([int]$cmd.dx * 120), [UIntPtr]::Zero)
                    }
                }
            }
        }
        elseif ($cmd.kind -eq 'key') {
            $flags = if ($cmd.action -eq 'down') { [uint32]0 } else { [uint32]0x0002 }
            [InputApi]::keybd_event([byte][int]$cmd.keyCode, 0, $flags, [UIntPtr]::Zero)
        }
        elseif ($cmd.kind -eq 'text') {
            Set-Clipboard -Value ([string]$cmd.value)
            [InputApi]::keybd_event(0x11, 0, 0, [UIntPtr]::Zero)          # Ctrl down
            [InputApi]::keybd_event(0x56, 0, 0, [UIntPtr]::Zero)          # V down
            [InputApi]::keybd_event(0x56, 0, 0x0002, [UIntPtr]::Zero)     # V up
            [InputApi]::keybd_event(0x11, 0, 0x0002, [UIntPtr]::Zero)     # Ctrl up
        }
    }
    catch {
        [Console]::Error.WriteLine($_.Exception.Message)
    }
}
