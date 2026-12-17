// Starts prune's local server inside the app's dev server process (Vite or Next), on 127.0.0.1 only.
// Once per app folder and process; a second start (Next loads its config more than once, Vite restarts on
// a config change) reuses it, and a server of the same folder already up in another process is reused too.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer, commentRoutes, propsRoutes } from '../server/server.mjs';
import { docRoutes } from '../server/doc.mjs';
import { reviewRoutes } from '../server/review.mjs';
import { createCases, caseFiles, caseRoutes, ignoreInGit } from './cases.mjs';
import { NAME, VERSION, rootId, portsFor, health } from './where.mjs';

const DIST = fileURLToPath(new URL('../dist', import.meta.url));
const started = (globalThis.__pruneDevServers ||= new Map());

// only loopback http origins can be added to a running server
const LOOPBACK_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\]):\d{1,5}$/;

// Next loads its config in more than one process, and only some know the app's port: the one that knows it
// tells the server, which may live in another process. Only a local process can (a browser always sends an
// Origin on a POST, and the route refuses any request with one).
function originRoute(extra) {
  return {
    method: 'POST', path: '/app-origin', local: true, handle: (req, res) => {
      const json = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
      if (req.headers.origin) return json(403, { error: 'not from a page' });
      let raw = '';
      let tooLarge = false;
      req.on('data', (d) => { raw += d; if (raw.length > 4096 && !tooLarge) { tooLarge = true; json(413, { error: 'too large' }); } });
      req.on('end', () => {
        if (tooLarge) return;
        let list;
        try { list = JSON.parse(raw).origins; } catch { return json(400, { error: 'invalid JSON' }); }
        if (!Array.isArray(list) || !list.every((o) => typeof o === 'string' && LOOPBACK_ORIGIN.test(o))) return json(400, { error: 'loopback http origins only' });
        for (const o of list) extra.add(o);
        return json(200, { origins: [...extra] });
      });
    },
  };
}

async function tell(port, origins) {
  try {
    await fetch(`http://127.0.0.1:${port}/app-origin`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ origins }), signal: AbortSignal.timeout(800) });
  } catch { /* the server went away: the page will say it could not load prune */ }
}

const listen = (server, port) => new Promise((resolve) => {
  const onError = (e) => { server.off('listening', onListening); resolve(e.code || 'ERROR'); };
  const onListening = () => { server.off('error', onError); resolve(null); };
  server.once('error', onError);
  server.once('listening', onListening);
  server.listen(port, '127.0.0.1');
});

/**
 * `cases`: how this app builds (Next or Vite), for the process that builds the cases of a review
 * @param {{ root: string, origins: () => string[], log?: (s: string) => void, base?: string, cases?: { app: string, kind: 'next' | 'vite', turbopack?: boolean, webpackFlag?: boolean } | null }} o
 * @returns {Promise<{ url: string, reused: boolean } | null>} null when no port was free (said in the log)
 */
export async function startPrune({ root, origins, log = (s) => console.warn(s), cases = null, base = '' }) {
  root = path.resolve(root);
  let ports;
  try { ports = portsFor(root); } catch (e) { log(`${e.message}. The app runs without prune.`); return null; }
  const known = started.get(root);
  if (known) {
    known.origins.push(origins);
    const r = await known.result;
    if (r && r.reused) await tell(r.port, origins());
    return r;
  }
  // before anyone writes a case: what is in .prune is never the repository's
  if (cases && ignoreInGit(cases.app) === 'failed') log(`${NAME}: could not keep .prune/ out of git. Add .prune/ to .gitignore before your agent writes cases.`);
  const entry = { origins: [origins], result: null };
  started.set(root, entry);
  entry.result = (async () => {
    const id = rootId(root);
    const extra = new Set();
    const allowed = () => [...new Set([...entry.origins.flatMap((f) => f()), ...extra])];
    for (const port of ports) {
      const h = await health(port);
      if (h && h.root === id) { await tell(port, allowed()); return { url: `http://127.0.0.1:${port}`, port, reused: true }; }
      if (h) continue; // another app's prune
      const server = createServer({
        dist: DIST, origins: allowed, port,
        routes: [...commentRoutes([], root), ...propsRoutes(root), ...docRoutes(root), ...reviewRoutes(undefined, cases ? { caseFiles: () => caseFiles(cases.app), appUrl: () => allowed()[0], appBase: base } : {}), ...(cases ? caseRoutes(createCases({ ...cases, log, origins: allowed })) : []), originRoute(extra)],
        info: { name: NAME, version: VERSION, root: id },
      });
      const err = await listen(server, port);
      if (!err) {
        server.unref();
        return { url: `http://127.0.0.1:${port}`, port, reused: false };
      }
    }
    started.delete(root);
    const range = ports.length > 1 ? `ports ${ports[0]}-${ports[ports.length - 1]} are` : `port ${ports[0]} is`;
    log(`${NAME}: ${range} busy. Set PRUNE_PORT to a free port, or PRUNE=0 to start without prune. The app runs without it.`);
    return null;
  })();
  return entry.result;
}

/** loopback origins for an app on `port` */
export const loopbackOrigins = (port) => (port ? [`http://localhost:${port}`, `http://127.0.0.1:${port}`] : []);
