#!/bin/sh
# BACKSTAGE dev launcher. Works with either Bun or Node 20+.
#   ./scripts/start.sh --mock              fake event stream, no TikTok
#   ./scripts/start.sh --handle someuser   real TikTok LIVE (must be live)
cd "$(dirname "$0")/.." || exit 1

if command -v bun >/dev/null 2>&1; then
  if [ ! -d bridge/node_modules ]; then
    echo "first run: installing bridge dependencies (bun)..."
    (cd bridge && bun install) || exit 1
  fi
  exec bun bridge/src/index.js "$@"
elif command -v node >/dev/null 2>&1; then
  if [ ! -d bridge/node_modules ]; then
    echo "first run: installing bridge dependencies (npm)..."
    (cd bridge && npm install) || exit 1
  fi
  exec node bridge/src/index.js "$@"
else
  echo "Neither Bun nor Node.js was found."
  echo "Download the double-click macOS/Windows installer from GitHub Releases,"
  echo "or install Bun: curl -fsSL https://bun.sh/install | bash"
  exit 1
fi
