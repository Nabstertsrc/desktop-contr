# Detects whether a text input is focused on the PC using UI Automation.
# Writes "FOCUS:edit" / "FOCUS:other" to stdout whenever the state changes.
# Spawn with: powershell.exe -NoProfile -STA -NonInteractive -ExecutionPolicy Bypass -File focus-detect.ps1

$ErrorActionPreference = 'SilentlyContinue'

Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes

$out = New-Object System.IO.StreamWriter([Console]::OpenStandardOutput())
$out.AutoFlush = $true

$last = ""
while ($true) {
    $state = "other"
    try {
        $el = [System.Windows.Automation.AutomationElement]::FocusedElement
        if ($null -ne $el) {
            $t = $el.Current.ControlType.ProgrammaticName
            if ($t -eq 'ControlType.Edit' -or $t -eq 'ControlType.Document' -or $t -eq 'ControlType.ComboBox') {
                $state = "edit"
            }
        }
    }
    catch {
        $state = "other"
    }
    if ($state -ne $last) {
        $last = $state
        $out.WriteLine("FOCUS:" + $state)
    }
    Start-Sleep -Milliseconds 350
}
