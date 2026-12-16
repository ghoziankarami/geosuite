[Setup]
AppId=Orebit.GeoSuite
AppName=Orebit GeoSuite
AppVersion={#AppVersion}
AppPublisher=Orebit
AppPublisherURL=https://geosuite.orebit.id/
DefaultDirName={localappdata}\Programs\Orebit GeoSuite
DefaultGroupName=Orebit GeoSuite
PrivilegesRequired=lowest
WizardStyle=modern
DisableProgramGroupPage=yes
SetupIconFile=orebit.ico
UninstallDisplayIcon={app}\Orebit-GeoSuite.exe
OutputDir=dist
OutputBaseFilename=Orebit-GeoSuite-Setup
Compression=lzma2

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; Flags: unchecked

[Dirs]
Name: "{userdocs}\Orebit\GeoSuite"; Flags: uninsneveruninstall

[Files]
Source: "dist\Orebit-GeoSuite.exe"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{group}\Orebit GeoSuite"; Filename: "{app}\Orebit-GeoSuite.exe"
Name: "{group}\GeoSuite Projects"; Filename: "{userdocs}\Orebit\GeoSuite"
Name: "{autodesktop}\Orebit GeoSuite"; Filename: "{app}\Orebit-GeoSuite.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\Orebit-GeoSuite.exe"; Description: "{cm:LaunchProgram,Orebit GeoSuite}"; Flags: nowait postinstall skipifsilent
