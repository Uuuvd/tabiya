// Game rules beyond single moves, and the numbers behind reviews and the rating ladder. No DOM.
import * as C from './chess.js';

export const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

export function insufficient(pos) {
  const rest = [];
  pos.b.forEach((p, s) => { if (p && p.toLowerCase() !== 'k') rest.push({ t: p.toLowerCase(), s }); });
  if (!rest.length) return true;
  if (rest.length === 1 && 'nb'.includes(rest[0].t)) return true;
  // Only bishops, all on squares of one colour.
  return rest.every((x) => x.t === 'b') && new Set(rest.map((x) => ((x.s & 7) + (x.s >> 3)) % 2)).size === 1;
}
// `seen` holds the key of every position so far, including this one.
export function outcome(pos, seen = []) {
  if (!C.legal(pos).length) return C.inCheck(pos) ? { result: pos.turn === 'w' ? '0-1' : '1-0', reason: 'checkmate' } : { result: '1/2-1/2', reason: 'stalemate' };
  if (insufficient(pos)) return { result: '1/2-1/2', reason: 'insufficient material' };
  if (pos.half >= 100) return { result: '1/2-1/2', reason: 'the fifty-move rule' };
  const k = C.key(pos);
  if (seen.filter((x) => x === k).length >= 3) return { result: '1/2-1/2', reason: 'threefold repetition' };
  return null;
}
export const scoreFor = (result, color) => (result === '1/2-1/2' ? 0.5 : (result === '1-0') === (color === 'w') ? 1 : 0);

// Engine lines score from the side to move; mates become large numbers so they sort and subtract sensibly.
export const cpOf = (line) => (line.mate != null ? (line.mate > 0 ? 10000 - line.mate : -10000 - line.mate) : line.cp);
export const winChance = (cp) => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);

// Rates a move by how much winning chance it gave away (percentage points, mover's view).
export function classify(loss, { book = false, best = false } = {}) {
  if (book) return 'book';
  if (best || loss < 2) return 'best';
  if (loss < 10) return 'good';
  if (loss < 20) return 'inaccuracy';
  if (loss < 30) return 'mistake';
  return 'blunder';
}
// Per-move accuracy from winning chance lost, averaged over a game (the curve Lichess publishes).
export const moveAccuracy = (loss) => Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * Math.max(0, loss)) - 3.1669));
// The plain average flatters a game with a few disasters among many easy moves, so it is blended with the harmonic mean.
export function accuracy(losses) {
  if (!losses.length) return null;
  const a = losses.map(moveAccuracy), mean = a.reduce((x, y) => x + y, 0) / a.length, harm = a.length / a.reduce((x, y) => x + 1 / Math.max(y, 1), 0);
  return Math.round((mean + harm) / 2);
}

// Practice rating against the engine. Games where the coach helped on more than 3 moves count half.
export function ladder(rating, engineElo, score, helped = 0) {
  const k = helped > 3 ? 20 : 40, expected = 1 / (1 + 10 ** ((engineElo - rating) / 400));
  return Math.round(rating + k * (score - expected));
}
export const levelFor = (rating) => Math.max(400, Math.min(3190, Math.round(rating / 50) * 50));

// A position from your game to practise: any engine move within 0.3 pawns of the best one counts.
export function mistakeCard(pos, lines, { game, ply, played }) {
  const best = cpOf(lines[0]);
  const ok = lines.filter((l) => best - cpOf(l) <= 30).map((l) => { const m = C.byUci(pos, l.pv[0]); return m && C.san(pos, m); }).filter(Boolean);
  const key = C.key(pos);
  return { id: `pz|${key}`, key, fen: C.fen(pos), answers: ok, san: ok[0], played, game, ply };
}
export const accepts = (card, san) => card.answers.some((a) => a.replace(/[+#]/g, '') === san.replace(/[+#]/g, ''));

// Scores every move of a finished game. `ev` holds White's centipawns for each position (moves + 1 of them),
// `best` the engine's choice in each position and `played` the move made, both in UCI. Plies below `book` were theory.
export function assess({ ev, best = [], played = [], color, book = 0, first = 'w' }) {
  const loss = [], drop = [], cls = [], mine = [];
  for (let i = 0; i + 1 < ev.length; i++) {
    const mover = (i % 2 === 0) === (first === 'w') ? 'w' : 'b', s = mover === 'w' ? 1 : -1;
    // The engine's own choice loses nothing: a dip there is only the next search seeing further.
    // Walking into a forced mate is a blunder however lost the position already was.
    const top = !!best[i] && best[i] === played[i], mated = s * ev[i] > -9000 && s * ev[i + 1] <= -9000;
    const d = top ? 0 : Math.max(0, winChance(s * ev[i]) - winChance(s * ev[i + 1])), l = top ? 0 : Math.max(mated ? 30 : 0, d);
    loss.push(Math.round(l * 10) / 10); drop.push(d);
    cls.push(classify(l, { book: i < book, best: top }));
    if (mover === color) mine.push(i);
  }
  const acc = accuracy(mine.filter((i) => i >= book).map((i) => loss[i]));
  // Key moments: your three moves that gave away the most winning chances, in game order. A move into mate in a
  // game that was already lost keeps its blunder mark but does not crowd out the moves that decided the game.
  const moments = mine.filter((i) => i >= book && loss[i] >= 10).sort((a, b) => drop[b] - drop[a] || loss[b] - loss[a]).slice(0, 3).sort((a, b) => a - b);
  const count = (k) => mine.filter((i) => cls[i] === k).length;
  return { loss, cls, acc, moments, inaccuracies: count('inaccuracy'), mistakes: count('mistake'), blunders: count('blunder') };
}
// Positions from your games that are due: new ones first, then the most overdue.
export function duePositions(state, now = Date.now()) {
  return Object.values(state.positions || {}).map((c) => ({ c, s: state.cards[c.id]?.san === c.san ? state.cards[c.id] : null }))
    .filter(({ s }) => !s || s.due <= now).sort((a, b) => (a.s ? a.s.due : 0) - (b.s ? b.s.due : 0)).map(({ c }) => c);
}
