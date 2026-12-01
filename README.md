# Tabiya

A chess opening trainer built on the Lichess Masters database.

Double-click `Start Tabiya.command`, or run `node server.mjs` and open http://localhost:4173. Needs Node 18+; Stockfish is used if it is installed.

- `data/progress.json` holds your repertoires, review schedule and notes (`.bak` is the previous save). Back this up.
- `data/cache/` holds positions already looked up. They work offline and refresh after 60 days.
- Tests: `node --test test/*.test.mjs`

Statistics: Lichess Masters opening explorer. Explanations: Wikibooks, Chess Opening Theory (CC BY-SA).
