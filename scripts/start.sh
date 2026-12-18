#!/bin/sh
# BACKSTAGE dev launcher. Passes every arg through to the bridge.
#   ./scripts/start.sh --mock              fake event stream, no TikTok
#   ./scripts/start.sh --mock --mock-rate 5 faster fake stream
#   ./scripts/start.sh --handle someuser   real TikTok LIVE (must be live)
#   ./scripts/start.sh --handle someuser --key <eulerstream-key>
cd "$(dirname "$0")/.." || exit 1

if ! command -v bun >/dev/null 2>&1; then
  echo "Bun is not installed."
  echo "Install it first:  curl -fsSL https://bun.sh/install | bash"
  echo "(or: brew install bun)"
  exit 1
fi

# First run pulls the bridge dependencies (tiktok-live-connector, ws).
if [ ! -d bridge/node_modules ]; then
  echo "first run: installing bridge dependencies..."
  (cd bridge && bun install) || exit 1
fi

exec bun bridge/src/index.js "$@"
