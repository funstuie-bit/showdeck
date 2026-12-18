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
  # the exe still reads ui/ next to it, so ship a tiny launcher note
  cat > "$STAGE/RUN-EXE-NOTES.txt" <<'EOF'
backstage-<os>-<arch> is the whole bridge in one file: no Bun install needed.
Run it from inside this folder (it serves the ui/ directory beside it):

    ./backstage-<os>-<arch> --mock                 # try everything offline
    ./backstage-<os>-<arch> --handle YOURHANDLE    # go live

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
