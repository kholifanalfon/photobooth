!include "MUI2.nsh"
!include "nsDialogs.nsh"

Name "Photobooth"
OutFile "..\dist\Photobooth-Setup.exe"
InstallDir "$PROGRAMFILES64\Photobooth"
InstallDirRegKey HKLM "Software\Photobooth" "InstallDir"
RequestExecutionLevel admin

Var FtpDir
Var FtpDirInput
Var Dialog

!define MUI_ABORTWARNING
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
Page custom FtpDirPage FtpDirPageLeave
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "English"

Function .onInit
  StrCpy $FtpDir "$PROGRAMFILES64\Photobooth\tether-inbox"
FunctionEnd

Function FtpDirPage
  StrCpy $FtpDir "$INSTDIR\tether-inbox"
  nsDialogs::Create 1018
  Pop $Dialog
  ${If} $Dialog == error
    Abort
  ${EndIf}

  ${NSD_CreateLabel} 0 0 100% 24u "Choose the folder where camera Wi-Fi FTP photos will be saved (WATCH_DIR):"
  Pop $0

  ${NSD_CreateDirRequest} 0 28u 78% 12u "$FtpDir"
  Pop $FtpDirInput

  ${NSD_CreateBrowseButton} 80% 27u 20% 14u "Browse..."
  Pop $0
  ${NSD_OnClick} $0 FtpDirBrowse

  nsDialogs::Show
FunctionEnd

Function FtpDirBrowse
  ${NSD_GetText} $FtpDirInput $0
  nsDialogs::SelectFolderDialog "Select FTP Watch Folder" "$0"
  Pop $1
  ${If} $1 != error
    ${NSD_SetText} $FtpDirInput "$1"
  ${EndIf}
FunctionEnd

Function FtpDirPageLeave
  ${NSD_GetText} $FtpDirInput $FtpDir
  ${If} $FtpDir == ""
    StrCpy $FtpDir "$INSTDIR\tether-inbox"
  ${EndIf}
FunctionEnd

Section "Photobooth" SecMain
  SetOutPath "$INSTDIR"
  File "/oname=Photobooth.exe" "..\dist\photobooth-agent-windows-amd64.exe"
  File "..\dist\photobooth-gphoto-daemon-windows-amd64.exe"

  SetOutPath "$INSTDIR\bin\windows"
  File /r "..\bin\windows\*.*"

  CreateDirectory "$FtpDir"
  FileOpen $0 "$INSTDIR\.env" w
  FileWrite $0 "WATCH_DIR=$FtpDir$\r$\n"
  FileClose $0

  WriteRegStr HKLM "Software\Photobooth" "InstallDir" "$INSTDIR"
  WriteRegStr HKLM "Software\Photobooth" "FtpDir" "$FtpDir"
  WriteUninstaller "$INSTDIR\Uninstall.exe"

  CreateDirectory "$SMPROGRAMS\Photobooth"
  CreateShortcut "$SMPROGRAMS\Photobooth\Photobooth.lnk" "$INSTDIR\Photobooth.exe"
  CreateShortcut "$SMPROGRAMS\Photobooth\Uninstall Photobooth.lnk" "$INSTDIR\Uninstall.exe"
  CreateShortcut "$DESKTOP\Photobooth.lnk" "$INSTDIR\Photobooth.exe"
SectionEnd

Section "Uninstall"
  Delete "$DESKTOP\Photobooth.lnk"
  Delete "$SMPROGRAMS\Photobooth\Photobooth.lnk"
  Delete "$SMPROGRAMS\Photobooth\Uninstall Photobooth.lnk"
  RMDir "$SMPROGRAMS\Photobooth"

  RMDir /r "$INSTDIR\bin\windows"
  Delete "$INSTDIR\Photobooth.exe"
  Delete "$INSTDIR\photobooth-gphoto-daemon-windows-amd64.exe"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"

  DeleteRegKey HKLM "Software\Photobooth"
SectionEnd
