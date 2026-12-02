// Trainer logic with no DOM: repertoires, scheduling, and database-driven line building.
import * as C from './chess.js';

export const DAY = 864e5;
export const keyOf = (sans) => C.key(C.play(sans));
export const total = (d) => d.white + d.draws + d.black;
export const score = (d, color) => { const n = total(d); return n ? ((color === 'w' ? d.white : d.black) + d.draws / 2) / n : 0.5; };

// rating: practice rating against the engine; games: finished games; positions: mistakes to practise; live: a game in progress.
export const blank = () => ({ rev: 0, reps: [], cards: {}, notes: {}, log: {}, faced: {}, plans: {}, rating: null, games: [], positions: {}, live: null });
export const newRep = (name, color, start = []) => ({ id: Math.random().toString(36).slice(2, 10), name, color, start, tree: {} });

// A repertoire maps position -> moves in SAN. Your turn holds one move; the opponent's holds many.
export function addMove(rep, pos, san) {
  const k = C.key(pos);
  const mine = pos.turn === rep.color;
  if (mine) rep.tree[k] = [san];
  else if (!(rep.tree[k] ||= []).includes(san)) rep.tree[k].push(san);
}
export function addLine(rep, sans) {
  let p = C.parse(C.START);
  for (const s of sans) { addMove(rep, p, s); p = C.make(p, C.bySan(p, s)); }
}
export function removeMove(rep, pos, san) {
  const k = C.key(pos);
  rep.tree[k] = (rep.tree[k] || []).filter((s) => s !== san);
  if (!rep.tree[k].length) delete rep.tree[k];
  prune(rep);
}
export function prune(rep) {
  const live = new Set(walk(rep).map((n) => n.key));
  for (const k of Object.keys(rep.tree)) if (!live.has(k)) delete rep.tree[k];
}

// Every reachable position once, by the shortest path to it.
export function walk(rep) {
  const out = [], seen = new Set(), queue = [{ path: [], pos: C.parse(C.START) }];
  while (queue.length) {
    const { path, pos } = queue.shift(), key = C.key(pos);
    if (seen.has(key)) continue;
    seen.add(key);
    const moves = rep.tree[key] || [];
    out.push({ key, path, pos, moves, mine: pos.turn === rep.color });
    for (const s of moves) {
      const m = C.bySan(pos, s);
      if (m) queue.push({ path: [...path, s], pos: C.make(pos, m) });
    }
  }
  return out;
}
// Positions where it is your move and you have an answer. Each one is a memory card.
export const cardsOf = (rep) => walk(rep).filter((n) => n.mine && n.moves.length)
  .map((n) => ({ id: `${rep.id}|${n.key}`, rep, key: n.key, path: n.path, san: n.moves[0] }));

/* ---- spaced repetition ---- */
export function grade(card, ok, now = Date.now()) {
  const c = card ? { ...card } : { ivl: 0, ease: 2.4, reps: 0, lapses: 0 };
  c.seen = now;
  if (ok) {
    // An early look at a card that is not due confirms it, but does not stretch its interval.
    if (card && card.due > now && card.reps > 0) return c;
    c.reps++;
    c.ivl = c.reps === 1 ? 1 : c.reps === 2 ? 3 : Math.min(240, Math.round(c.ivl * c.ease));
    c.ease = Math.min(2.8, c.ease + 0.03);
    c.due = now + c.ivl * DAY;
  } else {
    c.lapses++; c.reps = 0;
    c.ivl = 0;
    c.ease = Math.max(1.4, c.ease - 0.2);
    c.due = now + 5 * 60000;
  }
  return c;
}
export const stage = (c) => (!c ? 'new' : c.reps === 0 ? 'shaky' : c.ivl >= 21 ? 'solid' : 'learning');
// A card belongs to a move: changing your answer starts it over.
export const getCard = (state, card) => { const c = state.cards[card.id]; return c && c.san === card.san ? c : null; };
export function record(state, card, ok, now = Date.now()) {
  state.cards[card.id] = { ...grade(getCard(state, card), ok, now), san: card.san };
  const d = dayKey(now), l = (state.log[d] ||= [0, 0]);
  l[0]++; if (ok) l[1]++;
}
export const dayKey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const due = (state, reps, now = Date.now()) => reps.flatMap(cardsOf)
  .filter((c) => { const s = getCard(state, c); return s && s.due <= now; })
  .sort((a, b) => getCard(state, a).due - getCard(state, b).due);
export const fresh = (state, reps) => reps.flatMap(cardsOf).filter((c) => !getCard(state, c));
export function summary(state, rep) {
  const n = { new: 0, shaky: 0, learning: 0, solid: 0, due: 0, total: 0 }, now = Date.now();
  for (const c of cardsOf(rep)) { const s = getCard(state, c); n[stage(s)]++; n.total++; if (s && s.due <= now) n.due++; }
  return n;
}
export function streak(log, now = Date.now()) {
  const d = new Date(now); d.setHours(12);
  if (!log[dayKey(d)]) d.setDate(d.getDate() - 1);
  let n = 0;
  while (log[dayKey(d)]) { n++; d.setDate(d.getDate() - 1); }
  return n;
}

/* ---- database ---- */
// Share of each move, joined to legal moves by SAN.
export function table(pos, db) {
  const n = total(db) || 1, ms = C.legal(pos);
  return db.moves.map((x) => ({ ...x, n: total(x), share: total(x) / n, score: score(x, pos.turn), m: C.bySan(pos, x.san) }))
    .filter((x) => x.m).map((x) => ({ ...x, san: C.san(pos, x.m, ms) }));
}
// How a move choice sits in master practice.
export function verdict(t, san) {
  const x = t.find((r) => r.san.replace(/[+#]/g, '') === san.replace(/[+#]/g, ''));
  if (!x) return { kind: 'novel', n: 0, share: 0 };
  const rank = t.indexOf(x);
  return { kind: rank === 0 || x.share >= 0.25 ? 'main' : x.share >= 0.08 ? 'playable' : 'rare', ...x };
}
export function pickOwn(rows, style) {
  if (!rows.length) return null;
  if (style === 'main') return rows[0];
  // "score": best result among established moves, shrunk toward 50% so small samples cannot win on luck.
  const ok = rows.filter((r) => r.share >= 0.1 && r.n >= 100);
  const adj = (r) => (r.score * r.n + 0.5 * 300) / (r.n + 300);
  return (ok.length ? ok : rows.slice(0, 1)).reduce((a, b) => (adj(b) > adj(a) ? b : a));
}

// Grows a repertoire best-first, so the replies you are most likely to face come first.
export async function grow(rep, fetchDb, { from = [], size = 20, style = 'main', maxPly = 24, minShare = 0.05, minGames = 40, onAdd = () => {}, cancelled = () => false } = {}) {
  let added = 0;
  const seen = new Set(), queue = [{ path: from, prob: 1, via: null }];
  addLineKeeping(rep, from);
  while (queue.length && added < size && !cancelled()) {
    queue.sort((a, b) => b.prob - a.prob);
    const { path, prob, via } = queue.shift(), pos = C.play(path), key = C.key(pos);
    if (seen.has(key) || path.length >= from.length + maxPly) continue;
    seen.add(key);
    const db = await fetchDb(pos);
    if (total(db) < minGames) continue;
    const rows = table(pos, db);
    if (pos.turn === rep.color) {
      const have = rep.tree[key]?.[0], san = have || pickOwn(rows, style)?.san;
      if (!san) continue;
      if (via) addMove(rep, via.pos, via.san); // only keep an opponent move once it has an answer
      if (!have) { addMove(rep, pos, san); added++; onAdd(added, [...path, san], db); }
      // Depth costs a little, so a common sidestep gets an answer before one line runs very deep.
      queue.push({ path: [...path, san], prob: prob * 0.8, via: null });
    } else {
      for (const r of rows.filter((r) => r.share >= minShare)) queue.push({ path: [...path, r.san], prob: prob * r.share, via: { pos, san: r.san } });
      for (const s of rep.tree[key] || []) if (!rows.some((r) => r.san === s && r.share >= minShare)) queue.push({ path: [...path, s], prob: prob * 0.01, via: null });
    }
  }
  return added;
}
// Lays down the starting line without overwriting an answer you already chose.
export function addLineKeeping(rep, sans) {
  let p = C.parse(C.START);
  for (const s of sans) {
    const have = rep.tree[C.key(p)];
    if (p.turn === rep.color && have && have[0] !== s) throw new Error(`This repertoire already plays ${have[0]} where the line plays ${s}. Use a separate repertoire for it.`);
    addMove(rep, p, s); p = C.make(p, C.bySan(p, s));
  }
}
// Replies you have no answer to, ranked by how often they come up.
export async function gaps(rep, fetchDb, { limit = 8, budget = 40, minProb = 0.01, cancelled = () => false } = {}) {
  const out = [], seen = new Set(), queue = [{ path: [], prob: 1 }];
  let spent = 0;
  while (queue.length && spent < budget && !cancelled()) {
    queue.sort((a, b) => b.prob - a.prob);
    const { path, prob } = queue.shift(), pos = C.play(path), key = C.key(pos);
    if (seen.has(key) || prob < minProb) continue;
    seen.add(key);
    const moves = rep.tree[key] || [];
    if (pos.turn === rep.color) {
      if (moves.length) queue.push({ path: [...path, moves[0]], prob });
      continue;
    }
    // On the way to the starting position the opponent's move is a given.
    if (path.length < rep.start.length && path.every((s, i) => s === rep.start[i])) { queue.push({ path: rep.start.slice(0, path.length + 1), prob }); continue; }
    if (!moves.length) continue;
    const db = await fetchDb(pos); spent++;
    if (total(db) < 40) continue;
    for (const r of table(pos, db)) {
      const p = prob * r.share, after = [...path, r.san];
      const answered = moves.some((s) => s.replace(/[+#]/g, '') === r.san.replace(/[+#]/g, '')) || rep.tree[C.key(C.play(after))]?.length;
      if (answered) queue.push({ path: after, prob: p });
      else if (p >= minProb && r.share >= 0.03) out.push({ path: after, prob: p, n: r.n, opening: r.opening });
    }
  }
  return out.sort((a, b) => b.prob - a.prob).slice(0, limit);
}

/* ---- play mode ---- */
// Chooses the opponent's reply. Common master moves come up more, but every time you face a reply
// it becomes less likely, and replies whose answer you are shaky on become more likely.
export function chooseReply(state, rep, pos, rows, { prepared = false, rng = Math.random } = {}) {
  const key = C.key(pos), have = rep.tree[key] || [], faced = state.faced?.[`${rep.id}|${key}`] || {};
  const all = rows.filter((r) => r.share >= 0.03 || have.includes(r.san)).map((r) => ({ san: r.san, share: Math.max(r.share, 0.02) }));
  for (const s of have) if (!all.some((r) => r.san === s)) all.push({ san: s, share: 0.02 });
  let pool = prepared ? all.filter((r) => have.includes(r.san)) : all;
  if (!pool.length) pool = all;
  if (!pool.length) return null;
  const weigh = (r) => {
    const next = C.make(pos, C.bySan(pos, r.san)), ans = rep.tree[C.key(next)]?.[0];
    const card = ans && getCard(state, { id: `${rep.id}|${C.key(next)}`, san: ans });
    const need = ans && (!card || card.reps === 0) ? 2 : card?.due <= Date.now() ? 1.6 : 1;
    return (Math.sqrt(r.share) * need) / (1 + (faced[r.san] || 0)) ** 1.5;
  };
  const ws = pool.map(weigh);
  let x = rng() * ws.reduce((a, b) => a + b, 0);
  return (pool.find((_, i) => (x -= ws[i]) <= 0) || pool[pool.length - 1]).san;
}
export function markFaced(state, rep, pos, san) {
  const f = ((state.faced ||= {})[`${rep.id}|${C.key(pos)}`] ||= {});
  f[san] = (f[san] || 0) + 1;
}

/* ---- lines ---- */
export function leaves(rep) {
  const out = [];
  const go = (pos, path, seen) => {
    const k = C.key(pos), moves = seen.has(k) ? [] : rep.tree[k] || [];
    if (!moves.length) { if (path.length) out.push(path); return; }
    for (const s of moves) go(C.make(pos, C.bySan(pos, s)), [...path, s], new Set(seen).add(k));
  };
  go(C.parse(C.START), [], new Set());
  return out;
}
// The next line worth learning, cut after `cap` new moves so a session stays small.
export function nextLine(state, rep, cap = 4) {
  let best = null;
  const cards = new Map(cardsOf(rep).map((c) => [c.key, c]));
  for (const line of leaves(rep)) {
    let p = C.parse(C.START), news = 0, end = 0, first = -1;
    for (let i = 0; i < line.length; i++) {
      const c = p.turn === rep.color && cards.get(C.key(p));
      if (c && !getCard(state, c)) { if (news === cap) break; news++; end = i + 1; if (first < 0) first = i; }
      p = C.make(p, C.bySan(p, line[i]));
    }
    // Earliest unlearned move first: learn trunks before branches.
    if (news && (!best || first < best.first || (first === best.first && news > best.news))) best = { path: line.slice(0, end), news, first };
  }
  return best;
}
export const numbered = (sans) => sans.map((s, i) => (i % 2 ? s : `${i / 2 + 1}. ${s}`)).join(' ');

// Numbers moves that start partway through a game; `n` is how many plies came before.
export const numberedFrom = (n, sans) => sans.map((s, i) => { const k = n + i; return k % 2 ? (i ? s : `${(k - 1) / 2 + 1}… ${s}`) : `${k / 2 + 1}. ${s}`; }).join(' ');

/* ---- fading help ---- */
// How much help a position gets. It fades as the card matures:
// teach (arrow and full idea) → hint (piece marked, idea after) → cue (help on request, one line after) → none.
export function helpLevel(c) {
  if (!c) return 'teach';
  if (c.reps === 0) return 'hint';
  if (c.reps < 3) return 'cue';
  return 'none';
}

/* ---- plans ---- */
// A plan card belongs to the end of a line, once every move on the way has been learned.
export const planCard = (rep, path) => ({ id: `${rep.id}|plan|${keyOf(path)}`, rep, key: keyOf(path), path, san: 'plan' });
export function planCards(state, rep) {
  const learned = new Set(cardsOf(rep).filter((c) => getCard(state, c)).map((c) => c.key));
  return leaves(rep).filter((l) => {
    let p = C.parse(C.START);
    for (const s of l) { if (p.turn === rep.color && !learned.has(C.key(p))) return false; p = C.make(p, C.bySan(p, s)); }
    return true;
  }).map((l) => planCard(rep, l)).filter((c, i, all) => all.findIndex((x) => x.key === c.key) === i); // transposed lines share one plan
}
export const duePlans = (state, reps, now = Date.now()) => reps.flatMap((r) => planCards(state, r))
  .filter((c) => { const s = getCard(state, c); return s && s.due <= now; });

const PIECE = { n: 'Knight', b: 'Bishop', r: 'Rook', q: 'Queen', k: 'King', p: 'Pawn' };
// Follows the most played master move from the end of a line, then reads the plan out of it.
export async function planFrom(path, fetchDb, { plies = 14, minGames = 30 } = {}) {
  const start = C.play(path), cont = [];
  let p = start, games = 0;
  for (let i = 0; i < plies; i++) {
    const db = await fetchDb(p), n = total(db);
    if (n < minGames) break;
    if (!i) games = n;
    const row = table(p, db)[0];
    if (!row) break;
    cont.push(row.san); p = C.make(p, row.m);
  }
  return { games, cont, ...describe(start, cont, path.length) };
}
export function describe(start, cont, offset = 0) {
  const out = { breaks: { w: [], b: [] }, castle: { w: null, b: null }, routes: { w: [], b: [] }, trades: [] };
  for (const c of ['w', 'b']) {
    const k = start.b.indexOf(c === 'w' ? 'K' : 'k'), f = k & 7;
    if ((k >> 3) === (c === 'w' ? 0 : 7) && (f === 6 || f === 2)) out.castle[c] = { side: f === 6 ? 'short' : 'long', done: true };
  }
  const where = new Map();
  let p = start;
  cont.forEach((s, i) => {
    const m = C.bySan(p, s), c = p.turn, label = numberedFrom(offset + i, [s]);
    const took = m.ep ? 'p' : p.b[m.to]?.toLowerCase();
    const route = where.get(m.from) || { piece: m.piece, color: c, squares: [m.from] };
    where.delete(m.from); where.delete(m.to);
    route.squares.push(m.to); where.set(m.to, route);
    if (m.castle) {
      out.castle[c] = { side: m.castle === 'K' ? 'short' : 'long', label };
      const rook = m.castle === 'K' ? [m.from + 3, m.from + 1] : [m.from - 4, m.from - 1];
      const r = where.get(rook[0]) || { piece: 'r', color: c, squares: [rook[0]] };
      where.delete(rook[0]); r.squares.push(rook[1]); where.set(rook[1], r);
    }
    const q = C.make(p, m);
    if (m.piece === 'p' && out.breaks[c].length < 2) {
      const d = c === 'w' ? 8 : -8, enemy = c === 'w' ? 'p' : 'P';
      const contact = [-1, 1].some((df) => { const f = (m.to & 7) + df, s2 = m.to + d + df; return f >= 0 && f < 8 && q.b[s2] === enemy; });
      if (took === 'p' || contact) out.breaks[c].push(label);
    }
    if (took && took !== 'p' && out.trades.length < 3) out.trades.push({ label, text: `${PIECE[m.piece].toLowerCase()} takes ${PIECE[took].toLowerCase()}` });
    p = q;
  });
  for (const r of where.values()) if (r.squares.length >= 3 && r.piece !== 'p' && r.piece !== 'k') out.routes[r.color].push(`${PIECE[r.piece]} ${r.squares.map(C.name).join('–')}`);
  return out;
}

/* ---- PGN ---- */
export const toPgn = (rep) => leaves(rep).map((l, i) => `[Event "${rep.name.replace(/["\\]/g, '')}"]\n[Round "${i + 1}"]\n[Result "*"]\n\n${numbered(l)} *\n`).join('\n');
export function fromPgn(text) {
  const games = [];
  const body = text.replace(/\{[^}]*\}/g, ' ').replace(/;[^\n]*/g, ' ');
  for (const chunk of body.split(/(?=\[Event )/)) {
    const toks = chunk.replace(/^\s*\[[^\]]*\]\s*$/gm, ' ').replace(/[()]/g, ' $& ').split(/\s+/).filter(Boolean);
    const stack = []; let line = [];
    const flush = () => { if (line.length) games.push(line); };
    for (let t of toks) {
      if (t === '(') { stack.push(line); line = line.slice(0, -1); continue; }
      if (t === ')') { flush(); line = stack.pop() || []; continue; }
      if (/^(1-0|0-1|1\/2-1\/2|\*)$/.test(t)) { flush(); line = []; continue; }
      t = t.replace(/^\d+\.+/, '').replace(/[!?]+$/, '');
      if (!t || t.startsWith('$')) continue;
      const p = C.play(line), m = C.bySan(p, t);
      if (!m) throw new Error(`Could not read the move “${t}” after ${numbered(line) || 'the start'}.`);
      line = [...line, C.san(p, m)];
    }
    flush();
  }
  return games;
}
