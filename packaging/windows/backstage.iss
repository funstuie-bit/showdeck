; Inno Setup script for BACKSTAGE Windows Installer (BACKSTAGE-Setup.exe).
; Run after `bun build --compile bridge/src/index.js --target=bun-windows-x64 --outfile dist/win/backstage.exe`

[Setup]
AppName=BACKSTAGE
AppVersion=0.4.0
AppPublisher=BACKSTAGE
AppPublisherURL=https://github.com/funstuie-bit/backstage
DefaultDirName={autopf}\BACKSTAGE
DefaultGroupName=BACKSTAGE
OutputDir=..\..\dist
OutputBaseFilename=BACKSTAGE-0.4.0-windows-x64-Setup
Compression=lzma2
SolidCompression=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
PrivilegesRequired=lowest

[Files]
Source: "..\..\dist\win\backstage.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\..\ui\*"; DestDir: "{app}\ui"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\BACKSTAGE"; Filename: "{app}\backstage.exe"; Parameters: "--ui-dir ""{app}\ui"""
Name: "{autodesktop}\BACKSTAGE"; Filename: "{app}\backstage.exe"; Parameters: "--ui-dir ""{app}\ui"""

[Run]
Filename: "{app}\backstage.exe"; Parameters: "--ui-dir ""{app}\ui"""; Description: "Launch BACKSTAGE"; Flags: nowait postinstall skipifsilent
