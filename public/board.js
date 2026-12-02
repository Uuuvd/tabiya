// SVG board: click or drag to move, arrows, square highlights. Pieces are drawn here.
import * as C from './chess.js';
const NS = 'http://www.w3.org/2000/svg';
const el = (t, a = {}, ...kids) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); e.append(...kids); return e; };
const BASE = '<rect x="27" y="80" width="46" height="10" rx="3"/>';
const SHAPES = {
  p: `<path d="M36 80Q46 66 44 50H56Q54 66 64 80Z"/><rect x="37" y="45" width="26" height="7" rx="3"/><circle cx="50" cy="33" r="13.5"/>${BASE}`,
  r: `<path d="M29 22h11v8h5v-8h10v8h5v-8h11v17l-7 6v25l7 10H29l7-10V45l-7-6Z"/><path class="ln" d="M36 45H64M36 70H64"/>${BASE}`,
  n: `<path d="M33 80C32 64 48 60 48 47C43 50 38 57 30 55C23 53 22 46 27 40C32 33 34 29 38 24L39 12L48 19C66 21 76 40 70 80Z"/><circle class="dot" cx="43" cy="32" r="3"/><path class="ln" d="M53 24C64 32 67 46 65 62"/>${BASE}`,
  b: `<path d="M36 80L43 60H57L64 80Z"/><path d="M50 20C67 34 68 50 58 58H42C32 50 33 34 50 20Z"/><circle cx="50" cy="16" r="5.5"/><path class="ln" d="M50 32V47M43 39H57"/><rect x="36" y="56" width="28" height="7" rx="3"/>${BASE}`,
  q: `<path d="M22 32L33 62H67L78 32L62 47L50 24L38 47Z"/><circle cx="21" cy="28" r="5"/><circle cx="79" cy="28" r="5"/><circle cx="50" cy="19" r="5.5"/><path d="M33 80L37 62H63L67 80Z"/><path class="ln" d="M35 66H65"/>${BASE}`,
  k: `<path d="M46.5 9h7v6.500h6.500v7h-6.500V31h-7v-8.500H40v-7h6.500Z"/><path d="M50 36C56 25 78 27 75 45C73 55 66 60 64 66H36C34 60 27 55 25 45C22 27 44 25 50 36Z"/><path d="M32 80L36 66H64L68 80Z"/><path class="ln" d="M36 66H64M50 38V58"/>${BASE}`,
};

export class Board {
  constructor(host, onMove) {
    this.onMove = onMove; this.flip = false; this.locked = false; this.sel = null; this.arrows = []; this.marks = []; this.last = null;
    this.pos = C.parse(C.START);
    this.svg = el('svg', { viewBox: '0 0 800 800', class: 'board', role: 'img', 'aria-label': 'Chess board' });
    host.replaceChildren(this.svg);
    this.svg.addEventListener('pointerdown', (e) => this.down(e));
    this.svg.addEventListener('pointermove', (e) => this.drag(e));
    this.svg.addEventListener('pointerup', (e) => this.up(e));
    this.svg.addEventListener('pointercancel', () => { this.held = null; this.draw(); });
  }
  xy(s) { const f = s & 7, r = s >> 3; return this.flip ? [(7 - f) * 100, r * 100] : [f * 100, (7 - r) * 100]; }
  at(e) {
    const b = this.svg.getBoundingClientRect(), x = ((e.clientX - b.left) / b.width) * 8, y = ((e.clientY - b.top) / b.height) * 8;
    if (x < 0 || y < 0 || x >= 8 || y >= 8) return -1;
    return this.flip ? (7 - (x | 0)) + (y | 0) * 8 : (x | 0) + (7 - (y | 0)) * 8;
  }
  set({ pos, last = null, arrows = [], marks = [], locked = false, flip = this.flip }) {
    Object.assign(this, { pos, last, arrows, marks, locked, flip, sel: null, held: null });
    this.moves = C.legal(pos);
    this.draw();
  }
  attempt(from, to) {
    const m = this.moves.find((x) => x.from === from && x.to === to && (!x.promo || x.promo === 'q'));
    if (!m) return false;
    this.sel = null; this.held = null;
    this.onMove(m);
    return true;
  }
  down(e) {
    if (this.locked || e.button) return;
    const s = this.at(e);
    if (s < 0) return;
    e.preventDefault();
    if (this.sel !== null && this.sel !== s && this.attempt(this.sel, s)) return;
    if (C.colorOf(this.pos.b[s]) === this.pos.turn) {
      this.wasSel = this.sel === s;
      this.sel = s; this.held = s;
      this.svg.setPointerCapture(e.pointerId);
    } else this.sel = null;
    this.draw();
  }
  drag(e) {
    if (this.held == null) return;
    const g = this.svg.querySelector(`[data-s="${this.held}"]`), b = this.svg.getBoundingClientRect();
    if (g) { g.setAttribute('transform', `translate(${((e.clientX - b.left) / b.width) * 800 - 50} ${((e.clientY - b.top) / b.height) * 800 - 50})`); g.parentNode.append(g); }
  }
  up(e) {
    if (this.held == null) return;
    const from = this.held, to = this.at(e);
    this.held = null;
    if (to !== from && to >= 0 && this.attempt(from, to)) return;
    if (to === from && this.wasSel) this.sel = null;
    this.draw();
  }
  draw() {
    const g = el('g');
    for (let s = 0; s < 64; s++) {
      const [x, y] = this.xy(s), dark = ((s & 7) + (s >> 3)) % 2 === 0;
      g.append(el('rect', { x, y, width: 100, height: 100, class: dark ? 'dk' : 'lt' }));
      if (this.last && (s === this.last.from || s === this.last.to)) g.append(el('rect', { x, y, width: 100, height: 100, class: 'last' }));
      // Marks are squares (highlighted like a selection) or { s, cls } for coloured rings: 'danger' (your loose piece), 'target' (theirs).
      if (s === this.sel || this.marks.includes(s)) g.append(el('rect', { x: x + 4, y: y + 4, width: 92, height: 92, class: 'sel' }));
      for (const k of this.marks) if (k?.s === s) g.append(el('circle', { cx: x + 50, cy: y + 50, r: 44, class: `mk ${k.cls}` }));
      const t = (cls, tx, ty, str) => { const n = el('text', { x: tx, y: ty, class: `co ${cls}`, 'text-anchor': tx % 100 > 50 ? 'end' : 'start' }); n.textContent = str; g.append(n); };
      if (y === 700) t(dark ? 'ondk' : 'onlt', x + 92, y + 94, 'abcdefgh'[s & 7]);
      if (x === 0) t(dark ? 'ondk' : 'onlt', x + 8, y + 22, (s >> 3) + 1);
    }
    const pieces = el('g');
    this.pos.b.forEach((p, s) => {
      if (!p) return;
      const [x, y] = this.xy(s), n = el('g', { transform: `translate(${x} ${y})`, class: `pc ${C.colorOf(p) === 'w' ? 'wh' : 'bl'}`, 'data-s': s });
      n.innerHTML = SHAPES[p.toLowerCase()];
      pieces.append(n);
    });
    g.append(pieces);
    if (this.sel !== null && !this.locked) for (const m of this.moves.filter((m) => m.from === this.sel && (!m.promo || m.promo === 'q'))) {
      const [x, y] = this.xy(m.to);
      g.append(el('circle', m.capture ? { cx: x + 50, cy: y + 50, r: 43, class: 'ring' } : { cx: x + 50, cy: y + 50, r: 14, class: 'hint' }));
    }
    for (const a of this.arrows) {
      const [x1, y1] = this.xy(a.from).map((v) => v + 50), [x2, y2] = this.xy(a.to).map((v) => v + 50);
      const d = Math.hypot(x2 - x1, y2 - y1) || 1, ux = (x2 - x1) / d, uy = (y2 - y1) / d, w = a.w || 16, hx = x2 - ux * 38, hy = y2 - uy * 38;
      g.append(el('g', { class: `arrow ${a.cls || ''}` },
        el('line', { x1: x1 + ux * 22, y1: y1 + uy * 22, x2: hx, y2: hy, 'stroke-width': w }),
        el('polygon', { points: `${x2 - ux * 8},${y2 - uy * 8} ${hx - uy * w * 1.5},${hy + ux * w * 1.5} ${hx + uy * w * 1.5},${hy - ux * w * 1.5}` })));
    }
    this.svg.replaceChildren(g);
  }
}
