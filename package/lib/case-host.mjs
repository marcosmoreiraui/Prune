// Where a case's document lives: an origin that is not the app's, so nothing a case does reaches the app's
// page, storage or cookies. Any address asked for as a page answers the same empty document (a case has its own path);
// code and files come from the process that builds the cases. Loopback only, GET only, and only prune's pages frame it.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import { fileURLToPath } from 'node:url';

const FRAME = fileURLToPath(new URL('../dist/case-frame.js', import.meta.url));
const SCRIPT = '/__prune/case-frame.js';
// what the builder needs to answer; cookies and the rest stay out
const PASS = ['accept', 'accept-encoding', 'if-none-match', 'if-modified-since', 'range'];
const DROP = new Set(['connection', 'keep-alive', 'transfer-encoding', 'content-security-policy', 'x-frame-options', 'set-cookie']);

/** no connection, no form, no frame of a site: what prune does not answer in the document stops here */
export const policy = (origins) => [
  "default-src 'none'", "script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:", "worker-src 'self' blob:", "style-src 'self' 'unsafe-inline' blob: data:",
  "font-src 'self' data: blob:", "img-src 'self' data: blob:", "media-src 'self' data: blob:", 'connect-src data: blob:', 'frame-src data: blob:',
  "object-src 'none'", "form-action 'none'", "base-uri 'none'", `frame-ancestors ${origins.filter((o) => /^https?:\/\/[^\s;,]+$/.test(o)).join(' ') || "'none'"}`,
].join('; ');

/** @param {{ builder: number, origins: () => string[] }} o the builder's port, and the app's origins */
export function createCaseHost({ builder, origins }) {
  // a name of its own: cookies do not tell ports apart, and 127.0.0.1 is also another project's address
  const name = `prune-${crypto.randomBytes(6).toString('hex')}.localhost`;
  const server = http.createServer((req, res) => {
    // on every answer: a worker's network follows its own file's policy, not the document's
    const head = { 'content-security-policy': policy(origins()), 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' };
    const say = (status, body = '', type = 'text/plain') => { res.writeHead(status, { ...head, 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store' }); res.end(req.method === 'HEAD' ? '' : body); };
    const { port } = server.address();
    if (String(req.headers.host).toLowerCase() !== `${name}:${port}`) return say(403);
    if (req.method !== 'GET' && req.method !== 'HEAD') return say(405);
    const dest = req.headers['sec-fetch-dest'];
    if (dest === 'iframe' || dest === 'document' || dest === 'frame') { head['cross-origin-resource-policy'] = 'cross-origin'; return say(200, `<!doctype html><html><head><script src="${SCRIPT}"></script></head><body></body></html>`, 'text/html'); }
    // its code is for its own documents: another page cannot load it
    head['cross-origin-resource-policy'] = 'same-origin';
    if (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin') return say(403);
    let path;
    try { path = new URL(req.url, 'http://x').pathname; } catch { return say(400); }
    if (path === SCRIPT) { let js; try { js = fs.readFileSync(FRAME, 'utf8'); } catch { return say(500); } return say(200, js, 'text/javascript'); }
    // Next's picture server fetches what it is asked for
    if (path.endsWith('/_next/image')) return say(404);
    const ask = http.request({ host: '127.0.0.1', port: builder, path: req.url, method: req.method, headers: { host: `127.0.0.1:${builder}`, ...Object.fromEntries(PASS.filter((k) => req.headers[k]).map((k) => [k, req.headers[k]])) } }, (from) => {
      const kept = Object.fromEntries(Object.entries(from.headers).filter(([k]) => !DROP.has(k) && !k.startsWith('access-control-')));
      // a redirect could lead out
      if (from.statusCode >= 300 && from.statusCode < 400 && from.statusCode !== 304) { from.resume(); return say(404); }
      res.writeHead(from.statusCode, { ...kept, ...head });
      from.pipe(res);
    });
    ask.on('error', () => { if (res.headersSent) res.destroy(); else say(502); });
    res.on('close', () => ask.destroy());
    ask.end();
  });
  return new Promise((ok, no) => { server.once('error', no); server.listen(0, '127.0.0.1', () => { server.unref(); ok({ name, port: server.address().port, close: () => { server.close(); server.closeAllConnections(); } }); }); });
}
