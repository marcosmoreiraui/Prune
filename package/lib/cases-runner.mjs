// The process that builds the cases, apart from the app's dev server: a case that cannot be built never reaches the
// app's page. prune starts it when a review opens and stops it when it closes (lib/cases.mjs). It is tied to the
// process that started it: when that one goes, so does this one.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const opts = JSON.parse(process.argv[2]);
const say = (m) => { if (process.connected) process.send(m); };
let stop = () => process.exit(0);
process.on('disconnect', () => stop());
for (const s of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(s, () => stop());

if (opts.kind === 'next') {
  const bin = createRequire(path.join(opts.app, 'noop.js')).resolve('next/dist/bin/next');
  const args = [bin, 'dev', opts.build, '-p', String(opts.port), '-H', '127.0.0.1', ...(opts.turbopack ? ['--turbopack'] : opts.webpackFlag ? ['--webpack'] : [])];
  // a group of its own: Next starts processes of its own, and stopping has to reach all of them
  const child = spawn(process.execPath, args, { cwd: opts.app, env: process.env, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
  try { fs.writeFileSync(path.join(opts.build, 'pid.json'), JSON.stringify({ runner: process.pid, child: child.pid })); } catch { /* only for cleaning up after a crash */ }
  const kill = (signal) => { try { if (process.platform === 'win32') child.kill(signal); else process.kill(-child.pid, signal); } catch { /* gone */ } };
  stop = () => { kill('SIGTERM'); setTimeout(() => { kill('SIGKILL'); process.exit(0); }, 1500); };
  process.on('exit', () => kill('SIGKILL'));
  for (const s of [child.stdout, child.stderr]) s.on('data', (d) => say({ log: String(d) }));
  child.on('exit', (code) => { say({ log: `\nnext dev stopped (${code})` }); process.exit(code || 0); });
} else {
  const { createServer, createLogger } = await import(pathToFileURL(opts.vite).href);
  const logger = createLogger('error');
  const error = logger.error;
  let graph = null;
  // the case files that lead to the one that failed, by who imports whom
  const casesOf = (at) => {
    const found = new Set(), seen = new Set();
    const up = (m) => { if (!m || seen.has(m)) return; seen.add(m); const c = String(m.file || '').replace(/\\/g, '/').match(/\/\.prune\/cases\/([^/?]+)$/); if (c) found.add(/^setup\./.test(c[1]) ? 'setup' : c[1]); for (const x of m.importers) up(x); };
    if (graph && at) for (const m of graph.getModulesByFile(at.split('?')[0]) || []) up(m);
    return [...found];
  };
  logger.error = (m, o) => {
    const e = (o && o.error) || {};
    say({ error: String(m).replace(/\x1b\[[0-9;]*m/g, ''), files: casesOf(e.id || (e.loc && e.loc.file)) });
    error(m, o);
  };
  const entry = path.join(opts.build, 'entry.js');
  const ID = 'virtual:prune-cases';
  let root = opts.app;
  const server = await createServer({
    root: opts.root, configFile: opts.configFile, mode: opts.mode, customLogger: logger, clearScreen: false, cacheDir: path.join(opts.build, 'vite'),
    server: { port: opts.port, strictPort: true, host: '127.0.0.1', open: false, hmr: false, cors: false },
    plugins: [{
      // after the app's own: its files sit at the root here, and nothing is passed on to its backend
      name: 'prune-dev:cases-config', enforce: 'post',
      config: { order: 'post', handler(c) {
        c.base = '/';
        if (c.server) { delete c.server.proxy; delete c.server.origin; delete c.server.headers; delete c.server.https; }
        const allow = c.server && c.server.fs && c.server.fs.allow;
        if (allow) allow.push(opts.app);
      } },
      // an app's plugin may answer addresses of its own (its API): here it can look at the server, not answer for it
      configResolved(c) {
        for (const p of c.plugins) {
          const hook = p.configureServer;
          const run = hook && (typeof hook === 'function' ? hook : hook.handler);
          if (!run) continue;
          const quiet = async function (real) {
            const middlewares = Object.assign(() => {}, { use: () => middlewares, stack: [], handle: () => {}, on: () => middlewares });
            await run.call(this, new Proxy(real, { get: (t, k) => (k === 'middlewares' ? middlewares : Reflect.get(t, k, t)) }));
          };
          try { p.configureServer = typeof hook === 'function' ? quiet : { ...hook, handler: quiet }; } catch { /* a plugin that cannot be changed */ }
        }
      },
    }, {
      name: 'prune-dev:cases', enforce: 'pre',
      configResolved(c) { root = c.root; },
      // the app's import shortcuts may be limited to the files its tsconfig includes, and .prune is not one: they
      // resolve as if the app's own entry (the one in index.html) asked for them
      async resolveId(id, from, options) {
        if (id === ID) return '\0' + ID;
        if (!from || !from.replace(/\\/g, '/').includes('/.prune/cases/') || /^[./\0]/.test(id)) return null;
        const found = await this.resolve(id, from, { ...options, skipSelf: true });
        if (found) return found;
        let html = '';
        try { html = fs.readFileSync(path.join(root, 'index.html'), 'utf8'); } catch { return null; }
        const m = html.match(/<script[^>]+type=["']module["'][^>]*src=["']([^"']+)["']/) || html.match(/<script[^>]+src=["']([^"']+)["'][^>]*type=["']module["']/);
        return m ? this.resolve(id, path.join(root, m[1]), { ...options, skipSelf: true }) : null;
      },
      load(id) {
        // a case is written without importing React, whatever the app's own files do
        const own = id.replace(/\\/g, '/').match(/^(.*\/\.prune\/cases\/[^?]+\.[jt]sx)(?:\?.*)?$/);
        if (own) { try { const code = fs.readFileSync(own[1], 'utf8'); return /@jsx(Runtime|\s)/.test(code) ? null : `/** @jsxRuntime automatic */ ${code}`; } catch { return null; } }
        if (id !== '\0' + ID) return null;
        const url = JSON.stringify('/@fs/' + entry.replace(/\\/g, '/').replace(/^\//, ''));
        // what @vitejs/plugin-react puts in the app's index.html, when the app uses it
        // (in a variable: written in the import, an app without that plugin would not build)
        return `const at = '/@react-refresh'; const r = await import(/* @vite-ignore */ at).catch(() => null);
if (r) { (r.default || r).injectIntoGlobalHook(window); window.$RefreshReg$ = () => {}; window.$RefreshSig$ = () => (t) => t; window.__vite_plugin_react_preamble_installed__ = true; }
await import(/* @vite-ignore */ ${url});`;
      },
    }],
  });
  graph = server.moduleGraph;
  await server.listen();
  stop = () => { setTimeout(() => process.exit(0), 1000); server.close().finally(() => process.exit(0)); };
  say({ ready: true });
}
