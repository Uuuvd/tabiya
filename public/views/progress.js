// The Progress tab: one number that matters (your practice rating against your goal), the games behind it,
// and the material you are building: positions from your mistakes and your openings.
import * as K from '../core.js';
import * as G from '../game.js';
import { h, $, pct, plural, side, state, render, save, bar } from '../ui.js';
import { headline } from './play.js';

function ratingChart(hist, goal) {
  const W = 600, H = 150, pad = 4, rs = hist.map((x) => x.r);
  const lo = Math.floor((Math.min(...rs, goal) - 50) / 100) * 100, hi = Math.ceil((Math.max(...rs, goal) + 50) / 100) * 100;
  const NS = 'http://www.w3.org/2000/svg', el = (t, a = {}, text) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); if (text != null) e.textContent = text; return e; };
  const x = (i) => (hist.length > 1 ? pad + (i / (hist.length - 1)) * (W - 2 * pad) : W / 2), y = (v) => H - ((v - lo) / (hi - lo)) * H;
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, class: 'graph rating', role: 'img', 'aria-label': `Practice rating from ${rs[0]} to ${rs.at(-1)}, goal ${goal}` });
  for (let v = lo; v <= hi; v += (hi - lo > 600 ? 200 : 100)) svg.append(el('line', { x1: 0, x2: W, y1: y(v), y2: y(v), class: 'grid' }), el('text', { x: 2, y: y(v) - 3, class: 'ax' }, v));
  svg.append(el('line', { x1: 0, x2: W, y1: y(goal), y2: y(goal), class: 'goal' }), el('text', { x: W - 2, y: y(goal) - 4, class: 'ax', 'text-anchor': 'end' }, `goal ${goal}`));
  svg.append(el('polyline', { points: hist.map((p, i) => `${x(i)},${y(p.r)}`).join(' '), class: 'line' }));
  const dot = el('circle', { r: 4.5, class: 'hover', visibility: 'hidden' });
  svg.append(el('circle', { cx: x(hist.length - 1), cy: y(rs.at(-1)), r: 4.5, class: 'end' }), dot);
  const tip = h('div', { class: 'tip', hidden: true }), wrap = h('div', { class: 'graphwrap' }, svg, tip);
  svg.addEventListener('pointermove', (e) => {
    const b = svg.getBoundingClientRect(), i = Math.max(0, Math.min(hist.length - 1, Math.round((((e.clientX - b.left) / b.width) * W - pad) / (W - 2 * pad) * (hist.length - 1)))), p = hist[i];
    dot.setAttribute('cx', x(i)); dot.setAttribute('cy', y(p.r)); dot.setAttribute('visibility', 'visible');
    const g = p.g && state.games.find((q) => q.id === p.g);
    tip.hidden = false; tip.textContent = `${p.r} · ${g ? headline(g) : 'starting estimate'} · ${new Date(p.t).toLocaleDateString('en', { day: 'numeric', month: 'short' })}`;
    tip.style.left = `${Math.min(b.width - 220, Math.max(0, (x(i) / W) * b.width - 80))}px`;
  });
  svg.addEventListener('pointerleave', () => { tip.hidden = true; dot.setAttribute('visibility', 'hidden'); });
  return wrap;
}

export function progressView() {
  const main = $('main'), R = state.rating, games = state.games.slice().reverse();
  if (!R && !state.reps.length) return main.replaceChildren(h('div', { class: 'stack' }, h('h1', {}, 'Nothing to show yet'), h('p', { class: 'soft' }, 'Play a game against Stockfish or build an opening. Your progress collects here.'),
    h('div', { class: 'row' }, h('button', { class: 'main', onclick: () => { location.hash = 'play'; } }, 'Play a game'), h('button', { onclick: () => { location.hash = 'openings'; } }, 'Build an opening'))));
  const secs = [];
  if (R) {
    const span = Math.max(1, R.goal - R.start), done = Math.max(0, Math.min(1, (R.now - R.start) / span));
    const goalIn = h('input', { type: 'number', min: 450, max: 3190, step: 50, value: R.goal, id: 'goal', style: 'width:90px', 'aria-label': 'Goal rating' });
    const last10 = state.games.slice(-10), score = last10.reduce((a, g) => a + G.scoreFor(g.result, g.color), 0);
    secs.push(h('section', { class: 'stack' },
      h('div', { class: 'today' }, h('div', { class: 'stack tight' }, h('p', { class: 'soft' }, 'Practice rating'), h('h1', { class: 'big' }, R.now),
          h('p', { class: 'soft' }, R.now >= R.goal ? `Goal of ${R.goal} reached. Set a new one.` : `${R.goal - R.now} to your goal of ${R.goal} · you started at ${R.start}`)),
        h('form', { class: 'row', onsubmit: (e) => { e.preventDefault(); R.goal = Math.max(450, Math.min(3190, Math.round(+goalIn.value / 50) * 50)); save(); render(); } }, h('label', { class: 'small soft' }, 'Goal', goalIn), h('button', {}, 'Set'))),
      h('div', { class: 'goalbar', role: 'img', 'aria-label': `${Math.round(done * 100)}% of the way from ${R.start} to ${R.goal}` }, h('i', { style: `width:${done * 100}%` })),
      R.history.length > 1 ? ratingChart(R.history, R.goal) : '',
      h('p', { class: 'small soft' }, `A practice rating against Stockfish, not a Lichess or FIDE rating. Games where you asked for help on more than 3 moves move it half as much.${last10.length ? ` Last ${plural(last10.length, 'game')}: ${score} points.` : ''}`)));
  }
  if (games.length) secs.push(h('section', { class: 'stack' }, h('h2', {}, 'Games'), h('div', { class: 'scroll' }, h('table', {},
    h('thead', {}, h('tr', {}, h('th', {}, 'Result'), h('th', {}, 'Opening'), h('th', { class: 'num' }, 'Stockfish'), h('th', { class: 'num' }, 'Accuracy'), h('th', { class: 'num' }, 'Help'), h('th', { class: 'num' }, 'Rating'), h('th', {}, ''))),
    h('tbody', {}, games.slice(0, 30).map((g) => {
      const d = g.after - g.before, s = G.scoreFor(g.result, g.color);
      return h('tr', { class: 'pick', onclick: () => { location.hash = `review/${g.id}`; } },
        h('td', {}, h('span', { class: s === 1 ? 'good' : s === 0 ? 'bad' : 'soft' }, s === 1 ? 'Won' : s === 0 ? 'Lost' : 'Draw'), h('span', { class: 'small soft' }, ` ${side(g.color)}, ${g.reason}`)),
        h('td', { class: 'small' }, g.opening || '–'), h('td', { class: 'num' }, g.elo), h('td', { class: 'num' }, g.review?.acc != null ? `${g.review.acc}%` : '–'),
        h('td', { class: 'num soft' }, g.helped.length || ''), h('td', { class: `num ${d >= 0 ? 'good' : 'bad'}` }, `${d >= 0 ? '+' : '−'}${Math.abs(d)}`), h('td', {}, h('button', { class: 'bare' }, 'Review')));
    }))))));
  const pz = Object.values(state.positions || {});
  if (pz.length) {
    const n = { new: 0, shaky: 0, learning: 0, solid: 0, total: pz.length };
    for (const c of pz) n[K.stage(K.getCard(state, c))]++;
    const due = G.duePositions(state).length;
    secs.push(h('section', { class: 'stack tight' }, h('h2', {}, 'Positions from your games'),
      h('p', { class: 'soft' }, `${plural(pz.length, 'position')} where you went wrong, now practised until you find the better move.${due ? ` ${due} in your next warm-up.` : ''}`), bar(n),
      h('p', { class: 'small soft' }, `${n.solid} solid, ${n.learning} learning, ${n.shaky} shaky, ${n.new} new`)));
  }
  if (state.reps.length) secs.push(h('section', { class: 'stack' }, h('h2', {}, 'Openings'), state.reps.map((r) => {
    const n = K.summary(state, r);
    return h('div', { class: 'rep slim' }, h('div', {}, h('h3', {}, r.name), h('p', { class: 'small soft' }, `${side(r.color)} · ${plural(n.total, 'move')}`)), bar(n), h('p', { class: 'small soft' }, `${pct(n.solid / (n.total || 1))} solid`));
  })));
  const days = 7 * 18, start = new Date(); start.setHours(12); start.setDate(start.getDate() - days + 7 - ((start.getDay() + 6) % 7));
  if (Object.keys(state.log).length || games.length) {
    const played = new Map();
    for (const g of state.games) { const k = K.dayKey(g.done || g.t); played.set(k, (played.get(k) || 0) + 1); }
    secs.push(h('section', { class: 'stack' }, h('h2', {}, 'Practice, last 18 weeks'), h('div', { class: 'heat' }, Array.from({ length: days }, (_, i) => {
      const d = new Date(start); d.setDate(d.getDate() + i);
      const k = K.dayKey(d), l = state.log[k], gN = played.get(k) || 0, busy = (l ? l[0] : 0) + gN * 10;
      return h('i', { class: d > new Date() ? '' : busy ? (busy >= 20 ? 'b' : 'a') : '', style: d.getTime() > Date.now() + 12 * 36e5 ? 'visibility:hidden' : '',
        title: `${k}: ${[l ? `${l[0]} recalled, ${pct(l[1] / l[0])} right first time` : '', gN ? plural(gN, 'game') : ''].filter(Boolean).join(', ') || 'no practice'}` });
    })), K.streak(state.log) ? h('p', { class: 'small soft' }, `${plural(K.streak(state.log), 'day')} in a row.`) : ''));
  }
  main.replaceChildren(h('div', { class: 'stack wide' }, secs));
}
