# What the installer does differently from electron-builder's own, which takes this file in by its name.

# Runs when somebody removes the app, and when an installer is opened over an app that is there. electron-builder would empty the whole folder both times.
# Rust's servers are in there too (src/server-home.ts), so they only go when the app does. What isn't part of the app, like a map, always stays.
!macro customRemoveFiles
  # A folder can't be removed while something runs in it.
  SetOutPath $TEMP

  RMDir /r "$INSTDIR\.update"
  RMDir /r "$INSTDIR\locales"
  RMDir /r "$INSTDIR\resources"
  Delete "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
  Delete "$INSTDIR\${UNINSTALL_FILENAME}"
  Delete "$INSTDIR\uninstallerIcon.ico"
  Delete "$INSTDIR\*.dll"
  Delete "$INSTDIR\*.pak"
  Delete "$INSTDIR\*.bin"
  Delete "$INSTDIR\icudtl.dat"
  Delete "$INSTDIR\vk_swiftshader_icd.json"
  Delete "$INSTDIR\LICENSE*"

  ${ifNot} ${isUpdated}
    RMDir /r "$INSTDIR\rust-server"
  ${endIf}

  # Only when nothing is left in it.
  RMDir "$INSTDIR"
  ClearErrors
!macroend

!macro customInstall
  # The app updates itself without the installer, so this version would soon be wrong in Windows' list of apps.
  DeleteRegValue SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" "DisplayVersion"

  # A copy of the installer that only electron-builder's own updates would use.
  Delete "$LOCALAPPDATA\${APP_INSTALLER_STORE_FILE}"
  ${StdUtils.GetParentPath} $0 "$LOCALAPPDATA\${APP_INSTALLER_STORE_FILE}"
  RMDir "$0"
  ClearErrors
!macroend
