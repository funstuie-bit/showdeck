# SHOWDECK launcher (Windows).
# Plain text on purpose: read it in Notepad before you run it.
# Starts the local bridge (only if it is not already up), then opens the app
# in its own window using the Edge every Windows already ships with.

$ErrorActionPreference = 'Stop'
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$parentDir = Split-Path -Parent $scriptDir
if (Test-Path (Join-Path $scriptDir 'ui')) {
    $appDir = $scriptDir
} elseif ($parentDir -and (Test-Path (Join-Path $parentDir 'ui'))) {
    $appDir = $parentDir
} else {
    Write-Host "Could not locate ui\ next to $scriptDir or $parentDir."
    exit 1
}
$port    = 7777
$appUrl  = "http://127.0.0.1:$port"

# --- is the bridge already listening? --------------------------------------
$bridgeUp = $false
try {
    $client = New-Object Net.Sockets.TcpClient
    $client.Connect('127.0.0.1', $port)
    $client.Close()
    $bridgeUp = $true
} catch { $bridgeUp = $false }

if (-not $bridgeUp) {
    # Prefer the single-file exe; fall back to Bun if only the source shipped.
    # Fresh installs start in Standby until you connect a stream or click Try Demo Mode.
    $uiDir = Join-Path $appDir 'ui'
    $bridgeArgs = @('--port', "$port", '--ui-dir', $uiDir)
    $exe = Join-Path $appDir 'showdeck.exe'
    if (-not (Test-Path $exe)) {
        $exe = Join-Path $appDir 'showdeck-windows-x64.exe'
    }
    $bridgeEntry = Join-Path $appDir 'bridge\src\index.js'
    if (Test-Path $exe) {
        Start-Process -FilePath $exe -ArgumentList $bridgeArgs -WorkingDirectory $appDir -WindowStyle Hidden
    } elseif ((Test-Path $bridgeEntry) -and (Get-Command bun -ErrorAction SilentlyContinue)) {
        Start-Process -FilePath 'bun' -ArgumentList (@($bridgeEntry) + $bridgeArgs) -WorkingDirectory $appDir -WindowStyle Hidden
    } else {
        Write-Host 'No bridge executable and no Bun source runtime found.'
        Write-Host 'Unzip the full package (showdeck.exe next to ui\), or run from a source checkout with Bun installed from bun.sh.'
        exit 1
    }
    # give the bridge a moment to bind
    Start-Sleep -Milliseconds 1200
}

# --- open the app window: Edge first, Chrome as fallback --------------------
$edge = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
if (-not (Test-Path $edge)) { $edge = 'C:\Program Files\Microsoft\Edge\Application\msedge.exe' }
if (Test-Path $edge) {
    Start-Process -FilePath $edge -ArgumentList "--app=$appUrl"
} elseif (Get-Command chrome -ErrorAction SilentlyContinue) {
    Start-Process -FilePath 'chrome' -ArgumentList "--app=$appUrl"
} else {
    Start-Process $appUrl   # last resort: default browser as a normal tab
}
