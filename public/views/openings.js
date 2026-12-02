// The Openings tab: your repertoires, Study (database, theory, builder) and the drill.
import * as C from '../chess.js';
import * as K from '../core.js';
import { STARTERS } from '../starters.js';
import { h, $, pct, num, plural, side, wait, masters, evalWhite, showEval, lineSan, state, app, alive, rep, render, study, openStudy, save, status, toast, change,
  wdl, sheet, moveInput, repPicker, fillTheory, pauseSwitch, pauseToRead, noteBox, bar, playArea } from '../ui.js';
import { playFrom } from './play.js';

/* ---- builder ---- */
let job = null;
export async function build(r, from, opts, out, label) {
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
export const sizeSelect = (v = 20) => h('select', { id: 'size' }, [[10, '10 moves'], [20, '20 moves'], [40, '40 moves'], [80, '80 moves']].map(([n, t]) => h('option', { value: n, selected: n === v }, t)));
export const styleSelect = () => h('select', { id: 'style' }, h('option', { value: 'main' }, 'Most played by masters'), h('option', { value: 'score' }, 'Best results for my side'));

/* ---- openings: your repertoires ---- */
let starter = STARTERS[1];
export function openingsView() {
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
    app.active = r.id; save(); if (app.view === 'openings') render();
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
      state.reps.push(r); app.active = r.id; save(); render();
      toast(`Imported ${plural(lines.length - skipped, 'line')}.${skipped ? ` Skipped ${skipped} that chose a different move for ${side(importColor)}.` : ''}`);
    } catch (e) { toast(e.message); }
    file.value = '';
  }

  const top = state.reps.length
    ? h('section', { class: 'today' }, h('div', { class: 'stack tight' },
        h('h1', {}, 'Your openings'),
        h('p', { class: 'soft' }, [due ? `${plural(due, 'move')} due. ` : 'Nothing due right now. ', fresh ? `${plural(fresh, 'move')} still to learn. ` : '', 'Today’s session takes care of both; drill here when you want extra.'].join(''))),
      h('div', { class: 'row' },
        h('button', { disabled: !due, onclick: () => startTrain('review', null) }, 'Drill due moves'),
        h('button', { disabled: !fresh, onclick: () => { const r = [rep(), ...state.reps].find((x) => K.fresh(state, [x]).length); startTrain('learn', r.id); } }, 'Learn new moves')))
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
          h('button', { disabled: !n.total, onclick: () => playFrom(r.id) }, 'Play a game'),
          h('button', { disabled: !n.due, onclick: () => startTrain('review', r.id) }, 'Review'),
          h('button', { disabled: !n.new, onclick: () => startTrain('learn', r.id) }, 'Learn'),
          h('button', { onclick: () => openStudy(r.id, r.start) }, 'Study'),
          h('button', { class: 'bare', onclick: () => { const a = h('a', { href: URL.createObjectURL(new Blob([K.toPgn(r)])), download: `${r.name}.pgn` }); a.click(); } }, 'PGN'),
          h('button', { class: 'bare', 'aria-label': `Remove ${r.name}`, onclick: () => { const all = state.reps.slice(); state.reps = state.reps.filter((x) => x !== r); save(); render(); toast(`Removed ${r.name}.`, 'Undo', () => { state.reps = all; save(); render(); }); } }, 'Remove')));
    }));

  const weak = state.reps.flatMap(K.cardsOf).map((c) => ({ c, s: K.getCard(state, c) })).filter((x) => x.s?.lapses).sort((a, b) => b.s.lapses - a.s.lapses).slice(0, 5);
  const weakSec = weak.length > 0 && h('section', { class: 'stack' }, h('h2', {}, 'Moves you miss most'),
    h('div', { class: 'scroll' }, h('table', {}, h('tbody', {}, weak.map(({ c, s }) => h('tr', {}, h('td', {}, K.numbered([...c.path, c.san])), h('td', { class: 'soft' }, c.rep.name), h('td', { class: 'num' }, `missed ${s.lapses}×`),
      h('td', {}, h('button', { class: 'bare', onclick: () => openStudy(c.rep.id, c.path, [...c.path, c.san]) }, 'Study'))))))));

  const sec = h('section', { class: 'stack' }, state.reps.length ? h('h2', {}, 'Build another') : '',
    h('div', { class: 'sides' }, ['w', 'b'].map((c) => h('div', {}, h('h3', { style: 'padding:0 4px 7px' }, `Play ${side(c)}`), STARTERS.filter((s) => s.color === c).map(pick)))),
    h('div', { class: 'row', style: 'gap:12px 22px;padding-top:8px' }, h('label', {}, 'Learn', size), h('label', {}, 'Choose my moves by', style), go), out,
    h('p', { class: 'small soft' }, 'Have your own lines? Import a PGN for ', ['w', 'b'].map((c, i) => [i ? ' or ' : '', h('button', { class: 'bare', onclick: () => { importColor = c; file.click(); } }, side(c))]), '. Variations are kept.', file));
  main.replaceChildren(h('div', { class: 'stack wide' }, [top, list, weakSec, sec].filter(Boolean)));
}

/* ---- study ---- */
export function studyView() {
  const t = app.epoch, r = rep();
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
  if (app.view !== 'study' || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === 'ArrowLeft' && study.path.length) { study.path = study.path.slice(0, -1); render(); }
  if (e.key === 'ArrowRight' && study.path.length < study.full.length) { study.path = study.full.slice(0, study.path.length + 1); render(); }
});

/* ---- train ---- */
let session = null, wanted = null;
export function startTrain(kind, repId) { wanted = { kind, repId }; if (repId) app.active = repId; if (location.hash === '#drill') render(); else location.hash = 'drill'; }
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
export function drillView() {
  const t = app.epoch;
  if (!state.reps.length) return $('main').replaceChildren(h('div', { class: 'stack' }, h('h1', {}, 'Nothing to train yet'), h('p', { class: 'soft' }, 'Build a repertoire first, then come back to learn it.'), h('div', {}, h('a', { href: '#openings', style: 'color:var(--teal)' }, 'Build a repertoire'))));
  const due = K.due(state, state.reps).length, fresh = K.fresh(state, state.reps).length;
  if (!wanted) wanted = { kind: due ? 'review' : 'learn', repId: null };
  session = makeSession(wanted.kind, wanted.repId); wanted = null;
  if (!session) return $('main').replaceChildren(h('div', { class: 'stack' }, h('h1', {}, 'All caught up'), h('p', { class: 'soft' }, 'Every move you have learned is resting until its next review. Extend a line in Study, or play a game.'),
    h('div', { class: 'row' }, due ? h('button', { class: 'main', onclick: () => startTrain('review', null) }, 'Review due moves') : '', fresh ? h('button', { class: 'main', onclick: () => startTrain('learn', null) }, 'Learn new moves') : '', h('button', { onclick: () => { location.hash = 'study'; } }, 'Study'), h('button', { onclick: () => { location.hash = 'play'; } }, 'Play a game'))));
  const s = session;
  let step = null, pos = null, path = [], tries = 0, failed = false, ready = false, shownOnce = new Set();
  const { b, under, panel } = playArea((m) => answer(m), false);
  const says = h('div', { class: 'says' }), th = h('div'), count = h('p', { class: 'soft' }), prog = h('progress', { max: s.steps.length, value: 0, 'aria-label': 'Session progress' });
  const hintBtn = h('button', { onclick: () => hint() }, 'Show me the piece'), tellBtn = h('button', { onclick: () => miss(null) }, 'Show me the move');
  const go = h('div', { class: 'row' });
  panel.replaceChildren(h('div', { class: 'stack tight' }, count, prog), says, h('div', { class: 'row' }, hintBtn, tellBtn), go, th, h('div', {}, pauseSwitch()));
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
    // New moves and misses come with an explanation: wait until it has been read.
    if (step.teach || failed) await pauseToRead(go, t); else await wait(520);
    if (alive(t)) next(s.i + 1);
  }
  function finish() {
    const dueN = K.due(state, state.reps).length, freshN = K.fresh(state, state.reps).length;
    prog.value = prog.max; status(); hintBtn.hidden = tellBtn.hidden = true; th.replaceChildren();
    count.textContent = 'Session done';
    says.replaceChildren(h('h1', {}, s.right === s.asked ? `All ${s.asked} right first time` : `${s.right} of ${s.asked} right first time`),
      h('p', { class: 'soft' }, s.kind === 'learn' ? `Learned: ${K.numbered(s.line)}. New moves come back tomorrow.` : 'Moves you knew are pushed further out; the ones you missed come back today.'),
      h('div', { class: 'row' }, dueN ? h('button', { class: 'main', onclick: () => startTrain('review', null) }, `Review ${dueN} more`) : '', freshN ? h('button', { class: dueN ? '' : 'main', onclick: () => startTrain('learn', K.fresh(state, state.reps.filter((r) => r.id === s.repId)).length ? s.repId : null) }, 'Learn the next line') : '', h('button', { onclick: () => { location.hash = 'openings'; } }, 'Done')));
  }
  next(0);
}
