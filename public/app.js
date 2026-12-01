import * as C from './chess.js';
import * as K from './core.js';
import { Board } from './board.js';
import { STARTERS } from './starters.js';

/* ---- tiny DOM helper ---- */
function h(tag, props = {}, ...kids) {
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
const $ = (id) => document.getElementById(id);
const pct = (x) => (x >= 0.1 ? Math.round(x * 100) : x >= 0.01 ? (x * 100).toFixed(1) : '<1') + '%';
const num = (n) => n.toLocaleString('en');
const plural = (n, w) => `${num(n)} ${w}${n === 1 ? '' : 's'}`;
const side = (c) => (c === 'w' ? 'White' : 'Black');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const clean = (s) => s.replace(/[+#]/g, '');

/* ---- server ---- */
async function api(path, params) {
  let r;
  try { r = await fetch(`/api/${path}?${new URLSearchParams(params)}`); }
  catch { throw new Error('The Tabiya server has stopped. Open “Start Tabiya.command” again.'); }
  const j = await r.json();
  if (!r.ok) throw Object.assign(new Error(j.error), { status: r.status });
  return j;
}
const normal = (pos) => { const k = C.key(pos); return `${k} ${pos.half} ${pos.full}`; };
const memo = new Map();
function masters(pos) {
  const k = C.key(pos);
  if (!memo.has(k)) memo.set(k, api('masters', { fen: normal(pos) }).catch((e) => { memo.delete(k); throw e; }));
  return memo.get(k);
}
const theory = (path) => api('theory', { moves: path.map(clean).join(',') });
// Centipawns from White's point of view; mates become large numbers.
async function evalWhite(pos) {
  const e = await api('eval', { fen: normal(pos) });
  const v = e.mate != null ? (e.mate > 0 ? 10000 - e.mate : -10000 - e.mate) : e.cp;
  return { cp: pos.turn === 'w' ? v : -v, best: e.best, pv: e.pv, pos };
}
const showEval = (cp) => (Math.abs(cp) > 9000 ? `mate in ${10000 - Math.abs(cp)} for ${cp > 0 ? 'White' : 'Black'}` : `${cp >= 0 ? '+' : '−'}${Math.abs(cp / 100).toFixed(2)}`);
function lineSan(pos, ucis, n = 5) {
  const out = [];
  for (const u of ucis.slice(0, n)) { const m = C.byUci(pos, u); if (!m) break; out.push(C.san(pos, m)); pos = C.make(pos, m); }
  return out;
}

/* ---- state ---- */
let state = K.blank(), saveChain = Promise.resolve(), conflicted = false;
let active = null; // repertoire id
let view = 'home', epoch = 0; // epoch invalidates async work from earlier screens
const alive = (t) => t === epoch;
const rep = () => state.reps.find((r) => r.id === active) || state.reps[0] || null;

function save() {
  if (conflicted) return;
  saveChain = saveChain.then(async () => {
    const body = JSON.stringify({ ...state, rev: state.rev + 1 });
    try {
      const r = await fetch('/api/progress', { method: 'PUT', body });
      if (r.status === 409) { conflicted = true; throw new Error('Progress changed in another tab. Reload this one to continue.'); }
      if (!r.ok) throw new Error('Could not save your progress.');
      state.rev++;
      status();
    } catch (e) { status(e instanceof TypeError ? 'Not saved: the server has stopped. Open “Start Tabiya.command” again.' : e.message); }
  });
}
function status(err) {
  const s = $('status'), n = K.due(state, state.reps).length;
  s.className = err ? 'err' : '';
  s.textContent = err || (state.reps.length ? (n ? `${plural(n, 'move')} due` : 'Nothing due') : '');
}
let toastT;
function toast(text, label, act) {
  const t = $('toast'); clearTimeout(toastT);
  t.replaceChildren(h('span', {}, text), label ? h('button', { onclick: () => { t.hidden = true; act(); } }, label) : '');
  t.hidden = false; toastT = setTimeout(() => { t.hidden = true; }, label ? 8000 : 4500);
}
// Takes a copy so any change to a repertoire can be undone from the toast.
function change(r, text, fn) {
  const before = structuredClone(r.tree);
  try { fn(); } catch (e) { r.tree = before; toast(e.message); return false; }
  K.prune(r); save(); status();
  toast(text, 'Undo', () => { r.tree = before; save(); render(); });
  return true;
}

/* ---- shared pieces ---- */
function wdl(d) {
  const n = K.total(d) || 1, part = (c, v) => { const p = (v / n) * 100; return h('span', { class: c, style: `width:${p}%` }, p >= 14 ? `${Math.round(p)}%` : ''); };
  return h('div', { class: 'wdl', title: `White wins ${pct(d.white / n)}, draws ${pct(d.draws / n)}, Black wins ${pct(d.black / n)}` }, part('w', d.white), part('d', d.draws), part('l', d.black));
}
function sheet(path, at, go) {
  return h('div', { class: 'sheet' }, path.length ? path.map((s, i) => [
    i % 2 ? '' : h('span', { class: 'no' }, `${i / 2 + 1}.`),
    go ? h('button', { onclick: () => go(i + 1), 'aria-current': i + 1 === at ? 'true' : null }, s) : h('span', { style: 'padding:0 4px' }, s),
  ]) : h('span', { class: 'soft' }, 'Starting position'));
}
function moveInput(onSan) {
  const i = h('input', { id: 'typed', size: 9, placeholder: 'Nf3', autocomplete: 'off', spellcheck: false, 'aria-label': 'Type a move' });
  return h('form', { class: 'row', onsubmit: (e) => { e.preventDefault(); if (i.value.trim()) { if (onSan(i.value)) i.value = ''; else { i.select(); toast(`${i.value} is not a legal move here.`); } } } }, h('label', { class: 'small soft' }, 'Type a move', i));
}
function repPicker(onpick) {
  return h('select', { id: 'rep', 'aria-label': 'Repertoire', onchange: (e) => { active = e.target.value; onpick(); } },
    state.reps.map((r) => h('option', { value: r.id, selected: r === rep() }, `${r.name} (${side(r.color)})`)));
}
async function fillTheory(box, path, t, open = true) {
  if (!path.length) return;
  try {
    const x = await theory(path);
    if (!alive(t) || !box.isConnected || !x.paras.length) return;
    box.replaceChildren(h('details', { open }, h('summary', {}, 'The idea'),
      h('div', { class: 'theory' }, x.paras.filter((p) => !p.endsWith(':')).slice(0, 3).map((p) => h('p', {}, p)),
        h('p', { class: 'small soft' }, 'From ', h('a', { href: x.url, target: '_blank', rel: 'noopener', style: 'color:inherit' }, 'Wikibooks, Chess Opening Theory'), ', CC BY-SA.'))));
  } catch { /* theory is a bonus: the trainer works without it */ }
}
function noteBox(key) {
  const a = h('textarea', { id: 'note', placeholder: 'Why this move? Your note appears whenever you miss it.', 'aria-label': 'Your note on this position', value: state.notes[key] || '' });
  a.addEventListener('change', () => { if (a.value.trim()) state.notes[key] = a.value.trim(); else delete state.notes[key]; save(); });
  return a;
}
function bar(n) {
  return h('div', { class: 'bar', role: 'img', 'aria-label': `${n.solid} solid, ${n.learning} learning, ${n.shaky} shaky, ${n.new} new` },
    ['solid', 'learning', 'shaky', 'new'].map((k) => h('i', { class: k, style: `width:${(n[k] / (n.total || 1)) * 100}%` })));
}
function playArea(onMove, flip) {
  const host = h('div'), under = h('div', { class: 'stack' }), panel = h('div', { class: 'stack', style: 'gap:20px' });
  $('main').replaceChildren(h('div', { class: 'play' }, h('div', { class: 'boardcol' }, host, under), panel));
  const b = new Board(host, onMove); b.flip = flip;
  return { b, under, panel };
}

/* ---- builder ---- */
let job = null;
async function build(r, from, opts, out, label) {
  if (job) return 0;
  const before = structuredClone(r.tree), me = (job = { stop: false });
  const p = h('progress', { max: opts.size, value: 0, 'aria-label': 'Moves added' }), line = h('p', { class: 'small soft' }, 'Asking the database…');
  out.replaceChildren(h('div', { class: 'says' }, h('h3', {}, label), p, line, h('div', {}, h('button', { onclick: () => { me.stop = true; } }, 'Stop here'))));
  let n = 0, err = null;
  try {
    n = await K.grow(r, masters, { ...opts, from, cancelled: () => me.stop, onAdd: (k, path) => { n = k; p.value = k; line.textContent = K.numbered(path); } });
  } catch (e) { err = e; }
  job = null;
  if (!n) { r.tree = before; toast(err ? err.message : 'The database has no master games to add here.'); return 0; }
  save(); status();
  toast(err ? `Added ${plural(n, 'move')}, then stopped: ${err.message}` : `Added ${plural(n, 'move')}.`, 'Undo', () => { r.tree = before; if (!Object.keys(before).length) state.reps = state.reps.filter((x) => x !== r); save(); render(); });
  return n;
}
const sizeSelect = (v = 20) => h('select', { id: 'size' }, [[10, '10 moves'], [20, '20 moves'], [40, '40 moves'], [80, '80 moves']].map(([n, t]) => h('option', { value: n, selected: n === v }, t)));
const styleSelect = () => h('select', { id: 'style' }, h('option', { value: 'main' }, 'Most played by masters'), h('option', { value: 'score' }, 'Best results for my side'));

/* ---- home ---- */
let starter = STARTERS[1];
function home() {
  const main = $('main'), due = K.due(state, state.reps).length, fresh = K.fresh(state, state.reps).length;
  const out = h('div');
  const create = async () => {
    const name = starter.name;
    let r = state.reps.find((x) => x.name === name && x.color === starter.color);
    const isNew = !r;
    if (isNew) r = K.newRep(name, starter.color, starter.line);
    const n = await build(r, starter.line, { size: +size.value, style: style.value }, out, `Building ${name}`);
    out.replaceChildren();
    if (!n) return;
    if (isNew) state.reps.push(r);
    active = r.id; save(); if (view === 'home') render();
  };
  const size = sizeSelect(), style = styleSelect();
  const pick = (s) => h('button', { class: 'starter', 'aria-pressed': String(s === starter), onclick: (e) => {
    starter = s; main.querySelectorAll('.starter').forEach((x) => x.setAttribute('aria-pressed', 'false')); e.currentTarget.setAttribute('aria-pressed', 'true'); go.textContent = `Build ${s.name}`;
  } }, h('span', {}, s.name), h('span', { class: 'small' }, K.numbered(s.line)));
  const go = h('button', { class: 'main', onclick: create }, `Build ${starter.name}`);
  const file = h('input', { type: 'file', id: 'pgn', accept: '.pgn,.txt', hidden: true, onchange: () => importPgn(file.files[0]) });
  let importColor = 'w';

  async function importPgn(f) {
    if (!f) return;
    try {
      const lines = K.fromPgn(await f.text());
      if (!lines.length) throw new Error('That file has no moves in it.');
      const r = K.newRep(f.name.replace(/\.\w+$/, ''), importColor); let skipped = 0;
      for (const l of lines) { const keep = structuredClone(r.tree); try { K.addLineKeeping(r, l); } catch { r.tree = keep; skipped++; } }
      state.reps.push(r); active = r.id; save(); render();
      toast(`Imported ${plural(lines.length - skipped, 'line')}.${skipped ? ` Skipped ${skipped} that chose a different move for ${side(importColor)}.` : ''}`);
    } catch (e) { toast(e.message); }
    file.value = '';
  }

  const top = state.reps.length
    ? h('section', { class: 'today' }, h('div', { class: 'stack tight' },
        h('h1', {}, due ? `${plural(due, 'move')} to review` : fresh ? 'Ready for new moves' : 'All caught up'),
        h('p', { class: 'soft' }, [due ? '' : 'Nothing is due right now. ', fresh ? `${plural(fresh, 'move')} still to learn. ` : '', K.streak(state.log) ? `${plural(K.streak(state.log), 'day')} in a row.` : ''].join(''))),
      h('div', { class: 'row' },
        h('button', { class: due ? 'main' : '', disabled: !due, onclick: () => startTrain('review', null) }, 'Review due moves'),
        h('button', { class: due ? '' : 'main', disabled: !fresh, onclick: () => { const r = [rep(), ...state.reps].find((x) => K.fresh(state, [x]).length); startTrain('learn', r.id); } }, 'Learn new moves')))
    : h('section', { class: 'stack tight' }, h('h1', {}, 'Build your first repertoire'),
        h('p', { class: 'soft', style: 'max-width:65ch' }, 'Pick an opening. Tabiya reads the Lichess Masters database, finds the replies you will meet most often, and gives you one answer to each. Then it drills them until they stick.'));

  const list = state.reps.length && h('section', {}, h('div', { class: 'row apart', style: 'padding-bottom:10px' }, h('h2', {}, 'Your repertoires'),
      h('div', { class: 'key small soft' }, [['solid', 'Solid (21+ days)'], ['learning', 'Learning'], ['shaky', 'Shaky'], ['new', 'New']].map(([k, t]) => h('span', {}, h('i', { class: k }), t)))),
    state.reps.map((r) => {
      const n = K.summary(state, r);
      return h('div', { class: 'rep' },
        h('div', {}, h('h3', {}, r.name), h('p', { class: 'small soft' }, `${side(r.color)} · ${plural(n.total, 'move')}${n.due ? ` · ${n.due} due` : ''}`)),
        bar(n),
        h('div', { class: 'row' },
          h('button', { disabled: !n.due, onclick: () => startTrain('review', r.id) }, 'Review'),
          h('button', { disabled: !n.new, onclick: () => startTrain('learn', r.id) }, 'Learn'),
          h('button', { onclick: () => { active = r.id; study.path = r.start.slice(); study.full = r.start.slice(); location.hash = 'study'; } }, 'Study'),
          h('button', { class: 'bare', onclick: () => { const a = h('a', { href: URL.createObjectURL(new Blob([K.toPgn(r)])), download: `${r.name}.pgn` }); a.click(); } }, 'PGN'),
          h('button', { class: 'bare', 'aria-label': `Remove ${r.name}`, onclick: () => { const all = state.reps.slice(); state.reps = state.reps.filter((x) => x !== r); save(); render(); toast(`Removed ${r.name}.`, 'Undo', () => { state.reps = all; save(); render(); }); } }, 'Remove')));
    }));

  const weak = state.reps.flatMap(K.cardsOf).map((c) => ({ c, s: K.getCard(state, c) })).filter((x) => x.s?.lapses).sort((a, b) => b.s.lapses - a.s.lapses).slice(0, 5);
  const weakSec = weak.length > 0 && h('section', { class: 'stack' }, h('h2', {}, 'Moves you miss most'),
    h('div', { class: 'scroll' }, h('table', {}, h('tbody', {}, weak.map(({ c, s }) => h('tr', {}, h('td', {}, K.numbered([...c.path, c.san])), h('td', { class: 'soft' }, c.rep.name), h('td', { class: 'num' }, `missed ${s.lapses}×`),
      h('td', {}, h('button', { class: 'bare', onclick: () => { active = c.rep.id; study.path = c.path.slice(); study.full = [...c.path, c.san]; location.hash = 'study'; } }, 'Study'))))))));

  const days = 7 * 18, start = new Date(); start.setHours(12); start.setDate(start.getDate() - days + 7 - ((start.getDay() + 6) % 7));
  const heat = Object.keys(state.log).length > 0 && h('section', { class: 'stack' }, h('h2', {}, 'Practice, last 18 weeks'), h('div', { class: 'heat' }, Array.from({ length: days }, (_, i) => {
    const d = new Date(start); d.setDate(d.getDate() + i);
    const l = state.log[K.dayKey(d)];
    return h('i', { class: d > new Date() ? '' : l ? (l[0] >= 20 ? 'b' : 'a') : '', style: d.getTime() > Date.now() + 12 * 36e5 ? 'visibility:hidden' : '', title: `${K.dayKey(d)}: ${l ? `${l[0]} recalled, ${pct(l[1] / l[0])} right first time` : 'no practice'}` });
  })));

  const sec = h('section', { class: 'stack' }, state.reps.length ? h('h2', {}, 'Build another') : '',
    h('div', { class: 'sides' }, ['w', 'b'].map((c) => h('div', {}, h('h3', { style: 'padding:0 4px 7px' }, `Play ${side(c)}`), STARTERS.filter((s) => s.color === c).map(pick)))),
    h('div', { class: 'row', style: 'gap:12px 22px;padding-top:8px' }, h('label', {}, 'Learn', size), h('label', {}, 'Choose my moves by', style), go), out,
    h('p', { class: 'small soft' }, 'Have your own lines? Import a PGN for ', ['w', 'b'].map((c, i) => [i ? ' or ' : '', h('button', { class: 'bare', onclick: () => { importColor = c; file.click(); } }, side(c))]), '. Variations are kept.', file));
  main.replaceChildren(h('div', { class: 'stack wide' }, [top, list, weakSec, sec, heat].filter(Boolean)));
}

/* ---- study ---- */
const study = { path: [], full: [], flip: null };
function studyView() {
  const t = epoch, r = rep();
  const pos = C.play(study.path), key = C.key(pos);
  const go = (path, full = study.full) => { study.path = path; study.full = full.length >= path.length && path.every((s, i) => full[i] === s) ? full : path; render(); };
  const playSan = (s) => { const m = C.bySan(pos, s); if (!m) return false; go([...study.path, C.san(pos, m)]); return true; };
  const { b, under, panel } = playArea((m) => go([...study.path, C.san(pos, m)]), study.flip ?? r?.color === 'b');
  const lastMove = study.path.length ? C.bySan(C.play(study.path.slice(0, -1)), study.path.at(-1)) : null;
  const mine = r && pos.turn === r.color, moves = r?.tree[key] || [];
  const repArrows = moves.map((s) => C.bySan(pos, s)).filter(Boolean).map((m) => ({ ...m, w: mine ? 16 : 11 }));
  b.set({ pos, last: lastMove, arrows: repArrows });
  const at = study.path.length;
  under.replaceChildren(h('div', { class: 'row apart' },
      h('div', { class: 'row' }, h('button', { onclick: () => go([]), disabled: !at, 'aria-label': 'Start' }, '⏮'), h('button', { onclick: () => go(study.path.slice(0, -1)), disabled: !at, 'aria-label': 'Back' }, '◀'),
        h('button', { onclick: () => go(study.full.slice(0, at + 1)), disabled: at >= study.full.length, 'aria-label': 'Forward' }, '▶'), h('button', { onclick: () => { study.flip = !b.flip; render(); } }, 'Flip')),
      moveInput(playSan)), sheet(study.full, at, (n) => go(study.full.slice(0, n))));

  const title = h('h1', {}, '…'), games = h('p', { class: 'soft' }), dbBox = h('div', {}, h('p', { class: 'soft' }, 'Asking the database…')), ev = h('p', {}), th = h('div'), tops = h('div'), tools = h('div', { class: 'stack' });
  panel.replaceChildren(h('div', { class: 'stack tight' }, title, games, ev),
    state.reps.length ? h('label', { class: 'small soft' }, 'Editing', repPicker(() => { study.flip = null; render(); })) : h('p', { class: 'small soft' }, 'Build a repertoire first to save moves from here.'),
    dbBox, th, mine ? h('div', { class: 'stack tight' }, h('h3', {}, 'Your note'), noteBox(key)) : '', tools, tops);

  const toggle = (san, on) => {
    if (on) change(r, `Removed ${san}.`, () => K.removeMove(r, pos, san));
    else change(r, mine ? `${san} is now your move here.` : `You will now train against ${san}.`, () => { K.addLineKeeping(r, study.path); K.addMove(r, pos, san); });
    render();
  };
  (async () => {
    try {
      const d = await masters(pos); if (!alive(t)) return;
      title.textContent = openingName(d, study.path);
      games.textContent = `${plural(K.total(d), 'master game')}${d.opening ? ` · ${d.opening.eco}` : ''}`;
      const rows = K.table(pos, d);
      for (const s of moves) if (!rows.some((x) => x.san === s)) rows.push({ san: s, n: 0, share: 0, white: 0, draws: 0, black: 0 });
      if (!rows.length) dbBox.replaceChildren(h('p', { class: 'soft' }, 'No master games reach this position. You are past known theory; use the engine line above as your guide.'));
      else dbBox.replaceChildren(h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Move'), h('th', { class: 'num' }, 'Games'), h('th', { class: 'num' }, 'Share'), h('th', {}, 'White / draw / Black'), r && h('th', {}, mine ? 'Your move' : 'Prepared'))),
        h('tbody', {}, rows.map((x) => { const on = moves.includes(x.san); return h('tr', { class: 'pick', onclick: () => playSan(x.san) }, h('td', {}, h('button', { class: 'san' }, x.san)), h('td', { class: 'num' }, num(x.n)), h('td', { class: 'num' }, x.n ? pct(x.share) : '–'), h('td', {}, x.n ? wdl(x) : h('span', { class: 'small soft' }, 'not in master games')),
          r && h('td', {}, h('button', { class: 'mark', 'aria-pressed': String(on), 'aria-label': `${on ? 'Remove' : 'Add'} ${x.san}`, onclick: (e) => { e.stopPropagation(); toggle(x.san, on); } }, on ? 'Saved' : 'Add'))); })))));
      if (d.topGames?.length) tops.replaceChildren(h('details', {}, h('summary', {}, 'Notable games from here'), h('div', { class: 'scroll' }, h('table', {}, h('tbody', {}, d.topGames.map((g) => h('tr', {}, h('td', {}, h('a', { href: `https://lichess.org/${encodeURIComponent(g.id)}#${study.path.length}`, target: '_blank', rel: 'noopener', style: 'color:inherit' }, `${g.white.name} – ${g.black.name}`)), h('td', {}, g.winner ? (g.winner === 'white' ? '1–0' : '0–1') : '½–½'), h('td', { class: 'num soft' }, g.year))))))));
    } catch (e) { if (alive(t)) { title.textContent = 'Database unavailable'; dbBox.replaceChildren(h('p', { class: 'bad' }, e.message), h('button', { onclick: render }, 'Try again')); } }
  })();
  evalWhite(pos).then((e) => { if (alive(t)) ev.replaceChildren(h('strong', {}, showEval(e.cp)), h('span', { class: 'soft' }, `  Stockfish: ${lineSan(pos, e.pv).join(' ')}`)); }).catch(() => {});
  fillTheory(th, study.path, t);

  if (r) {
    const out = h('div'), size = sizeSelect(10), style = styleSelect();
    const gapBtn = h('button', { onclick: async () => {
      gapBtn.disabled = true; out.replaceChildren(h('p', { class: 'soft' }, 'Comparing your lines with master games…'));
      try {
        const g = await K.gaps(r, masters, { cancelled: () => !alive(t) }); if (!alive(t)) return;
        out.replaceChildren(g.length ? h('div', { class: 'stack tight' }, h('h3', {}, 'Replies you have no answer to'), h('div', { class: 'scroll' }, h('table', {}, h('tbody', {}, g.map((x) => h('tr', { class: 'pick', onclick: () => go(x.path) }, h('td', {}, K.numbered(x.path)), h('td', { class: 'num' }, `${pct(x.prob)} of games`), h('td', {}, h('button', { class: 'bare' }, 'Open')))))))) : h('p', {}, 'No common reply is missing. To go further, build deeper from any position.'));
      } catch (e) { if (alive(t)) out.replaceChildren(h('p', { class: 'bad' }, e.message)); }
      gapBtn.disabled = false;
    } }, 'Find gaps in this repertoire');
    const buildBtn = h('button', { class: 'main', onclick: async () => { buildBtn.disabled = true; const n = await build(r, study.path, { size: +size.value, style: style.value }, out, 'Extending your repertoire'); if (alive(t)) { if (n) render(); else { out.replaceChildren(); buildBtn.disabled = false; } } } }, 'Extend from here');
    tools.replaceChildren(h('h3', {}, 'Develop this line'), h('div', { class: 'row' }, size, style, buildBtn), h('div', {}, gapBtn), out);
  }
}
const names = new Map();
function openingName(d, path) {
  const k = path.join(' ');
  if (d.opening) names.set(k, d.opening.name);
  for (let i = path.length; i >= 0; i--) { const n = names.get(path.slice(0, i).join(' ')); if (n) return n; }
  return path.length ? K.numbered(path) : 'Starting position';
}
document.addEventListener('keydown', (e) => {
  if (view !== 'study' || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === 'ArrowLeft' && study.path.length) { study.path = study.path.slice(0, -1); render(); }
  if (e.key === 'ArrowRight' && study.path.length < study.full.length) { study.path = study.full.slice(0, study.path.length + 1); render(); }
});

/* ---- train ---- */
let session = null, wanted = null;
function startTrain(kind, repId) { wanted = { kind, repId }; if (repId) active = repId; if (location.hash === '#train') render(); else location.hash = 'train'; }
function makeSession(kind, repId) {
  const reps = repId ? state.reps.filter((r) => r.id === repId) : state.reps;
  if (kind === 'review') {
    const cards = K.due(state, reps).slice(0, 30);
    return cards.length ? { kind, repId, steps: cards.map((card) => ({ card })), right: 0, asked: 0, first: cards.length } : null;
  }
  for (const r of reps) {
    const next = K.nextLine(state, r); if (!next) continue;
    const cards = [], seen = new Set(); let p = C.parse(C.START);
    const byKey = new Map(K.cardsOf(r).map((c) => [c.key, c]));
    next.path.forEach((s, i) => { const k = C.key(p), c = byKey.get(k); if (c && !seen.has(k)) { seen.add(k); cards.push({ ...c, path: next.path.slice(0, i) }); } p = C.make(p, C.bySan(p, s)); });
    return { kind, repId: r.id, right: 0, asked: 0, steps: [...cards.filter((c) => !K.getCard(state, c)).map((card) => ({ card, teach: true })), ...cards.map((card) => ({ card }))], line: next.path };
  }
  return null;
}
function trainView() {
  const t = epoch;
  if (!state.reps.length) return $('main').replaceChildren(h('div', { class: 'stack' }, h('h1', {}, 'Nothing to train yet'), h('p', { class: 'soft' }, 'Build a repertoire first, then come back to learn it.'), h('div', {}, h('a', { href: '#home', style: 'color:var(--teal)' }, 'Build a repertoire'))));
  const due = K.due(state, state.reps).length, fresh = K.fresh(state, state.reps).length;
  if (!wanted) wanted = { kind: due ? 'review' : 'learn', repId: null };
  session = makeSession(wanted.kind, wanted.repId); wanted = null;
  if (!session) return $('main').replaceChildren(h('div', { class: 'stack' }, h('h1', {}, 'All caught up'), h('p', { class: 'soft' }, 'Every move you have learned is resting until its next review. Extend a line in Study, or test yourself in Spar.'),
    h('div', { class: 'row' }, due ? h('button', { class: 'main', onclick: () => startTrain('review', null) }, 'Review due moves') : '', fresh ? h('button', { class: 'main', onclick: () => startTrain('learn', null) }, 'Learn new moves') : '', h('button', { onclick: () => { location.hash = 'study'; } }, 'Study'), h('button', { onclick: () => { location.hash = 'spar'; } }, 'Spar'))));
  const s = session;
  let step = null, pos = null, path = [], tries = 0, failed = false, ready = false, shownOnce = new Set();
  const { b, under, panel } = playArea((m) => answer(m), false);
  const says = h('div', { class: 'says' }), th = h('div'), count = h('p', { class: 'soft' }), prog = h('progress', { max: s.steps.length, value: 0, 'aria-label': 'Session progress' });
  const hintBtn = h('button', { onclick: () => hint() }, 'Show me the piece'), tellBtn = h('button', { onclick: () => miss(null) }, 'Show me the move');
  panel.replaceChildren(h('div', { class: 'stack tight' }, count, prog), says, h('div', { class: 'row' }, hintBtn, tellBtn), th);
  const want = () => C.bySan(pos, step.card.san);
  const show = (extra = {}) => b.set({ pos, last: path.length ? C.bySan(C.play(path.slice(0, -1)), path.at(-1)) : null, flip: step.card.rep.color === 'b', locked: !ready, ...extra });
  const foot = () => under.replaceChildren(sheet(path, path.length), moveInput((x) => { const m = C.bySan(pos, x); if (!m) return false; if (ready) answer(m); return true; }));

  async function next(i) {
    if (!alive(t)) return;
    if (i >= s.steps.length) return finish();
    s.i = i; step = s.steps[i]; tries = 0; failed = false; ready = false;
    prog.max = s.steps.length; prog.value = i;
    count.textContent = `${step.card.rep.name} · ${s.kind === 'review' ? 'Review' : step.teach ? 'New moves' : 'From memory'} · ${i + 1} of ${s.steps.length}`;
    says.replaceChildren(h('p', { class: 'soft' }, 'Watch the board…')); th.replaceChildren();
    hintBtn.hidden = tellBtn.hidden = true;
    // Continue along the same line where possible; otherwise set up the position before the last move.
    const goal = step.card.path, cont = path.length <= goal.length && path.every((m, k) => goal[k] === m) && goal.length - path.length <= 4;
    path = cont ? path : goal.slice(0, Math.max(0, goal.length - 1));
    pos = C.play(path); show(); foot();
    while (path.length < goal.length) {
      await wait(380); if (!alive(t)) return;
      path = goal.slice(0, path.length + 1); pos = C.play(path); show(); foot();
    }
    ready = true; hintBtn.hidden = tellBtn.hidden = !!step.teach;
    if (step.teach) {
      const m = want(); show({ arrows: [m] });
      const why = h('p', { class: 'soft' }), n = state.notes[step.card.key];
      says.replaceChildren(h('h1', {}, `Play ${step.card.san}`), why, n ? h('p', {}, n) : '');
      masters(pos).then((d) => { if (!alive(t) || !why.isConnected) return; const x = K.table(pos, d).find((r) => r.san === step.card.san); if (x) why.textContent = `${d.opening ? d.opening.name + '. ' : ''}Masters choose it in ${pct(x.share)} of ${num(K.total(d))} games, scoring ${pct(x.score)} for ${side(pos.turn)}.`; }).catch(() => {});
      fillTheory(th, [...path, step.card.san], t);
    } else {
      show();
      says.replaceChildren(h('h1', {}, `${side(pos.turn)} to move`), h('p', { class: 'soft' }, path.length ? `Your answer to ${K.numbered(path).split(' ').slice(-1)[0]}?` : 'How do you begin?'));
    }
  }
  function hint() { if (!ready) return; failed = true; show({ marks: [want().from] }); hintBtn.hidden = true; }
  async function miss(m) {
    if (!ready) return;
    failed = true; hintBtn.hidden = tellBtn.hidden = true;
    const w = want(), my = step, p0 = pos, note = state.notes[step.card.key], detail = h('p', { class: 'soft' });
    show({ arrows: [w, ...(m ? [{ ...m, cls: 'miss', w: 10 }] : [])] });
    says.replaceChildren(h('h1', { class: m ? 'bad' : '' }, m ? `Your move here is ${step.card.san}` : `The move is ${step.card.san}`), detail, note ? h('p', {}, note) : '', h('p', { class: 'small soft' }, 'Play it on the board to continue. You will see this one again soon.'));
    fillTheory(th, [...path, step.card.san], t, true);
    if (!m) return;
    const san = C.san(p0, m);
    try {
      const v = K.verdict(K.table(p0, await masters(p0)), san);
      if (step !== my || !alive(t)) return;
      detail.textContent = v.n ? `${san} is rare: ${pct(v.share)} of master games.` : `${san} does not appear in master games here.`;
      const [a, z] = await Promise.all([evalWhite(C.make(p0, w)), evalWhite(C.make(p0, m))]);
      if (step !== my || !alive(t)) return;
      const loss = (a.cp - z.cp) * (p0.turn === 'w' ? 1 : -1) / 100;
      const reply = C.byUci(z.pos, z.best);
      detail.textContent += loss > 5 ? ` It loses heavily${reply ? ` to ${C.san(z.pos, reply)}` : ''}.` : loss >= 0.3 ? ` It costs you ${loss.toFixed(1)} pawns compared with ${step.card.san}${reply ? `; the best reply is ${C.san(z.pos, reply)}` : ''}.` : ' Stockfish finds it about as good, so you can save it instead in Study.';
    } catch { /* feedback is optional */ }
  }
  async function answer(m) {
    if (!ready) return;
    const san = C.san(pos, m), right = san === step.card.san;
    if (!right) {
      if (step.teach || failed) { show({ arrows: [want()] }); return; }
      // Another established master move is not a memory failure: ask again once.
      if (!tries++) {
        const p0 = pos, my = step; ready = false; b.locked = true;
        let v = { kind: 'novel' };
        try { v = K.verdict(K.table(p0, await masters(p0)), san); } catch { /* treat as a miss */ }
        if (!alive(t) || step !== my) return;
        ready = true;
        if (v.kind === 'main' || v.kind === 'playable') { show(); says.replaceChildren(h('h1', { class: 'brass' }, `${san} is sound`), h('p', {}, `Masters play it in ${pct(v.share)} of games, but it is not the move you chose to learn. What is yours?`)); return; }
      }
      return miss(m);
    }
    ready = false;
    path = [...path, san]; pos = C.make(pos, m); show({ locked: true }); foot();
    if (!step.teach) {
      if (!step.retry) { s.asked++; if (!failed) s.right++; }
      // A retry inside the session repairs the memory but the lapse stays on record.
      K.record(state, step.card, !failed); save();
      if (failed) s.steps.push({ card: step.card, retry: true });
    }
    says.replaceChildren(h('h1', { class: 'good' }, failed ? `${san}. Once more later.` : step.teach ? san : `${san}, right`));
    hintBtn.hidden = tellBtn.hidden = true;
    await wait(failed ? 900 : 520);
    next(s.i + 1);
  }
  function finish() {
    const dueN = K.due(state, state.reps).length, freshN = K.fresh(state, state.reps).length;
    prog.value = prog.max; status(); hintBtn.hidden = tellBtn.hidden = true; th.replaceChildren();
    count.textContent = 'Session done';
    says.replaceChildren(h('h1', {}, s.right === s.asked ? `All ${s.asked} right first time` : `${s.right} of ${s.asked} right first time`),
      h('p', { class: 'soft' }, s.kind === 'learn' ? `Learned: ${K.numbered(s.line)}. New moves come back tomorrow.` : 'Moves you knew are pushed further out; the ones you missed come back today.'),
      h('div', { class: 'row' }, dueN ? h('button', { class: 'main', onclick: () => startTrain('review', null) }, `Review ${dueN} more`) : '', freshN ? h('button', { class: dueN ? '' : 'main', onclick: () => startTrain('learn', K.fresh(state, state.reps.filter((r) => r.id === s.repId)).length ? s.repId : null) }, 'Learn the next line') : '', h('button', { onclick: () => { location.hash = 'home'; } }, 'Done')));
  }
  next(0);
}

/* ---- spar ---- */
const sparOpts = { color: null, from: 'rep' };
function sparView() {
  const t = epoch, r = rep(), color = sparOpts.color || r?.color || 'w';
  const start = r && sparOpts.from === 'rep' && color === r.color ? r.start : [];
  let path = start.slice(), pos = C.play(path), over = false, busy = false; const log = [];
  const { b, under, panel } = playArea((m) => move(m), color === 'b');
  const says = h('div', { class: 'says' }), hist = h('div');
  panel.replaceChildren(h('div', { class: 'row' },
      h('label', { class: 'small soft' }, 'Play', h('select', { id: 'sparcolor', onchange: (e) => { sparOpts.color = e.target.value; render(); } }, ['w', 'b'].map((c) => h('option', { value: c, selected: c === color }, side(c))))),
      r ? h('label', { class: 'small soft' }, 'from', h('select', { id: 'sparfrom', onchange: (e) => { sparOpts.from = e.target.value; if (e.target.value === 'rep') sparOpts.color = r.color; render(); } }, h('option', { value: 'rep', selected: sparOpts.from === 'rep' && color === r.color }, r.name), h('option', { value: 'start', selected: sparOpts.from !== 'rep' || color !== r.color }, 'the starting position'))) : '',
      h('button', { onclick: render }, 'New game')), says, hist);
  const show = () => { b.set({ pos, last: path.length ? C.bySan(C.play(path.slice(0, -1)), path.at(-1)) : null, locked: over || busy, flip: color === 'b' }); under.replaceChildren(sheet(path, path.length), over ? '' : moveInput((x) => { const m = C.bySan(pos, x); if (!m) return false; if (!busy) move(m); return true; })); };
  const LABEL = { main: ['Main line', 'good'], playable: ['Playable', 'good'], rare: ['Rare', 'brass'], novel: ['Out of book', 'bad'] };
  const history = () => hist.replaceChildren(log.length ? h('div', { class: 'scroll' }, h('table', {}, h('tbody', {}, log.map((x) => h('tr', { class: 'pick', onclick: () => { study.path = x.path.slice(); study.full = [...x.path, x.san]; location.hash = 'study'; }, title: 'Open in Study' },
    h('td', {}, h('strong', {}, `${x.path.length / 2 + 1 | 0}${color === 'w' ? '.' : '…'} ${x.san}`)), h('td', { class: LABEL[x.v.kind][1] }, LABEL[x.v.kind][0]), h('td', { class: 'num' }, x.v.n ? `${pct(x.v.share)} of games` : '–'), h('td', { class: 'small soft' }, x.mine && x.mine !== x.san ? `you prepared ${x.mine}` : x.mine ? 'as prepared' : '')))))) : '');
  async function finish(head) {
    over = true; show();
    const ev = h('p', {}, 'Stockfish is weighing the position…');
    const known = log.filter((x) => x.v.n).length, off = log.find((x) => x.mine && x.mine !== x.san);
    says.replaceChildren(h('h1', {}, head), h('p', {}, `You stayed in master theory for ${plural(known, 'move')}.${off ? ` You left your own preparation at ${off.san}, where you planned ${off.mine}.` : ''}`), ev, h('div', { class: 'row' }, h('button', { class: 'main', onclick: render }, 'Play again'), h('button', { onclick: () => { study.path = path.slice(); study.full = path.slice(); location.hash = 'study'; } }, 'Study this game')));
    try {
      const e = await evalWhite(pos); if (!alive(t)) return;
      const me = e.cp * (color === 'w' ? 1 : -1), word = me > 150 ? 'You are clearly better' : me > 50 ? 'You are a little better' : me >= -50 ? 'The position is balanced' : me >= -150 ? 'You are a little worse' : 'You are clearly worse';
      const last = log.at(-1);
      ev.textContent = `${word} (${showEval(e.cp)}).`;
      if (last?.v.kind === 'novel') {
        const p0 = C.play(last.path), z = await evalWhite(p0); if (!alive(t)) return;
        const loss = (z.cp - e.cp) * (color === 'w' ? 1 : -1) / 100, best = C.byUci(p0, z.best);
        if (loss >= 0.4 && best) ev.textContent += loss > 50 ? ` ${last.san} was a blunder; ${C.san(p0, best)} was best.` : ` ${last.san} cost about ${loss.toFixed(1)} pawns; ${C.san(p0, best)} was best.`;
        else ev.textContent += ` ${last.san} is off the beaten track but holds up.`;
      }
    } catch { ev.textContent = ''; }
  }
  const fail = (e) => { if (!alive(t)) return; busy = true; show(); says.replaceChildren(h('p', { class: 'bad' }, e.message), h('div', {}, h('button', { onclick: () => { busy = false; turn(); } }, 'Try again'))); };
  async function turn() {
    if (!C.legal(pos).length) return finish(C.inCheck(pos) ? 'Checkmate' : 'Stalemate');
    if (pos.turn === color) { busy = false; show(); if (!log.length) says.replaceChildren(h('h1', {}, 'Your move'), h('p', { class: 'soft' }, 'Your opponent replies the way masters do, in proportion to how often each move is played. See how long you can stay in theory.')); return; }
    busy = true; show();
    try {
      const d = await masters(pos), rows = K.table(pos, d); await wait(420);
      if (!alive(t)) return;
      if (K.total(d) < 10 || !rows.length) return finish('End of the book');
      let x = Math.random() * rows.reduce((a, q) => a + q.n, 0);
      const pick = rows.find((q) => (x -= q.n) <= 0) || rows[0];
      path = [...path, pick.san]; pos = C.make(pos, pick.m);
      turn();
    } catch (e) { fail(e); }
  }
  async function move(m) {
    if (busy || over) return;
    busy = true; b.locked = true;
    const p0 = pos, san = C.san(pos, m);
    try {
      const d = await masters(p0); if (!alive(t)) return;
      if (K.total(d) < 10) { path = [...path, san]; pos = C.make(p0, m); return finish('End of the book'); }
      const v = K.verdict(K.table(p0, d), san), mine = r && r.color === color ? r.tree[C.key(p0)]?.[0] : null;
      log.push({ path, san, v, mine }); path = [...path, san]; pos = C.make(p0, m); history();
      if (v.kind === 'novel') return finish('Out of book');
      says.replaceChildren(h('h1', { class: LABEL[v.kind][1] }, LABEL[v.kind][0]), h('p', { class: 'soft' }, `${san}: ${pct(v.share)} of ${num(K.total(d))} master games, scoring ${pct(v.score)} for ${side(color)}.${mine && mine !== san ? ` You had prepared ${mine}.` : ''}`));
      turn();
    } catch (e) { if (alive(t)) { busy = false; show(); toast(e.message); } }
  }
  turn();
}

/* ---- routing ---- */
const VIEWS = { home, study: studyView, train: trainView, spar: sparView };
function render() {
  epoch++;
  view = VIEWS[location.hash.slice(1)] ? location.hash.slice(1) : 'home';
  document.querySelectorAll('nav a').forEach((a) => (a.dataset.v === view ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  status(conflicted ? 'Progress changed in another tab. Reload this one to continue.' : undefined);
  VIEWS[view]();
}
window.addEventListener('hashchange', () => { scrollTo(0, 0); render(); });
try {
  state = { ...state, ...(await api('progress', {})) };
  render();
} catch (e) {
  $('main').replaceChildren(h('h1', {}, 'Could not load your progress'), h('p', { class: 'bad' }, `${e.message} Nothing has been changed. A backup is kept beside it as data/progress.json.bak.`));
}
