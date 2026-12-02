// Game review: Stockfish goes through the game once, every move gets a class, your three costliest moves
// become key moments with the reasons spelled out, and your mistakes become positions to practise.
import * as C from '../chess.js';
import * as G from '../game.js';
import * as I from '../insight.js';
import { h, plural, analyse, lineSan, state, app, alive, render, save, playArea } from '../ui.js';

const moveNo = (ply) => `${(ply >> 1) + 1}${ply % 2 ? '…' : '.'}`;
const lower = (s) => s.replace(/^./, (c) => c.toLowerCase());
export const MARK = { inaccuracy: '?!', mistake: '?', blunder: '??' };
export const LABEL = { book: 'Book', best: 'Best', good: 'Good', inaccuracy: 'Inaccuracy', mistake: 'Mistake', blunder: 'Blunder' };
export function positions(moves) {
  const ps = [C.parse(C.START)];
  for (const s of moves) ps.push(C.make(ps.at(-1), C.bySan(ps.at(-1), s)));
  return ps;
}

/* ---- analysis, once per game, in the background ---- */
const jobs = new Map();
export function analyseGame(game, onProgress) {
  if (game.review?.ev) return Promise.resolve(game.review);
  let job = jobs.get(game.id);
  if (!job) {
    job = { listeners: new Set() };
    jobs.set(game.id, job);
    job.promise = run(game, job).finally(() => jobs.delete(game.id));
  }
  if (onProgress) job.listeners.add(onProgress);
  return job.promise;
}
async function run(game, job) {
  const ps = positions(game.moves), ev = [], best = [], played = game.moves.map((s, i) => C.uci(C.bySan(ps[i], s)));
  for (const [i, p] of ps.entries()) {
    if (!C.legal(p).length) { ev.push(C.inCheck(p) ? (p.turn === 'w' ? -10000 : 10000) : 0); best.push(null); }
    else {
      const a = await analyse(p, 1, true), cp = G.cpOf(a.lines[0] || { cp: 0 });
      ev.push(p.turn === 'w' ? cp : -cp); best.push(a.best);
    }
    job.listeners.forEach((f) => f(i + 1));
  }
  const rv = G.assess({ ev, best, played, color: game.color, book: game.book });
  // A deeper look where it matters: key moments get the full line, mistakes and blunders become positions to practise.
  const pv = {};
  let cards = 0;
  const look = [...new Set([...rv.moments, ...rv.cls.map((c, i) => i).filter((i) => (rv.cls[i] === 'mistake' || rv.cls[i] === 'blunder') && (i % 2 === 0) === (game.color === 'w'))])];
  for (const i of look) {
    const a = await analyse(ps[i], 3);
    pv[i] = (a.lines[0]?.pv || []).slice(0, 8);
    if (rv.cls[i] !== 'mistake' && rv.cls[i] !== 'blunder') continue;
    const card = G.mistakeCard(ps[i], a.lines, { game: game.id, ply: i, played: game.moves[i] });
    if (card.answers.length && !G.accepts(card, game.moves[i]) && !state.positions[card.id]) { state.positions[card.id] = card; cards++; }
  }
  game.review = { ev, best, ...rv, pv, cards };
  save();
  return game.review;
}

/* ---- one key moment, explained ---- */
// Arrows for the board and paragraphs for the panel: what you played, what it allowed, what was better and why.
export function moment(game, i, ps = positions(game.moves)) {
  const rv = game.review, p = ps[i], played = C.bySan(p, game.moves[i]);
  const bestU = rv.pv[i]?.[0] || rv.best[i], best = bestU && C.byUci(p, bestU), bestSan = best && C.san(p, best);
  const after = ps[i + 1], reply = rv.best[i + 1] && C.byUci(after, rv.best[i + 1]);
  const s = (game.color === 'w' ? 1 : -1), drop = Math.round(G.winChance(s * rv.ev[i]) - G.winChance(s * rv.ev[i + 1]));
  const mine = I.explain(p, played).filter((f) => f.kind !== 'risk'), why = best ? I.explain(p, best) : [];
  const arrows = [...(best && bestSan !== game.moves[i] ? [{ ...best, cls: 'best', w: 16 }] : []), { ...played, cls: 'miss', w: 11 }, ...(reply ? [{ ...reply, cls: 'threat', w: 9 }] : [])];
  const nodes = [
    h('h3', {}, `${moveNo(i)} ${game.moves[i]}${MARK[rv.cls[i]] || ''}`, h('span', { class: `cls ${rv.cls[i]}` }, ` ${LABEL[rv.cls[i]]}`)),
    h('p', {}, `You played ${game.moves[i]}${mine.length ? `, which ${lower(I.sentence(mine, 2)).replace(/\.$/, '')}` : ''}. ${s * rv.ev[i + 1] <= -9000 && s * rv.ev[i] > -9000 ? 'It walks into a forced mate.' : `It cost about ${drop}% of your winning chances.`}`),
    reply ? h('p', {}, h('strong', {}, `It allows ${C.san(after, reply)}`), `: ${lower(I.sentence(I.explain(after, reply).filter((f) => f.kind !== 'risk'), 2) || 'a strong reply.')}`) : '',
    best ? h('p', {}, h('strong', {}, `Better was ${bestSan}`), `: ${lower(I.sentence(why) || 'a quiet move that keeps the position together.')}`) : '',
    rv.pv[i]?.length ? h('p', { class: 'small soft' }, `Stockfish’s line: ${lineSan(p, rv.pv[i], 6).join(' ')}`) : '',
  ];
  return { arrows, nodes };
}

/* ---- the graph: your winning chances, move by move ---- */
export function winGraph(game, at, pick) {
  const rv = game.review, n = rv.ev.length - 1, W = 600, H = 120, s = game.color === 'w' ? 1 : -1;
  const NS = 'http://www.w3.org/2000/svg', el = (t, a = {}) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); return e; };
  const x = (i) => (n ? (i / n) * W : 0), y = (v) => H - (v / 100) * H;
  const wc = rv.ev.map((v) => G.winChance(s * v));
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, class: 'graph', role: 'img', 'aria-label': `Your winning chances through the game, ending at ${Math.round(wc.at(-1))}%` });
  svg.append(el('line', { x1: 0, x2: W, y1: H / 2, y2: H / 2, class: 'mid' }));
  const pts = wc.map((v, i) => `${x(i)},${y(v)}`).join(' ');
  svg.append(el('polygon', { points: `0,${H} ${pts} ${W},${H}`, class: 'area' }), el('polyline', { points: pts, class: 'line' }));
  const cur = el('line', { x1: x(at), x2: x(at), y1: 0, y2: H, class: 'cur' });
  svg.append(cur);
  rv.cls.forEach((c, i) => { if (MARK[c] && (i % 2 === 0) === (game.color === 'w')) svg.append(el('circle', { cx: x(i + 1), cy: y(wc[i + 1]), r: c === 'inaccuracy' ? 4 : 5.5, class: `dot ${c}` })); });
  const tip = h('div', { class: 'tip', hidden: true });
  const wrap = h('div', { class: 'graphwrap' }, svg, tip);
  const near = (e) => { const b = svg.getBoundingClientRect(); return Math.max(0, Math.min(n, Math.round(((e.clientX - b.left) / b.width) * n))); };
  svg.addEventListener('pointermove', (e) => {
    const i = near(e), b = svg.getBoundingClientRect();
    tip.hidden = false;
    tip.textContent = i ? `${moveNo(i - 1)} ${game.moves[i - 1]}${MARK[rv.cls[i - 1]] || ''} · you ${Math.round(wc[i])}%` : `Start · you ${Math.round(wc[0])}%`;
    tip.style.left = `${Math.min(b.width - 140, Math.max(0, (x(i) / W) * b.width - 60))}px`;
  });
  svg.addEventListener('pointerleave', () => { tip.hidden = true; });
  svg.addEventListener('click', (e) => pick(near(e)));
  return { el: wrap, move: (i) => { cur.setAttribute('x1', x(i)); cur.setAttribute('x2', x(i)); } };
}

/* ---- the review page ---- */
export function reviewView() {
  const t = app.epoch, game = state.games.find((g) => g.id === app.arg) || state.games.at(-1);
  if (!game) return document.getElementById('main').replaceChildren(h('div', { class: 'stack' }, h('h1', {}, 'No games yet'), h('p', { class: 'soft' }, 'Play a game against Stockfish; its review appears here.'), h('div', {}, h('a', { href: '#play', style: 'color:var(--teal)' }, 'Play a game'))));
  const ps = positions(game.moves), rv = game.review;
  let at = game.moves.length, focus = null, flip = game.color === 'b';
  const { b, under, panel } = playArea(() => {}, flip);
  const detail = h('div', { class: 'says', hidden: true }), graph = rv?.ev ? winGraph(game, at, (i) => go(i)) : null;
  function go(i, f = null) {
    at = Math.max(0, Math.min(game.moves.length, i)); focus = f;
    const m = f != null ? moment(game, f, ps) : null;
    b.set({ pos: ps[at], last: at ? C.bySan(ps[at - 1], game.moves[at - 1]) : null, locked: true, flip, arrows: m ? m.arrows : [] });
    graph?.move(at);
    detail.hidden = !m; if (m) detail.replaceChildren(...m.nodes);
    under.replaceChildren(h('div', { class: 'row' },
      h('button', { onclick: () => go(0), disabled: !at, 'aria-label': 'Start' }, '⏮'), h('button', { onclick: () => go(at - 1), disabled: !at, 'aria-label': 'Back' }, '◀'),
      h('button', { onclick: () => go(at + 1), disabled: at >= game.moves.length, 'aria-label': 'Forward' }, '▶'), h('button', { onclick: () => go(game.moves.length), disabled: at >= game.moves.length, 'aria-label': 'End' }, '⏭'),
      h('button', { onclick: () => { flip = !flip; go(at, focus); } }, 'Flip')), moves());
  }
  const moves = () => h('div', { class: 'sheet' }, game.moves.map((s, i) => [
    i % 2 ? '' : h('span', { class: 'no' }, `${i / 2 + 1}.`),
    h('button', { onclick: () => go(i + 1), 'aria-current': i + 1 === at ? 'true' : null, class: rv?.cls ? `cls ${rv.cls[i]}` : '', title: rv?.cls ? LABEL[rv.cls[i]] : null }, s + (rv?.cls ? MARK[rv.cls[i]] || '' : '')),
  ]));
  const won = G.scoreFor(game.result, game.color), d = game.after - game.before;
  const head = h('div', { class: 'stack tight' },
    h('h1', {}, game.result === '1/2-1/2' ? `Draw by ${game.reason}` : won ? (game.reason === 'resignation' ? 'Stockfish resigned' : `You won by ${game.reason}`) : game.reason === 'resignation' ? 'You resigned' : `Stockfish won by ${game.reason}`),
    h('p', { class: 'soft' }, `${new Date(game.done || game.t).toLocaleDateString('en', { day: 'numeric', month: 'short' })} · you had ${game.color === 'w' ? 'White' : 'Black'} · Stockfish about ${game.elo}${game.opening ? ` · ${game.opening}` : ''} · rating ${d >= 0 ? '+' : '−'}${Math.abs(d)}`));
  if (!rv?.ev) {
    const bar = h('progress', { max: ps.length, value: 0, 'aria-label': 'Review progress' }), line = h('p', { class: 'soft' }, 'Stockfish is going through your game, about half a second per move…');
    panel.replaceChildren(head, h('div', { class: 'stack tight' }, line, bar));
    analyseGame(game, (i) => { if (alive(t)) bar.value = i; }).then(() => { if (alive(t)) render(); })
      .catch((e) => { if (alive(t)) line.replaceChildren(h('span', { class: 'bad' }, e.status === 501 ? 'Stockfish is not installed, so games cannot be reviewed.' : e.message), ' ', h('button', { onclick: render }, 'Try again')); });
    return go(at);
  }
  const keys = rv.moments.map((i) => h('li', {}, h('button', { class: 'moment', onclick: () => go(i, i) },
    h('strong', {}, `${moveNo(i)} ${game.moves[i]}${MARK[rv.cls[i]] || ''}`), h('span', { class: `cls ${rv.cls[i]}` }, LABEL[rv.cls[i]]))));
  panel.replaceChildren(head,
    h('p', {}, `Your accuracy ${rv.acc ?? '–'}%`, h('span', { class: 'soft' }, ` · ${rv.inaccuracies} ${rv.inaccuracies === 1 ? 'inaccuracy' : 'inaccuracies'}, ${plural(rv.mistakes, 'mistake')}, ${plural(rv.blunders, 'blunder')}`)),
    h('div', { class: 'stack tight' }, h('h3', {}, 'Your winning chances'), graph.el, h('p', { class: 'small soft' }, 'Above the middle line you were better. Dots mark your inaccuracies, mistakes and blunders. Click to jump there.')),
    h('div', { class: 'stack tight' }, h('h3', {}, 'Key moments'), keys.length ? h('ol', { class: 'moments' }, keys) : h('p', { class: 'soft' }, 'No costly moves after the opening. Well played.')),
    detail,
    rv.cards ? h('p', { class: 'small soft' }, `${plural(rv.cards, 'position')} from this game ${rv.cards === 1 ? 'is' : 'are'} now in your warm-up: you will be asked to find the better move.`) : '');
  go(rv.moments.length ? rv.moments[0] : at, rv.moments.length ? rv.moments[0] : null);
}
document.addEventListener('keydown', (e) => {
  if (app.view !== 'review' || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.metaKey || e.ctrlKey || e.altKey) return;
  const btn = document.querySelector(`[aria-label="${e.key === 'ArrowLeft' ? 'Back' : e.key === 'ArrowRight' ? 'Forward' : ''}"]`);
  if (btn && !btn.disabled) { e.preventDefault(); btn.click(); }
});
