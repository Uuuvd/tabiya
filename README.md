# Tabiya

A chess trainer for getting stronger by playing. You learn an opening idea, use it in a real game against Stockfish at your level, and find out afterwards why the moves that decided the game were good or bad. The positions where you went wrong come back until you find the better move.

Double-click `Start Tabiya.command`, or run `node server.mjs` and open http://localhost:4173. Needs Node 18+ and [Stockfish](https://stockfishchess.org) (`brew install stockfish` on a Mac). Opening statistics come from the Lichess Masters database. Everything else runs on your own computer, with no account and no API key.

## The loop

Theory, then practice, then review. Your own mistakes become the next day's practice:

1. **Learn** one opening idea: a few moves, how often masters play them, and why.
2. **Play** a full game against Stockfish at your level. While the game is in master theory your opponent plays book moves; then the engine takes over.
3. **Review** the game. Stockfish rates every move, and your three costliest moves become key moments. Each one shows what you played, what it allowed, what was better and why.
4. **Practise** the positions where you went wrong. They return in your warm-up until you find the better move yourself.

## Four tabs

**Today** runs the whole loop in one session of about 20 minutes. Use it every day.
- *Warm up:* opening moves that are due, positions from your own games, and plans to recall, mixed together.
- *New idea:* one new line from your opening, taught with arrows and theory, then repeated from memory.
- *Game:* Stockfish at your level, starting from that opening. You can skip it on a busy day.
- *Review:* the key moments of that game, one at a time.

Help fades for each position separately: arrows and full explanations while a move is new, then a marked piece, then help only on request, then nothing.

**Play** is a game against Stockfish whenever you want one. Pick your colour, your opponent's strength and where to start (the standard position or one of your openings).
- **Show idea** draws Stockfish's top three moves (best in green, alternatives in blue) and your opponent's threat (dashed red). It rings loose pieces on both sides and explains each move in plain words, for example "develops the knight, attacks the pawn on e5, which is undefended". While you are in theory it also shows how often masters play each move.
- **Take back** undoes your last move.
- Both count as help. A game with help on more than three moves moves your rating half as much.
- The engine meter starts folded during a game, so the engine doesn't play for you. Open it whenever you like.

**Openings** holds your repertoires: build one from master games, study any position with database statistics and theory, find gaps, keep notes, and import or export PGN.

**Progress** shows your practice rating against your goal, every game with its accuracy and review, the positions you are practising, how well you know each opening, and your practice days.

## Your rating and level

The first time you play, give a rough guess of your strength and a goal. After every game your practice rating moves like an Elo rating against the engine's level: wins raise it, losses lower it, and beating a stronger engine is worth more. Your opponent is set to your current rating, so games stay close as you improve. You can always choose a different level.

This is a practice rating against Stockfish, not a Lichess or FIDE rating. It is a guide to your progress, not a prediction of your online rating.

## Getting the most from it

**Play slowly.** These games have no clock on purpose. Before each move, check what your opponent's last move threatens and whether any of your pieces are loose. That habit is worth more rating points than any opening.

**Ask for an idea when you are stuck, not on every move.** Try to find the move yourself first. Then use "Show idea" to see whether the reason you had matches the one on screen. If the first move you thought of was among the three arrows, you are learning.

**Read the key moments, then play them again.** The three key moments after each game are where the game was decided. "It allows …" tells you what you missed, and that is the part to remember. Those positions come back in your warm-up, and finding the better move a day later is what makes it stick.

**Keep the opening small.** Build one opening as White, one answer to 1. e4 and one to 1. d4, about 10 or 20 moves each. When your game leaves your preparation, the move list says where. Add an answer in Study after the game, only where your games actually go.

**Raise your goal in steps.** Aim 200 to 300 points above where you are. When you get there, set the next goal.

## If Stockfish stops working

Tabiya looks after the engine itself. If Stockfish crashes or stops answering, it is started again and the move is tried once more, usually without you noticing. If that is not enough:

- **Restart engine**, under the game controls or next to any engine error, starts Stockfish afresh. Your game carries on.
- **Restart Tabiya** appears when the program running in Terminal is older than the app's files, for example after an update. It restarts the whole program and reloads the page. Copies started before this button existed have to be restarted by hand: close the Terminal window and double-click `Start Tabiya.command`.
- "Stockfish was not found" means it is not installed: `brew install stockfish`, then press Restart engine.

## Files

- `data/progress.json` holds your openings, games, rating, practice schedule and notes (`.bak` is the previous save). Back it up.
- `data/cache/` holds database lookups and engine analysis. These work offline and refresh after 60 days.
- Tests: `node --test test/*.test.mjs`

Statistics: Lichess Masters opening explorer. Opening explanations: Wikibooks, Chess Opening Theory (CC BY-SA). Engine: Stockfish (GPL), run as a separate program.
