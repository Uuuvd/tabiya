// Tabiya local server. No dependencies: needs Node 18+ and, optionally, Stockfish.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUB = path.join(ROOT, 'public');
const DATA = process.env.TABIYA_DATA || path.join(ROOT, 'data');
const PORT = +process.env.PORT || 4173;
const AGE = 60 * 864e5; // master statistics barely move: refetch after 60 days
const CACHE = path.join(DATA, 'cache');
const PROGRESS = path.join(DATA, 'progress.json');
await fs.mkdir(CACHE, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const FEN_RE = /^[pnbrqkPNBRQK1-8/]{15,80} [wb] (-|[KQkq]{1,4}) (-|[a-h][36]) \d{1,3} \d{1,3}$/;
export const MOVES_RE = /^[a-hNBRQKOx1-8=+#\-]{2,8}$/;

async function writeAtomic(file, text) {
  const tmp = `${file}.${crypto.randomBytes(4).toString('hex')}`;
  await fs.writeFile(tmp, text);
  await fs.rename(tmp, file);
}
const fileFor = (kind, id) => path.join(CACHE, `${kind}-${crypto.createHash('sha1').update(id).digest('hex')}.json`);
const readJson = async (f) => { try { return JSON.parse(await fs.readFile(f, 'utf8')); } catch { return null; } };

// One request at a time per upstream, spaced out, backing off when asked to.
function lane(gap) {
  let tail = Promise.resolve(), until = 0;
  return (job) => {
    const run = tail.then(async () => {
      if (Date.now() < until) throw Object.assign(new Error('The database asked us to slow down. Try again in a minute.'), { status: 429 });
      try { return await job(); } catch (e) {
        if (e.status === 429) until = Date.now() + 60000;
        throw e;
      } finally { await sleep(gap); }
    });
    tail = run.catch(() => {});
    return run;
  };
}
const lichess = lane(300), wiki = lane(200), engineLane = lane(0);

async function getJson(url) {
  let r;
  try { r = await fetch(url, { headers: { accept: 'application/json', 'user-agent': 'tabiya-opening-trainer/1.0' }, signal: AbortSignal.timeout(15000) }); }
  catch { throw Object.assign(new Error('Could not reach the database. Positions you have already visited still work offline.'), { status: 502 }); }
  if (!r.ok) throw Object.assign(new Error(r.status === 429 ? 'The database asked us to slow down. Try again in a minute.' : `The database answered with error ${r.status}.`), { status: r.status === 429 ? 429 : 502 });
  return r.json();
}
async function cached(kind, id, load) {
  const f = fileFor(kind, id), hit = await readJson(f);
  if (hit && Date.now() - hit.at < AGE) return hit.body;
  try {
    const body = await load();
    await writeAtomic(f, JSON.stringify({ at: Date.now(), id, body }));
    return body;
  } catch (e) {
    if (hit) return hit.body; // stale beats nothing when offline
    throw e;
  }
}

const masters = (fen) => cached('masters', fen.split(' ').slice(0, 4).join(' '), () => lichess(async () => {
  const q = new URLSearchParams({ fen, moves: '12', topGames: '4' });
  return getJson(`https://explorer.lichess.org/masters?${q}`);
}));

export function wikiText(w) {
  let s = w.replace(/<!--[\s\S]*?-->/g, '').replace(/<ref[^>]*\/>/g, '').replace(/<ref[\s\S]*?<\/ref>/g, '');
  for (let prev; prev !== s;) { prev = s; s = s.replace(/\{\{[^{}]*\}\}/g, '').replace(/\{\|[^{}]*\|\}/g, ''); }
  s = s.replace(/\[\[(?:File|Image|Category):[^\]]*\]\]/gi, '')
    .replace(/\[\[[^\]|]*\|([^\]]*)\]\]/g, '$1').replace(/\[\[([^\]]*)\]\]/g, (_, t) => t.replace(/^\/|^\.\.\/.*/, ''))
    .replace(/\[https?:\S+ ([^\]]*)\]/g, '$1').replace(/<[^>]+>/g, '').replace(/'''?/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&ndash;/g, '–').replace(/&mdash;/g, '—');
  const out = [];
  for (const line of s.split('\n').map((x) => x.trim())) {
    const h = line.match(/^=+\s*(.*?)\s*=+$/);
    if (h) {
      if (/^(references|theory table|see also|external links|statistics|footnotes|notes|bibliography)/i.test(h[1])) { if (out.length) break; else continue; }
      continue;
    }
    if (line.length > 60 && !/^[|!*#:]/.test(line)) out.push(line);
    if (out.length === 4) break;
  }
  return out;
}
async function theory(sans) {
  let title = 'Chess Opening Theory';
  sans.forEach((m, i) => { title += `/${i / 2 + 1 | 0}.${i % 2 ? '..' : ' '}${m.replace(/[+#]/g, '')}`; });
  const body = await cached('theory', title, () => wiki(async () => {
    const q = new URLSearchParams({ action: 'parse', page: title, prop: 'wikitext', format: 'json', redirects: '1', formatversion: '2' });
    const j = await getJson(`https://en.wikibooks.org/w/api.php?${q}`);
    return { paras: j.parse ? wikiText(j.parse.wikitext) : [], title: j.parse?.title || title };
  }));
  return { ...body, url: 'https://en.wikibooks.org/wiki/' + body.title.split('/').map((x) => encodeURIComponent(x.replace(/ /g, '_'))).join('/') };
}

// Stockfish. Two long-lived processes, so the opponent's strength limits never touch analysis.
// Each one looks after itself: a process that crashes or stalls is replaced and the search is tried once more,
// a missing program is looked for again after a short wait, and restart() starts it afresh on request.
export const VERSION = 2; // the page compares this with its own, to spot a server started before an update
const notInstalled = () => Object.assign(new Error('Stockfish was not found. Install it (on a Mac: brew install stockfish), then press Restart engine.'), { status: 501 });
const stalled = (m) => Object.assign(new Error(m), { status: 503, retry: true });
function makeEngine(name, setup) {
  let cur = null, missingUntil = 0, restarts = 0, lastError = null;
  const queue = lane(0);
  const get = () => {
    if (cur) return cur;
    if (missingUntil > Date.now()) return null;
    const child = spawn(process.env.STOCKFISH || 'stockfish', [], { stdio: ['pipe', 'pipe', 'ignore'] });
    const me = { child, buf: '', on: null, fail: null };
    const gone = (isMissing) => {
      if (isMissing) missingUntil = Date.now() + 15000;
      if (cur === me) cur = null;
      const f = me.fail; me.fail = me.on = null;
      f?.(isMissing ? notInstalled() : stalled('Stockfish stopped unexpectedly.'));
    };
    child.on('error', (e) => gone(e.code === 'ENOENT'));
    child.on('exit', () => gone(false));
    child.stdin.on('error', () => {});
    child.stdout.on('data', (d) => {
      me.buf += d;
      const lines = me.buf.split('\n'); me.buf = lines.pop();
      lines.forEach((l) => me.on?.(l.trim()));
    });
    child.stdin.write(`uci\n${setup}isready\n`);
    return (cur = me);
  };
  const drop = (e, why) => { if (cur === e) cur = null; const f = e.fail; e.fail = e.on = null; f?.(why); e.child.kill('SIGKILL'); };
  // One search: returns the deepest score and line for each of the top `lines` moves.
  const once = (fen, { prep = '', go, lines = 1, limit = 6000 }) => queue(() => new Promise((ok, no) => {
    const e = get();
    if (!e) return no(notInstalled());
    const t = setTimeout(() => drop(e, stalled('Stockfish stopped answering.')), limit);
    const byDepth = new Map(); // depth -> (line number -> line), so all lines come from one finished depth
    e.fail = (x) => { clearTimeout(t); no(x); };
    e.on = (l) => {
      const m = l.match(/^info .*\bdepth (\d+) .*\bscore (cp|mate) (-?\d+)(?! (?:lower|upper)bound).* pv (.+)$/);
      if (m) { const d = +m[1]; if (!byDepth.has(d)) byDepth.set(d, new Map()); byDepth.get(d).set(+(l.match(/\bmultipv (\d+)/)?.[1] || 1), { depth: d, [m[2]]: +m[3], pv: m[4].split(' ').slice(0, 10) }); }
      if (l.startsWith('bestmove')) {
        clearTimeout(t); e.on = e.fail = null;
        const mv = l.split(' ')[1];
        const depths = [...byDepth.keys()].sort((a, b) => b - a);
        const full = depths.find((d) => byDepth.get(d).size >= lines) ?? depths[0];
        const got = full == null ? [] : [...byDepth.get(full).entries()].sort((a, b) => a[0] - b[0]).map((x) => x[1]).slice(0, lines);
        ok({ best: mv && mv !== '(none)' ? mv : null, lines: got });
      }
    };
    e.child.stdin.write(`${prep}setoption name MultiPV value ${lines}\nposition fen ${fen}\n${go}\n`);
  }));
  // A crash or stall gets one more try on a fresh process before the caller hears about it.
  const search = (fen, opts) => once(fen, opts).catch((e) => {
    if (!e.retry) throw e;
    restarts++; lastError = e.message;
    console.log(`Stockfish (${name}): ${e.message} Started it again.`);
    return once(fen, opts);
  });
  // Start afresh: stop the process (a search in progress is retried on the new one), then wait until it answers.
  async function restart() {
    missingUntil = 0; restarts++;
    if (cur) drop(cur, stalled('Stockfish was restarted.'));
    return queue(() => new Promise((ok, no) => {
      const e = get();
      if (!e) return no(notInstalled());
      const t = setTimeout(() => drop(e, stalled('Stockfish did not answer after a restart.')), 6000);
      e.fail = (x) => { clearTimeout(t); no(x); };
      e.on = (l) => { if (l === 'readyok') { clearTimeout(t); e.on = e.fail = null; ok(); } };
      e.child.stdin.write('isready\n');
    }));
  }
  const status = () => ({ running: !!cur, missing: missingUntil > Date.now(), restarts, lastError });
  return { search, restart, status, kill: () => cur?.child.kill() };
}
const analyst = makeEngine('analyst', 'setoption name Hash value 64\n');
const opponent = makeEngine('opponent', 'setoption name Hash value 16\n');

// Full-strength evaluation, the shape the meter and Study already use.
const evaluate = (fen) => cached('eval', fen, async () => {
  const r = await analyst.search(fen, { go: 'go depth 18 movetime 1200' });
  return { ...(r.lines[0] || { cp: 0, pv: [] }), best: r.best };
});
// Top lines for the coach and for reviews. "fast" is for scanning a whole game.
const analyse = (fen, lines, fast) => cached(`analyse${lines}${fast ? 'f' : ''}`, fen, () =>
  analyst.search(fen, { lines, go: fast ? 'go depth 13 movetime 450' : 'go depth 18 movetime 1500' }));

// How the opponent is held back. From 1320 Stockfish has a calibrated Elo setting; below that it only has
// "Skill Level", so a shallow search and a low skill stand in for weaker play. Those levels are approximate.
// Opponent strength. From 1320 Stockfish limits itself (UCI_Elo). Below that it plays with a low Skill Level
// and a shallow search, as Lichess's weakest Stockfish levels do (skill 0 at depth 1 is about 800); under 900
// it also sometimes picks one of its weaker candidate moves, so a 400 opponent really does blunder.
export function strength(elo) {
  if (elo >= 1320) return { prep: `setoption name UCI_LimitStrength value true\nsetoption name UCI_Elo value ${elo}\nsetoption name Skill Level value 20\n`, go: 'go movetime 700', lines: 1 };
  const skill = Math.max(0, Math.min(5, Math.round((elo - 800) / 100)));
  const depth = Math.max(1, Math.min(3, Math.round((elo - 500) / 300)));
  return { prep: `setoption name UCI_LimitStrength value false\nsetoption name Skill Level value ${skill}\n`, go: `go depth ${depth} movetime 300`, lines: elo < 900 ? 5 : 1, wild: elo < 900 ? (900 - elo) / 1000 : 0 };
}
export function engineMove(fen, elo, rng = Math.random) {
  const { wild, ...how } = strength(elo);
  return opponent.search(fen, how).then((r) => {
    const others = r.lines.slice(1).filter((l) => l.pv?.[0]);
    return { best: wild && others.length && rng() < wild ? others[Math.floor(rng() * others.length)].pv[0] : r.best };
  });
}
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml' };
const send = (res, code, body, type = 'application/json') => {
  res.writeHead(code, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
};
const bad = (m) => Object.assign(new Error(m), { status: 400 });
const intIn = (v, lo, hi, what) => { const n = Number(v); if (!Number.isInteger(n) || n < lo || n > hi) throw bad(`${what} must be a whole number from ${lo} to ${hi}`); return n; };
async function readBody(req) {
  let s = '';
  for await (const c of req) { s += c; if (s.length > 2e7) throw bad('Too large'); }
  return s;
}

const health = () => ({ version: VERSION, supervised: !!process.env.TABIYA_SUPERVISED, analyst: analyst.status(), opponent: opponent.status() });
let saving = Promise.resolve();
const server = http.createServer(async (req, res) => {
  try {
    // Only this machine's own browser tab may talk to the server.
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '')) return send(res, 403, { error: 'Forbidden' });
    const url = new URL(req.url, 'http://localhost');
    const fen = () => { const f = url.searchParams.get('fen') || ''; if (!FEN_RE.test(f)) throw bad('Bad position'); return f; };
    const sameSite = () => { if (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) throw Object.assign(new Error('Forbidden'), { status: 403 }); };
    switch (`${req.method} ${url.pathname}`) {
      case 'GET /api/health': return send(res, 200, health());
      case 'POST /api/engine/restart': {
        sameSite();
        await Promise.all([analyst.restart(), opponent.restart()]);
        return send(res, 200, health());
      }
      case 'POST /api/restart': {
        // The whole program, to pick up an update. Only when Start Tabiya.command is there to start it again.
        sameSite();
        if (!process.env.TABIYA_SUPERVISED) return send(res, 409, { error: 'Tabiya was started by hand, so it cannot restart itself. Stop it and start it again.' });
        send(res, 200, { ok: true });
        setTimeout(() => { console.log('Restarting Tabiya…'); server.close(); process.exit(75); }, 150);
        return;
      }
      case 'GET /api/masters': return send(res, 200, await masters(fen()));
      case 'GET /api/eval': return send(res, 200, await evaluate(fen()));
      case 'GET /api/analyse': {
        const f = fen(), lines = intIn(url.searchParams.get('lines') || '1', 1, 3, 'lines');
        return send(res, 200, await analyse(f, lines, url.searchParams.get('fast') === '1'));
      }
      case 'GET /api/move': {
        const f = fen(), elo = intIn(url.searchParams.get('elo'), 400, 3190, 'elo');
        return send(res, 200, await engineMove(f, elo));
      }
      case 'GET /api/theory': {
        const ms = (url.searchParams.get('moves') || '').split(',').filter(Boolean);
        if (ms.length > 40 || !ms.every((m) => MOVES_RE.test(m))) throw bad('Bad moves');
        return send(res, 200, await theory(ms));
      }
      case 'GET /api/progress': {
        const text = await fs.readFile(PROGRESS, 'utf8').catch((e) => { if (e.code === 'ENOENT') return 'null'; throw e; });
        JSON.parse(text);
        return send(res, 200, text);
      }
      case 'PUT /api/progress': {
        if (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) return send(res, 403, { error: 'Forbidden' });
        const text = await readBody(req);
        let j; try { j = JSON.parse(text); } catch { throw bad('Not JSON'); }
        if (!Array.isArray(j?.reps) || typeof j.cards !== 'object') throw bad('Not a progress file');
        saving = saving.catch(() => {}).then(async () => {
          if (j.rev !== ((await readJson(PROGRESS))?.rev || 0) + 1) return false; // another tab saved first
          await fs.copyFile(PROGRESS, PROGRESS + '.bak').catch(() => {});
          await writeAtomic(PROGRESS, text);
          return true;
        });
        if (!(await saving)) return send(res, 409, { error: 'Your progress was changed in another tab. Reload this one to continue.' });
        return send(res, 200, { ok: true });
      }
    }
    if (req.method !== 'GET') return send(res, 405, { error: 'Method not allowed' });
    const file = path.join(PUB, path.normalize(url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname)));
    if (!file.startsWith(PUB + path.sep)) return send(res, 404, { error: 'Not found' });
    const body = await fs.readFile(file).catch(() => null);
    return body ? send(res, 200, body, TYPES[path.extname(file)] || 'application/octet-stream') : send(res, 404, { error: 'Not found' });
  } catch (e) {
    send(res, e.status || 500, { error: e.message });
  }
});
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) start();
function start() {
server.on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `Tabiya is already running at http://localhost:${PORT}` : e.message); process.exit(1); });
server.listen(PORT, '127.0.0.1', () => console.log(`Tabiya is running at http://localhost:${PORT}`));
// Start both engines now: the first move comes quicker, and a missing Stockfish is known before anyone asks for one.
for (const e of [analyst, opponent]) e.restart().catch((x) => { if (e === analyst) console.log(x.message); });
process.on('exit', () => { analyst.kill(); opponent.kill(); });
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(0));
}
