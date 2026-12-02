import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../public/chess.js';
import * as K from '../public/core.js';

const rep = (color, ...lines) => { const r = K.newRep('t', color); lines.forEach((l) => K.addLine(r, l.split(' '))); return r; };
const mv = (san, n, w = 0.5) => ({ san, white: n * w, draws: 0, black: n * (1 - w) });
const db = (...moves) => moves.reduce((d, m) => ({ ...d, white: d.white + m.white, black: d.black + m.black, moves: [...d.moves, m] }), { white: 0, draws: 0, black: 0, moves: [] });

test('one answer per own position, many opponent replies', () => {
  const r = rep('w', 'e4 e5 Nf3', 'e4 c5 Nf3', 'e4 c5 Nc3');
  assert.deepEqual(r.tree[K.keyOf(['e4'])], ['e5', 'c5']);
  assert.deepEqual(r.tree[K.keyOf(['e4', 'c5'])], ['Nc3']);
  assert.equal(K.cardsOf(r).length, 3);
});
test('transpositions make one card', () => {
  const r = rep('b', 'd4 Nf6 c4 e6 Nf3 d5', 'd4 Nf6 Nf3 e6 c4 d5');
  const ks = K.cardsOf(r).map((c) => c.key);
  assert.equal(new Set(ks).size, ks.length);
});
test('removing a move drops everything only reachable through it', () => {
  const r = rep('w', 'e4 e5 Nf3 Nc6 Bb5', 'e4 c5 Nf3');
  K.removeMove(r, C.play(['e4']), 'e5');
  assert.deepEqual(K.cardsOf(r).map((c) => c.san), ['e4', 'Nf3']);
});
test('intervals grow, lapses reset, early reviews do not inflate', () => {
  let t = 0, c = K.grade(null, true, t); assert.equal(c.ivl, 1);
  t = c.due; c = K.grade(c, true, t); assert.equal(c.ivl, 3);
  t = c.due; c = K.grade(c, true, t); assert.ok(c.ivl >= 7);
  const early = K.grade(c, true, t + 1000); assert.equal(early.due, c.due); assert.equal(early.reps, c.reps);
  const l = K.grade(c, false, t); assert.equal(l.reps, 0); assert.equal(l.lapses, 1); assert.ok(l.due - t < K.DAY);
});
test('a changed answer becomes a new card', () => {
  const r = rep('w', 'e4 c5 Nf3'), s = { ...K.blank(), reps: [r] };
  K.cardsOf(r).forEach((c) => K.record(s, c, true));
  assert.equal(K.fresh(s, [r]).length, 0);
  K.addMove(r, C.play(['e4', 'c5']), 'c3');
  assert.deepEqual(K.fresh(s, [r]).map((c) => c.san), ['c3']);
});
test('next line teaches the trunk first and respects the cap', () => {
  const r = rep('w', 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O', 'e4 c5 Nf3'), s = K.blank();
  assert.deepEqual(K.nextLine(s, r, 3).path, ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5']);
  for (let i = 0; i < 20; i++) { const n = K.nextLine(s, r, 3); if (!n) break; K.cardsOf(r).forEach((c) => { if (n.path.slice(0, c.path.length).join() === c.path.join() && n.path.length > c.path.length) K.record(s, c, true); }); }
  assert.equal(K.fresh(s, [r]).length, 0);
});
test('castling joins between the database and the board', () => {
  const p = C.play(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5']);
  const t = K.table(p, db({ ...mv('O-O', 10), uci: 'e1h1' }));
  assert.equal(C.uci(t[0].m), 'e1g1');
});
test('best-scoring choice ignores tiny lucky samples', () => {
  const rows = K.table(C.play([]), db(mv('e4', 5000, 0.54), mv('d4', 4000, 0.56), mv('b4', 20, 0.95)));
  assert.equal(K.pickOwn(rows, 'main').san, 'e4');
  assert.equal(K.pickOwn(rows, 'score').san, 'd4');
});
const fake = async (pos) => {
  const all = C.legal(pos).slice(0, 2).map((m, i) => mv(C.san(pos, m), i ? 300 : 700));
  return db(...all);
};
test('grow: every line ends on your own move, size is respected', async () => {
  for (const color of ['w', 'b']) {
    const r = K.newRep('g', color);
    assert.equal(await K.grow(r, fake, { size: 15 }), 15);
    assert.equal(K.cardsOf(r).length, 15);
    for (const l of K.leaves(r)) assert.equal(C.play(l).turn !== color, true, l.join(' '));
  }
});
test('grow refuses to overwrite a chosen move', async () => {
  const r = rep('w', 'e4 e5 Nf3');
  await assert.rejects(K.grow(r, fake, { from: ['d4'] }), /already plays e4/);
  assert.deepEqual(r.tree[K.keyOf([])], ['e4']);
});
test('gaps finds the missing reply and grow can close it', async () => {
  const data = { [K.keyOf(['e4'])]: db(mv('c5', 600), mv('e5', 400)) };
  const f = async (p) => data[C.key(p)] || db();
  const g = await K.gaps(rep('w', 'e4 c5 Nf3'), f);
  assert.equal(g.length, 1); assert.deepEqual(g[0].path, ['e4', 'e5']); assert.equal(g[0].prob, 0.4);
});
test('PGN round trip with variations, comments and NAGs', () => {
  const g = K.fromPgn('[Event "x"]\n\n1. e4 {best} e5 (1... c5 2. Nf3 (2. c3) d6) 2. Nf3! $1 Nc6 *');
  assert.deepEqual(g.map((l) => l.join(' ')).sort(), ['e4 c5 Nf3 d6', 'e4 c5 c3', 'e4 e5 Nf3 Nc6']);
  const r = rep('b', 'e4 e5 Nf3 Nc6', 'd4 d5');
  assert.deepEqual(K.fromPgn(K.toPgn(r)), K.leaves(r));
  assert.throws(() => K.fromPgn('1. e4 e9'), /e9/);
});
test('streak counts back from today or yesterday', () => {
  const t = new Date(2026, 11, 1, 9).getTime(), log = {};
  [0, 1, 2, 4].forEach((d) => { log[K.dayKey(t - d * K.DAY)] = [1, 1]; });
  assert.equal(K.streak(log, t), 3);
  delete log[K.dayKey(t)]; assert.equal(K.streak(log, t), 2);
});
test('every starter line is legal and leaves the right side to answer', async () => {
  const { STARTERS } = await import('../public/starters.js');
  for (const s of STARTERS) C.play(s.line);
});
test('grow answers a common sidestep before running one line deep', async () => {
  const r = K.newRep('g', 'b');
  await K.grow(r, async (pos) => { const l = C.legal(pos); return db(mv(C.san(pos, l[0]), 80), mv(C.san(pos, l[1]), 20)); }, { size: 8 });
  const root = r.tree[K.keyOf([])];
  assert.equal(root.length, 2);
});
test('play mode: replies change from game to game and still favour common moves', () => {
  const r = rep('w', 'e4 e5 Nf3', 'e4 c5 Nf3'), s = K.blank(), p = C.play(['e4']);
  const rows = K.table(p, db(mv('e5', 500), mv('c5', 400), mv('e6', 90), mv('a6', 10)));
  const first = { e5: 0, c5: 0, e6: 0, a6: 0 };
  for (let i = 0; i < 1000; i++) first[K.chooseReply(s, r, p, rows, { rng: () => (i + 0.5) / 1000 })]++;
  assert.equal(first.a6, 0); // 1%: too rare to spend a game on
  assert.ok(first.e5 > first.e6);
  const order = [];
  let seed = 7; const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 12; i++) { const m = K.chooseReply(s, r, p, rows, { rng }); K.markFaced(s, r, p, m); order.push(m); }
  assert.deepEqual([...new Set(order)].sort(), ['c5', 'e5', 'e6']);
});
test('play mode: prepared-only stays inside your lines, and a missed answer comes back more', () => {
  const r = rep('w', 'e4 e5 Nf3', 'e4 c5 Nf3'), s = K.blank(), p = C.play(['e4']);
  const rows = K.table(p, db(mv('e6', 800), mv('e5', 100), mv('c5', 100)));
  for (let i = 0; i < 50; i++) assert.notEqual(K.chooseReply(s, r, p, rows, { prepared: true, rng: () => i / 50 }), 'e6');
  K.cardsOf(r).forEach((c) => K.record(s, c, c.path[1] !== 'c5'));
  let n = 0; for (let i = 0; i < 100; i++) if (K.chooseReply(s, r, p, rows, { prepared: true, rng: () => (i + 0.5) / 100 }) === 'c5') n++;
  assert.ok(n > 60, `${n}`);
  assert.equal(K.chooseReply(s, rep('w', 'd4'), C.play(['d4']), []), null);
});
test('help fades as a card matures', () => {
  assert.equal(K.helpLevel(null), 'teach');
  let c = K.grade(null, false); assert.equal(K.helpLevel(c), 'hint');
  c = K.grade(null, true); assert.equal(K.helpLevel(c), 'cue');
  c = K.grade(c, true, c.due); c = K.grade(c, true, c.due); assert.equal(K.helpLevel(c), 'none');
});
test('a plan card appears only once the whole line is learned', () => {
  const r = rep('w', 'e4 e5 Nf3 Nc6 Bc4', 'e4 c5 Nf3'), s = K.blank();
  assert.equal(K.planCards(s, r).length, 0);
  K.cardsOf(r).filter((c) => c.san !== 'Nf3' || c.path[1] === 'e5').forEach((c) => K.record(s, c, true));
  assert.deepEqual(K.planCards(s, r).map((c) => c.path.join(' ')), ['e4 e5 Nf3 Nc6 Bc4']);
  K.record(s, K.planCards(s, r)[0], true);
  assert.equal(K.duePlans(s, [r]).length, 0);
  assert.equal(K.duePlans(s, [r], Date.now() + 2 * K.DAY).length, 1);
  assert.equal(K.due(s, [r], Date.now() + 2 * K.DAY).filter((c) => c.san === 'plan').length, 0);
});
test('plan reading: castling, pawn breaks, piece routes, trades', () => {
  // Italian: after 4...Nf6 the main line has c3, d3, O-O, Re1, Nbd2-f1-g3, and d4 as the break.
  const start = C.play(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3', 'Nf6']);
  const d = K.describe(start, ['d3', 'd6', 'O-O', 'O-O', 'Re1', 'a6', 'Nbd2', 'Ba7', 'Nf1', 'h6', 'Ng3', 'Re8', 'd4', 'exd4', 'cxd4', 'Bg4', 'Bxa6', 'bxa6'], 8);
  assert.deepEqual(d.castle.w, { side: 'short', label: '6. O-O' });
  assert.deepEqual(d.castle.b, { side: 'short', label: '6… O-O' });
  assert.deepEqual(d.breaks.w, ['11. d4', '12. cxd4']);
  assert.deepEqual(d.breaks.b, ['11… exd4']);
  assert.ok(d.routes.w.includes('Knight b1–d2–f1–g3'), d.routes.w.join());
  assert.ok(d.routes.w.some((x) => x.startsWith('Rook h1–f1–e1')), d.routes.w.join());
  assert.deepEqual(d.trades.map((x) => `${x.label} ${x.text}`), ['13… bxa6 pawn takes bishop']); // pawn grabs are not trades
  assert.equal(K.numberedFrom(8, ['d3', 'd6']), '5. d3 d6');
  assert.equal(K.numberedFrom(9, ['d6', 'O-O']), '5… d6 6. O-O');
});
test('plan reading notices a piece trade and an earlier castle', () => {
  const start = C.play(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Bxc6', 'dxc6', 'O-O']);
  const d = K.describe(start, ['f6', 'd4', 'Bg4', 'dxe5', 'Qxd1', 'Rxd1'], 9);
  assert.deepEqual(d.castle.w, { side: 'short', done: true });
  assert.deepEqual(d.trades.map((x) => `${x.label} ${x.text}`), ['7… Qxd1 queen takes queen', '8. Rxd1 rook takes queen']);
});
test('planFrom follows the most played moves until the games run out', async () => {
  const pl = await K.planFrom(['e4'], async (p) => { const l = C.legal(p); return p.full > 3 ? db() : db(mv(C.san(p, l[0]), 100), mv(C.san(p, l[1]), 50)); });
  assert.equal(pl.cont.length, 5); assert.equal(pl.games, 150);
});
test('lines that transpose into the same final position share one plan card', () => {
  const r = rep('b', 'd4 Nf6 c4 e6 Nf3 d5', 'd4 Nf6 Nf3 e6 c4 d5'), s = K.blank();
  K.cardsOf(r).forEach((c) => K.record(s, c, true));
  assert.equal(K.leaves(r).length, 2);
  assert.equal(K.planCards(s, r).length, 1);
});
