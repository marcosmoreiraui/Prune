// prune on the app's own origin: the Vite dev server forwards /__prune-dev/* to prune's server, so an app whose
// Content Security Policy only allows its own scripts and connections ('self') still loads prune.
// Only for connections from this machine: an app exposed on the network (vite --host) does not expose prune
// through it, whatever Host header the request carries.
import http from 'node:http';
import { pipeline } from 'node:stream';

export const PREFIX = '__prune-dev';
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
const LOOPBACK_PEERS = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

/** the path after the prefix, for a URL under `/<prefix>/` or `<base><prefix>/`; null for anything else */
export function proxiedPath(url, base = '/') {
  const b = base.endsWith('/') ? base : base + '/';
  for (const p of new Set([`/${PREFIX}/`, `${b}${PREFIX}/`])) if (url.startsWith(p)) return '/' + url.slice(p.length);
  return null;
}

/**
 * What the proxy does with a request: null to leave it to Vite, or the headers to forward. The peer address
 * decides (the Host header is the client's to write). The page's same-origin requests carry no Origin on a
 * GET: one is set only when the browser says the request is same-origin.
 */
export function forwardHeaders(req, port) {
  const peer = req.socket && req.socket.remoteAddress;
  const host = String(req.headers.host || '');
  if (!LOOPBACK_PEERS.has(peer) || !LOOPBACK_HOSTS.has(host.replace(/:\d+$/, ''))) return null;
  const headers = { ...req.headers, host: `127.0.0.1:${port}` };
  if (!headers.origin && headers['sec-fetch-site'] === 'same-origin') headers.origin = `http://${host}`;
  return headers;
}

/** a connect middleware forwarding to prune's server on `port()` */
export function pruneProxy({ port, base = () => '/', request = http.request }) {
  return (req, res, next) => {
    const rest = proxiedPath(req.url || '', base());
    if (rest == null || !port()) return next();
    const headers = forwardHeaders(req, port());
    if (!headers) return next();
    const up = request({ host: '127.0.0.1', port: port(), path: rest, method: req.method, headers }, (r) => {
      res.writeHead(r.statusCode || 502, r.headers);
      // cut halfway by prune's server: the page's request ends in an error too, never waits for ever
      pipeline(r, res, () => {});
    });
    // the page went away: nothing more to ask prune's server
    res.on('close', () => { if (!res.writableFinished) up.destroy(); });
    up.on('error', () => { if (res.headersSent) return res.destroy(); res.writeHead(502, { 'content-type': 'text/plain' }); res.end('prune server not reachable. Restart the dev server.'); });
    pipeline(req, up, () => {});
  };
}
