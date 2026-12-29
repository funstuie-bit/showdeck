#!/bin/sh
# SHOWDECK packager — builds self-contained installers for non-tech creators.
#
# Usage:
#   sh scripts/package.sh [version] [target-arch]
#
# Examples:
#   sh scripts/package.sh 0.4.0              # native arch for this machine
#   sh scripts/package.sh 0.4.0 arm64        # macOS Apple Silicon .dmg
#   sh scripts/package.sh 0.4.0 x64          # macOS Intel .dmg
#
# Optional Apple Developer signing & notarization (macOS):
#   APPLE_SIGN_IDENTITY="Developer ID Application: Your Name (TEAMID)" \
#   APPLE_NOTARY_PROFILE="showdeck-notary" \
#     sh scripts/package.sh 0.4.0

set -e
cd "$(dirname "$0")/.."

VERSION="${1:-0.12.1}"
OS=$(uname -s | tr '[:upper:]' '[:lower:]')
RAW_ARCH="${2:-$(uname -m)}"
case "$RAW_ARCH" in
  arm64|aarch64) ARCH="arm64" ;;
  x86_64|x64|amd64) ARCH="x64" ;;
  *) ARCH="$RAW_ARCH" ;;
esac

mkdir -p dist
STAGE="dist/stage/showdeck-$VERSION-$OS-$ARCH"
rm -rf "$STAGE"
mkdir -p "$STAGE"

# -- Compile single-file bridge binary with Bun ------------------------------
if ! command -v bun >/dev/null 2>&1; then
  echo "error: bun is required to compile standalone binaries."
  echo "install bun: curl -fsSL https://bun.sh/install | bash"
  echo "(or push a git tag v$VERSION and let GitHub Actions build all platforms!)"
  exit 1
fi

echo "[package] installing bridge dependencies..."
( cd bridge && bun install --silent )

BIN_NAME="showdeck-$OS-$ARCH"
echo "[package] compiling bridge executable (bun-$OS-$ARCH)..."
bun build --compile bridge/src/index.js "--target=bun-$OS-$ARCH" --outfile "$STAGE/$BIN_NAME"

# -- macOS: True self-contained SHOWDECK.app + drag-to-Applications .dmg ----
if [ "$OS" = "darwin" ]; then
  APP="$STAGE/SHOWDECK.app"
  mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources/ui"

  cp "$STAGE/$BIN_NAME" "$APP/Contents/MacOS/showdeck-bin"
  chmod +x "$APP/Contents/MacOS/showdeck-bin"

  # Bundle the entire UI INSIDE the .app so dragging it to /Applications works!
  rsync -a --exclude '.DS_Store' ui/ "$APP/Contents/Resources/ui/"
  if command -v node >/dev/null 2>&1 && [ -f scripts/check-privacy.mjs ]; then
    node scripts/check-privacy.mjs --dir "$APP/Contents/Resources/ui"
  fi

  if [ -f assets/SHOWDECK.icns ]; then
    cp assets/SHOWDECK.icns "$APP/Contents/Resources/SHOWDECK.icns"
  fi

  # Compile native macOS Cocoa + WKWebView launcher (focuses main window on Dock
  # click, adds Menu Bar S. icon, and Cmd+Q / Dock Quit cleanly stops bridge).
  if [ "$ARCH" = "arm64" ]; then
    CLANG_ARCH="arm64"
  else
    CLANG_ARCH="x86_64"
  fi
  if command -v clang >/dev/null 2>&1 && [ -f packaging/macos/ShowdeckLauncher.m ]; then
    echo "[package] compiling native macOS Cocoa + WKWebView app ($CLANG_ARCH)..."
    clang -O2 -fobjc-arc -arch "$CLANG_ARCH" -mmacosx-version-min=12.0 -framework Cocoa -framework WebKit \
      packaging/macos/ShowdeckLauncher.m \
      -o "$APP/Contents/MacOS/SHOWDECK"
    chmod +x "$APP/Contents/MacOS/SHOWDECK"
  else
    cat > "$APP/Contents/MacOS/SHOWDECK" <<'LAUNCH'
#!/bin/sh
MACOS="$(cd "$(dirname "$0")" && pwd)"
RES="$MACOS/../Resources"
DATA="$HOME/Library/Application Support/SHOWDECK"
mkdir -p "$DATA"
if curl -fsS --max-time 1 http://127.0.0.1:7777/api/status >/dev/null 2>&1; then
  open "http://127.0.0.1:7777"
  exit 0
fi
export SHOWDECK_UI_DIR="$RES/ui"
export SHOWDECK_DATA_DIR="$DATA"
exec "$MACOS/showdeck-bin" "$@"
LAUNCH
    chmod +x "$APP/Contents/MacOS/SHOWDECK"
  fi

  cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>SHOWDECK</string>
  <key>CFBundleDisplayName</key><string>SHOWDECK</string>
  <key>CFBundleIdentifier</key><string>dev.showdeck.app</string>
  <key>CFBundleVersion</key><string>$VERSION</string>
  <key>CFBundleShortVersionString</key><string>$VERSION</string>
  <key>CFBundleExecutable</key><string>SHOWDECK</string>
  <key>CFBundleIconFile</key><string>SHOWDECK</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>LSMinimumSystemVersion</key><string>12.0</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSAppTransportSecurity</key>
  <dict>
    <key>NSAllowsLocalNetworking</key><true/>
  </dict>
</dict>
</plist>
PLIST

  # Sign app (Developer ID when APPLE_SIGN_IDENTITY is set, else ad-hoc)
  if [ -n "${APPLE_SIGN_IDENTITY:-}" ]; then
    echo "[package] signing with Developer ID: $APPLE_SIGN_IDENTITY"
    codesign --force --deep --options runtime --timestamp --sign "$APPLE_SIGN_IDENTITY" "$APP"
  else
    echo "[package] ad-hoc signing SHOWDECK.app (set APPLE_SIGN_IDENTITY for Gatekeeper-free builds)"
    codesign --force --deep --sign - "$APP" >/dev/null 2>&1 || true
  fi

  # Build drag-to-Applications .dmg via native macOS hdiutil
  DMG_SRC="dist/stage/dmg-$VERSION-$ARCH"
  DMG_OUT="dist/SHOWDECK-$VERSION-macos-$ARCH.dmg"
  rm -rf "$DMG_SRC" "$DMG_OUT"
  mkdir -p "$DMG_SRC"
  cp -R "$APP" "$DMG_SRC/"
  ln -s /Applications "$DMG_SRC/Applications"

  echo "[package] creating $DMG_OUT..."
  hdiutil create \
    -volname "SHOWDECK $VERSION" \
    -srcfolder "$DMG_SRC" \
    -fs HFS+ \
    -size 220m \
    -ov -format UDZO \
    "$DMG_OUT" >/dev/null

  if [ -n "${APPLE_SIGN_IDENTITY:-}" ]; then
    codesign --force --timestamp --sign "$APPLE_SIGN_IDENTITY" "$DMG_OUT"
  fi
  if [ -n "${APPLE_NOTARY_PROFILE:-}" ]; then
    echo "[package] submitting $DMG_OUT for Apple notarization..."
    xcrun notarytool submit "$DMG_OUT" --keychain-profile "$APPLE_NOTARY_PROFILE" --wait
    xcrun stapler staple "$DMG_OUT"
  fi

  echo "[package] built: $DMG_OUT ($(du -h "$DMG_OUT" | cut -f1))"
  rm -rf dist/stage
  exit 0
fi

# -- Linux tarball -----------------------------------------------------------
rsync -a --exclude '.DS_Store' ui/ "$STAGE/ui/"
if command -v node >/dev/null 2>&1 && [ -f scripts/check-privacy.mjs ]; then
  node scripts/check-privacy.mjs --dir "$STAGE/ui"
fi
cat > "$STAGE/run-showdeck.sh" <<RUN
#!/bin/sh
DIR="\$(cd "\$(dirname "\$0")" && pwd)"
export SHOWDECK_UI_DIR="\$DIR/ui"
exec "\$DIR/$BIN_NAME" "\$@"
RUN
chmod +x "$STAGE/run-showdeck.sh"

TAR_OUT="dist/SHOWDECK-$VERSION-$OS-$ARCH.tar.gz"
tar -czf "$TAR_OUT" -C dist/stage "showdeck-$VERSION-$OS-$ARCH"
echo "[package] built: $TAR_OUT ($(du -h "$TAR_OUT" | cut -f1))"
rm -rf dist/stage
