; Runs the bundled ViGEmBus driver installer silently during app install,
; so users get the virtual gamepad driver without a separate download.
!macro customInstall
  ExecWait '"$INSTDIR\resources\ViGEmBus_Setup.exe" /quiet /norestart'
!macroend
