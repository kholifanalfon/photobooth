!include "MUI2.nsh"
!include "nsDialogs.nsh"

Name "Photobooth Agent"
OutFile "..\dist\Photobooth-Setup.exe"
InstallDir "$PROGRAMFILES64\Photobooth Agent"
InstallDirRegKey HKLM "Software\Photobooth Agent" "InstallDir"
RequestExecutionLevel admin

Var FtpDir
Var FtpDirInput
Var Dialog
Var CreateDesktopShortcut
Var DesktopCheckbox

!define MUI_ABORTWARNING
!define MUI_ICON "icon.ico"
!define MUI_UNICON "icon.ico"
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
  StrCpy $CreateDesktopShortcut "1"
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

  ${NSD_CreateCheckbox} 0 56u 100% 12u "Create a Desktop shortcut"
  Pop $DesktopCheckbox
  ${If} $CreateDesktopShortcut == "1"
    ${NSD_Check} $DesktopCheckbox
  ${EndIf}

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
  ${NSD_GetState} $DesktopCheckbox $CreateDesktopShortcut
FunctionEnd

Section "Photobooth Agent" SecMain
  SetOutPath "$INSTDIR"
  File "/oname=Photobooth Agent.exe" "..\dist\photobooth-agent-windows-amd64.exe"
  File "..\dist\photobooth-gphoto-daemon-windows-amd64.exe"
  File "icon.ico"

  SetOutPath "$INSTDIR\bin\windows"
  File /r "..\bin\windows\*.*"

  CreateDirectory "$FtpDir"
  FileOpen $0 "$INSTDIR\.env" w
  FileWrite $0 "WATCH_DIR=$FtpDir$\r$\n"
  FileClose $0

  WriteRegStr HKLM "Software\Photobooth Agent" "InstallDir" "$INSTDIR"
  WriteRegStr HKLM "Software\Photobooth Agent" "FtpDir" "$FtpDir"
  WriteUninstaller "$INSTDIR\Uninstall.exe"

  CreateDirectory "$SMPROGRAMS\Photobooth Agent"
  CreateShortcut "$SMPROGRAMS\Photobooth Agent\Photobooth Agent.lnk" "$INSTDIR\Photobooth Agent.exe" "" "$INSTDIR\icon.ico"
  CreateShortcut "$SMPROGRAMS\Photobooth Agent\Uninstall Photobooth Agent.lnk" "$INSTDIR\Uninstall.exe" "" "$INSTDIR\icon.ico"
  ${If} $CreateDesktopShortcut == ${BST_CHECKED}
    CreateShortcut "$DESKTOP\Photobooth Agent.lnk" "$INSTDIR\Photobooth Agent.exe" "" "$INSTDIR\icon.ico"
  ${EndIf}
SectionEnd

Section "Uninstall"
  Delete "$DESKTOP\Photobooth Agent.lnk"
  Delete "$SMPROGRAMS\Photobooth Agent\Photobooth Agent.lnk"
  Delete "$SMPROGRAMS\Photobooth Agent\Uninstall Photobooth Agent.lnk"
  RMDir "$SMPROGRAMS\Photobooth Agent"

  RMDir /r "$INSTDIR\bin\windows"
  Delete "$INSTDIR\Photobooth Agent.exe"
  Delete "$INSTDIR\photobooth-gphoto-daemon-windows-amd64.exe"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"

  DeleteRegKey HKLM "Software\Photobooth Agent"
SectionEnd
