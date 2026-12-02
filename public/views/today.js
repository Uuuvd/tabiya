// Today: one session that runs the whole loop. Warm up on what is due (opening moves, positions from your own
// games, plans), learn one new idea, play a real game against Stockfish at your level, then go through its key moments.
// Help fades per position (see K.helpLevel), so theory appears only while a move still needs it.
import * as C from '../chess.js';
import * as K from '../core.js';
import * as G from '../game.js';
import * as I from '../insight.js';
import { h, pct, num, plural, side, wait, masters, theory, evalWhite, analyse, state, app, alive, rep, render, save, status, toast, sheet, moveInput, fillTheory, pauseSwitch, pauseToRead, playArea, openStudy, engineHelp } from '../ui.js';
import { runGame, newGame, ladderLevel, headline, ratingLine } from './play.js';
import { analyseGame, positions, moment } from './review.js';

const STOP = Symbol('stop');
const sentence = (t) => (t.match(/^.+?[.!?](?=\s|$)/) || [t])[0];
async function lossText(p0, m, want) {
  const [a, z] = await Promise.all([evalWhite(C.make(p0, want)), evalWhite(C.make(p0, m))]);
  const loss = (a.cp - z.cp) * (p0.turn === 'w' ? 1 : -1) / 100, reply = C.byUci(z.pos, z.best), s = C.san(p0, m);
  return loss > 5 ? `${s} loses heavily${reply ? ` to ${C.san(z.pos, reply)}` : ''}.` : loss >= 0.3 ? `${s} costs you ${loss.toFixed(1)} pawns${reply ? `; the best reply is ${C.san(z.pos, reply)}` : ''}.` : `Stockfish finds ${s} about as good, but it is not your line.`;
}
export function todayView() {
  const t = app.epoch;
  state.plans ||= {};
  const openings = K.due(state, state.reps).slice(0, 10).map((c) => ({ kind: 'move', c }));
  const spots = G.duePositions(state).slice(0, 5).map((c) => ({ kind: 'spot', c }));
  const recall = K.duePlans(state, state.reps).slice(0, 2).map((c) => ({ kind: 'plan', c }));
  // Mixed, so the warm-up never turns into one long drill of a single kind.
  const warm = [], qs = [openings, spots, recall].map((q) => q.slice());
  while (qs.some((q) => q.length)) qs.forEach((q, k) => warm.push(...q.splice(0, k ? 1 : 2)));
  const learnRep = [rep(), ...state.reps].find((x) => x && K.nextLine(state, x));
  const line = learnRep ? K.nextLine(state, learnRep).path : null;
  const playRep = learnRep || rep();
  const newPlan = !!line && K.leaves(learnRep).some((l) => l.join() === line.join()); // a plan only where the line really ends
  const level = state.live?.elo || ladderLevel();
  const minutes = Math.round(openings.length * 0.25 + spots.length * 0.75 + recall.length * 1.5 + (line ? 5 : 0) + 15);
  const STAGES = [
    ['warm', 'Warm up', warm.length ? [openings.length && plural(openings.length, 'opening move'), spots.length && plural(spots.length, 'position'), recall.length && plural(recall.length, 'plan')].filter(Boolean).join(', ') : 'nothing due', warm.length > 0],
    ['learn', 'New idea', line ? `${learnRep.name}: ${K.numbered(line)}` : state.reps.length ? 'every line learned' : 'no openings yet', !!line],
    ['game', 'Game', state.live ? 'finish your game' : `Stockfish, about ${level}${playRep ? `, from ${playRep.name}` : ''}`, true],
    ['review', 'Review', 'your key moments', true],
  ];
  const { b, under, panel } = playArea((m) => onMove?.(m), playRep?.color === 'b');
  const strip = h('ol', { class: 'stages', 'aria-label': 'Session stages' }, STAGES.map(([id, name, what, on]) => h('li', { 'data-s': id, class: on ? '' : 'off', title: what }, h('strong', {}, name), h('span', {}, what))));
  const where = h('p', { class: 'small soft' }), says = h('div', { class: 'says' }), tools = h('div', { class: 'row' }), extra = h('div', { class: 'stack' }), idea = h('div');
  panel.replaceChildren(strip, h('div', { class: 'stack tight' }, where, says), tools, extra, idea, h('div', {}, pauseSwitch()));

  let path = [], pos = C.parse(C.START), flip = playRep?.color === 'b', onMove = null, lastM = null, deco = {}, asked = 0, right = 0;
  const missed = new Map(), taught = [];
  const check = () => { if (!alive(t)) throw STOP; };
  const show = () => {
    b.set({ pos, last: path.length ? C.bySan(C.play(path.slice(0, -1)), path.at(-1)) : lastM, flip, locked: !onMove, arrows: deco.arrows || [], marks: deco.marks || [] });
    under.replaceChildren(sheet(path, path.length), moveInput((x) => { const m = C.bySan(pos, x); if (!m) return false; onMove?.(m); return true; }));
  };
  const stage = (id) => { const i = STAGES.findIndex((s) => s[0] === id); strip.querySelectorAll('li').forEach((li, k) => { li.classList.toggle('now', k === i); li.classList.toggle('done', i < 0 || k < i); }); idea.replaceChildren(); extra.replaceChildren(); tools.replaceChildren(); };
  const nextMove = () => new Promise((res) => { onMove = (m) => { onMove = null; res(m); }; show(); });
  const press = (labels) => new Promise((res) => tools.replaceChildren(...labels.map(([text, v, main]) => h('button', { class: main ? 'main' : '', onclick: () => { tools.replaceChildren(); res(v); } }, text))));
  const cardAt = (r, p, at) => { const k = C.key(p), s = r.tree[k]?.[0]; return s && p.turn === r.color ? { id: `${r.id}|${k}`, rep: r, key: k, san: s, path: at } : null; };
  async function walkTo(goal, color) {
    flip = color === 'b'; deco = {}; lastM = null;
    const along = path.length <= goal.length && path.every((m, k) => goal[k] === m) && goal.length - path.length <= 6;
    if (!along) { path = goal.slice(0, Math.max(0, goal.length - 1)); pos = C.play(path); show(); }
    while (path.length < goal.length) { await wait(380); check(); path = goal.slice(0, path.length + 1); pos = C.play(path); show(); }
  }
  async function opp(san) { await wait(480); check(); path = [...path, san]; pos = C.play(path); show(); }
  function shortIdea(at) {
    theory(at).then((x) => { const p = x.paras.find((s) => !s.endsWith(':')); if (alive(t) && p) idea.replaceChildren(h('p', { class: 'small soft' }, h('strong', {}, `Idea behind ${at.at(-1)}: `), sentence(p))); }).catch(() => {});
  }

  // One question: find your move here. Returns whether it came without help.
  async function ask(card, level, { record = true, count = true } = {}) {
    check();
    const want = C.bySan(pos, card.san), note = state.notes[card.key], before = path.slice();
    let failed = false, tries = 0;
    const miss = (m) => {
      failed = true; tools.replaceChildren();
      deco = { arrows: [want, ...(m ? [{ ...m, cls: 'miss', w: 10 }] : [])] }; show();
      const detail = h('p', { class: 'soft' });
      says.replaceChildren(h('h1', { class: m ? 'bad' : '' }, `Your move here is ${card.san}`), detail, note ? h('p', {}, note) : '', h('p', { class: 'small soft' }, 'Play it to continue.'));
      fillTheory(idea, [...before, card.san], t);
      if (m) lossText(C.play(before), m, want).then((x) => { if (alive(t) && detail.isConnected) detail.textContent = x; }).catch(() => {});
    };
    if (level === 'teach') {
      deco = { arrows: [want] };
      const why = h('p', { class: 'soft' });
      says.replaceChildren(h('h1', {}, `Play ${card.san}`), why, note ? h('p', {}, note) : '');
      masters(pos).then((d) => { const x = K.table(C.play(before), d).find((r) => r.san === card.san); if (alive(t) && x && why.isConnected) why.textContent = `${d.opening ? d.opening.name + '. ' : ''}Masters choose it in ${pct(x.share)} of ${num(K.total(d))} games.`; }).catch(() => {});
      fillTheory(idea, [...before, card.san], t);
    } else {
      deco = level === 'hint' ? { marks: [want.from] } : {};
      const prev = before.length ? `They played ${before.at(-1)}.` : 'Your first move.';
      says.replaceChildren(h('h1', {}, 'Your move'), h('p', { class: 'soft' }, level === 'hint' ? `${prev} The marked piece moves.` : prev));
      const piece = level === 'cue' && h('button', { onclick: () => { failed = true; deco = { marks: [want.from] }; piece.remove(); show(); } }, 'Show me the piece');
      tools.replaceChildren(piece || '', h('button', { onclick: () => miss(null) }, 'Show me the move'));
    }
    for (;;) {
      const m = await nextMove(); check();
      const san = C.san(pos, m);
      if (san === card.san) break;
      if (level === 'teach' || failed) { deco = { ...deco, arrows: [want] }; show(); continue; }
      if (!tries++) {
        let v = { kind: 'novel' };
        try { v = K.verdict(K.table(pos, await masters(pos)), san); } catch { /* counts as a miss */ }
        check();
        if (v.kind === 'main' || v.kind === 'playable') { says.replaceChildren(h('h1', { class: 'brass' }, `${san} is sound`), h('p', {}, `Masters play it in ${pct(v.share)} of games, but it is not your move here. What is yours?`)); continue; }
      }
      miss(m);
    }
    const ok = !failed;
    tools.replaceChildren(); deco = {};
    path = [...before, card.san]; pos = C.make(pos, want);
    if (level !== 'teach') {
      if (count) { asked++; if (ok) right++; else missed.set(card.id, { kind: 'move', card: { ...card, path: before } }); }
      if (record) { K.record(state, card, ok); save(); }
    }
    says.replaceChildren(h('h1', { class: 'good' }, level === 'teach' ? card.san : ok ? `${card.san}, right` : `${card.san}. Again before you finish.`));
    // Explanation after the move fades with the card: full while new or shaky, one line while learning, none once solid.
    if (ok && level === 'hint') fillTheory(idea, path, t);
    else if (ok && level === 'cue') shortIdea(path);
    else if (ok && level === 'none') idea.replaceChildren();
    show();
    // A full explanation is on screen after new moves, misses and shaky moves: wait for the reader.
    // The one-line idea of a move you are learning stays visible while the game goes on.
    if (level === 'teach' || level === 'hint' || !ok) await pauseToRead(tools, t); else await wait(450);
    check();
    return ok;
  }

  // A position from one of your games where you went wrong: find the better move.
  const why = (p, san) => I.sentence(I.explain(p, C.bySan(p, san))) || 'It keeps the position together; Stockfish rates it clearly higher.';
  async function spot(card, { record = true, count = true } = {}) {
    check();
    const p = C.parse(card.fen), g = state.games.find((x) => x.id === card.game), want = C.bySan(p, card.san);
    flip = p.turn === 'b'; path = []; pos = p; deco = {}; lastM = null; idea.replaceChildren(); show();
    let failed = false;
    const when = g ? `your game on ${new Date(g.done || g.t).toLocaleDateString('en', { day: 'numeric', month: 'short' })}` : 'one of your games';
    says.replaceChildren(h('h1', {}, 'Find a better move'), h('p', { class: 'soft' }, `From ${when}: you played ${card.played} here. ${side(p.turn)} to move.`));
    const reveal = (m) => {
      failed = true; tools.replaceChildren();
      deco = { arrows: [...card.answers.map((s) => C.bySan(p, s)).filter(Boolean).map((a, k) => ({ ...a, cls: k ? 'alt' : 'best', w: k ? 11 : 16 })).reverse(), ...(m ? [{ ...m, cls: 'miss', w: 10 }] : [])] }; show();
      const after = h('p', { class: 'soft' });
      says.replaceChildren(h('h1', { class: m ? 'bad' : '' }, `${card.san} is the move`), h('p', {}, why(p, card.san)), after,
        card.answers.length > 1 ? h('p', { class: 'small soft' }, `Also fine: ${card.answers.slice(1).join(', ')}.`) : '', h('p', { class: 'small soft' }, 'Play it to continue. This position comes back until you find it yourself.'));
      if (m) analyse(C.make(p, m), 1, true).then((a) => {
        const q = C.make(p, m), r = a.best && C.byUci(q, a.best);
        if (alive(t) && r && after.isConnected) after.textContent = `${C.san(p, m)} allows ${C.san(q, r)}: ${(I.sentence(I.explain(q, r).filter((f) => f.kind !== 'risk'), 2) || 'a strong reply.').replace(/^./, (c) => c.toLowerCase())}`;
      }).catch(() => {});
    };
    const piece = h('button', { onclick: () => { failed = true; deco = { marks: [want.from] }; piece.remove(); show(); } }, 'Show me the piece');
    tools.replaceChildren(piece, h('button', { onclick: () => reveal(null) }, 'Show me the move'));
    for (;;) {
      const m = await nextMove(); check();
      const san = C.san(pos, m);
      if (G.accepts(card, san)) { lastM = m; pos = C.make(p, m); break; }
      if (failed) { show(); continue; }
      reveal(m);
    }
    const ok = !failed;
    tools.replaceChildren(); deco = {}; show();
    if (count) { asked++; if (ok) right++; else missed.set(card.id, { kind: 'spot', card }); }
    if (record) { K.record(state, card, ok); save(); }
    says.replaceChildren(h('h1', { class: 'good' }, ok ? `${C.san(p, lastM)}, well found` : `${C.san(p, lastM)}. Again before you finish.`), ok ? h('p', {}, why(p, C.san(p, lastM))) : '');
    await pauseToRead(tools, t, 'Next →'); check();
    return ok;
  }
  async function warmUp() {
    for (const [i, x] of warm.entries()) {
      where.textContent = `Warm up · ${i + 1} of ${warm.length}${x.kind === 'move' ? ` · ${x.c.rep.name}` : ''}`;
      if (x.kind === 'move') { await walkTo(x.c.path, x.c.rep.color); await ask(x.c, K.helpLevel(K.getCard(state, x.c))); }
      else if (x.kind === 'spot') await spot(x.c);
      else await planCard(x.c.rep, x.c.path, false);
    }
    await fix();
  }
  async function learn() {
    where.textContent = `New idea · ${learnRep.name}`;
    flip = learnRep.color === 'b'; path = []; pos = C.parse(C.START); deco = {}; lastM = null; show();
    for (const s of line) {
      check();
      const c = cardAt(learnRep, pos, path.slice());
      if (!c) { await opp(s); continue; }
      const st = K.getCard(state, c);
      if (st) await ask(c, K.helpLevel(st));
      else { await ask(c, 'teach'); taught.push(c); }
    }
    // The same line once more from memory, then the plan where it ends.
    path = []; pos = C.parse(C.START); deco = {}; idea.replaceChildren(); show();
    where.textContent = `New idea · ${learnRep.name} · from memory`;
    says.replaceChildren(h('h1', {}, 'Once more, from memory'), h('p', { class: 'soft' }, 'The same line. No arrows this time.'));
    await wait(1200); check();
    for (const s of line) {
      check();
      const c = cardAt(learnRep, pos, path.slice());
      if (!c) { await opp(s); continue; }
      const st = K.getCard(state, c);
      await ask(c, st ? K.helpLevel(st) : 'cue');
    }
    if (newPlan && K.planCards(state, learnRep).some((c) => c.key === K.keyOf(line))) await planCard(learnRep, line, true);
    await fix();
  }
  async function planCard(r, leaf, first) {
    where.textContent = `Plan · ${r.name}`;
    await walkTo(leaf, r.color); deco = {}; show();
    const key = C.key(pos), card = K.planCard(r, leaf), box = h('div', { class: 'stack' }, h('p', { class: 'soft' }, 'Reading master games from here…'));
    const words = h('textarea', { id: 'plan-words', placeholder: 'In a sentence or two: where do your pieces go, which pawn break, what are you aiming at?', 'aria-label': 'Your plan' });
    const reveal = async () => {
      try {
        const pl = await K.planFrom(leaf, masters); check();
        if (!pl.cont.length) return box.replaceChildren(h('p', { class: 'soft' }, 'Too few master games go past this position to show a plan. Write your own from Study and the engine line.'));
        const me = r.color, list = (c) => {
          const items = [];
          const cs = pl.castle[c];
          if (cs) items.push(cs.done ? `Already castled ${cs.side}` : `Castles ${cs.side} (${cs.label})`);
          if (pl.breaks[c].length) items.push(`Pawn ${pl.breaks[c].length > 1 ? 'breaks' : 'break'}: ${pl.breaks[c].join(', ')}`);
          items.push(...pl.routes[c].slice(0, 2));
          return items.length ? h('ul', {}, items.map((x) => h('li', {}, x))) : h('p', { class: 'small soft' }, 'Nothing stands out in the main line.');
        };
        box.replaceChildren(h('h3', {}, 'How masters continue'), h('p', {}, K.numberedFrom(leaf.length, pl.cont)), h('p', { class: 'small soft' }, `The most played move each time, from ${plural(pl.games, 'master game')} at the start.`),
          h('div', { class: 'plan' }, h('div', {}, h('strong', {}, 'You'), list(me)), h('div', {}, h('strong', {}, 'They'), list(me === 'w' ? 'b' : 'w'))),
          pl.trades.length ? h('p', {}, h('strong', {}, 'Typical trades: '), pl.trades.map((x) => `${x.label} (${x.text})`).join(', ')) : '');
        // Draw your side's pawn breaks on the board.
        let p = pos; const arrows = [];
        for (const s of pl.cont) { const m = C.bySan(p, s); if (p.turn === me && m.piece === 'p' && pl.breaks[me].some((x) => x.endsWith(s))) arrows.push({ ...m, w: 12 }); p = C.make(p, m); }
        deco = { arrows }; show();
      } catch (e) { if (e === STOP) throw e; box.replaceChildren(h('p', { class: 'bad' }, e.message)); }
    };
    if (first) {
      says.replaceChildren(h('h1', {}, 'What happens next'), h('p', { class: 'soft' }, 'Your line ends here. Read how masters continue, then put the plan in your own words. In a day or two you will be asked to recall it.'));
      words.value = state.plans[key] || '';
      extra.replaceChildren(box, words);
      await reveal();
      await press([['Save plan and continue', 1, true]]); check();
      if (words.value.trim()) state.plans[key] = words.value.trim();
      K.record(state, card, true); save();
    } else {
      says.replaceChildren(h('h1', {}, 'What is your plan here?'), h('p', { class: 'soft' }, `${r.name}, after ${K.numbered(leaf).split(' ').slice(-3).join(' ')}. Think it through or write it down, then compare.`));
      extra.replaceChildren(words);
      await press([['Show the plan', 1, true]]); check();
      const mine = state.plans[key], now = words.value.trim();
      extra.replaceChildren(mine ? h('div', { class: 'says' }, h('strong', {}, 'Your saved plan'), h('p', {}, mine)) : '', now && now !== mine ? h('p', {}, h('strong', {}, 'Just now: '), now) : '', box);
      await reveal();
      const ok = await press([['I knew the plan', true, true], ['I did not', false]]); check();
      if (now && !mine) state.plans[key] = now;
      asked++; if (ok) right++;
      K.record(state, card, ok); save();
    }
    extra.replaceChildren(); deco = {}; show();
  }
  async function fix() {
    let round = [...missed.values()]; missed.clear();
    for (let pass = 0; pass < 2 && round.length; pass++) {
      const again = [];
      for (const [i, x] of round.entries()) {
        where.textContent = `Once more · ${i + 1} of ${round.length}`;
        if (x.kind === 'spot') { if (!await spot(x.card, { record: false, count: false })) again.push(x); continue; }
        await walkTo(x.card.path, x.card.rep.color);
        if (!await ask(x.card, 'cue', { record: false, count: false })) again.push(x);
      }
      round = again;
    }
  }
  // A real game at your ladder level, from the opening you are learning. The Play tab's game, inside the session.
  async function game() {
    where.textContent = 'Game';
    let g = state.live;
    if (!g) {
      flip = playRep?.color === 'b'; path = []; pos = C.parse(C.START); deco = {}; lastM = null; show();
      says.replaceChildren(h('h1', {}, 'Now a real game'), h('p', { class: 'soft' }, `Stockfish at about ${level}${playRep ? `, from your ${playRep.name}. Your opponent plays master moves while the game is in theory, then the engine takes over` : ''}. Stuck? Ask for an idea: it counts as help.`));
      if (!await press([['Play the game', true, true], ['Skip it today', false]])) return null;
      check();
      g = state.live = newGame({ color: playRep?.color || 'w', elo: level, rep: playRep?.id || null }); save();
    }
    const box = h('div', { class: 'stack', style: 'gap:16px' });
    says.hidden = true; extra.replaceChildren(box);
    return new Promise((res) => {
      const ctl = runGame({ g, b, under, box, t, onEnd: (done) => { onMove = null; says.hidden = false; extra.replaceChildren(); res(done); } });
      onMove = (m) => ctl.move(m);
    });
  }
  // The game's key moments, one at a time: what you played, what it allowed, what was better and why.
  async function reviewIt(gm) {
    if (!gm) return;
    where.textContent = 'Review';
    const bar = h('progress', { max: gm.moves.length + 1, value: 0, 'aria-label': 'Review progress' });
    says.replaceChildren(h('h1', {}, headline(gm)), h('p', {}, ratingLine(gm)), h('p', { class: 'soft' }, 'Stockfish is going through the game…'), bar);
    let rv;
    // If Stockfish fails here, offer the restart and carry on with the review once it works.
    for (;;) {
      try { rv = await analyseGame(gm, (i) => { bar.value = i; }); break; } catch (e) {
        check(); bar.remove();
        const skip = await new Promise((res) => { says.append(engineHelp(e, () => res(false))); tools.replaceChildren(h('button', { onclick: () => res(true) }, 'Skip the review')); });
        check(); tools.replaceChildren();
        if (skip) return;
        says.append(bar);
      }
    }
    check();
    const ps = positions(gm.moves);
    for (const [k, i] of rv.moments.entries()) {
      where.textContent = `Review · key moment ${k + 1} of ${rv.moments.length}`;
      const mo = moment(gm, i, ps);
      flip = gm.color === 'b'; path = gm.moves.slice(0, i); pos = ps[i]; lastM = null; deco = { arrows: mo.arrows }; show();
      says.replaceChildren(...mo.nodes);
      await pauseToRead(tools, t, k + 1 < rv.moments.length ? 'Next moment →' : 'Finish →'); check();
    }
    gameSummary = `Accuracy ${rv.acc ?? '–'}%${rv.moments.length ? '' : ', with no costly moves after the opening'}.${rv.cards ? ` ${plural(rv.cards, 'position')} from this game ${rv.cards === 1 ? 'joins' : 'join'} your warm-up.` : ''}`;
  }
  let gameSummary = '';
  function finish(gm) {
    stage(null); where.textContent = 'Session done';
    const soon = Date.now() + K.DAY, tomorrow = K.due(state, state.reps, soon).length + K.duePlans(state, state.reps, soon).length + G.duePositions(state, soon).length;
    const streakN = K.streak(state.log);
    says.replaceChildren(h('h1', {}, gm ? headline(gm) : asked ? `${right} of ${asked} right first time` : 'Session done'),
      gm ? h('p', {}, ratingLine(gm)) : '', gameSummary ? h('p', {}, gameSummary) : '',
      h('p', { class: 'soft' }, [gm && asked ? `Warm-up: ${right} of ${asked} right first time.` : '', taught.length ? `You learned ${plural(taught.length, 'new move')}.` : '', `${plural(tomorrow, 'item')} due by tomorrow.`, streakN ? `${plural(streakN, 'day')} in a row.` : ''].filter(Boolean).join(' ')));
    tools.replaceChildren(h('button', { class: 'main', onclick: () => { location.hash = 'progress'; } }, 'See your progress'),
      gm ? h('button', { onclick: () => { location.hash = `review/${gm.id}`; } }, 'Full review') : '',
      line ? h('button', { onclick: () => openStudy(learnRep.id, line) }, 'Study the new line') : '');
    status();
  }
  async function run() {
    let gm = null;
    try {
      for (const [id, fn] of [['warm', warmUp], ['learn', learn], ['game', async () => { gm = await game(); }], ['review', () => reviewIt(gm)]]) {
        if (!STAGES.find((s) => s[0] === id)[3]) continue;
        stage(id);
        try { await fn(); } catch (e) { if (e === STOP) throw e; toast(`${e.message} Moving on.`); }
      }
      finish(gm);
    } catch (e) { if (e !== STOP) throw e; }
  }
  where.textContent = 'Today';
  says.replaceChildren(h('h1', {}, 'Today’s session'), h('p', { class: 'soft' }, `About ${minutes} minutes, in one flow: warm up on what is due, learn one new idea, play it in a real game against Stockfish at your level, then go through the moments that decided it. Your mistakes come back as positions to practise.`),
    state.reps.length ? '' : h('p', { class: 'small soft' }, 'No openings yet. Today will still give you a game and its review; build an opening in the Openings tab to add theory.'));
  tools.replaceChildren(h('button', { class: 'main', onclick: run }, state.live ? 'Continue' : 'Start'));
  if (line) idea.replaceChildren(h('p', { class: 'small soft' }, `New today: ${learnRep.name}, ${K.numbered(line)}`));
  show();
}
