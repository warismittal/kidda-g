#!/usr/bin/env bash
# Kidda-G one-command launcher (macOS / Linux)
#   ./run.sh           start (installs what's missing, opens the browser)
#   ./run.sh --fresh   wipe local chats/uploads and reload the demo data
set -e
cd "$(dirname "$0")"
say() { printf "\033[1;34m▸\033[0m %s\n" "$1"; }
die() { printf "\033[1;31m✖ %s\033[0m\n" "$1"; exit 1; }

# 1. Node.js (also tries nvm and Homebrew)
if ! command -v node >/dev/null 2>&1; then
  [ -s "$HOME/.nvm/nvm.sh" ] && . "$HOME/.nvm/nvm.sh" >/dev/null 2>&1 && nvm use --lts >/dev/null 2>&1 || true
  for b in /opt/homebrew/bin /usr/local/bin "$HOME/.homebrew/bin"; do [ -x "$b/node" ] && export PATH="$b:$PATH"; done
fi
command -v node >/dev/null 2>&1 || die "Node.js not found. Install it from https://nodejs.org (LTS), then run this again."
NODE_MAJOR=$(node -p 'process.versions.node.split(".")[0]')
[ "$NODE_MAJOR" -ge 18 ] || die "Node $NODE_MAJOR is too old. Install Node 20+ from https://nodejs.org"
say "Node $(node -v)"

# 2. Packages: install if missing or package.json changed
STAMP=node_modules/.kidda-installed
if [ ! -d node_modules ] || [ ! -f "$STAMP" ] || [ package.json -nt "$STAMP" ]; then
  say "Installing packages (first time takes ~1 min)…"
  npm install --no-audit --no-fund
  touch "$STAMP"
fi
# Native SQLite module must match this Node version
if ! node -e "require('better-sqlite3')" >/dev/null 2>&1; then
  say "Rebuilding SQLite for Node $(node -v)…"
  npm rebuild better-sqlite3 >/dev/null 2>&1 || npm install --no-audit --no-fund
fi

# 3. .env for keys
[ -f .env ] || { cp .env.example .env; say "Created .env (add your AI key there if you want real AI answers)"; }

# 4. Fresh start
if [ "$1" = "--fresh" ]; then
  say "Fresh start: resetting local data…"
  mkdir -p .old-data && ts=$(date +%s)
  for f in kiddag.db kiddag.db-wal kiddag.db-shm; do [ -f "$f" ] && mv "$f" ".old-data/$f.$ts"; done
  [ -d uploads ] && mv uploads ".old-data/uploads.$ts" && mkdir -p uploads
  [ -d private-uploads ] && mv private-uploads ".old-data/private-uploads.$ts"
fi

# 5. Free port (reads PORT from .env, default 3000)
PORT=${PORT:-$(grep -E '^PORT=' .env 2>/dev/null | cut -d= -f2)}
PORT=${PORT:-3000}
if command -v lsof >/dev/null 2>&1; then
  while lsof -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; do PORT=$((PORT+1)); done
fi
export PORT
URL="http://localhost:$PORT"

# 6. Open the browser once the server answers
(
  for _ in $(seq 1 60); do
    curl -fs "$URL/healthz" >/dev/null 2>&1 && break; sleep 0.5
  done
  if command -v open >/dev/null 2>&1; then open "$URL" >/dev/null 2>&1; elif command -v xdg-open >/dev/null 2>&1; then xdg-open "$URL" >/dev/null 2>&1; fi
) &

echo
say "Kidda-G → $URL   (demo login: aarav@kiddag.dev / kidda123)"
say "Test chat: open a 2nd window in Incognito and log in as diya@kiddag.dev / kidda123"
say "Stop with Ctrl+C"
echo
exec node server/index.js
