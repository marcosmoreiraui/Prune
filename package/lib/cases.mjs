// The cases of a change: the situations the agent writes in `.prune/cases/*.cases.tsx` for the designer to
// look at, each drawn in a document of its own with the app's code. This is the side on the developer's machine: it
// finds the files, writes the small project that builds them and runs it in a process apart from the app's, only
// while a review is open. Nothing is written outside `.prune/`, which git ignores.
import { fork, execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { createCaseHost } from './case-host.mjs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const KIT = fileURLToPath(new URL('../cases/kit', import.meta.url));
const RUNNER = fileURLToPath(new URL('./cases-runner.mjs', import.meta.url));
// the mark of a list with one file only, made while looking for a broken one: no document takes it
const SOME = 'prune-some';
const FILE = /^[\w.-]+\.cases\.[cm]?[jt]sx?$/;
const LOCKS = ['pnpm-lock.yaml', 'package-lock.json', 'yarn.lock', 'bun.lock', 'bun.lockb'];
// the page asks again while a review is open; this long without a word and nobody is looking
export const IDLE_MS = 180_000;
const START_MS = 90_000;
// the agent waits for the try before its review opens, and its client gives up at a minute
const CHECK_MS = 40_000;

export const casesDir = (app) => path.join(app, '.prune', 'cases');
export const buildDir = (app) => path.join(app, '.prune', 'build');

export function caseFiles(app) {
  try { return fs.readdirSync(casesDir(app)).filter((f) => FILE.test(f)).sort(); } catch { return []; }
}
const setupFile = (app) => { try { return fs.readdirSync(casesDir(app)).find((f) => /^setup\.[cm]?[jt]sx?$/.test(f)) || null; } catch { return null; } };

/** git does not see `.prune/`: said in the clone's own exclude file, never in the app's .gitignore */
export function ignoreInGit(app) {
  const git = (...args) => execFileSync('git', args, { cwd: app, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  try { git('rev-parse', '--git-dir'); } catch { return 'no git'; }
  try { git('check-ignore', '-q', '.prune/build/x'); return 'already'; } catch { /* not ignored yet */ }
  try {
    const file = path.resolve(app, git('rev-parse', '--git-path', 'info/exclude'));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const now = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    // said before, and a .gitignore of the app brings part of it back
    if (/^\.prune\/\s*$/m.test(now)) return 'already';
    fs.writeFileSync(file, `${now}${now && !now.endsWith('\n') ? '\n' : ''}.prune/\n`);
    return 'added';
  } catch { return 'failed'; }
}

/** comments and trailing commas out of a tsconfig, strings left alone */
export function readJsonc(file) {
  const s = fs.readFileSync(file, 'utf8').replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (_, str) => str || '').replace(/("(?:\\.|[^"\\])*")|,(?=\s*[}\]])/g, (_, str) => str || '');
  return JSON.parse(s);
}

// one of a tsconfig's compiler options, through `extends`, and the file that says it
function option(app, name) {
  const seen = new Set();
  const read = (file) => {
    if (seen.has(file)) return null;
    seen.add(file);
    let c;
    try { c = readJsonc(file); } catch { return null; }
    if (c.compilerOptions && c.compilerOptions[name] !== undefined) return { value: c.compilerOptions[name], file };
    for (const e of [c.extends].flat().filter(Boolean).reverse()) {
      let next = path.resolve(path.dirname(file), e);
      if (!e.startsWith('.') && !path.isAbsolute(e)) { try { next = createRequire(file).resolve(e); } catch { continue; } }
      const p = read(fs.existsSync(next) && fs.statSync(next).isFile() ? next : next + '.json');
      if (p) return p;
    }
    return null;
  };
  return read(path.join(app, 'tsconfig.json')) || read(path.join(app, 'jsconfig.json'));
}

/** the app's import shortcuts: its tsconfig's (or jsconfig's) `paths`, and its package's own `imports` (`#lib/x`) */
export function importPrefixes(app) {
  const paths = (option(app, 'paths') || { value: {} }).value;
  let imports = {};
  try { imports = JSON.parse(fs.readFileSync(path.join(app, 'package.json'), 'utf8')).imports || {}; } catch { /* none */ }
  const inside = Object.keys(imports).filter((k) => JSON.stringify(imports[k]).includes('"./'));
  // a prefix that would match any package ("*") says nothing
  return [...new Set([...Object.keys(paths), ...inside].map((k) => k.replace(/\*.*$/, '')).filter((k) => k && k !== '#'))];
}

/** the folder the app's imports may start from without a shortcut (`components/card`), or null */
export function importBase(app) {
  const b = option(app, 'baseUrl');
  return b ? path.resolve(path.dirname(b.file), b.value) : null;
}

/** the folder that holds the whole workspace: the one that declares it, else the app's own (nearest lockfile). It
 * never looks above the repository: a stray lockfile in the home folder is nobody's workspace */
export function workspaceRoot(app) {
  let nearest = null;
  for (let d = app; ; d = path.dirname(d)) {
    let pkg = {};
    try { pkg = JSON.parse(fs.readFileSync(path.join(d, 'package.json'), 'utf8')); } catch { /* none here */ }
    if (pkg.workspaces || fs.existsSync(path.join(d, 'pnpm-workspace.yaml'))) return d;
    if (!nearest && LOCKS.some((l) => fs.existsSync(path.join(d, l)))) nearest = d;
    if (fs.existsSync(path.join(d, '.git')) || path.dirname(d) === d) return nearest || app;
  }
}

/** one project per version of the kit: a bundler keeps what it built with the last one */
function freshProject(app) {
  const dir = buildDir(app);
  const hash = crypto.createHash('sha256');
  for (const f of fs.readdirSync(KIT, { recursive: true }).map(String).sort()) { const at = path.join(KIT, f); if (fs.statSync(at).isFile()) hash.update(f).update(fs.readFileSync(at)); }
  const id = hash.digest('hex').slice(0, 16);
  let was = null;
  try { was = fs.readFileSync(path.join(dir, 'kit-id'), 'utf8'); } catch { /* first time */ }
  if (was !== id) { fs.rmSync(dir, { recursive: true, force: true }); put(path.join(dir, 'kit-id'), id); }
}

// a file is written only when it changes: the bundler watches them
function put(file, text) {
  try { if (fs.readFileSync(file, 'utf8') === text) return; } catch { /* new */ }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

/** what the cases' project runs first: every case file by its own import, so one broken file leaves the rest */
export function entryCode({ files, setup, next, query, stamp = '' }) {
  const q = query ? '?prune-case' : '';
  return [
    '// written by prune: the cases of the open review',
    "import { start } from './kit/boot.js';",
    ...(next ? ["import { nextRouter } from './kit/next-router.js';"] : []),
    '// only in a case\'s document: prune marks it before it loads this',
    'if (typeof window !== \'undefined\' && window.__pruneCaseDoc) {',
    '  start([',
    ...files.map((f) => `    [${JSON.stringify(f)}, () => import(${JSON.stringify(`../cases/${f}${q}`)})],`),
    `  ], ${setup ? `() => import(${JSON.stringify(`../cases/${setup}${q}`)})` : 'null'}, ${next ? 'nextRouter' : 'null'}, ${JSON.stringify(stamp)});`,
    '}',
    '',
  ].join('\n');
}

/** the project that builds the cases, in `.prune/build` */
export function writeProject(app, { kind, turbopack, without = [], stamp = '' }) {
  const dir = buildDir(app);
  const next = kind === 'next';
  for (const f of fs.readdirSync(KIT, { recursive: true, withFileTypes: true })) {
    if (!f.isFile()) continue;
    const from = path.join(f.parentPath || f.path, f.name);
    if (next || f.name !== 'parser.cjs') put(path.join(dir, 'kit', path.relative(KIT, from)), fs.readFileSync(from, 'utf8'));
  }
  const appDir = next && ['app', 'src/app'].some((d) => fs.existsSync(path.join(app, d)));
  const files = caseFiles(app).filter((f) => !without.includes(f));
  put(path.join(dir, 'entry.js'), entryCode({ files, setup: without.includes('setup') ? null : setupFile(app), next, query: appDir, stamp }));
  // ES modules, whatever the app's own package says (the loader and Next's config in their own extensions)
  put(path.join(dir, 'package.json'), JSON.stringify({ private: true, type: 'module' }) + '\n');
  if (!next) return { dir };
  put(path.join(dir, 'kit', 'prefixes.json'), JSON.stringify({ own: importPrefixes(app), base: importBase(app) }));
  const config = ['next.config.ts', 'next.config.mts', 'next.config.mjs', 'next.config.js', 'next.config.cjs'].find((f) => fs.existsSync(path.join(app, f)));
  const ts = !!config && /\.m?ts$/.test(config);
  for (const f of ['next.config.ts', 'next.config.mjs']) if (f !== (ts ? 'next.config.ts' : 'next.config.mjs')) fs.rmSync(path.join(dir, f), { force: true });
  put(path.join(dir, ts ? 'next.config.ts' : 'next.config.mjs'), [
    ...(ts ? ['// @ts-nocheck'] : []),
    config ? `import app from ${JSON.stringify(`../../${ts ? config.replace(/\.m?ts$/, '') : config}`)};` : 'const app = {};',
    "import { casesConfig } from './kit/next-config.mjs';",
    `export default casesConfig(app, ${JSON.stringify({ turbopack: !!turbopack, appDir, root: workspaceRoot(app) })});`, '',
  ].join('\n'));
  if (fs.existsSync(path.join(app, 'public'))) { try { fs.symlinkSync(path.join(app, 'public'), path.join(dir, 'public'), 'junction'); } catch { /* there already */ } }
  // TypeScript refuses a project without a single file of its own
  put(path.join(dir, 'types.d.ts'), 'export {};\n');
  // the app's import shortcuts and compiler options
  if (fs.existsSync(path.join(app, 'tsconfig.json'))) put(path.join(dir, 'tsconfig.json'), JSON.stringify({ extends: '../../tsconfig.json', files: ['types.d.ts'], include: ['**/*.ts', '**/*.tsx'] }) + '\n');
  else if (fs.existsSync(path.join(app, 'jsconfig.json'))) {
    const o = (() => { try { return readJsonc(path.join(app, 'jsconfig.json')).compilerOptions || {}; } catch { return {}; } })();
    put(path.join(dir, 'jsconfig.json'), JSON.stringify({ compilerOptions: { ...o, baseUrl: path.posix.join('../..', o.baseUrl || '.') } }) + '\n');
  }
  // one empty page: Next needs a route to have something to serve
  // (in the app's own router: each has its React and its rules for the bundler)
  const inApp = turbopack || appDir;
  if (inApp) { put(path.join(dir, 'app', 'layout.js'), 'export default function Layout({ children }) { return <html><body>{children}</body></html>; }\n'); put(path.join(dir, 'app', 'page.js'), `export default function Page() { return <i>${stamp}</i>; }\n`); }
  else put(path.join(dir, 'pages', 'index.js'), `export default function Page() { return <i>${stamp}</i>; }\n`);
  fs.rmSync(path.join(dir, inApp ? 'pages' : 'app'), { recursive: true, force: true });
  return { dir, inApp };
}

const freePort = () => new Promise((ok, no) => {
  const s = net.createServer();
  s.once('error', no);
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); });
});

// what the app's dev server set for itself in its environment, which the second one must not take as its own
const childEnv = () => {
  const env = { ...process.env, PRUNE: '0', NEXT_TELEMETRY_DISABLED: '1' };
  for (const k of Object.keys(env)) if (k.startsWith('__NEXT') || k.startsWith('NEXT_PRIVATE') || ['PORT', 'TURBOPACK', 'NODE_OPTIONS', 'NEXT_RUNTIME', 'NEXT_DEPLOYMENT_ID', 'HOSTNAME', 'NODE_ENV', 'NODE_CHANNEL_FD', 'IS_NEXT_WORKER'].includes(k)) delete env[k];
  return env;
};

/** a cases' server left behind by a process that was killed holds the folder, and no other starts */
function clearOrphan(app) {
  let was;
  try { was = JSON.parse(fs.readFileSync(path.join(buildDir(app), 'pid.json'), 'utf8')); } catch { return; }
  const command = (pid) => { try { return execFileSync('ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return ''; } };
  // only ours, and only if nobody looks after it
  if (command(was.runner).includes('cases-runner') || !command(was.child).includes(buildDir(app))) return;
  try { process.kill(-was.child, 'SIGKILL'); } catch { /* gone */ }
}

const plain = (s) => String(s).replace(/\x1b\[[0-9;]*m/g, '').trim();

/** the message Next puts in its error page */
export function nextError(html) {
  const data = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (data) { try { const m = JSON.parse(data[1]).err; if (m && m.message) return plain(m.message); } catch { /* below */ } }
  const m = html.match(/"message":"((?:[^"\\]|\\.)*)"/);
  if (m) { try { return plain(JSON.parse(`"${m[1]}"`)); } catch { return plain(m[1]); } }
  return null;
}

/** the case file an error is about: the first one it names, or whose import led to it */
export const brokenFile = (message, files) => files.filter((f) => message.includes(`.prune/cases/${f}`) || message.includes(`cases/${f}`)).sort((a, b) => message.indexOf(a) - message.indexOf(b))[0] || (/cases\/setup\.[cm]?[jt]sx?/.test(message) ? 'setup' : null);

/** the scripts of a page of Next, as it wrote them: Turbopack knows each file by the text of its `src` */
export const pageScripts = (html) => [...html.matchAll(/<script\b([^>]*)>/g)].map((m) => m[1]).filter((a) => !/\bnomodule\b/i.test(a)).map((a) => (a.match(/\bsrc="([^"]+)"/) || [])[1]).filter((s) => s && s.includes('/_next/')).map((s) => s.replace(/&amp;/g, '&'));

/**
 * @param {{ app: string, kind: 'next' | 'vite', turbopack?: boolean, webpackFlag?: boolean, vite?: { root?: string, configFile?: string | false, mode?: string, cwd?: string }, idleMs?: number, checkMs?: number, log?: (s: string) => void, origins?: () => string[] }} o
 */
export function createCases({ app, kind, vite = {}, turbopack = false, webpackFlag = false, idleMs = IDLE_MS, checkMs = CHECK_MS, log = (s) => console.warn(s), origins = () => [] }) {
  // the reviews open in some tab, each with the time left to hear from it
  const sessions = new Map();
  let checks = 0;
  let run = null;
  // the last process to go: the next waits for it, since both use the same folder
  let before = Promise.resolve();

  const hold = (id) => { clearTimeout(sessions.get(id)); const t = setTimeout(() => close(id), idleMs); t.unref(); sessions.set(id, t); };

  async function begin(r) {
    await before;
    if (r.closed) throw new Error('the review was closed');
    const port = await freePort();
    // localhost and 127.0.0.1 are two sites to a browser; the app may be open in either
    r.origin = `http://127.0.0.1:${port}`;
    ignoreInGit(app);
    clearOrphan(app);
    freshProject(app);
    writeProject(app, { kind, turbopack });
    const args = { app, kind, port, turbopack, webpackFlag, build: buildDir(app) };
    if (kind === 'vite') {
      const pkg = createRequire(path.join(app, 'noop.js')).resolve('vite/package.json');
      args.vite = path.join(path.dirname(pkg), 'dist/node/index.js');
      // the app's own server may have been told where its config is, or another folder to serve
      Object.assign(args, { root: vite.root || app, configFile: vite.configFile, mode: vite.mode });
    }
    const host = await createCaseHost({ builder: port, origins });
    r.host = host;
    if (r.closed) { host.close(); throw new Error('the review was closed'); }
    const child = fork(RUNNER, [JSON.stringify(args)], { cwd: vite.cwd || app, env: childEnv(), execArgv: [], stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
    r.child = child;
    child.on('message', (m) => {
      if (m.ready) r.ready = true;
      if (m.log) r.log = (r.log + plain(m.log) + '\n').slice(-8000);
      if (m.error) { r.errors.push({ text: m.error, files: m.files || [] }); r.errors.splice(0, r.errors.length - 50); }
    });
    before = new Promise((ok) => { child.once('exit', ok); child.once('error', ok); });
    child.on('exit', () => { r.ended = true; host.close(); if (run === r) run = null; });
    child.on('error', (e) => { r.log += String(e.message); r.ended = true; host.close(); if (run === r) run = null; });
    child.unref(); child.channel && child.channel.unref();
    const until = Date.now() + START_MS;
    while (Date.now() < until) {
      if (r.closed) throw new Error('the review was closed');
      if (r.ended) throw Object.assign(new Error(`the cases' server stopped while it started. ${r.log.trim().split('\n').slice(-6).join('\n')}`), { prune: 'stopped' });
      if (kind === 'vite' ? r.ready : await fetch(r.origin + '/', { signal: AbortSignal.timeout(START_MS) }).then(() => true, () => false)) return r;
      await new Promise((ok) => setTimeout(ok, 100));
    }
    throw Object.assign(new Error("the cases' server did not start in time"), { prune: 'late' });
  }

  const stop = (r) => { r.closed = true; if (run === r) run = null; if (r.child) r.child.kill(); if (r.host) r.host.close(); };

  function open() {
    if (!run) {
      const r = { child: null, host: null, origin: '', log: '', errors: [], ended: false, ready: false, closed: false, started: null };
      run = r;
      r.started = begin(r);
      r.started.catch(() => stop(r));
    }
    return run.started;
  }

  /** one review goes; the last one turns the process off */
  function close(id) {
    clearTimeout(sessions.get(id));
    sessions.delete(id);
    if (!sessions.size && run) stop(run);
  }

  // the page of the cases' project, once it is settled: right after a fix the first answer can still be the old error
  // (the mark, written after the agent's change, says the bundler has seen it)
  async function settled(url, mark, scripts = null) {
    const text = (u) => fetch(u, { signal: AbortSignal.timeout(START_MS) }).then(async (a) => ({ ok: a.ok, html: await a.text() }));
    const get = async () => {
      const page = await text(url);
      if (!page.ok || !page.html.includes(mark)) return { ...page, fresh: false };
      if (!scripts) return { ...page, fresh: true };
      // the page can carry the mark while the code the browser asks for is still the one before
      const code = await Promise.all(scripts(page.html).map((u) => text(new URL(u, url).href).catch(() => ({ html: '' }))));
      return { ...page, fresh: code.some((c) => c.html.includes(mark)) };
    };
    let same = 0, stale = 0;
    let last = await get();
    for (let i = 0; i < 60 && !last.fresh && same < 2 && stale < 20; i++) {
      await new Promise((ok) => setTimeout(ok, last.ok ? 80 : 250));
      const now = await get();
      same = !now.ok && !last.ok && nextError(now.html) === nextError(last.html) ? same + 1 : 0;
      stale = now.ok && !now.fresh ? stale + 1 : 0;
      last = now;
    }
    return last;
  }
  // in order: a document takes this version of the list or a later one (another tab asked in between), never an older
  let last = 0;
  const marks = (some) => { last = Math.max(last + 1, Date.now()); return `${some ? SOME : 'prune-mark'}-${last.toString(36).padStart(9, '0')}`; };

  /** what a case's document loads, and the case files that could not be built, each with its reason */
  async function build() {
    const files = caseFiles(app);
    if (!files.length) return { files, scripts: [], broken: [], error: 'no case files in .prune/cases' };
    const r = await open();
    const broken = [];
    const opts = { kind, turbopack };
    r.errors = [];
    let stamp = '', again = 0, tried = false;
    const write = (only) => { stamp = marks(only); return writeProject(app, { ...opts, stamp, without: only ? files.filter((f) => f !== only) : broken.map((b) => b.file) }); };
    const project = write();
    const late = { error: "the cases' server has not built the last change yet", code: 'old' };
    // where the documents live, and which version of the cases they have to be
    const of = (more) => ({ files, host: r.host.name, port: r.host.port, stamp, broken, ...more });
    if (kind === 'vite') {
      const p = await settled(`${r.origin}/@fs/${path.join(buildDir(app), 'entry.js').replace(/\\/g, '/').replace(/^\//, '')}`, stamp);
      return p.fresh ? of({ module: true, scripts: ['/@id/__x00__virtual:prune-cases'] }) : of({ scripts: [], ...(r.errors.length ? { error: r.errors[r.errors.length - 1].text } : late) });
    }
    const chunks = ['webpack', ...(project.inApp ? [] : ['react-refresh']), 'prune-cases'].map((n) => `/_next/static/chunks/${n}.js`);
    const scripts = (html) => (turbopack ? pageScripts(html) : chunks);
    // Next gives no page (or the last one that worked) while one file is broken: leave that one out and ask again
    for (;;) {
      const p = await settled(r.origin + '/', stamp, scripts);
      // Turbopack sometimes leaves the browser's code as it was after a failure: a new mark wakes it
      if (p.ok && !p.fresh && again++ < 3) { write(); continue; }
      if (p.ok) return p.fresh ? of({ ...(turbopack ? { holdNext: true } : {}), scripts: scripts(p.html) }) : of({ scripts: [], ...late });
      let said = null;
      if (!turbopack) { try { said = JSON.parse(fs.readFileSync(path.join(buildDir(app), 'failed.json'), 'utf8')).find((x) => x.file); } catch { /* the page's own message */ } }
      const own = (said && plain(said.reason)) || nextError(p.html);
      const reason = own || "the cases' server answered with an error";
      const code = own ? {} : { code: 'failed' };
      const file = said ? (said.file.startsWith('setup.') ? 'setup' : said.file) : brokenFile(reason, files.filter((f) => !broken.some((b) => b.file === f)));
      if (!file || broken.some((b) => b.file === file)) {
        // an error that names no case file: each one by itself tells whose it is
        const left = files.filter((f) => !broken.some((b) => b.file === f));
        if (tried || left.length < 2) return of({ scripts: [], error: reason, ...code });
        tried = true;
        const bad = [];
        for (const f of left) { write(f); const one = await settled(r.origin + '/', stamp, scripts); if (!one.ok) bad.push({ file: f, reason: nextError(one.html) || reason }); }
        // all of them: it is something they share
        if (!bad.length || bad.length === left.length) return of({ scripts: [], error: reason, ...code });
        broken.push(...bad);
        write();
        continue;
      }
      broken.push({ file, reason });
      write();
    }
  }

  /** Vite builds each file when a browser asks for it: asked for here, with what each one imports */
  async function viteBroken(only) {
    const r0 = run, origin = r0.origin;
    const base = `${origin}/@fs/${path.join(casesDir(app)).replace(/\\/g, '/').replace(/^\//, '')}/`;
    const setup = setupFile(app);
    const broken = [], done = new Map();
    const ask = (url) => {
      if (!done.has(url)) done.set(url, (async () => {
        const known = r0.errors.at(-1);
        // no answer at all says nothing of the file: the cases could not be tried
        const a = await fetch(url, { headers: { accept: '*/*' }, signal: AbortSignal.timeout(START_MS) }).catch((e) => { throw new Error(`the cases' server stopped answering (${e.message || e})`); });
        const text = await a.text();
        if (a.ok) return { ok: true, text };
        // what the bundler said of this one comes by another way, a moment later: never the one said before of another file
        for (let i = 0; i < 20 && r0.errors.at(-1) === known; i++) await new Promise((ok) => setTimeout(ok, 25));
        const said = r0.errors.at(-1);
        return { ok: false, reason: (said !== known && said.text) || plain(nextError(text) || text).slice(0, 2000) };
      })());
      return done.get(url);
    };
    for (const f of [...(setup ? [setup] : []), ...caseFiles(app).filter((x) => !only.length || only.includes(x))]) {
      const seen = new Set([base + f]);
      for (const url of seen) {
        const r = await ask(url);
        if (!r.ok) { broken.push({ file: f === setup ? 'setup' : f, reason: r.reason }); break; }
        // the app's own files: a package was made ready by Vite, and what it makes by itself always loads
        if (/[?&]import\b|\.(css|svg|png|jpe?g|json)(\?|$)/.test(url)) continue;
        // (not what is asked for later, with import(): the app may do without it)
        for (const m of r.text.matchAll(/(?:\bfrom|\bimport)\s*["'](\/[^"']+)["']/g)) if (!/^\/@(?!fs\/)|\/node_modules\/|\/\.prune\/build\//.test(m[1]) && seen.size < 3000) seen.add(origin + m[1]);
      }
    }
    return broken;
  }

  // one build at a time: each writes the list anew. Who asks while one runs gets the next, with what changed since
  let now = null, next = null;
  const built = () => {
    if (!now) { now = build().finally(() => { now = null; }); return now; }
    if (!next) next = now.catch(() => {}).then(() => { next = null; return built(); });
    return next;
  };

  return {
    app, close,
    async load(id) { hold(id); const r = await built(); if (sessions.has(id)) hold(id); return r; },
    /** before the designer has the link: which files do not load, and why. The process goes away again unless a review is open */
    async check(files) {
      const id = `check-${++checks}`;
      hold(id);
      const kept = setInterval(() => hold(id), Math.max(50, idleMs / 3));
      let late;
      const tooLong = new Promise((_, no) => { late = setTimeout(() => no(new Error('they took too long to build')), checkMs); });
      const tried = async () => {
        const r = await built();
        const mine = (f) => f === 'setup' || !files.length || files.includes(f);
        const broken = kind === 'vite' && !r.error ? await viteBroken(files) : r.broken;
        return { broken: broken.filter((b) => mine(b.file)), ...(r.error ? { error: r.error } : {}) };
      };
      try { return await Promise.race([tried(), tooLong]); } finally { clearInterval(kept); clearTimeout(late); close(id); }
    },
    /** still open? */
    alive(id) { if (!sessions.has(id) || !run) return false; hold(id); return true; },
    running: () => !!run,
    /** what the bundler said since the last change, newest last: a module that fails to load says nothing in the browser */
    errors: () => (run ? [...run.errors] : []),
  };
}

/** GET /cases: starts the cases' server if needed; POST /cases/alive while the review is open; POST /cases/close.
 *  Each with `?session=`, the review open in one tab */
export function caseRoutes(cases) {
  const json = (res, status, body) => { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
  const route = (method, at, handle) => ({ method, path: at, handle: async (req, res) => {
    const id = new URL(req.url, 'http://x').searchParams.get('session') || '';
    if (!/^[\w-]{8,64}$/.test(id)) return json(res, 400, { error: 'session is missing' });
    try { json(res, 200, await handle(id)); } catch (e) { json(res, 500, { error: String((e && e.message) || e).slice(0, 4000), ...(e && e.prune ? { code: e.prune } : {}) }); }
  } });
  return [
    route('GET', '/cases', (id) => cases.load(id)),
    // from the agent, over MCP, when it finishes (prune may try the cases then, with the second server up for a while)
    { method: 'POST', path: '/cases/check', local: true, handle: async (req, res) => {
      let raw = '';
      for await (const d of req) { raw += d; if (raw.length > 64 * 1024) return json(res, 400, { error: 'too large' }); }
      let files;
      try { files = JSON.parse(raw || '{}').files; } catch { return json(res, 400, { error: 'invalid JSON' }); }
      files = (Array.isArray(files) ? files : []).filter((f) => typeof f === 'string').map((f) => f.replace(/^(\.\/)?\.prune\/cases\//, ''));
      try { json(res, 200, await cases.check(files)); } catch (e) { json(res, 200, { broken: [], error: String((e && e.message) || e).slice(0, 4000) }); }
    } },
    route('GET', '/cases/errors', () => cases.errors()),
    route('POST', '/cases/alive', (id) => ({ running: cases.alive(id) })),
    route('POST', '/cases/close', (id) => { cases.close(id); return { running: cases.running() }; }),
  ];
}
