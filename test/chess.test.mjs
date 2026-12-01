import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../public/chess.js';
const perft = (p, d) => d === 0 ? 1 : C.legal(p).reduce((n, m) => n + perft(C.make(p, m), d - 1), 0);
// Published perft node counts (Chess Programming Wiki positions 1-6).
for (const [fen, counts] of [
  [C.START, [20, 400, 8902, 197281]],
  ['r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', [48, 2039, 97862]],
  ['8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', [14, 191, 2812, 43238]],
  ['r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', [6, 264, 9467]],
  ['rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', [44, 1486, 62379]],
  ['r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10', [46, 2079, 89890]],
]) test(`move generation: ${fen.slice(0, 24)}`, () => counts.forEach((n, i) => assert.equal(perft(C.parse(fen), i + 1), n)));
test('FEN survives a round trip', () => assert.equal(C.fen(C.parse(C.START)), C.START));
test('transpositions share a key', () => assert.equal(
  C.key(C.play(['d4', 'Nf6', 'c4', 'e6'])), C.key(C.play(['c4', 'e6', 'd4', 'Nf6']))));
test('a phantom en passant square does not split a position', () => assert.equal(
  C.key(C.play(['e4', 'e5', 'Nf3'])), C.key(C.play(['Nf3', 'e5', 'e4']))));
test('a real en passant right does', () => {
  const a = C.play(['e4', 'a6', 'e5', 'd5']);
  assert.ok(C.bySan(a, 'exd6')?.ep);
  assert.match(C.key(a), / d6$/);
});
test('SAN: castling, check, disambiguation', () => {
  assert.ok(C.bySan(C.play(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5']), 'O-O')?.castle);
  const p = C.play(['d4', 'd5', 'Nf3', 'Nf6']);
  assert.ok(C.bySan(p, 'Nbd2')); assert.ok(C.bySan(p, 'Nfd2')); assert.equal(C.bySan(p, 'Nd2'), null);
  const q = C.play(['e4', 'd5', 'exd5', 'Qxd5', 'Nc3']);
  assert.ok(C.legal(q).some((m) => C.san(q, m) === 'Qe5+'));
});
