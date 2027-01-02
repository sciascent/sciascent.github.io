; The installer of SciAscent for Windows, compiled by package.mjs with makensis 3.
; Installs for the person who runs it, in their own profile, so no administrator is needed: %LOCALAPPDATA%\Programs\SciAscent.
; Installing over an earlier version updates it. Their data is in %APPDATA%\SciAscent, which only the uninstaller touches, and only if asked.
; SciAscent-Setup.exe /S installs without questions.
;
; Antivirus programs judge an installer that nobody has signed by what it could do. So this one ends no other program, starts no command, asks
; for no administrator, writes nothing outside the profile, downloads nothing, and is packed file by file, so that a scanner can look into it.

Unicode true
ManifestDPIAware true
ManifestSupportedOS all
RequestExecutionLevel user
SetCompressor lzma
SetCompressorDictSize 128

!include MUI2.nsh
!include LogicLib.nsh
!include x64.nsh
!include WinVer.nsh

!define UNKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\SciAscent"
!define IDKEY "Software\Classes\AppUserModelId\io.researchsuites.sciascent"
Name "SciAscent"
OutFile "${OUT}"
InstallDir "$LOCALAPPDATA\Programs\SciAscent"
BrandingText "SciAscent ${VERSION}"
ShowInstDetails nevershow
ShowUninstDetails nevershow

VIProductVersion "${VERSION4}"
VIAddVersionKey ProductName "SciAscent"
VIAddVersionKey FileDescription "SciAscent Setup"
VIAddVersionKey FileVersion "${VERSION}"
VIAddVersionKey ProductVersion "${VERSION}"
VIAddVersionKey LegalCopyright "MIT licence"
VIAddVersionKey OriginalFilename "SciAscent-Setup.exe"
VIAddVersionKey Comments "Installs SciAscent for the current user. Source: https://github.com/sciascent/sciascent.github.io"
VIAddVersionKey CompanyName "SciAscent"

!define MUI_ICON "${ART}/setup.ico"
!define MUI_UNICON "${ART}/setup.ico"
!define MUI_ABORTWARNING
!define MUI_HEADERIMAGE
!define MUI_HEADERIMAGE_RIGHT
!define MUI_HEADERIMAGE_BITMAP "${ART}/header.bmp"
!define MUI_HEADERIMAGE_BITMAP_STRETCH AspectFitHeight
!define MUI_WELCOMEFINISHPAGE_BITMAP "${ART}/side.bmp"
!define MUI_WELCOMEFINISHPAGE_BITMAP_STRETCH AspectFitHeight
!define MUI_WELCOMEPAGE_TITLE "SciAscent ${VERSION}"
!define MUI_WELCOMEPAGE_TEXT "The same toolkit as on your phone, for Windows.$\r$\n$\r$\nIt is installed for you only, so no administrator is needed. An earlier version is replaced and your data stays.$\r$\n$\r$\nIf SciAscent is open, please close it first."
!insertmacro MUI_PAGE_WELCOME
!define MUI_COMPONENTSPAGE_SMALLDESC
!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_TITLE "SciAscent is installed"
!define MUI_FINISHPAGE_TEXT "To have the data of your phone here, open Backup in SciAscent and connect to the same GitHub account."
!define MUI_FINISHPAGE_RUN "$INSTDIR\SciAscent.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Open SciAscent"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

; A program that runs cannot be replaced. The person closes it; it then still writes its backup and syncs, so this waits a little for it.
!macro CLOSE un
Function ${un}WaitClosed
  again:
  StrCpy $1 0
  ${DoWhile} $1 < 40
    ClearErrors
    ${IfNot} ${FileExists} "$INSTDIR\SciAscent.exe"
      Return
    ${EndIf}
    FileOpen $0 "$INSTDIR\SciAscent.exe" a
    ${IfNot} ${Errors}
      FileClose $0
      Return
    ${EndIf}
    ${If} $1 == 0
    ${AndIf} $2 != "asked"
      StrCpy $2 "asked"
      MessageBox MB_ICONINFORMATION|MB_OKCANCEL "SciAscent is open. Close its windows, then choose OK." /SD IDCANCEL IDOK +2
      Abort
      DetailPrint "Waiting for SciAscent to close"
    ${EndIf}
    Sleep 500
    IntOp $1 $1 + 1
  ${Loop}
  MessageBox MB_ICONEXCLAMATION|MB_RETRYCANCEL "SciAscent is still open. Close its windows and try again." /SD IDCANCEL IDRETRY again
  Abort
FunctionEnd
!macroend
!insertmacro CLOSE ""
!insertmacro CLOSE "un."

Function .onInit
  ${IfNot} ${AtLeastWin10}
    MessageBox MB_ICONSTOP|MB_OK "SciAscent needs Windows 10 or 11." /SD IDOK
    Abort
  ${EndIf}
  ${IfNot} ${RunningX64}
  ${AndIfNot} ${IsNativeARM64}
    MessageBox MB_ICONSTOP|MB_OK "SciAscent needs a 64-bit Windows." /SD IDOK
    Abort
  ${EndIf}
FunctionEnd

; one that is there already stays as it is, with its place in the Start menu
!macro LINK file args icon
  ${IfNot} ${FileExists} "${file}"
    CreateShortcut "${file}" "$INSTDIR\SciAscent.exe" "${args}" "${icon}" 0
  ${EndIf}
!macroend

Section "SciAscent" MAIN
  SectionIn RO
  Call WaitClosed
  ; what an earlier version had and this one may not
  RMDir /r "$INSTDIR\resources"
  RMDir /r "$INSTDIR\locales"
  SetOutPath "$INSTDIR"
  File /r "${FROM}/*.*"
  WriteUninstaller "$INSTDIR\Uninstall SciAscent.exe"
  CreateDirectory "$SMPROGRAMS\SciAscent"
  !insertmacro LINK "$SMPROGRAMS\SciAscent\SciAscent.lnk" "" "$INSTDIR\SciAscent.exe"
  ; one program, one entry: up to the first 5.8.0 every suite had one as well
  Delete "$SMPROGRAMS\SciAscent\Lab notebook.lnk"
  Delete "$SMPROGRAMS\SciAscent\Literature hub.lnk"
  Delete "$SMPROGRAMS\SciAscent\Workbench.lnk"
  Delete "$SMPROGRAMS\SciAscent\Structure studio.lnk"
  Delete "$SMPROGRAMS\SciAscent\Paper kit.lnk"
  WriteRegStr HKCU "${UNKEY}" "DisplayName" "SciAscent"
  WriteRegStr HKCU "${UNKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNKEY}" "Publisher" "SciAscent"
  WriteRegStr HKCU "${UNKEY}" "URLInfoAbout" "https://sciascent.github.io/"
  WriteRegStr HKCU "${UNKEY}" "DisplayIcon" "$INSTDIR\SciAscent.exe"
  WriteRegStr HKCU "${UNKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNKEY}" "UninstallString" '"$INSTDIR\Uninstall SciAscent.exe"'
  WriteRegStr HKCU "${UNKEY}" "QuietUninstallString" '"$INSTDIR\Uninstall SciAscent.exe" /S'
  WriteRegDWORD HKCU "${UNKEY}" "EstimatedSize" ${KB}
  WriteRegDWORD HKCU "${UNKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNKEY}" "NoRepair" 1
  ; the name and the picture that Windows puts on the reminders (the id is AUMID in main.js)
  WriteRegStr HKCU "${IDKEY}" "DisplayName" "SciAscent"
  WriteRegStr HKCU "${IDKEY}" "IconUri" "$INSTDIR\resources\icons\control-center.png"
SectionEnd

Section "Shortcut on the desktop" DESK
  !insertmacro LINK "$DESKTOP\SciAscent.lnk" "" "$INSTDIR\SciAscent.exe"
SectionEnd

Section "SciAscent in the Send to menu" SEND
  !insertmacro LINK "$SENDTO\SciAscent.lnk" "" "$INSTDIR\SciAscent.exe"
SectionEnd

!insertmacro MUI_FUNCTION_DESCRIPTION_BEGIN
  !insertmacro MUI_DESCRIPTION_TEXT ${MAIN} "The program."
  !insertmacro MUI_DESCRIPTION_TEXT ${DESK} "An icon on the desktop."
  !insertmacro MUI_DESCRIPTION_TEXT ${SEND} "Right-click a picture or a text file, Send to, SciAscent: like sharing to the app on the phone."
!insertmacro MUI_FUNCTION_DESCRIPTION_END

Section "Uninstall"
  Call un.WaitClosed
  ${If} ${FileExists} "$INSTDIR\resources\app.asar"
    SetOutPath "$TEMP"
    RMDir /r "$INSTDIR"
  ${EndIf}
  Delete "$DESKTOP\SciAscent.lnk"
  Delete "$SENDTO\SciAscent.lnk"
  RMDir /r "$SMPROGRAMS\SciAscent"
  DeleteRegKey HKCU "${UNKEY}"
  DeleteRegKey HKCU "${IDKEY}"
  MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Delete what you entered in SciAscent on this computer too?$\r$\n$\r$\nNo keeps it for the next installation. The backups in Documents\SciAscent and what is on GitHub stay either way." /SD IDNO IDNO keep
  RMDir /r "$APPDATA\SciAscent"
  keep:
SectionEnd
