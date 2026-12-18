#!/bin/sh
# BACKSTAGE packager.
# Builds a shareable zip: the full app folder plus a single-file bridge
# executable for the machine you package on.
#
# Usage:  sh scripts/package.sh [version]     (default: dev)
# Output: dist/backstage-<version>-<os>-<arch>.zip
#
# Cross-compile the bridge for other systems with:
#   bun build --compile bridge/src/index.js --target=bun-linux-x64  --outfile dist/backstage-linux-x64
#   bun build --compile bridge/src/index.js --target=bun-windows-x64 --outfile dist/backstage-windows-x64.exe
# (same caveat: review a build you cannot run. Everything else in the zip is
# plain text you can read.)

set -e
cd "$(dirname "$0")/.."

VERSION="${1:-dev}"
OS=$(uname -s | tr '[:upper:]' '[:lower:]')
ARCH=$(uname -m)
[ "$ARCH" = "arm64" ] || [ "$ARCH" = "aarch64" ] && ARCH="arm64"

STAGE="dist/stage/backstage-$VERSION"
OUT="dist/backstage-$VERSION-$OS-$ARCH.zip"

rm -rf "$STAGE"
mkdir -p "$STAGE" dist

# -- the app folder, verbatim except junk ------------------------------------
rsync -a --delete \
  --exclude 'node_modules' \
  --exclude 'sessions' \
  --exclude 'dist' \
  --exclude '*.log' \
  --exclude 'backstage-safety-report.html' \
  --exclude '.DS_Store' \
  --exclude '.git' \
  --exclude '.*.bun-build' \
  --exclude '.gitignore' \
  ./ "$STAGE/"

mkdir -p "$STAGE/sessions"

# -- single-file bridge executable for this machine ---------------------------
if command -v bun >/dev/null 2>&1; then
  echo "compiling bridge executable (bun, $OS-$ARCH)..."
  ( cd bridge && bun install --silent )
  bun build --compile bridge/src/index.js "--target=bun-$OS-$ARCH" \
    --outfile "$STAGE/backstage-$OS-$ARCH"
  echo "compiled: $STAGE/backstage-$OS-$ARCH"

  # macOS double-click bundle. Finder launches apps with cwd=/, so the
  # CFBundleExecutable is a tiny sh wrapper that cds into the folder the
  # .app lives in first — that is where ui/ and backstage.conf sit.
  # Ad-hoc codesign (no Apple account): first run still shows Gatekeeper's
  # unidentified-developer prompt once; README.txt documents right-click -> Open.
  if [ "$OS" = "darwin" ]; then
    APP="$STAGE/BACKSTAGE.app"
    mkdir -p "$APP/Contents/MacOS"
    cp "$STAGE/backstage-$OS-$ARCH" "$APP/Contents/MacOS/backstage-bin"
    cat > "$APP/Contents/MacOS/launch" <<'LAUNCH'
#!/bin/sh
# BACKSTAGE.app: run the bridge from the folder this app lives in.
MACOS="$(dirname "$0")"
APPDIR="$(cd "$MACOS/../../.." && pwd)"
cd "$APPDIR" || exit 1
# Fresh unzip, no backstage.conf yet: boot the mock demo so the first
# double-click shows a working app instead of an empty feed. Once the
# user renames the conf template, their settings take over.
if [ ! -f "$APPDIR/backstage.conf" ]; then
  set -- --mock "$@"
fi
exec "$MACOS/backstage-bin" "$@"
LAUNCH
    chmod +x "$APP/Contents/MacOS/launch"
    cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>BACKSTAGE</string>
  <key>CFBundleDisplayName</key><string>BACKSTAGE</string>
  <key>CFBundleIdentifier</key><string>dev.backstage.bridge</string>
  <key>CFBundleVersion</key><string>$VERSION</string>
  <key>CFBundleShortVersionString</key><string>$VERSION</string>
  <key>CFBundleExecutable</key><string>launch</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>LSMinimumSystemVersion</key><string>11.0</string>
  <key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
PLIST
    codesign --force --sign - "$APP" >/dev/null 2>&1 \
      || echo "codesign unavailable: the app still works, Gatekeeper just asks once"
    echo "app bundle: $APP"
  fi

  # settings template: rename to backstage.conf, edit, done
  cat > "$STAGE/backstage.conf.example" <<'EOF'
# BACKSTAGE settings. Rename this file to backstage.conf and the bridge
# reads it at every start. Lines are key=value; # lines are comments.
# Command-line flags beat this file. This file can hold your EulerStream
# key, so it is yours alone: never share it.

# Your TikTok username. Uncomment to go live (you must be LIVE at the time):
# handle=yourtiktokname

# Optional EulerStream API key (eulerstream.dev) for reliable connects:
# key=paste-your-key-here

# Fake event stream so you can try everything offline. Leave true until
# you set a handle above.
mock=true

# Port (default 7777), fake-stream speed (default 0.5 events/sec):
# port=7777
# mock-rate=5

# Set true to stop BACKSTAGE opening your browser at startup:
# no-open=false
EOF

  # the exe still reads ui/ next to it; this note is the terminal-user path
  cat > "$STAGE/RUN-EXE-NOTES.txt" <<'EOF'
Double-click BACKSTAGE.app (Mac) or run scripts/run.windows.ps1 (Windows)
and the app opens in your browser by itself. That is the whole newbie path.

backstage-<os>-<arch> is the same bridge as one bare file, for terminal
people. Run it from inside this folder (it serves the ui/ directory beside
it):

    ./backstage-<os>-<arch> --mock                 # try everything offline
    ./backstage-<os>-<arch> --handle YOURHANDLE    # go live

Settings survive restarts in backstage.conf (see backstage.conf.example),
so you never have to retype your handle.

Everything else here is plain text. If you would rather read the bridge
source before running a binary, use scripts/start.sh with Bun instead.
EOF
else
  echo "bun not found: skipping the single-file executable (use scripts/start.sh)"
fi

# -- zip ----------------------------------------------------------------------
(cd dist/stage && zip -qr "../$(basename "$OUT")" "$(basename "$STAGE")")
echo "package: $OUT ($(du -h "$OUT" | cut -f1))"
rm -rf dist/stage
