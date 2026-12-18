# BACKSTAGE launcher (Windows).
# Plain text on purpose: read it in Notepad before you run it.
# Starts the local bridge (only if it is not already up), then opens the app
# in its own window using the Edge every Windows already ships with.

$ErrorActionPreference = 'Stop'
$appDir  = Split-Path -Parent $MyInvocation.MyCommand.Path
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
    # Fresh unzip, no backstage.conf yet: boot the mock demo (same rule as the
    # Mac BACKSTAGE.app launcher) so the first run shows a live-feeling app.
    # Renaming backstage.conf.example to backstage.conf takes over after that.
    $bridgeArgs = @('--port', "$port")
    if (-not (Test-Path (Join-Path $appDir 'backstage.conf'))) {
        $bridgeArgs = @('--mock') + $bridgeArgs
    }
    $exe = Join-Path $appDir 'backstage-windows-x64.exe'
    if (Test-Path $exe) {
        Start-Process -FilePath $exe -ArgumentList $bridgeArgs -WindowStyle Hidden
    } elseif (Get-Command bun -ErrorAction SilentlyContinue) {
        Start-Process -FilePath 'bun' -ArgumentList ('bridge/src/index.js ' + ($bridgeArgs -join ' ')) -WorkingDirectory $appDir -WindowStyle Hidden
    } else {
        Write-Host 'No bridge executable and no Bun installed.'
        Write-Host 'Unzip the full package (backstage-windows-x64.exe should sit next to ui/), or install Bun from bun.sh.'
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
