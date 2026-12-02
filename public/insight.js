// Why a move is good or bad, read straight off the board. Plain facts, no engine needed.
import * as C from './chess.js';
import { VALUE } from './game.js';

export const NAME = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const CENTRE = ['d4', 'e4', 'd5', 'e5'].map(C.sq);
const HOME = { w: { n: [1, 6], b: [2, 5] }, b: { n: [57, 62], b: [58, 61] } };
const piece = (b, s) => b[s] && { t: b[s].toLowerCase(), c: C.colorOf(b[s]) };
const at = (s) => C.name(s);
const flip = (c) => (c === 'w' ? 'b' : 'w');
const list = (xs) => (xs.length < 3 ? xs.join(' and ') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);

// A piece is loose if the other side attacks it and it is undefended or attacked by something cheaper.
export function loose(b, s) {
  const p = piece(b, s);
  if (!p || p.t === 'k') return false;
  const att = C.attackers(b, s, flip(p.c));
  if (!att.length) return false;
  if (!C.attackers(b, s, p.c).length) return true;
  return att.some((a) => VALUE[b[a].toLowerCase()] < VALUE[p.t]);
}
export const hanging = (pos, color) => pos.b.map((_, s) => s).filter((s) => C.colorOf(pos.b[s]) === color && loose(pos.b, s));

// The same position with the other side to move, to ask "what are they threatening?". Null if in check.
export function nullMove(pos) {
  if (C.inCheck(pos)) return null;
  return { ...pos, turn: flip(pos.turn), ep: -1 };
}
const canCastle = (p, c) => C.legal({ ...p, turn: c, ep: -1 }).some((m) => m.castle);

// Facts about one move, most important first. Each is { kind, text }.
export function explain(pos, m) {
  const out = [], b = pos.b, me = pos.turn, them = flip(me), t = m.piece, q = C.make(pos, m), nb = q.b;
  const took = m.ep ? 'p' : b[m.to] && b[m.to].toLowerCase();
  if (!C.legal(q).length && C.inCheck(q)) return [{ kind: 'mate', text: 'checkmate' }];
  if (m.promo) out.push({ kind: 'promote', text: `promotes to a ${NAME[m.promo]}` });
  if (took) {
    const back = loose(nb, m.to) || (C.attackers(nb, m.to, them).length && !C.attackers(nb, m.to, me).length);
    const gain = VALUE[took] - (C.attackers(nb, m.to, them).length ? VALUE[t] : 0);
    out.push({ kind: 'capture', text: !C.attackers(nb, m.to, them).length ? `wins a ${NAME[took]}` : gain > 0 ? `takes a ${NAME[took]} and comes out ahead` : gain === 0 || !back ? `trades for the ${NAME[took]}` : `takes a ${NAME[took]} but can be won back` });
  }
  if (C.inCheck(q)) out.push({ kind: 'check', text: 'gives check' });
  if (m.castle) out.push({ kind: 'castle', text: 'castles: the king is safer and the rooks connect' });
  // Targets: enemy pieces the moved piece newly hits (or a line it opened newly hits) that are loose or worth more than the attacker.
  const fresh = (s) => (C.attackers(nb, s, me).includes(m.to) && !C.attackers(b, s, me).includes(m.from)) || (!C.attackers(b, s, me).length && C.attackers(nb, s, me).length);
  const targets = nb.map((_, s) => s).filter((s) => C.colorOf(nb[s]) === them && fresh(s) &&
    (nb[s].toLowerCase() === 'k' ? false : loose(nb, s) || C.attackers(nb, s, me).some((a) => VALUE[nb[a].toLowerCase()] < VALUE[nb[s].toLowerCase()])));
  const tn = targets.map((s) => `the ${NAME[nb[s].toLowerCase()]} on ${at(s)}`);
  if (targets.length + (C.inCheck(q) ? 1 : 0) >= 2) out.push({ kind: 'fork', text: `attacks ${list([...(C.inCheck(q) ? ['the king'] : []), ...tn])} at once` });
  else if (targets.length) out.push({ kind: 'attack', text: `attacks ${tn[0]}${!C.attackers(nb, targets[0], them).length ? ', which is undefended' : ''}` });
  // Rescue: the moved piece was loose, or another loose piece is now covered.
  if (!took && loose(b, m.from) && !loose(nb, m.to)) out.push({ kind: 'escape', text: `moves the attacked ${NAME[t]} to safety` });
  const saved = b.map((_, s) => s).filter((s) => s !== m.from && C.colorOf(b[s]) === me && loose(b, s) && nb[s] === b[s] && !loose(nb, s));
  if (saved.length) out.push({ kind: 'defend', text: `defends the ${NAME[b[saved[0]].toLowerCase()]} on ${at(saved[0])}` });
  if ((t === 'n' || t === 'b') && HOME[me][t].includes(m.from)) out.push({ kind: 'develop', text: `develops the ${NAME[t]}` });
  if (t === 'p' && CENTRE.includes(m.to)) out.push({ kind: 'centre', text: 'stakes a claim in the centre' });
  else if (t !== 'k' && !m.castle) {
    const ctl = CENTRE.filter((s) => C.attackers(nb, s, me).includes(m.to) && !C.attackers(b, s, me).includes(m.from));
    if (ctl.length) out.push({ kind: 'centre', text: `controls ${list(ctl.map(at))}` });
  }
  if (!m.castle && t !== 'k' && !canCastle(pos, me) && canCastle(q, me) && !C.inCheck(q)) out.push({ kind: 'prepare', text: 'clears the way to castle' });
  if (t === 'p') {
    const opened = b.map((_, s) => s).filter((s) => C.colorOf(b[s]) === me && 'bqr'.includes(b[s].toLowerCase()) && C.reach(nb, s).length >= C.reach(b, s).length + 3);
    if (opened.length) out.push({ kind: 'open', text: `opens a line for the ${NAME[b[opened[0]].toLowerCase()]}` });
  }
  if (loose(nb, m.to) && !C.inCheck(q)) out.push({ kind: 'risk', text: `leaves the ${NAME[m.promo || t]} on ${at(m.to)} open to capture` });
  const exposed = nb.map((_, s) => s).filter((s) => s !== m.to && C.colorOf(nb[s]) === me && loose(nb, s) && !loose(b, s));
  if (exposed.length) out.push({ kind: 'risk', text: `leaves the ${NAME[nb[exposed[0]].toLowerCase()]} on ${at(exposed[0])} undefended against attack` });
  return out;
}
// One readable sentence from the facts, capitalised.
export function sentence(facts, max = 3) {
  const s = facts.slice(0, max).map((f) => f.text).join(', ');
  return s ? s[0].toUpperCase() + s.slice(1) + '.' : '';
}
