// Small chess rules engine: FEN, legal moves, SAN. Squares are 0..63, a1 = 0.
export const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const N = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const ORTHO = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const ALL = [...DIAG, ...ORTHO];

export const name = (s) => 'abcdefgh'[s & 7] + ((s >> 3) + 1);
export const sq = (n) => n.charCodeAt(0) - 97 + (n.charCodeAt(1) - 49) * 8;
export const colorOf = (p) => (!p ? null : p < 'a' ? 'w' : 'b');
const on = (f, r) => f >= 0 && f < 8 && r >= 0 && r < 8;
const flip = (c) => (c === 'w' ? 'b' : 'w');

export function parse(fen) {
  const [rows, turn, castle, ep, half, full] = fen.split(' ');
  const b = Array(64).fill(null);
  rows.split('/').forEach((row, i) => {
    let f = 0;
    for (const ch of row) {
      if (ch >= '1' && ch <= '8') f += +ch;
      else b[(7 - i) * 8 + f++] = ch;
    }
  });
  return { b, turn, castle: castle === '-' ? '' : castle, ep: ep && ep !== '-' ? sq(ep) : -1, half: +half || 0, full: +full || 1 };
}

export function fen(p) {
  const rows = [];
  for (let r = 7; r >= 0; r--) {
    let s = '', gap = 0;
    for (let f = 0; f < 8; f++) {
      const x = p.b[r * 8 + f];
      if (!x) gap++;
      else { s += (gap || '') + x; gap = 0; }
    }
    rows.push(s + (gap || ''));
  }
  return `${rows.join('/')} ${p.turn} ${p.castle || '-'} ${p.ep < 0 ? '-' : name(p.ep)} ${p.half} ${p.full}`;
}

// Identity of a position for transpositions: en passant only counts if it can be played.
export function key(p) {
  const ep = p.ep >= 0 && legal(p).some((m) => m.ep);
  return fen(ep ? p : { ...p, ep: -1 }).split(' ').slice(0, 4).join(' ');
}

export function attacked(b, s, by) {
  const f = s & 7, r = s >> 3, is = (ff, rr, t) => {
    if (!on(ff, rr)) return false;
    const x = b[rr * 8 + ff];
    return x && colorOf(x) === by && t.includes(x.toLowerCase());
  };
  const pr = by === 'w' ? r - 1 : r + 1;
  if (is(f - 1, pr, 'p') || is(f + 1, pr, 'p')) return true;
  if (N.some(([a, c]) => is(f + a, r + c, 'n'))) return true;
  if (ALL.some(([a, c]) => is(f + a, r + c, 'k'))) return true;
  for (const [dirs, t] of [[DIAG, 'bq'], [ORTHO, 'rq']]) {
    for (const [a, c] of dirs) {
      let ff = f + a, rr = r + c;
      while (on(ff, rr)) {
        if (b[rr * 8 + ff]) { if (is(ff, rr, t)) return true; break; }
        ff += a; rr += c;
      }
    }
  }
  return false;
}

// Squares holding a piece of colour `by` that attacks square s (pins are ignored).
export function attackers(b, s, by) {
  const out = [], f = s & 7, r = s >> 3;
  const at = (ff, rr, t) => { if (!on(ff, rr)) return; const i = rr * 8 + ff, x = b[i]; if (x && colorOf(x) === by && t.includes(x.toLowerCase())) out.push(i); };
  const pr = by === 'w' ? r - 1 : r + 1;
  at(f - 1, pr, 'p'); at(f + 1, pr, 'p');
  N.forEach(([a, c]) => at(f + a, r + c, 'n'));
  ALL.forEach(([a, c]) => at(f + a, r + c, 'k'));
  for (const [dirs, t] of [[DIAG, 'bq'], [ORTHO, 'rq']]) {
    for (const [a, c] of dirs) {
      let ff = f + a, rr = r + c;
      while (on(ff, rr)) { if (b[rr * 8 + ff]) { at(ff, rr, t); break; } ff += a; rr += c; }
    }
  }
  return out;
}
// Squares a piece on s reaches (attacks or can move to along its lines), for "opens a line".
export function reach(b, s) {
  const p = b[s]; if (!p) return [];
  const t = p.toLowerCase(), f = s & 7, r = s >> 3, out = [];
  const dirs = t === 'b' ? DIAG : t === 'r' ? ORTHO : t === 'q' ? ALL : null;
  if (!dirs) return out;
  for (const [a, c] of dirs) { let ff = f + a, rr = r + c; while (on(ff, rr)) { const i = rr * 8 + ff; out.push(i); if (b[i]) break; ff += a; rr += c; } }
  return out;
}
const kingSq = (p, c) => p.b.indexOf(c === 'w' ? 'K' : 'k');
export const inCheck = (p) => attacked(p.b, kingSq(p, p.turn), flip(p.turn));

function pseudo(p) {
  const out = [], { b, turn } = p, them = flip(turn);
  for (let s = 0; s < 64; s++) {
    const pc = b[s];
    if (colorOf(pc) !== turn) continue;
    const f = s & 7, r = s >> 3, t = pc.toLowerCase();
    const add = (to, x = {}) => out.push({ from: s, to, piece: t, capture: !!b[to] || !!x.ep, ...x });
    if (t === 'p') {
      const d = turn === 'w' ? 1 : -1, last = turn === 'w' ? 7 : 0, home = turn === 'w' ? 1 : 6;
      const push = (to, x) => ((to >> 3) === last ? 'qrbn'.split('').forEach((promo) => add(to, { promo })) : add(to, x));
      if (!b[s + 8 * d]) {
        push(s + 8 * d);
        if (r === home && !b[s + 16 * d]) add(s + 16 * d, { dbl: true });
      }
      for (const df of [-1, 1]) {
        if (!on(f + df, r + d)) continue;
        const to = s + 8 * d + df;
        if (b[to] && colorOf(b[to]) === them) push(to);
        else if (to === p.ep && !b[to]) add(to, { ep: true });
      }
    } else if (t === 'n' || t === 'k') {
      for (const [a, c] of t === 'n' ? N : ALL) {
        if (!on(f + a, r + c)) continue;
        const to = (r + c) * 8 + f + a;
        if (colorOf(b[to]) !== turn) add(to);
      }
      if (t === 'k') {
        const base = turn === 'w' ? 0 : 56, K = turn === 'w' ? 'K' : 'k', Q = turn === 'w' ? 'Q' : 'q';
        if (s === base + 4 && !attacked(b, s, them)) {
          if (p.castle.includes(K) && !b[base + 5] && !b[base + 6] && !attacked(b, base + 5, them)) add(base + 6, { castle: 'K' });
          if (p.castle.includes(Q) && !b[base + 3] && !b[base + 2] && !b[base + 1] && !attacked(b, base + 3, them)) add(base + 2, { castle: 'Q' });
        }
      }
    } else {
      for (const [a, c] of t === 'b' ? DIAG : t === 'r' ? ORTHO : ALL) {
        let ff = f + a, rr = r + c;
        while (on(ff, rr)) {
          const to = rr * 8 + ff;
          if (b[to]) { if (colorOf(b[to]) === them) add(to); break; }
          add(to); ff += a; rr += c;
        }
      }
    }
  }
  return out;
}

const ROOK_HOME = { 0: 'Q', 7: 'K', 56: 'q', 63: 'k' };
export function make(p, m) {
  const b = p.b.slice(), pc = b[m.from], w = p.turn === 'w';
  let castle = p.castle;
  b[m.from] = null;
  b[m.to] = m.promo ? (w ? m.promo.toUpperCase() : m.promo) : pc;
  if (m.ep) b[m.to + (w ? -8 : 8)] = null;
  if (m.castle) {
    const base = w ? 0 : 56, [rf, rt] = m.castle === 'K' ? [7, 5] : [0, 3];
    b[base + rt] = b[base + rf]; b[base + rf] = null;
  }
  if (m.piece === 'k') castle = castle.replace(w ? /[KQ]/g : /[kq]/g, '');
  for (const s of [m.from, m.to]) if (ROOK_HOME[s]) castle = castle.replace(ROOK_HOME[s], '');
  return {
    b, turn: flip(p.turn), castle, ep: m.dbl ? (m.from + m.to) / 2 : -1,
    half: m.piece === 'p' || m.capture ? 0 : p.half + 1, full: p.full + (w ? 0 : 1),
  };
}

export const legal = (p) => pseudo(p).filter((m) => {
  const q = make(p, m);
  return !attacked(q.b, kingSq(q, p.turn), q.turn);
});

export const uci = (m) => name(m.from) + name(m.to) + (m.promo || '');

export function san(p, m, moves = legal(p)) {
  let s;
  if (m.castle) s = m.castle === 'K' ? 'O-O' : 'O-O-O';
  else if (m.piece === 'p') s = (m.capture ? name(m.from)[0] + 'x' : '') + name(m.to) + (m.promo ? '=' + m.promo.toUpperCase() : '');
  else {
    const rivals = moves.filter((o) => o.piece === m.piece && o.to === m.to && o.from !== m.from);
    let d = '';
    if (rivals.length) {
      const sameF = rivals.some((o) => (o.from & 7) === (m.from & 7)), sameR = rivals.some((o) => (o.from >> 3) === (m.from >> 3));
      d = !sameF ? name(m.from)[0] : !sameR ? name(m.from)[1] : name(m.from);
    }
    s = m.piece.toUpperCase() + d + (m.capture ? 'x' : '') + name(m.to);
  }
  const q = make(p, m);
  return s + (inCheck(q) ? (legal(q).length ? '+' : '#') : '');
}

const bare = (s) => s.replace(/[+#!?]/g, '').replace(/0/g, 'O');
// Finds a move by SAN. The database writes castling as king-takes-rook, so SAN is the safe join.
export function bySan(p, text) {
  const ms = legal(p), t = bare(text.trim());
  return ms.find((m) => bare(san(p, m, ms)) === t) || null;
}
export const byUci = (p, u) => legal(p).find((m) => uci(m) === u) || null;

export function play(sans, from = START) {
  let p = parse(from);
  for (const s of sans) {
    const m = bySan(p, s);
    if (!m) throw new Error(`Illegal move ${s}`);
    p = make(p, m);
  }
  return p;
}
