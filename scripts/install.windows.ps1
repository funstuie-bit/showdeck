# BACKSTAGE installer (Windows).
# Plain text on purpose: read it in Notepad before you run it.
# What it does, all of it: copies THIS folder to %LOCALAPPDATA%\Backstage,
# creates a Start-menu shortcut and a desktop shortcut that launch
# run.windows.ps1. No registry, no scheduled tasks, no background services.
# To uninstall: delete %LOCALAPPDATA%\Backstage and the two shortcuts.

$ErrorActionPreference = 'Stop'
$src = Split-Path -Parent $MyInvocation.MyCommand.Path
$dest = Join-Path $env:LOCALAPPDATA 'Backstage'

# --- copy the app -------------------------------------------------------------
if (Test-Path $dest) {
    Write-Host "Updating existing install at $dest"
    Remove-Item -Recurse -Force $dest
}
New-Item -ItemType Directory -Force -Path $dest | Out-Null
Copy-Item -Recurse -Force (Join-Path $src 'ui')    (Join-Path $dest 'ui')
Copy-Item -Recurse -Force (Join-Path $src 'scripts') (Join-Path $dest 'scripts')
if (Test-Path (Join-Path $src 'backstage-windows-x64.exe')) {
    Copy-Item (Join-Path $src 'backstage-windows-x64.exe') $dest
}
foreach ($name in @('README.txt', 'README.md')) {
    if (Test-Path (Join-Path $src $name)) { Copy-Item (Join-Path $src $name) $dest }
}

# --- shortcuts (Start menu + desktop) -----------------------------------------
$ws = New-Object -ComObject WScript.Shell

$mk = {
    param($lnkPath)
    $lnk = $ws.CreateShortcut($lnkPath)
    $lnk.TargetPath = 'powershell.exe'
    $lnk.Arguments = "-WindowStyle Hidden -File `"$dest\scripts\run.windows.ps1`""
    $lnk.WorkingDirectory = $dest
    $lnk.IconLocation = "$env:LOCALAPPDATA\Microsoft\Edge\Application\msedge.exe,0"
    $lnk.Save()
}

& $mk (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\BACKSTAGE.lnk')
& $mk ([Environment]::GetFolderPath('Desktop') + '\BACKSTAGE.lnk')

Write-Host "Installed to $dest"
Write-Host 'Launch BACKSTAGE from the Start menu or the desktop shortcut.'
Write-Host 'It runs entirely on this machine: the bridge binds 127.0.0.1 only.'
