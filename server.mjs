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

// Stockfish, one long-lived process.
let sf = null, engineMissing = false;
function engine() {
  if (sf || engineMissing) return sf;
  const child = spawn(process.env.STOCKFISH || 'stockfish', [], { stdio: ['pipe', 'pipe', 'ignore'] });
  const me = { child, buf: '', on: null, fail: null };
  const gone = (missing) => { if (missing) engineMissing = true; if (sf === me) sf = null; me.fail?.(new Error('engine stopped')); };
  child.on('error', () => gone(true));
  child.on('exit', () => gone(false));
  child.stdin.on('error', () => {});
  child.stdout.on('data', (d) => {
    me.buf += d;
    const lines = me.buf.split('\n'); me.buf = lines.pop();
    lines.forEach((l) => me.on?.(l.trim()));
  });
  child.stdin.write('uci\nsetoption name Hash value 64\nisready\n');
  return (sf = me);
}
const evaluate = (fen) => cached('eval', fen, () => engineLane(() => new Promise((ok, no) => {
  const e = engine();
  if (!e) return no(Object.assign(new Error('Stockfish is not installed.'), { status: 501 }));
  const t = setTimeout(() => { e.child.kill(); no(Object.assign(new Error('Stockfish took too long.'), { status: 504 })); }, 8000);
  let last = null;
  e.fail = (x) => { clearTimeout(t); no(Object.assign(x, { status: 501 })); };
  e.on = (l) => {
    const m = l.match(/^info .*\bdepth (\d+) .*score (cp|mate) (-?\d+)(?! (?:lower|upper)bound).* pv (.+)$/);
    if (m) last = { depth: +m[1], [m[2]]: +m[3], pv: m[4].split(' ').slice(0, 8) };
    if (l.startsWith('bestmove')) { clearTimeout(t); e.on = e.fail = null; ok({ ...(last || { cp: 0, pv: [] }), best: l.split(' ')[1] }); }
  };
  e.child.stdin.write(`position fen ${fen}\ngo depth 18 movetime 1200\n`);
})));

const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml' };
const send = (res, code, body, type = 'application/json') => {
  res.writeHead(code, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
};
const bad = (m) => Object.assign(new Error(m), { status: 400 });
async function readBody(req) {
  let s = '';
  for await (const c of req) { s += c; if (s.length > 2e7) throw bad('Too large'); }
  return s;
}

let saving = Promise.resolve();
const server = http.createServer(async (req, res) => {
  try {
    // Only this machine's own browser tab may talk to the server.
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '')) return send(res, 403, { error: 'Forbidden' });
    const url = new URL(req.url, 'http://localhost');
    const fen = () => { const f = url.searchParams.get('fen') || ''; if (!FEN_RE.test(f)) throw bad('Bad position'); return f; };
    switch (`${req.method} ${url.pathname}`) {
      case 'GET /api/masters': return send(res, 200, await masters(fen()));
      case 'GET /api/eval': return send(res, 200, await evaluate(fen()));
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
server.on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `Tabiya is already running at http://localhost:${PORT}` : e.message); process.exit(1); });
server.listen(PORT, '127.0.0.1', () => console.log(`Tabiya is running at http://localhost:${PORT}`));
process.on('exit', () => sf?.child.kill());
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(0));
