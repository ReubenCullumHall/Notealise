#!/bin/bash
# Build a throwaway copy of the app and open it with a debug port, on its own profile and
# test vault — never Reuben's. Mac only. Port 9471 (not the shared 9333).
set -e
WORK=${WORK:-/tmp/copy-check}
PORT=${PORT:-9471}
E=~/notes-app-mac/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
if lsof -nP -iTCP:$PORT -sTCP:LISTEN >/dev/null 2>&1; then echo "port $PORT is taken — set PORT"; exit 1; fi
mkdir -p "$WORK/real" "$WORK/vault/Test" "$WORK/vault/.mdnotes" "$WORK/ud"
rsync -a --delete --exclude node_modules --exclude out --exclude release --exclude .git --exclude site --exclude reference --exclude drafts --exclude '*.mov' "$REPO/" "$WORK/real/"
ln -sfn ~/notes-app-mac/node_modules "$WORK/real/node_modules"
(cd "$WORK/real" && ELECTRON_RUN_AS_NODE=1 "$E" node_modules/electron-vite/bin/electron-vite.js build | tail -1)
printf '# Start\n\nhello\n' > "$WORK/vault/Test/Start.md"
printf '# Target\n\n' > "$WORK/vault/Test/Target.md"
echo '{"spaces":[{"folder":"Test","emoji":"🧪"}],"playStartupAnimation":false,"markdownPro":true}' > "$WORK/vault/.mdnotes/settings.json"
printf '{"vaultPath":"%s","hasOnboarded":true}' "$WORK/vault" > "$WORK/ud/config.json"
# Quiet (memory feedback-test-windows-dont-steal-focus): off-screen, never takes Reuben's focus, timers at full
# speed — app-check's hook. SHOW=1 to watch the window.
QUIET=""; [ -z "$SHOW" ] && QUIET="--require \"$REPO/tools/app-check/quiet.cjs\""
(env -u ELECTRON_RUN_AS_NODE NODE_OPTIONS="$QUIET" nohup "$E" "$WORK/real/out/main/index.js" --user-data-dir="$WORK/ud" --remote-debugging-port=$PORT --disable-backgrounding-occluded-windows --disable-renderer-backgrounding --disable-background-timer-throttling > "$WORK/app.log" 2>&1 &)
sleep 8 && echo "app up on :$PORT — now: python3 check.py (WORK=$WORK PORT=$PORT)"
