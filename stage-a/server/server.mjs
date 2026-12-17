// prune's local dev server. Serves the bundle to the dev-only loader and keeps comments in memory.
// Answers only on loopback hosts (no DNS rebinding), only to the app origin for anything but the
// bundle, and never writes to disk.
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fork } from 'node:child_process';
import { createPropsService } from './props.mjs';
import { docPathFor, docRoutes } from './doc.mjs';
import { reviewRoutes } from './review.mjs';

const DIST = process.env.PRUNE_DIST || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
const PORT = +(process.env.PRUNE_PORT || 3599);
// the app's port, when the one starting the server knows it; PRUNE_APP_ORIGIN adds full origins
const APP_PORT = process.env.PRUNE_APP_PORT ? +process.env.PRUNE_APP_PORT : null;
const TYPES = { '.js': 'text/javascript; charset=utf-8', '.map': 'application/json', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2' };

export function appOrigins(appPort = APP_PORT, extra = process.env.PRUNE_APP_ORIGIN) {
  const list = appPort ? [`http://localhost:${appPort}`, `http://127.0.0.1:${appPort}`] : [];
  if (extra) list.push(...extra.split(',').map((s) => s.trim()).filter(Boolean));
  // the same app opened as localhost or as 127.0.0.1
  for (const o of [...list]) { const m = o.match(/^http:\/\/(localhost|127\.0\.0\.1):(\d+)$/); if (m) list.push(`http://${m[1] === 'localhost' ? '127.0.0.1' : 'localhost'}:${m[2]}`); }
  return [...new Set(list)];
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', ...headers });
  res.end(body);
}

// Comments live in memory only, as long as the server runs. They carry no captured data.
// A request for the component's .md says where the component is defined: the server turns it
// into the .md's path inside the app and keeps only that.
// A comment on a component's page may say the path of the screen the page was opened on (`route`, never the query
// or the hash), for prune's toolbar to go back there and open the page again.
// A comment on the screen is left on the app itself, not on a case: it carries the
// route (the path, never the query or the hash), where it is (a selector and the components around it, in
// words and as fractions), the file of the nearest component, and the text.
const STATUSES = ['open', 'read', 'resolved'];
/** a path of this site (not `//host` or `/\\host`, which a link would take to another site), without query or hash; null if not one */
export const cleanRoute = (r) => (typeof r === 'string' && r.startsWith('/') && !/^\/[\/\\]/.test(r) && r.length <= 512 ? r.replace(/[?#].*$/s, '') : null);
const fraction = (v) => Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1);
export function cleanScreen(body) {
  // a path of this site: not `//host` or `/\host`, which a link would take to another site
  if (typeof body.route !== 'string' || !body.route.startsWith('/') || /^\/[\/\\]/.test(body.route) || body.route.length > 512) return { error: 'a screen comment needs its route' };
  const out = { kind: 'screen', caseId: 'screen', route: body.route.replace(/[?#].*$/s, '') };
  if (typeof body.where === 'string') out.where = body.where.slice(0, 512);
  // what says where, bounded: strings of their own size, at most eight component names
  out.selector = typeof body.selector === 'string' ? cleanSelector(body.selector) : '';
  out.file = typeof body.file === 'string' ? body.file.slice(0, 1024) : null;
  if (typeof body.usedAt === 'string') out.usedAt = body.usedAt.slice(0, 1024);
  // one of several items of a list: which one, its key and the props that tell it apart
  if (typeof body.which === 'string') out.which = body.which.slice(0, 512);
  out.component = typeof body.component === 'string' ? body.component.slice(0, 80) : '';
  out.chain = Array.isArray(body.chain) ? cleanChain(body.chain) : [];
  out.caseLabel = out.where || 'whole screen';
  for (const k of ['point', 'vpoint']) if (fraction(body[k])) out[k] = body[k].map((n) => Math.round(n * 1000) / 1000);
  return out;
}

/** the components a comment is on, outermost first, 8 at most: a longer chain keeps the first and the last ones (the
 *  last is the one the designer clicked) */
const cleanChain = (v) => { const names = v.filter((x) => typeof x === 'string').map((x) => x.slice(0, 80)); return names.length > 8 ? [names[0], ...names.slice(-7)] : names; };
/** a selector too long loses its outer steps, never the element it ends in */
export const cleanSelector = (v) => { if (v.length <= 1024) return v; const end = v.slice(-1024), at = end.indexOf(' > '); return at < 0 ? end : end.slice(at + 3); };

// a cut of 800 × 600 at twice the pixels, as a JPEG, is far below this
const MAX_IMAGE = 2 * 1024 * 1024;
// all the cuts together: past it, the oldest comments lose theirs
const MAX_IMAGES = 50 * 1024 * 1024;
/** a comment as the server answers it: its cut only says there is one (GET /comments?id= gives it) */
export const pub = (c) => (c && c.image ? { ...c, image: undefined, hasImage: true } : c);

export function commentRoutes(store = [], root = process.env.PRUNE_APP_ROOT) {
  const json = (res, status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
  const readBody = (req, max = 64 * 1024) => new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (d) => { raw += d; if (raw.length > max) { reject(new Error('too large')); req.destroy(); } });
    req.on('end', () => { try { resolve(JSON.parse(raw || '{}')); } catch (e) { reject(e); } });
  });
  const FIELDS = ['n', 'component', 'file', 'chain', 'selector', 'caseId', 'caseLabel', 'change', 'at', 'where', 'text', 'createdAt'];
  // where a comment on a component's page goes back after a reload: the page (file and name), the case and the
  // point on it, in prune's own canvas (no data of the app)
  const pinOf = (b) => ({
    ...(typeof b.place === 'string' && b.place.length <= 2048 ? { place: b.place } : {}),
    ...(typeof b.frame === 'string' && b.frame.length <= 256 ? { frame: b.frame } : {}),
    ...(Number.isFinite(b.x) && Number.isFinite(b.y) ? { x: b.x, y: b.y } : {}),
    ...(cleanRoute(b.route) ? { route: cleanRoute(b.route) } : {}),
  });
  const ASKS = ['description', 'section', 'variant', 'document'];
  // a screen comment's number: the one the page showed on the pin being written,
  // when no other screen comment has it; else one past the highest there is. Not a counter of every comment ever
  // made: a deleted one or one of an earlier run does not push the next number up while the designer writes.
  const nextScreenN = (asked) => {
    const taken = new Set(store.filter((x) => x.kind === 'screen' && Number.isInteger(x.n)).map((x) => x.n));
    if (Number.isInteger(asked) && asked > 0 && asked < 1e6 && !taken.has(asked)) return asked;
    return taken.size ? Math.max(...taken) + 1 : 1;
  };
  return [
    { method: 'POST', path: '/comments', handle: async (req, res) => {
      let body;
      try { body = await readBody(req); } catch { return json(res, 400, { error: 'invalid JSON' }); }
      if (!body || typeof body.text !== 'string' || !body.text.trim()) return json(res, 400, { error: 'text is required' });
      // each field kept only with its own shape: a page shows them as text (a number, a list of names)
      const c = {};
      for (const k of FIELDS) {
        const v = body[k];
        if (k === 'n') { if (Number.isInteger(v) && v > 0 && v < 1e6) c.n = v; }
        else if (k === 'chain') { if (Array.isArray(v)) c.chain = cleanChain(v); }
        else if (k === 'file') { if (typeof v === 'string') c.file = v.slice(0, 1024); else if (v === null) c.file = null; }
        else if (k === 'selector') { if (typeof v === 'string') c.selector = cleanSelector(v); }
        else if (typeof v === 'string') c[k] = v.slice(0, k === 'text' ? 8000 : 1024);
      }
      if (body.kind === 'screen') {
        const screen = cleanScreen(body);
        if (screen.error) return json(res, 400, screen);
        Object.assign(c, screen);
        // numbered among the screen comments of the server (nextScreenN)
        c.n = nextScreenN(c.n);
      } else {
        Object.assign(c, pinOf(body));
        if ((ASKS.includes(body.caseId) || /^md-\d+$/.test(body.caseId)) && typeof body.defFile === 'string' && typeof body.component === 'string') {
          const p = root ? docPathFor(root, body.defFile, body.component) : null;
          if (p) c.doc = path.relative(path.resolve(root), p);
        }
      }
      // through `prune-dev share`'s tunnel (package/lib/share.mjs sets the header; only it reaches this server from
      // another machine): marked, so the agent asks the designer before acting on it
      if (req.headers && req.headers['x-prune-via'] === 'shared-link') c.via = 'shared link';
      // ids and status come from the server: the page's own counter restarts on every load
      c.id = crypto.randomUUID();
      c.status = 'open';
      store.push(c);
      return json(res, 201, c);
    } },
    { method: 'GET', path: '/comments', local: true, handle: (req, res, url) => {
      const id = url.searchParams.get('id');
      if (id) { const c = store.find((x) => x.id === id); return c ? json(res, 200, c) : json(res, 404, { error: 'no comment ' + id }); }
      // the list without the cuts (they go with one comment): only that there is one
      return json(res, 200, store.map(pub));
    } },
    // the cut of the screen around a screen comment's element: from the page, a JPEG
    // or PNG data URL, kept in this server's memory with the comment, never on disk
    { method: 'POST', path: '/comments/image', handle: async (req, res) => {
      let body;
      try { body = await readBody(req, MAX_IMAGE + 1024); } catch { return json(res, 413, { error: 'too large or invalid' }); }
      if (!body || typeof body.id !== 'string' || body.id.length > 64) return json(res, 400, { error: 'id is required' });
      if (typeof body.image !== 'string' || body.image.length > MAX_IMAGE || !/^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(body.image)) return json(res, 400, { error: 'image must be a JPEG or PNG data URL' });
      const c = store.find((x) => x.id === body.id);
      if (!c) return json(res, 404, { error: 'no comment ' + body.id });
      if (c.kind !== 'screen') return json(res, 400, { error: 'only a screen comment takes a cut' });
      // a cut that arrives after the comment was done: it is not needed any more
      if (c.status === 'resolved') return json(res, 409, { error: 'the comment is resolved' });
      c.image = body.image;
      // the oldest cuts go first once they add up past the limit
      let total = store.reduce((n, x) => n + (x.image ? x.image.length : 0), 0);
      for (const x of store) { if (total <= MAX_IMAGES) break; if (x.image && x !== c) { total -= x.image.length; delete x.image; } }
      return json(res, 200, { id: c.id, hasImage: true });
    } },
    // the agent (over MCP) says it read a comment or resolved it, with an optional note of what it did.
    // No origin needed (the MCP server is not a page); a page on another origin is still refused.
    { method: 'POST', path: '/comments/status', local: true, handle: async (req, res) => {
      let body;
      try { body = await readBody(req); } catch { return json(res, 400, { error: 'invalid JSON' }); }
      const c = body && store.find((x) => x.id === body.id);
      if (!c) return json(res, 404, { error: 'no comment ' + (body && body.id) });
      if (!STATUSES.includes(body.status)) return json(res, 400, { error: 'status is open, read or resolved' });
      // reading an already resolved comment does not reopen it
      if (!(body.status === 'read' && c.status === 'resolved')) { if (body.status !== c.status) delete c.doneBy; c.status = body.status; }
      if (typeof body.note === 'string' && body.note.trim()) c.note = body.note.trim().slice(0, 2000);
      c.updatedAt = new Date().toISOString();
      // done: its cut is not needed any more
      if (c.status === 'resolved') delete c.image;
      return json(res, 200, pub(c));
    } },
    // the agent answers without closing it (over MCP): kept in order, and the last one as its note, which is what a
    // list shows
    { method: 'POST', path: '/comments/reply', local: true, handle: async (req, res) => {
      let body;
      try { body = await readBody(req); } catch { return json(res, 400, { error: 'invalid JSON' }); }
      const c = body && store.find((x) => x.id === body.id);
      if (!c) return json(res, 404, { error: 'no comment ' + (body && body.id) });
      if (typeof body.text !== 'string' || !body.text.trim()) return json(res, 400, { error: 'text is required' });
      // what it said when it resolved it stays in its place
      const before = c.replies || [];
      const closing = c.note && c.note !== before.at(-1) ? [c.note] : [];
      c.note = body.text.trim().slice(0, 2000);
      c.replies = [...before, ...closing, c.note].slice(-50);
      if (c.status === 'open') c.status = 'read';
      c.updatedAt = new Date().toISOString();
      return json(res, 200, pub(c));
    } },
    // the designer, from the page (the app's origin): marks one done, or deletes it, for the agent too
    { method: 'POST', path: '/comments/done', handle: async (req, res) => {
      let body;
      try { body = await readBody(req); } catch { return json(res, 400, { error: 'invalid JSON' }); }
      if (!body || typeof body.id !== 'string' || body.id.length > 64) return json(res, 400, { error: 'id is required' });
      const c = store.find((x) => x.id === body.id);
      if (!c) return json(res, 404, { error: 'no comment ' + body.id });
      c.status = 'resolved';
      c.doneBy = 'designer';
      c.updatedAt = new Date().toISOString();
      delete c.image;
      return json(res, 200, pub(c));
    } },
    { method: 'POST', path: '/comments/delete', handle: async (req, res) => {
      let body;
      try { body = await readBody(req); } catch { return json(res, 400, { error: 'invalid JSON' }); }
      if (!body || typeof body.id !== 'string' || body.id.length > 64) return json(res, 400, { error: 'id is required' });
      const i = store.findIndex((x) => x.id === body.id);
      if (i < 0) return json(res, 404, { error: 'no comment ' + body.id });
      store.splice(i, 1);
      return json(res, 200, { id: body.id, deleted: true });
    } },
  ];
}

// A component's props from the app's TypeScript (server/props.mjs, in a process of its own). Only with
// PRUNE_APP_ROOT: the folder the server may read. The page sends where a component is (its definition
// or the line that renders it) or its name, never captured values.
const PROPS_TIMEOUT = 30_000;
const PROPS_HEAP_MB = +(process.env.PRUNE_PROPS_HEAP_MB || 3072);
const MAX_ANSWER = 256 * 1024;
// What a GET /props asks: with a name and a position, the component that line renders; with a position,
// the one defined there; with a name only, the one declared with that name (in `file` when given: a
// file with no line is where the page's source maps put the component, not a position).
export function propsQuery(q) {
  const file = q.get('file') || '', name = q.get('name') || '', near = q.get('near') || '', owner = q.get('owner') || '';
  const line = Number(q.get('line')), column = Number(q.get('column'));
  if (file.length > 1024 || near.length > 1024 || name.length > 80 || owner.length > 80) return { error: 'parameter too long' };
  const at = !!file && !!q.get('line') && !!q.get('column') && Number.isFinite(line) && Number.isFinite(column);
  if (!at && !name) return { error: 'file, line and column, or name, are required' };
  return at ? { op: name ? 'use' : 'at', args: { file, line, column, name } } : { op: 'name', args: { name, file, near, owner } };
}

export function propsRoutes(root = process.env.PRUNE_APP_ROOT, { worker: useWorker = true } = {}) {
  if (!root) return [];
  let worker = null;
  let direct = null;
  let seq = 0;
  const waiting = new Map();
  const start = () => {
    // a process of its own, not a thread: a thread that runs out of memory can take the whole server down
    // with it (V8 aborts the process), a child process only takes itself
    const w = fork(fileURLToPath(new URL('./props-worker.mjs', import.meta.url)), [], { env: { ...process.env, PRUNE_APP_ROOT: root }, execArgv: [`--max-old-space-size=${PROPS_HEAP_MB}`], stdio: ['ignore', 'ignore', 'pipe', 'ipc'], serialization: 'advanced' });
    worker = w;
    w.unref(); w.channel && w.channel.unref();
    w.stderr.on('data', () => {});
    w.on('message', ({ id, result }) => { const r = waiting.get(id); if (r) { waiting.delete(id); r(result); } });
    // out of memory or crashed: the questions in flight fail, the next one starts a fresh worker
    w.on('error', (e) => console.error('prune: props worker: ' + (e && e.code || e && e.message || e)));
    w.on('exit', (code, signal) => {
      if (worker === w) worker = null;
      if (code || signal) console.error(`prune: props worker stopped (${signal || 'exit ' + code}); the next question starts a new one`);
      for (const r of waiting.values()) r({ error: 'the props worker stopped; ask again' }); waiting.clear();
    });
  };
  const ask = (op, args) => {
    if (!useWorker) { direct = direct || createPropsService({ root }); return Promise.resolve(op === 'usages' ? direct.usages(args) : op === 'components' ? direct.components(args) : op === 'returned' ? direct.returned(args) : op === 'use' ? direct.propsAtUse(args) : op === 'name' ? direct.propsByName(args) : direct.props(args)); }
    if (!worker) start();
    const id = ++seq;
    return new Promise((resolve) => {
      const timer = setTimeout(() => { waiting.delete(id); resolve({ error: 'the checker took too long' }); }, PROPS_TIMEOUT);
      waiting.set(id, (r) => { clearTimeout(timer); resolve(r); });
      worker.send({ id, op, args });
    });
  };
  const json = (res, status, body) => {
    let text = JSON.stringify(body);
    if (text.length > MAX_ANSWER) { status = 422; text = JSON.stringify({ error: 'answer too large' }); }
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(text);
  };
  // a GET: the page reads; it sends where a component is, nothing it captured
  return [{ method: 'GET', path: '/usages', handle: async (req, res, url) => {
    // where the app's code writes a component: its file (or library file) and name, nothing captured
    const file = url.searchParams.get('file') || '', name = url.searchParams.get('name') || '';
    if (file.length > 1024 || name.length > 80 || !file || !name) return json(res, 400, { error: 'file and name are required' });
    const r = await ask('usages', { file, name });
    return json(res, r.error ? 422 : 200, r);
  } }, { method: 'GET', path: '/components', local: true, handle: async (req, res, url) => {
    // the agent, over MCP, before it writes a new component: words of what it is about to build
    const words = (url.searchParams.get('q') || '').slice(0, 300).split(/[\s,]+/).filter(Boolean);
    if (!words.length) return json(res, 400, { error: 'q is required' });
    const r = await ask('components', { words });
    return json(res, r.error ? 422 : 200, r);
  } }, { method: 'GET', path: '/returned', handle: async (req, res, url) => {
    // where a component's code writes the element it returns: a place and two names, nothing captured
    const q = url.searchParams, args = { file: q.get('file') || '', line: Number(q.get('line')), column: Number(q.get('column')), name: q.get('name') || '', tag: q.get('tag') || '' };
    if (!args.file || args.file.length > 1024 || !args.name || args.name.length > 80 || !args.tag || args.tag.length > 80 || !(args.line > 0) || !(args.column > 0)) return json(res, 400, { error: 'file, line, column, name and tag are required' });
    const r = await ask('returned', args);
    return json(res, r.error ? 422 : 200, r);
  } }, { method: 'GET', path: '/props', handle: async (req, res, url) => {
    const q = propsQuery(url.searchParams);
    if (q.error) return json(res, 400, { error: q.error });
    const r = await ask(q.op, q.args);
    return json(res, r.error ? 422 : 200, r);
  } }];
}

// `origins` is a list, or a function that gives it on every request (an app whose port is known only once
// its dev server listens). `info` goes in GET /health, so whoever finds the port can tell whose server it is.
// Which run of the server answered: the page tells a restart, which empties the
// comments kept in memory, from a comment deleted in another tab. A random id, nothing of the app's.
export const BOOT = crypto.randomUUID();

export function createServer({ dist = DIST, origins = appOrigins(), port = PORT, routes = [...commentRoutes(), ...propsRoutes(), ...docRoutes(), ...reviewRoutes()], info = {} } = {}) {
  const loopbackHosts = new Set(['localhost', '127.0.0.1', '[::1]']);
  const server = http.createServer((req, res) => {
    handle(req, res).catch((e) => {
      if (!res.headersSent) send(res, 500, 'prune server error: ' + e.message);
      else res.end();
    });
  });
  async function handle(req, res) {
    const hostName = String(req.headers.host || '').replace(/:\d+$/, '');
    if (!loopbackHosts.has(hostName)) return send(res, 421, 'prune only answers on localhost');
    let url;
    let pathname;
    try { url = new URL(req.url, 'http://localhost'); pathname = decodeURIComponent(url.pathname); }
    catch { return send(res, 400, 'bad request'); }
    const origin = req.headers.origin;
    const allowed = typeof origins === 'function' ? origins() : origins;
    const fromApp = origin && allowed.includes(origin);
    if (origin && !fromApp) {
      return send(res, 403, `origin ${origin} not allowed. Expected one of ${allowed.join(', ') || '(none yet)'}; set PRUNE_APP_ORIGIN to add one.`);
    }
    if (fromApp) { res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Vary', 'Origin'); res.setHeader('Access-Control-Expose-Headers', 'x-prune-boot'); }
    res.setHeader('x-prune-boot', BOOT);
    if (req.method === 'OPTIONS') {
      if (!fromApp) return send(res, 403, 'preflight needs the app origin');
      res.writeHead(204, { 'Access-Control-Allow-Methods': 'GET,POST', 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Max-Age': '600' });
      return res.end();
    }
    if (req.method === 'GET' && pathname.startsWith('/dist/')) {
      const file = path.resolve(dist, '.' + path.posix.normalize('/' + pathname.slice(6)));
      const rel = path.relative(dist, file);
      if (!rel || rel.startsWith('..') || path.isAbsolute(rel) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return send(res, 404, 'not found');
      // the file can go between the check and the read (a pack of prune while the app runs): an error ends this answer, not the app's server
      const stream = fs.createReadStream(file);
      stream.on('error', () => { if (!res.headersSent) send(res, 404, 'not found'); else res.destroy(); });
      stream.on('open', () => { res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); stream.pipe(res); });
      return;
    }
    if (req.method === 'GET' && pathname === '/health') return send(res, 200, JSON.stringify({ ok: true, ...info }), { 'content-type': 'application/json' });
    // Everything else (comments API) needs the app origin: a page on another origin cannot read or write.
    for (const r of routes) {
      if (r.method === req.method && r.path === pathname) {
        if (!fromApp && !r.local) return send(res, 403, 'this route needs the app origin');
        return r.handle(req, res, url);
      }
    }
    return send(res, 404, 'not found');
  }
  server.port = port;
  return server;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const s = createServer();
  s.on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `prune: port ${PORT} is busy. Stop whatever uses it or set PRUNE_PORT.` : e.message); process.exit(1); });
  s.listen(PORT, '127.0.0.1', () => console.log(`prune: serving ${DIST} on http://localhost:${s.address().port} for ${appOrigins().join(', ')}`));
}
