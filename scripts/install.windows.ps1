# SHOWDECK installer (Windows).
# Plain text on purpose: read it in Notepad before you run it.
# What it does, all of it: copies THIS folder to %LOCALAPPDATA%\Showdeck,
# creates a Start-menu shortcut and a desktop shortcut that launch
# run.windows.ps1. No registry, no scheduled tasks, no background services.
# To uninstall: delete %LOCALAPPDATA%\Showdeck and the two shortcuts.

$ErrorActionPreference = 'Stop'
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$parentDir = Split-Path -Parent $scriptDir
if (Test-Path (Join-Path $scriptDir 'ui')) {
    $src = $scriptDir
} elseif ($parentDir -and (Test-Path (Join-Path $parentDir 'ui'))) {
    $src = $parentDir
} else {
    throw "Could not locate SHOWDECK files (missing ui\ next to $scriptDir or $parentDir). Existing install was left untouched."
}

$uiSrc = Join-Path $src 'ui'
$scriptsSrc = Join-Path $src 'scripts'
$bridgeSrc = Join-Path $src 'bridge'
$exeCandidates = @('showdeck.exe', 'showdeck-windows-x64.exe')
$foundExes = @($exeCandidates | Where-Object { Test-Path (Join-Path $src $_) })

if (-not (Test-Path $uiSrc) -or -not (Test-Path $scriptsSrc)) {
    throw "Incomplete SHOWDECK source at $src (requires ui\ and scripts\). Existing install was left untouched."
}
if ($foundExes.Count -eq 0 -and -not (Test-Path (Join-Path $bridgeSrc 'src\index.js'))) {
    throw "Incomplete SHOWDECK source at $src (missing showdeck.exe and bridge\src\index.js). Existing install was left untouched."
}

$dest = Join-Path $env:LOCALAPPDATA 'Showdeck'
$stage = "$dest.staging"

# --- stage into a fresh temp folder before touching an existing install -------
if (Test-Path $stage) { Remove-Item -Recurse -Force $stage }
New-Item -ItemType Directory -Force -Path $stage | Out-Null
try {
    Copy-Item -Recurse -Force $uiSrc (Join-Path $stage 'ui')
    Copy-Item -Recurse -Force $scriptsSrc (Join-Path $stage 'scripts')
    if (Test-Path $bridgeSrc) {
        Copy-Item -Recurse -Force $bridgeSrc (Join-Path $stage 'bridge')
    }
    foreach ($exeName in $foundExes) {
        Copy-Item (Join-Path $src $exeName) $stage
    }
    foreach ($name in @('README.txt', 'README.md', 'showdeck.conf.example')) {
        if (Test-Path (Join-Path $src $name)) { Copy-Item (Join-Path $src $name) $stage }
    }
    if (Test-Path (Join-Path $dest 'showdeck.conf')) {
        Copy-Item (Join-Path $dest 'showdeck.conf') $stage
    }
} catch {
    if (Test-Path $stage) { Remove-Item -Recurse -Force $stage }
    throw
}

if (Test-Path $dest) {
    Write-Host "Updating existing install at $dest"
    Remove-Item -Recurse -Force $dest
}
Move-Item -Path $stage -Destination $dest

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

& $mk (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\SHOWDECK.lnk')
& $mk ([Environment]::GetFolderPath('Desktop') + '\SHOWDECK.lnk')

Write-Host "Installed to $dest"
Write-Host 'Launch SHOWDECK from the Start menu or the desktop shortcut.'
Write-Host 'It runs entirely on this machine: the bridge binds 127.0.0.1 only.'
