# Tabiya

A chess opening trainer built on the Lichess Masters database.

Double-click `Start Tabiya.command`, or run `node server.mjs` and open http://localhost:4173. Needs Node 18+; Stockfish is used if it is installed.

## Getting the most from it in your games

The aim is to reach a middlegame you understand, with time left on the clock. Memorising more moves than you meet is wasted effort.

**Start narrow.** Build one opening as White, one answer to 1. e4 and one to 1. d4. Choose 10 or 20 moves each. Add depth only where your games go there.

**A 15-minute day**

1. *Review (5 min).* Clear the due moves in Train first. Skipping days is what breaks spaced repetition.
2. *Learn (5 min).* One new line, at most four new moves. Read "The idea" before you play each move, and say why it is played.
3. *Spar (5 min).* One game against master replies. Note the move where you first had to think.

**After every real game**

1. Replay the opening in Study and find the first move that left your repertoire.
2. If your opponent left it, add an answer to their move. If you did, write a note in your own words on why your move is better. The note appears whenever you miss that position.
3. Ask: did I know the plan, or only the move? If only the move, open "Notable games from here" and play through one.

**Once a week**

- Run "Find gaps" and answer the top one or two. They are ranked by how often they come up.
- Look at "Moves you miss most". A move missed three times usually needs a reason, not another repetition: write the note.

**Habits that help**

- Answer before looking at the arrow. A wrong guess teaches more than a hint.
- Choose moves whose plans you can explain over the one with the best percentage. Master results do not always carry over to your level or time control.
- Stop at the depth your opponents reach. If they leave theory by move 6, prepare move 7 and the plan, not move 15.

## Files

- `data/progress.json` holds your repertoires, review schedule and notes (`.bak` is the previous save). Back this up.
- `data/cache/` holds positions already looked up. They work offline and refresh after 60 days.
- Tests: `node --test test/*.test.mjs`

Statistics: Lichess Masters opening explorer. Explanations: Wikibooks, Chess Opening Theory (CC BY-SA).
