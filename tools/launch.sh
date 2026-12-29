#!/usr/bin/env bash
# Opens PromptPunks Autochess in its own phone-sized window. Closing the window stops the server.
#   --phone   also lets phones on your network connect, and shows the address
cd "$(dirname "$(readlink -f "$0")")/.." || exit 1
export PATH="$HOME/.local/bin:$PATH" PORT="${PORT:-8791}" HOST=127.0.0.1
data="${XDG_DATA_HOME:-$HOME/.local/share}/burrow-brawl"; log="$data/server.log"; mkdir -p "$data"
url="http://127.0.0.1:$PORT"
tell() { notify-send -i "$PWD/tools/icon.png" "PromptPunks Autochess" "$1" 2>/dev/null; echo "$1"; }
ours() { curl -fsm 2 "$url/splash.html" 2>/dev/null | grep -q '<title>PromptPunks Autochess'; }
[ "$1" = --phone ] && HOST=0.0.0.0

if ours; then
  [ "$1" = --phone ] && tell "Already running. Close it first, then choose phone testing again."
else
  [ -d node_modules ] || { tell "Installing, one moment..."; npm install --no-audit --no-fund >"$log" 2>&1; }
  node --import tsx src/dev/server.ts >"$log" 2>&1 &
  server=$!
  trap 'kill "$server" 2>/dev/null' EXIT
  trap 'exit 0' INT TERM HUP
  for _ in {1..100}; do ours && break; kill -0 "$server" 2>/dev/null || break; sleep 0.1; done
  # The page answering is not enough: another program could hold the port.
  if ! ours || ! kill -0 "$server" 2>/dev/null; then tell "It could not start. Details: $log"; exit 1; fi
  if [ "$1" = --phone ]; then
    ip=$(ip -4 route get 1.1.1.1 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p')
    tell "On your phone, open http://$ip:$PORT"
  fi
fi
# A separate profile keeps this away from your own browser, and remembers the match.
"${BROWSER_BIN:-chromium}" --app="$url/splash.html" --user-data-dir="$data/window" --class=burrow-brawl \
  --window-size=430,860 --no-first-run --no-default-browser-check $BROWSER_ARGS >/dev/null 2>&1
