import { test } from 'node:test';
import assert from 'node:assert/strict';
import { strength } from '../server.mjs';

test('engine strength: Stockfish’s own limit from 1320, low skill and shallow search below, extra randomness under 900', () => {
  assert.match(strength(1500).prep, /UCI_Elo value 1500/); assert.equal(strength(1500).lines, 1);
  const low = strength(400), mid = strength(1100);
  assert.match(low.prep, /Skill Level value 0/); assert.match(low.go, /depth 1 /); assert.equal(low.lines, 5); assert.equal(low.wild, 0.5);
  assert.match(mid.prep, /Skill Level value 3/); assert.match(mid.go, /depth 2 /); assert.equal(mid.wild, 0);
  assert.match(strength(1300).go, /depth 3 /);
});
