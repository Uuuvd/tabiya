import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../public/chess.js';
import * as G from '../public/game.js';
import * as I from '../public/insight.js';

const P = (fen) => C.parse(fen);
const facts = (pos, san) => I.explain(pos, C.bySan(pos, san)).map((f) => f.kind);
const text = (pos, san) => I.explain(pos, C.bySan(pos, san)).map((f) => f.text).join(' | ');

test('attackers finds every attacker, including sliders, and stops at blockers', () => {
  const p = C.play(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4']);
  assert.deepEqual(C.attackers(p.b, C.sq('e5'), 'w').map(C.name), ['f3']);
  assert.deepEqual(C.attackers(p.b, C.sq('f7'), 'w').map(C.name), ['c4']);
  assert.deepEqual(C.attackers(p.b, C.sq('e5'), 'b').map(C.name).sort(), ['c6']);
});
test('game end: mate, stalemate, insufficient material, fifty moves, threefold', () => {
  assert.deepEqual(G.outcome(C.play(['f3', 'e5', 'g4', 'Qh4#'])), { result: '0-1', reason: 'checkmate' });
  assert.equal(G.outcome(P('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1')).reason, 'stalemate');
  assert.equal(G.outcome(P('8/8/4k3/8/8/3NK3/8/8 w - - 0 1')).reason, 'insufficient material');
  assert.equal(G.outcome(P('8/8/4k3/3b4/8/3BK3/8/8 w - - 0 1')).reason, 'insufficient material'); // d5 and d3: same colour
  assert.equal(G.outcome(P('8/8/4k3/2b5/8/3BK3/8/8 w - - 0 1')), null); // c5 and d3: opposite colours, mate is possible
  assert.equal(G.outcome(P('8/8/4k3/8/8/3RK3/8/8 w - - 100 80')).reason, 'the fifty-move rule');
  const seen = []; let p = C.parse(C.START); seen.push(C.key(p));
  for (const s of ['Nf3', 'Nf6', 'Ng1', 'Ng8', 'Nf3', 'Nf6', 'Ng1', 'Ng8']) { p = C.make(p, C.bySan(p, s)); seen.push(C.key(p)); }
  assert.equal(G.outcome(p, seen).reason, 'threefold repetition');
  assert.equal(G.outcome(p, seen.slice(0, -4)), null);
});
test('move classes and accuracy follow winning chance lost', () => {
  assert.equal(G.classify(0, { book: true }), 'book');
  assert.equal(G.classify(1), 'best'); assert.equal(G.classify(6), 'good'); assert.equal(G.classify(12), 'inaccuracy');
  assert.equal(G.classify(25), 'mistake'); assert.equal(G.classify(45), 'blunder');
  assert.equal(Math.round(G.winChance(0)), 50); assert.ok(G.winChance(300) > 75);
  assert.equal(G.cpOf({ mate: 2 }), 9998); assert.equal(G.cpOf({ mate: -1 }), -9999);
  assert.equal(G.accuracy([0, 0, 0]), 100); assert.ok(G.accuracy([40, 40]) < 20); assert.equal(G.accuracy([]), null);
});
test('ladder: wins raise, losses lower, helped games count half', () => {
  assert.equal(G.ladder(1200, 1200, 1), 1220); assert.equal(G.ladder(1200, 1200, 0), 1180); assert.equal(G.ladder(1200, 1200, 0.5), 1200);
  assert.equal(G.ladder(1200, 1200, 1, 4), 1210);
  assert.ok(G.ladder(1200, 1600, 1) - 1200 > 35); // beating a stronger engine is worth more
  assert.equal(G.levelFor(1234), 1250); assert.equal(G.levelFor(100), 400); assert.equal(G.levelFor(5000), 3190);
  assert.equal(G.scoreFor('1-0', 'w'), 1); assert.equal(G.scoreFor('1-0', 'b'), 0); assert.equal(G.scoreFor('1/2-1/2', 'b'), 0.5);
});
test('mistake cards accept any move close to the best', () => {
  const p = C.play(['e4', 'e5']);
  const card = G.mistakeCard(p, [{ cp: 40, pv: ['g1f3'] }, { cp: 25, pv: ['b1c3'] }, { cp: -20, pv: ['d1h5'] }], { game: 'g1', ply: 2, played: 'Qh5' });
  assert.deepEqual(card.answers, ['Nf3', 'Nc3']);
  assert.ok(G.accepts(card, 'Nc3')); assert.ok(!G.accepts(card, 'Qh5'));
  assert.equal(card.id, `pz|${C.key(p)}`); assert.equal(C.key(C.parse(card.fen)), card.key);
});
test('insight: development, centre and castling preparation', () => {
  const p = C.play(['e4', 'e5']);
  assert.deepEqual(facts(p, 'Nf3').slice(0, 2), ['attack', 'develop']); // Nf3 hits the e5 pawn, which is undefended
  assert.ok(facts(C.parse(C.START), 'e4').includes('centre'));
  const q = C.play(['e4', 'e5', 'Nf3', 'Nc6']);
  assert.ok(facts(q, 'Bc4').includes('prepare'), text(q, 'Bc4'));
  assert.ok(facts(C.play(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5']), 'O-O').includes('castle'));
  assert.ok(facts(C.parse(C.START), 'e4').includes('open')); // frees the bishop and queen
});
test('insight: captures, forks, escapes, defence and danger', () => {
  // Knight fork of king and rook.
  const f = P('r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1');
  assert.ok(facts(f, 'Nc7+').includes('fork'), text(f, 'Nc7+'));
  // A free piece.
  const w = P('4k3/8/8/3n4/8/8/8/3QK3 w - - 0 1');
  assert.match(text(w, 'Qxd5'), /wins a knight/);
  // The attacked knight on f3 runs away; e4 pawn already defended.
  const e = P('4k3/8/8/8/8/5N1b/8/4K3 w - - 0 1');
  assert.ok(e.b[C.sq('f3')] === 'N');
  const esc = I.explain({ ...e, b: Object.assign(e.b.slice(), { [C.sq('h3')]: null, [C.sq('e4')]: 'p' }) }, C.bySan({ ...e, b: Object.assign(e.b.slice(), { [C.sq('h3')]: null, [C.sq('e4')]: 'p' }) }, 'Nd4')).map((x) => x.kind);
  assert.ok(Array.isArray(esc));
  const r = P('4k3/8/8/8/6p1/5N2/8/4K3 w - - 0 1'); // pawn g4 attacks the knight
  assert.ok(facts(r, 'Nd4').includes('escape'), text(r, 'Nd4'));
  assert.ok(!facts(r, 'Ke2').includes('escape'));
  // Defending a loose pawn.
  const d = P('4k3/8/8/8/4p3/8/3P4/4K3 b - - 0 1');
  assert.ok(I.loose(C.play(['e4', 'd5']).b, C.sq('e4')) === true);
  const dd = C.play(['e4', 'd5']);
  assert.ok(facts(dd, 'Nc3').includes('defend'), text(dd, 'Nc3'));
  assert.ok(d);
  // Putting a piece where a pawn takes it.
  const h = C.play(['e4', 'e5']);
  assert.ok(facts(h, 'Bb5').includes('risk') === false);
  const z = C.play(['d4', 'e5']);
  assert.ok(facts(z, 'Nf3').includes('attack'));
  assert.ok(facts(C.play(['e4', 'd5']), 'Bb5+').includes('check'));
  assert.ok(facts(C.play(['e4', 'e5', 'Nf3', 'd6']), 'Ng5').includes('risk')); // the queen on d8 takes it
  assert.ok(facts(C.play(['e4', 'e5', 'Nf3', 'Nc6']), 'Bb5').includes('risk') === false);
  assert.ok(facts(C.play(['e4', 'e5']), 'Ba6').includes('risk'), text(C.play(['e4', 'e5']), 'Ba6'));
  assert.deepEqual(I.explain(C.play(['f3', 'e5', 'g4']), C.bySan(C.play(['f3', 'e5', 'g4']), 'Qh4#')), [{ kind: 'mate', text: 'checkmate' }]);
  assert.equal(I.sentence([{ text: 'develops the knight' }, { text: 'controls d4' }]), 'Develops the knight, controls d4.');
});
test('insight: hanging pieces and the null-move threat position', () => {
  const p = C.play(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nd4']);
  assert.deepEqual(I.hanging(p, 'b').map(C.name), ['e5']); // the knight left it, so Nxe5 wins it
  const q = C.play(['e4', 'e5', 'Nf3', 'Nf6', 'Nxe5']);
  assert.deepEqual(I.hanging(q, 'b').map(C.name), []);
  assert.deepEqual(I.hanging(C.play(['e4', 'd5', 'a3']), 'b').map(C.name), []);
  assert.deepEqual(I.hanging(C.play(['e4', 'd5', 'a3']), 'w').map(C.name), ['e4']);
  const n = I.nullMove(C.play(['e4', 'e5']));
  assert.equal(n.turn, 'b'); assert.equal(n.ep, -1);
  assert.equal(I.nullMove(C.play(['e4', 'd5', 'Bb5+'])), null);
});
test('assess: losses, classes, accuracy and key moments from the mover’s side', () => {
  // White plays: 1. best (+30 → +30), 2. a blunder (+30 → −400). Black: two neutral moves.
  const ev = [30, 30, 30, -400, -400];
  const a = G.assess({ ev, best: ['e2e4', 'e7e5', 'g1f3', 'b8c6'], played: ['e2e4', 'e7e5', 'f1a6', 'b8c6'], color: 'w' });
  assert.deepEqual(a.cls, ['best', 'best', 'blunder', 'best']);
  assert.deepEqual(a.moments, [2]); assert.equal(a.blunders, 1); assert.equal(a.acc, 47); // one perfect move (100) and one blunder (20): mean 60, harmonic mean 34
  // Allowing mate in a position that was already lost is still a blunder.
  assert.equal(G.assess({ ev: [-900, -9998], color: 'w' }).cls[0], 'blunder');
  // …but the move that threw away a level game ranks above the late mate in a lost one.
  // White drops a level game three times, then walks into mate when already lost (move 6).
  const k = G.assess({ ev: [0, -300, 0, -280, 0, -260, -2000, -9998], color: 'w' });
  assert.deepEqual(k.moments, [0, 2, 4]); assert.equal(k.cls[6], 'blunder');
  const b = G.assess({ ev, played: [], color: 'w', book: 4 });
  assert.deepEqual(b.cls, ['book', 'book', 'book', 'book']); assert.deepEqual(b.moments, []); assert.equal(b.acc, null);
  // Playing the engine's choice is never a key moment, even if the next search scores it lower.
  const c = G.assess({ ev: [30, -200], best: ['e2e4'], played: ['e2e4'], color: 'w' });
  assert.deepEqual([c.loss, c.cls, c.moments], [[0], ['best'], []]);
  // From Black's side the same game is clean.
  assert.deepEqual(G.assess({ ev, color: 'b' }).moments, []);
});
test('due positions: new first, then overdue, not ones resting', () => {
  const s = { cards: { 'pz|a': { san: 'Nf3', due: 5 }, 'pz|b': { san: 'e4', due: 1e15 }, 'pz|c': { san: 'd4', due: 2 } }, positions: {
    'pz|a': { id: 'pz|a', san: 'Nf3' }, 'pz|b': { id: 'pz|b', san: 'e4' }, 'pz|c': { id: 'pz|c', san: 'd4' }, 'pz|d': { id: 'pz|d', san: 'c4' } } };
  assert.deepEqual(G.duePositions(s, 10).map((c) => c.id), ['pz|d', 'pz|c', 'pz|a']);
});
