// `prune-dev share <app port> --host <tunnel host>`: the app and prune on one local port, for a tunnel
// (cloudflared, ngrok) that opens the app from another machine. prune itself only answers on loopback and only
// to the app's own origin; this proxy is what you choose to expose. /__prune-dev/* goes to prune's server (as
// the Vite plugin does), everything else, WebSockets included (hot reload), to the app untouched.
// Only the tunnel's host and loopback are served (no DNS rebinding); a page on another site reaches prune with
// an Origin prune refuses. Whoever has the tunnel's address reaches the app and can leave prune comments: what
// comes through the tunnel's host carries VIA_HEADER, so prune's server marks those comments as from the shared
// link and the agent asks the designer before acting on them. Experimental.
import http from 'node:http';
import net from 'node:net';
import { pipeline } from 'node:stream';
import { PREFIX } from './proxy.mjs';

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
// prune's routes for local processes (the MCP, the dev server): never through the tunnel
const LOCAL_ONLY = new Set(['/comments/status', '/comments/reply', '/app-origin', '/cases', '/cases/errors', '/cases/alive', '/cases/check', '/cases/close']);
// connection headers stay on their own hop; the app's session never reaches prune
// what a proxy or tunnel in front adds about the client it forwarded (cloudflared, a reverse proxy)
const FORWARDED = ['x-forwarded-for', 'x-forwarded-host', 'cf-connecting-ip', 'forwarded'];
const HOP = ['connection', 'keep-alive', 'proxy-connection', 'transfer-encoding', 'upgrade', 'te', 'trailer'];

const hostName = (host) => String(host || '').toLowerCase().replace(/:\d+$/, '');
/** the header that tells prune's server a request came through the tunnel (set here only; one sent by the
 * client is dropped) */
export const VIA_HEADER = 'x-prune-via';
export const VIA_SHARED = 'shared-link';

/** whether a request's Host is one this proxy serves: loopback, or one of the tunnel hosts given */
export function allowedHost(host, hosts) {
  const h = hostName(host);
  return LOOPBACK_HOSTS.has(h) || hosts.includes(h);
}

/** the path after `/__prune-dev`, wherever it sits in the path (a Vite app with a `base`), with its query;
 * null for the app's paths. The query and the fragment are not searched. */
export function prunePath(url) {
  const cut = url.search(/[?#]/);
  const pathPart = cut < 0 ? url : url.slice(0, cut);
  const i = pathPart.indexOf(`/${PREFIX}/`);
  if (i < 0) return null;
  const query = cut < 0 ? '' : url.slice(cut).replace(/#.*$/, '');
  return pathPart.slice(i + PREFIX.length + 1) + query;
}

/** the route prune's server will see for `rest`, read the way it reads it (resolved, decoded); null if it can't */
export function pruneRoute(rest) {
  try { return decodeURIComponent(new URL(rest, 'http://x').pathname); } catch { return null; }
}

/** the page's own origin as the browser sees it (the tunnel's), from the request */
export function publicOrigin(req) {
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() || 'http';
  return `${proto}://${req.headers.host || ''}`;
}

/**
 * The headers to send prune's server. A request from the page itself (its own Origin, or a GET the browser
 * marks same-origin, or a client that is not a browser) goes as the app's loopback origin, which prune's
 * server allows. Anything else goes with Origin `null`, which it refuses: never without one, which prune reads
 * as a local process.
 */
export function pruneHeaders(req, prunePort, appPort) {
  const origin = req.headers.origin;
  const site = req.headers['sec-fetch-site'];
  const own = origin ? origin === publicOrigin(req) : site === undefined || site === 'same-origin';
  const headers = { ...req.headers, host: `127.0.0.1:${prunePort}`, origin: own ? `http://localhost:${appPort}` : 'null' };
  for (const h of [...HOP, 'cookie', 'authorization', VIA_HEADER]) delete headers[h];
  // through the tunnel (its host is not loopback, or a proxy in front said whom it forwarded): someone with the link,
  // not necessarily the designer at this machine. A tunnel that keeps the Host as `localhost` still adds one of these
  if (!LOOPBACK_HOSTS.has(hostName(req.headers.host)) || FORWARDED.some((h) => req.headers[h] !== undefined)) headers[VIA_HEADER] = VIA_SHARED;
  return headers;
}

const withoutHop = (headers) => { const out = { ...headers }; for (const h of HOP) delete out[h]; return out; };

/** one request through: errors close the response (a 502 when nothing was sent yet), a client gone closes the upstream */
function forward(req, res, opts, request, whenDown) {
  const up = request(opts, (r) => {
    res.writeHead(r.statusCode || 502, withoutHop(r.headers));
    pipeline(r, res, () => {});
  });
  res.on('close', () => { if (!res.writableFinished) up.destroy(); });
  up.on('error', () => {
    if (res.headersSent) return res.destroy();
    res.writeHead(502, { 'content-type': 'text/plain' });
    res.end(whenDown);
  });
  pipeline(req, up, () => {});
}

/**
 * @param {{ appPort: number, hosts: string[], prunePort: () => Promise<number|null>, request?: typeof http.request }} o
 *   `prunePort` finds prune's server; its answer is kept a few seconds and looked up again when it fails
 * @returns {http.Server} not listening yet
 */
export function createShare({ appPort, hosts, prunePort, request = http.request }) {
  hosts = hosts.map((h) => hostName(h));
  let known = null;
  let knownAt = 0;
  const findPrune = async () => {
    if (known && Date.now() - knownAt < 5000) return known;
    known = await prunePort();
    knownAt = Date.now();
    return known;
  };
  const server = http.createServer(async (req, res) => {
    if (!allowedHost(req.headers.host, hosts)) {
      res.writeHead(421, { 'content-type': 'text/plain' });
      return res.end(`This address is not one prune-dev share serves. Start it with --host ${hostName(req.headers.host) || '<the tunnel host>'}.`);
    }
    const rest = prunePath(req.url || '');
    if (rest == null) {
      return forward(req, res, { host: '127.0.0.1', port: appPort, path: req.url, method: req.method, headers: withoutHop(req.headers) }, request,
        `The app is not answering on port ${appPort}. Start its dev server.`);
    }
    const route = pruneRoute(rest);
    if (route == null) { res.writeHead(400, { 'content-type': 'text/plain' }); return res.end('bad path'); }
    if (LOCAL_ONLY.has(route) || LOCAL_ONLY.has(route.replace(/\/+$/, ''))) { res.writeHead(403, { 'content-type': 'text/plain' }); return res.end('only from this machine'); }
    let port = null;
    try { port = await findPrune(); } catch { port = null; }
    if (!port) { res.writeHead(502, { 'content-type': 'text/plain' }); return res.end('prune is not running. Start the app with its dev command (with the same PRUNE_PORT, if you set one).'); }
    forward(req, res, { host: '127.0.0.1', port, path: rest, method: req.method, headers: pruneHeaders(req, port, appPort) }, (o, cb) => {
      const up = request(o, cb);
      up.on('error', (e) => { if (e && e.code === 'ECONNREFUSED') known = null; });
      return up;
    }, 'prune server not reachable. Restart the dev server.');
  });
  // hot reload: the upgrade request goes to the app as it came, then the two sockets are joined
  server.on('upgrade', (req, socket, head) => {
    if (!allowedHost(req.headers.host, hosts) || prunePath(req.url || '') != null) return socket.destroy();
    const up = net.connect(appPort, '127.0.0.1', () => {
      up.setTimeout(0);
      const lines = [`${req.method} ${req.url} HTTP/${req.httpVersion}`];
      for (let i = 0; i < req.rawHeaders.length; i += 2) lines.push(`${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}`);
      up.write(lines.join('\r\n') + '\r\n\r\n');
      if (head && head.length) up.write(head);
      up.pipe(socket);
      socket.pipe(up);
    });
    up.setTimeout(10000, () => up.destroy());
    up.on('error', () => socket.destroy());
    up.on('close', () => socket.destroy());
    socket.on('error', () => up.destroy());
    socket.on('close', () => up.destroy());
  });
  return server;
}

export { PREFIX };
