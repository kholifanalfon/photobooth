!include "MUI2.nsh"

Name "Photobooth"
OutFile "..\dist\Photobooth-Setup.exe"
InstallDir "$PROGRAMFILES64\Photobooth"
InstallDirRegKey HKLM "Software\Photobooth" "InstallDir"
RequestExecutionLevel admin

!define MUI_ABORTWARNING
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "English"

Section "Photobooth" SecMain
  SetOutPath "$INSTDIR"
  File "/oname=Photobooth.exe" "..\dist\photobooth-agent-windows-amd64.exe"
  File "..\dist\photobooth-gphoto-daemon-windows-amd64.exe"

  SetOutPath "$INSTDIR\bin\windows"
  File /r "..\bin\windows\*.*"

  WriteRegStr HKLM "Software\Photobooth" "InstallDir" "$INSTDIR"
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
