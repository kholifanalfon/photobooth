[Setup]
AppName=Photobooth
AppVersion=1.0.0
AppPublisher=Photobooth
DefaultDirName={autopf}\Photobooth
DefaultGroupName=Photobooth
OutputDir=..\dist
OutputBaseFilename=Photobooth-Setup
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
PrivilegesRequiredOverridesAllowed=dialog
SetupIconFile=icon.ico
UninstallDisplayIcon={app}\Photobooth.exe

[Tasks]
Name: "desktopicon"; Description: "Create a &desktop shortcut"; GroupDescription: "Additional icons:"; Flags: unchecked

[Files]
Source: "..\dist\photobooth-agent-windows-amd64.exe"; DestDir: "{app}"; DestName: "Photobooth.exe"; Flags: ignoreversion
Source: "..\dist\photobooth-gphoto-daemon-windows-amd64.exe"; DestDir: "{app}"; DestName: "photobooth-gphoto-daemon-windows-amd64.exe"; Flags: ignoreversion
Source: "..\bin\windows\*"; DestDir: "{app}\bin\windows"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\Photobooth"; Filename: "{app}\Photobooth.exe"
Name: "{autodesktop}\Photobooth"; Filename: "{app}\Photobooth.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\Photobooth.exe"; Description: "Launch Photobooth"; Flags: nowait postinstall skipifsilent
