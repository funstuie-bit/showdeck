; Inno Setup script for SHOWDECK Windows Installer (SHOWDECK-Setup.exe).
; Run after `bun build --compile bridge/src/index.js --target=bun-windows-x64 --outfile dist/win/showdeck.exe`
; Override version at compile time with: iscc /DMyAppVersion=X.Y.Z packaging\windows\showdeck.iss

#ifndef MyAppVersion
  #define MyAppVersion "0.11.0"
#endif

[Setup]
AppName=SHOWDECK
AppVersion={#MyAppVersion}
AppPublisher=SHOWDECK
AppPublisherURL=https://github.com/funstuie-bit/showdeck
DefaultDirName={autopf}\SHOWDECK
DefaultGroupName=SHOWDECK
OutputDir=..\..\dist
OutputBaseFilename=SHOWDECK-{#MyAppVersion}-windows-x64-Setup
Compression=lzma2
SolidCompression=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
PrivilegesRequired=lowest

[Files]
Source: "..\..\dist\win\showdeck.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\..\ui\*"; DestDir: "{app}\ui"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\SHOWDECK"; Filename: "{app}\showdeck.exe"; Parameters: "--ui-dir ""{app}\ui"""
Name: "{autodesktop}\SHOWDECK"; Filename: "{app}\showdeck.exe"; Parameters: "--ui-dir ""{app}\ui"""

[Run]
Filename: "{app}\showdeck.exe"; Parameters: "--ui-dir ""{app}\ui"""; Description: "Launch SHOWDECK"; Flags: nowait postinstall skipifsilent
