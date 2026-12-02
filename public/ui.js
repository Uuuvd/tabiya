import * as C from './chess.js';
import * as K from './core.js';
import * as G from './game.js';
import { Board } from './board.js';

// Shared by every view: DOM helper, server calls, saved state, the board area and the engine meter.

/* ---- tiny DOM helper ---- */
export function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else if (k === 'style') e.style.cssText = v;
    else if (k in e && !['list', 'form'].includes(k)) e[k] = v;
    else e.setAttribute(k, v);
  }
  e.append(...kids.flat(9).filter((x) => x != null && x !== false));
  return e;
}
export const $ = (id) => document.getElementById(id);
export const pct = (x) => (x >= 0.1 ? Math.round(x * 100) : x >= 0.01 ? (x * 100).toFixed(1) : '<1') + '%';
export const num = (n) => n.toLocaleString('en');
export const plural = (n, w) => `${num(n)} ${w}${n === 1 ? '' : 's'}`;
export const side = (c) => (c === 'w' ? 'White' : 'Black');
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export const clean = (s) => s.replace(/[+#]/g, '');

/* ---- server ---- */
export const VERSION = 2; // must match the server's; a mismatch means the server was started before an update
const OUTDATED = 'Tabiya was updated, but the program serving this page is still the old one, so it does not know this request. Restart Tabiya.';
async function call(path, params, init) {
  let r;
  try { r = await fetch(`/api/${path}${params ? `?${new URLSearchParams(params)}` : ''}`, init); }
  catch { throw Object.assign(new Error('The Tabiya server has stopped. Open “Start Tabiya.command” again.'), { status: 0, down: true }); }
  const j = await r.json().catch(() => ({}));
  // An API route the server does not have: it is older than these pages.
  if (r.status === 404 || r.status === 405) throw Object.assign(new Error(OUTDATED), { status: r.status, outdated: true });
  if (!r.ok) throw Object.assign(new Error(j.error || `The server answered ${r.status}.`), { status: r.status });
  return j;
}
export const api = (path, params) => call(path, params);
export const post = (path) => call(path, null, { method: 'POST' });
export const health = () => call('health').catch((e) => ({ outdated: !!e.outdated, down: !!e.down }));
export const restartEngine = () => post('engine/restart');
// The whole program, so an update takes effect. Waits for it to come back, then reloads the page.
export async function restartApp() {
  await post('restart');
  await wait(800);
  for (let i = 0; i < 40; i++) { const x = await health(); if (x.version) return location.reload(); await wait(500); }
  throw new Error('Tabiya did not come back. Open “Start Tabiya.command” again.');
}
// What to show when Stockfish fails: the reason and the button that fixes it.
export function engineHelp(e, retry) {
  const box = h('div', { class: 'stack tight' }), msg = h('p', { class: 'bad' }, e.message);
  if (e.outdated) {
    const btn = h('button', { class: 'main', onclick: async () => { btn.disabled = true; try { await restartApp(); } catch (x) { msg.textContent = x.outdated ? 'This copy of Tabiya is too old to restart itself. Close its Terminal window, then double-click “Start Tabiya.command”.' : x.message; } } }, 'Restart Tabiya');
    box.append(msg, h('div', { class: 'row' }, btn));
    return box;
  }
  const again = h('button', { class: 'main', onclick: async () => {
    again.disabled = true; again.textContent = 'Restarting Stockfish…';
    try { await restartEngine(); box.remove(); retry?.(); }
    catch (x) { msg.textContent = x.message; again.disabled = false; again.textContent = 'Restart engine'; }
  } }, 'Restart engine');
  box.append(msg, h('div', { class: 'row' }, again, retry && e.status !== 501 ? h('button', { onclick: () => { box.remove(); retry(); } }, 'Try again') : ''));
  return box;
}
// Once per page load: is the server as new as these pages, and is Stockfish there?
export async function checkServer() {
  const x = await health(), b = $('banner');
  if (x.down) return;
  const old = x.outdated || x.version !== VERSION;
  const missing = !old && x.analyst?.missing;
  if (!old && !missing) { b.hidden = true; return; }
  const btn = h('button', { onclick: async () => {
    btn.disabled = true;
    try { if (old) await restartApp(); else { await restartEngine(); b.hidden = true; } }
    catch (e) { b.firstChild.textContent = old && e.outdated ? 'This copy of Tabiya is too old to restart itself. Close its Terminal window, then double-click “Start Tabiya.command”.' : e.message; btn.disabled = false; }
  } }, old ? 'Restart Tabiya' : 'Restart engine');
  b.replaceChildren(h('span', {}, old ? 'Tabiya was updated while it was running. Restart it to use the new version.' : 'Stockfish was not found, so games, the coach and reviews are off. Install it (brew install stockfish), then restart the engine.'), btn);
  b.hidden = false;
}
export const normal = (pos) => { const k = C.key(pos); return `${k} ${pos.half} ${pos.full}`; };
const memo = new Map();
export function masters(pos) {
  const k = C.key(pos);
  if (!memo.has(k)) memo.set(k, api('masters', { fen: normal(pos) }).catch((e) => { memo.delete(k); throw e; }));
  return memo.get(k);
}
export const theory = (path) => api('theory', { moves: path.map(clean).join(',') });
// Centipawns from White's point of view; mates become large numbers.
export async function evalWhite(pos) {
  const e = await api('eval', { fen: normal(pos) });
  const v = e.mate != null ? (e.mate > 0 ? 10000 - e.mate : -10000 - e.mate) : e.cp;
  return { cp: pos.turn === 'w' ? v : -v, mate: e.mate, depth: e.depth, best: e.best, pv: e.pv, pos };
}
export const showEval = (cp) => (Math.abs(cp) > 9000 ? `mate in ${10000 - Math.abs(cp)} for ${cp > 0 ? 'White' : 'Black'}` : `${cp >= 0 ? '+' : '−'}${Math.abs(cp / 100).toFixed(2)}`);
export function lineSan(pos, ucis, n = 5) {
  const out = [];
  for (const u of ucis.slice(0, n)) { const m = C.byUci(pos, u); if (!m) break; out.push(C.san(pos, m)); pos = C.make(pos, m); }
  return out;
}

// Engine: the top lines in a position (scores from the side to move), and a move at a chosen strength.
export const analyse = (pos, lines = 1, fast = false) => api('analyse', { fen: normal(pos), lines, ...(fast ? { fast: 1 } : {}) });
export const engineMove = (pos, elo) => api('move', { fen: normal(pos), elo });

/* ---- state ---- */
export let state = K.blank();
let saveChain = Promise.resolve();
// active: repertoire id; view: current route; epoch invalidates async work from earlier screens.
export const app = { active: null, view: 'today', arg: '', epoch: 0, conflicted: false };
export const alive = (t) => t === app.epoch;
export const rep = () => state.reps.find((r) => r.id === app.active) || state.reps[0] || null;
export async function load() { state = { ...K.blank(), ...(await api('progress', {})) }; }
let renderer = () => {};
export const render = () => renderer();
export const onRender = (f) => { renderer = f; };
// Where Study opens; shared because several views send you there.
export const study = { path: [], full: [], flip: null };
export function openStudy(repId, path, full = path) { if (repId) app.active = repId; study.path = path.slice(); study.full = full.slice(); location.hash = 'study'; }

export function save() {
  if (app.conflicted) return;
  saveChain = saveChain.then(async () => {
    const body = JSON.stringify({ ...state, rev: state.rev + 1 });
    try {
      const r = await fetch('/api/progress', { method: 'PUT', body });
      if (r.status === 409) { app.conflicted = true; throw new Error('Progress changed in another tab. Reload this one to continue.'); }
      if (!r.ok) throw new Error('Could not save your progress.');
      state.rev++;
      status();
    } catch (e) { status(e instanceof TypeError ? 'Not saved: the server has stopped. Open “Start Tabiya.command” again.' : e.message); }
  });
}
// Everything waiting in the warm-up: opening moves, positions from your games and plans.
export const dueCount = () => K.due(state, state.reps).length + G.duePositions(state).length + K.duePlans(state, state.reps).length;
export function status(err) {
  const s = $('status'), n = dueCount();
  s.className = err ? 'err' : '';
  s.textContent = err || (n ? `${num(n)} to practise` : state.reps.length || state.games.length ? 'Nothing due' : '');
}
let toastT;
export function toast(text, label, act) {
  const t = $('toast'); clearTimeout(toastT);
  t.replaceChildren(h('span', {}, text), label ? h('button', { onclick: () => { t.hidden = true; act(); } }, label) : '');
  t.hidden = false; toastT = setTimeout(() => { t.hidden = true; }, label ? 8000 : 4500);
}
// Takes a copy so any change to a repertoire can be undone from the toast.
export function change(r, text, fn) {
  const before = structuredClone(r.tree);
  try { fn(); } catch (e) { r.tree = before; toast(e.message); return false; }
  K.prune(r); save(); status();
  toast(text, 'Undo', () => { r.tree = before; save(); render(); });
  return true;
}

/* ---- shared pieces ---- */
export function wdl(d) {
  const n = K.total(d) || 1, part = (c, v) => { const p = (v / n) * 100; return h('span', { class: c, style: `width:${p}%` }, p >= 14 ? `${Math.round(p)}%` : ''); };
  return h('div', { class: 'wdl', title: `White wins ${pct(d.white / n)}, draws ${pct(d.draws / n)}, Black wins ${pct(d.black / n)}` }, part('w', d.white), part('d', d.draws), part('l', d.black));
}
export function sheet(path, at, go) {
  return h('div', { class: 'sheet' }, path.length ? path.map((s, i) => [
    i % 2 ? '' : h('span', { class: 'no' }, `${i / 2 + 1}.`),
    go ? h('button', { onclick: () => go(i + 1), 'aria-current': i + 1 === at ? 'true' : null }, s) : h('span', { style: 'padding:0 4px' }, s),
  ]) : h('span', { class: 'soft' }, 'Starting position'));
}
export function moveInput(onSan) {
  const i = h('input', { id: 'typed', size: 9, placeholder: 'Nf3', autocomplete: 'off', spellcheck: false, 'aria-label': 'Type a move' });
  return h('form', { class: 'row', onsubmit: (e) => { e.preventDefault(); if (i.value.trim()) { if (onSan(i.value)) i.value = ''; else { i.select(); toast(`${i.value} is not a legal move here.`); } } } }, h('label', { class: 'small soft' }, 'Type a move', i));
}
export function repPicker(onpick) {
  return h('select', { id: 'rep', 'aria-label': 'Repertoire', onchange: (e) => { app.active = e.target.value; onpick(); } },
    state.reps.map((r) => h('option', { value: r.id, selected: r === rep() }, `${r.name} (${side(r.color)})`)));
}
export async function fillTheory(box, path, t, open = true) {
  if (!path.length) return;
  try {
    const x = await theory(path);
    if (!alive(t) || !box.isConnected || !x.paras.length) return;
    box.replaceChildren(h('details', { open }, h('summary', {}, 'The idea'),
      h('div', { class: 'theory' }, x.paras.filter((p) => !p.endsWith(':')).slice(0, 3).map((p) => h('p', {}, p)),
        h('p', { class: 'small soft' }, 'From ', h('a', { href: x.url, target: '_blank', rel: 'noopener', style: 'color:inherit' }, 'Wikibooks, Chess Opening Theory'), ', CC BY-SA.'))));
  } catch { /* theory is a bonus: the trainer works without it */ }
}
// Holds the game until you have read the explanation. Enter, Space or → also continue.
// The "Pause after explanations" switch on each training screen turns it off and on.
export const pauseSwitch = () => h('label', { class: 'small soft', title: 'When off, the game moves on by itself. Explanations still appear.' },
  h('input', { type: 'checkbox', id: 'pause', checked: state.prefs?.pause !== false, onchange: (e) => { state.prefs = { ...state.prefs, pause: e.target.checked }; save(); } }), 'Pause after explanations');
export function pauseToRead(row, t, label = 'Next move →') {
  if (state.prefs?.pause === false) return wait(500);
  return new Promise((res) => {
    const done = () => { document.removeEventListener('keydown', key); row.replaceChildren(); res(); };
    const key = (e) => {
      if (!alive(t) || !row.isConnected) return document.removeEventListener('keydown', key);
      if (/INPUT|TEXTAREA|SELECT|BUTTON|SUMMARY|A/.test(e.target.tagName) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (['Enter', ' ', 'ArrowRight'].includes(e.key)) { e.preventDefault(); done(); }
    };
    document.addEventListener('keydown', key);
    const next = h('button', { class: 'main', onclick: done }, label);
    row.replaceChildren(next, h('span', { class: 'small soft' }, 'or press Enter'));
    next.focus({ preventScroll: true });
  });
}
export function noteBox(key) {
  const a = h('textarea', { id: 'note', placeholder: 'Why this move? Your note appears whenever you miss it.', 'aria-label': 'Your note on this position', value: state.notes[key] || '' });
  a.addEventListener('change', () => { if (a.value.trim()) state.notes[key] = a.value.trim(); else delete state.notes[key]; save(); });
  return a;
}
export function bar(n) {
  return h('div', { class: 'bar', role: 'img', 'aria-label': `${n.solid} solid, ${n.learning} learning, ${n.shaky} shaky, ${n.new} new` },
    ['solid', 'learning', 'shaky', 'new'].map((k) => h('i', { class: k, style: `width:${(n[k] / (n.total || 1)) * 100}%` })));
}
// The board column (meter, board, controls under it) and the panel beside it.
// In a game the meter starts folded, so the engine does not play for you; it can still be opened.
export function playArea(onMove, flip, { game = false } = {}) {
  const host = h('div'), under = h('div', { class: 'stack' }), panel = h('div', { class: 'stack', style: 'gap:20px' }), meter = engineMeter(game);
  $('main').replaceChildren(h('div', { class: 'play' }, h('div', { class: 'boardcol' }, h('div', { class: 'boardwrap' }, meter.el, host), under), panel));
  const b = new Board(host, onMove); b.flip = flip;
  // The meter follows whatever the board shows.
  const set = b.set.bind(b);
  b.set = (o) => { set(o); meter.update(b.pos, b.flip); };
  return { b, under, panel };
}

/* ---- engine meter ---- */
// White's winning chance from centipawns, the usual logistic curve for engine bars.
export const whiteShare = (cp) => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
let meterOff = false; // set once Stockfish turns out to be missing, so the meter stops asking
function engineMeter(game) {
  const fill = h('div', { class: 'meter-fill' }), num = h('span', { class: 'meter-num' });
  const bar = h('div', { class: 'meter-bar', role: 'meter', 'aria-label': 'Engine evaluation', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': '50' }, fill, num);
  const fold = h('button', { class: 'meter-fold', type: 'button' }), label = h('span', { class: 'meter-label', 'aria-hidden': 'true' }, 'Engine');
  const el = h('div', { class: 'meter' }, fold, bar, label);
  let open = game ? false : state.prefs?.meter !== false, at = null, timer = 0, seq = 0;
  const paint = () => {
    el.classList.toggle('folded', !open);
    fold.textContent = open ? '‹' : '›';
    const say = open ? 'Fold the engine meter' : 'Show the engine meter';
    fold.setAttribute('aria-expanded', String(open)); fold.setAttribute('aria-label', say); fold.title = say;
  };
  fold.addEventListener('click', () => { open = !open; if (!game) { state.prefs = { ...state.prefs, meter: open }; save(); } paint(); if (open && at) update(at.pos, at.flip, true); });
  label.addEventListener('click', () => fold.click());
  function draw(share, text, tip, flip) {
    const white = share >= 50;
    fill.style.height = `${share}%`;
    num.textContent = text;
    // The number sits at the end of the side that is ahead, on that side's colour.
    num.className = `meter-num ${white ? 'on-w' : 'on-b'} ${white !== flip ? 'low' : 'high'}`;
    bar.setAttribute('aria-valuenow', String(Math.round(share)));
    bar.setAttribute('aria-valuetext', tip); bar.title = tip;
  }
  function update(pos, flip, now) {
    at = { pos, flip };
    el.classList.toggle('flip', !!flip);
    if (!open) return;
    clearTimeout(timer);
    const me = ++seq;
    if (!C.legal(pos).length) {
      const mated = C.inCheck(pos), winner = pos.turn === 'w' ? 'Black' : 'White';
      return draw(mated ? (winner === 'White' ? 100 : 0) : 50, mated ? '#' : '½', mated ? `Checkmate: ${winner} wins` : 'Stalemate: a draw', flip);
    }
    if (meterOff) return draw(50, '', 'Stockfish is not installed, so the engine meter is off.', flip);
    el.classList.add('busy');
    timer = setTimeout(async () => {
      try {
        const e = await evalWhite(pos);
        if (me !== seq) return;
        const mate = e.mate != null, n = mate ? Math.abs(e.mate) : 0, whiteMates = mate && e.cp > 0;
        draw(mate ? (whiteMates ? 100 : 0) : whiteShare(e.cp), mate ? `M${n}` : (Math.abs(e.cp) >= 1000 ? (e.cp > 0 ? '+' : '−') + Math.round(Math.abs(e.cp) / 100) : (e.cp >= 0 ? '+' : '−') + Math.abs(e.cp / 100).toFixed(1)),
          `Stockfish, depth ${e.depth || '?'}: ${mate ? `mate in ${n} for ${whiteMates ? 'White' : 'Black'}` : `${showEval(e.cp)} (${Math.abs(e.cp) < 30 ? 'about level' : `${e.cp > 0 ? 'White' : 'Black'} is ${Math.abs(e.cp) < 100 ? 'slightly better' : Math.abs(e.cp) < 250 ? 'better' : 'winning'}`})`}`, flip);
      } catch (x) {
        if (me !== seq) return;
        if (x.status === 501) meterOff = true;
        draw(50, '', x.status === 501 ? 'Stockfish is not installed, so the engine meter is off.' : `No evaluation: ${x.message}`, flip);
      } finally { if (me === seq) el.classList.remove('busy'); }
    }, now ? 0 : 280); // wait for the board to settle so quick replays do not queue the engine
  }
  paint();
  return { el, update };
}
