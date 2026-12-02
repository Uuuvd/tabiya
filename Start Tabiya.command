#!/bin/zsh
# Double-click to start. Close this window to stop.
cd "$(dirname "$0")" || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
command -v node >/dev/null || { echo "Tabiya needs Node.js 18 or newer: https://nodejs.org"; read -r; exit 1; }
command -v stockfish >/dev/null || echo "Stockfish was not found, so games and reviews are off. Install it with: brew install stockfish"
(sleep 1; open "http://localhost:${PORT:-4173}") &
# "Restart Tabiya" in the app ends the program with code 75; this loop starts it again with the latest files.
export TABIYA_SUPERVISED=1
while true; do
  node server.mjs
  code=$?
  [[ $code -eq 75 ]] || break
done
[[ $code -eq 0 ]] || { echo; echo "Press Return to close."; read -r; }
