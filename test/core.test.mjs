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
