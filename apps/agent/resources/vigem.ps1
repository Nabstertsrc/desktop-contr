# ViGEm virtual Xbox 360 gamepad injector.
# Reads JSON commands on stdin and updates a virtual X360 controller via ViGEmClient.dll.
# Spawn with: powershell.exe -NoProfile -STA -NonInteractive -ExecutionPolicy Bypass -File vigem.ps1 -DllDir <dir>

param([string]$DllDir)

$ErrorActionPreference = 'SilentlyContinue'

if ($DllDir) { $env:PATH = "$DllDir;$env:PATH" }

$src = @"
using System;
using System.Runtime.InteropServices;

[StructLayout(LayoutKind.Sequential)]
public struct XUSB_REPORT {
    public ushort wButtons;
    public byte bLeftTrigger;
    public byte bRightTrigger;
    public short sThumbLX;
    public short sThumbLY;
    public short sThumbRX;
    public short sThumbRY;
}

public static class ViGEm {
    [DllImport("ViGEmClient.dll", CallingConvention = CallingConvention.Cdecl)]
    public static extern IntPtr vigem_alloc();
    [DllImport("ViGEmClient.dll", CallingConvention = CallingConvention.Cdecl)]
    public static extern void vigem_free(IntPtr vigem);
    [DllImport("ViGEmClient.dll", CallingConvention = CallingConvention.Cdecl)]
    public static extern uint vigem_connect(IntPtr vigem);
    [DllImport("ViGEmClient.dll", CallingConvention = CallingConvention.Cdecl)]
    public static extern void vigem_disconnect(IntPtr vigem);
    [DllImport("ViGEmClient.dll", CallingConvention = CallingConvention.Cdecl)]
    public static extern IntPtr vigem_target_x360_alloc();
    [DllImport("ViGEmClient.dll", CallingConvention = CallingConvention.Cdecl)]
    public static extern void vigem_target_free(IntPtr target);
    [DllImport("ViGEmClient.dll", CallingConvention = CallingConvention.Cdecl)]
    public static extern uint vigem_target_add(IntPtr vigem, IntPtr target);
    [DllImport("ViGEmClient.dll", CallingConvention = CallingConvention.Cdecl)]
    public static extern uint vigem_target_remove(IntPtr vigem, IntPtr target);
    [DllImport("ViGEmClient.dll", CallingConvention = CallingConvention.Cdecl)]
    public static extern uint vigem_target_x360_update(IntPtr vigem, IntPtr target, XUSB_REPORT report);
}
"@
Add-Type -TypeDefinition $src

$out = New-Object System.IO.StreamWriter([Console]::OpenStandardOutput())
$out.AutoFlush = $true

# VIGEM_ERROR_NONE = 0x20000000 (success)
$vigem = [ViGEm]::vigem_alloc()
if ($vigem -eq [IntPtr]::Zero) { $out.WriteLine("ERROR: vigem_alloc failed"); exit 1 }
$err = [ViGEm]::vigem_connect($vigem)
if ($err -ne 0x20000000) { $out.WriteLine("ERROR: vigem_connect failed 0x{0:X8}" -f $err); exit 1 }

$target = [ViGEm]::vigem_target_x360_alloc()
if ($target -eq [IntPtr]::Zero) { $out.WriteLine("ERROR: vigem_target_x360_alloc failed"); exit 1 }
$err = [ViGEm]::vigem_target_add($vigem, $target)
if ($err -ne 0x20000000) { $out.WriteLine("ERROR: vigem_target_add failed 0x{0:X8}" -f $err); exit 1 }

$out.WriteLine("READY")

$buttons = @{
    'up' = 0x0001; 'down' = 0x0002; 'left' = 0x0004; 'right' = 0x0008;
    'start' = 0x0010; 'back' = 0x0020; 'ls' = 0x0040; 'rs' = 0x0080;
    'lb' = 0x0100; 'rb' = 0x0200; 'guide' = 0x0400;
    'a' = 0x1000; 'b' = 0x2000; 'x' = 0x4000; 'y' = 0x8000;
}

$report = New-Object XUSB_REPORT
$wButtons = 0

function Update-Report {
    $report.wButtons = [UInt16]$wButtons
    [ViGEm]::vigem_target_x360_update($vigem, $target, $report) | Out-Null
}

$reader = New-Object System.IO.StreamReader([Console]::OpenStandardInput())
while ($null -ne ($line = $reader.ReadLine())) {
    if ([string]::IsNullOrWhiteSpace($line)) { continue }
    try {
        $cmd = $line | ConvertFrom-Json
        if ($cmd.kind -eq 'gamepad') {
            $bit = $buttons[[string]$cmd.button]
            if ($null -ne $bit) {
                if ($cmd.action -eq 'down') { $wButtons = $wButtons -bor $bit }
                else { $wButtons = $wButtons -band (-bnot $bit) }
                Update-Report
            }
        }
        elseif ($cmd.kind -eq 'stick') {
            $report.sThumbLX = [Int16]([double]$cmd.x * 32767)
            $report.sThumbLY = [Int16]([double]$cmd.y * 32767)
            Update-Report
        }
        elseif ($cmd.kind -eq 'trigger') {
            $val = [byte]([double]$cmd.value * 255)
            if ([string]$cmd.trigger -eq 'left') { $report.bLeftTrigger = $val }
            else { $report.bRightTrigger = $val }
            Update-Report
        }
        elseif ($cmd.kind -eq 'reset') {
            $wButtons = 0
            $report.bLeftTrigger = 0
            $report.bRightTrigger = 0
            $report.sThumbLX = 0
            $report.sThumbLY = 0
            $report.sThumbRX = 0
            $report.sThumbRY = 0
            Update-Report
        }
    }
    catch {
        [Console]::Error.WriteLine($_.Exception.Message)
    }
}
