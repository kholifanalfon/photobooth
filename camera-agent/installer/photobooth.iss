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

[Code]
var
  FtpDirPage: TInputDirWizardPage;

procedure InitializeWizard;
begin
  FtpDirPage := CreateInputDirPage(wpSelectDir,
    'Select FTP Watch Folder',
    'Where should camera Wi-Fi FTP photos be saved?',
    'Choose the folder that Photobooth will watch for incoming FTP photos (WATCH_DIR).',
    False, '');
  FtpDirPage.Add('');
  FtpDirPage.Values[0] := ExpandConstant('{app}\tether-inbox');
end;

function NextButtonClick(CurPageID: Integer): Boolean;
begin
  Result := True;
  if CurPageID = wpSelectDir then
    FtpDirPage.Values[0] := WizardDirValue + '\tether-inbox';
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  FtpDir: String;
begin
  if CurStep = ssPostInstall then
  begin
    FtpDir := FtpDirPage.Values[0];
    if FtpDir = '' then
      FtpDir := ExpandConstant('{app}\tether-inbox');
    ForceDirectories(FtpDir);
    SaveStringToFile(ExpandConstant('{app}\.env'), 'WATCH_DIR=' + FtpDir + #13#10, False);
  end;
end;
