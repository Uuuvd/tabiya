#!/bin/zsh
# Double-click to start. Close this window to stop.
cd "$(dirname "$0")" || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
command -v node >/dev/null || { echo "Tabiya needs Node.js 18 or newer: https://nodejs.org"; read -r; exit 1; }
(sleep 1; open "http://localhost:${PORT:-4173}") &
node server.mjs || { echo; echo "Press Return to close."; read -r; }
