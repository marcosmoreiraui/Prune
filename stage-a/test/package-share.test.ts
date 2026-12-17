// `prune-dev share` (package/lib/share.mjs): the app and prune on one port for a tunnel, in front of prune's real
// server. The page itself reaches prune's comments; a page on another site, a rebound host or the local-only
// routes do not. Everything else, WebSockets included, goes to the app as it came. A cut response or a downed
// server closes the client's response. And the loader asks its own origin when the page is not on localhost.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import net from 'node:net';
import type { AddressInfo } from 'node:net';
// @ts-ignore plain ESM of the package
import { createShare, pruneHeaders, publicOrigin, prunePath, allowedHost } from '../../package/lib/share.mjs';
// @ts-ignore plain ESM of the package
import { loadPrune } from '../../package/loader-core.mjs';
// @ts-ignore plain ESM: prune's own server, as the package ships it
import { createServer, commentRoutes } from '../server/server.mjs';

const TUNNEL = 'abc.trycloudflare.com';
const listen = (s: http.Server | net.Server): Promise<number> => new Promise((r) => s.listen(0, '127.0.0.1', () => r((s.address() as AddressInfo).port)));

let app: http.Server, prune: http.Server, share: http.Server, sharePort = 0, appPort = 0, prunePort: number | null = 0;
beforeAll(async () => {
  app = http.createServer((req, res) => {
    if (req.url === '/cut') { res.writeHead(200, { 'content-type': 'text/plain' }); res.write('partial'); setTimeout(() => req.socket.destroy(), 20); return; }
    res.writeHead(200, [['content-type', 'application/json'], ['set-cookie', 'a=1'], ['set-cookie', 'b=2']].flat() as any);
    res.end(JSON.stringify({ who: 'app', url: req.url, host: req.headers.host }));
  });
  // hot reload stand-in: answers an upgrade and echoes what the client sends
  app.on('upgrade', (req, socket) => { socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n'); socket.on('data', (d) => socket.write(`app:${req.url}:${d}`)); });
  appPort = await listen(app);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'prune-share-'));
  prune = createServer({ origins: [`http://localhost:${appPort}`, `http://127.0.0.1:${appPort}`], routes: commentRoutes([], root) });
  prunePort = await listen(prune);
  share = createShare({ appPort, hosts: [TUNNEL], prunePort: async () => prunePort });
  sharePort = await listen(share);
});
afterAll(() => { for (const s of [app, prune, share]) s.close(); });

// http.request, not fetch: fetch can't set Host, and the tunnel's Host is what the proxy reads
const call = (method: string, p: string, headers: Record<string, string> = {}, body?: string): Promise<{ status: number; body: any; raw: string; headers: http.IncomingHttpHeaders }> => new Promise((resolve, reject) => {
  const req = http.request({ host: '127.0.0.1', port: sharePort, path: p, method, headers: { host: TUNNEL, ...headers } }, (r) => {
    let raw = ''; r.on('data', (d) => (raw += d)); r.on('end', () => { let b = null; try { b = JSON.parse(raw); } catch { /* text */ } resolve({ status: r.statusCode || 0, body: b, raw, headers: r.headers }); });
    r.on('close', () => { if (!r.complete) reject(new Error('response cut')); });
  });
  req.on('error', reject);
  req.end(body);
});
const PAGE = { origin: `https://${TUNNEL}`, 'x-forwarded-proto': 'https', 'content-type': 'application/json' };
const comment = JSON.stringify({ caseId: 'c1', component: 'Button', text: 'hello' });

describe('prune-dev share, the app side', () => {
  it('sends the app everything outside /__prune-dev/, Host as the tunnel wrote it, every Set-Cookie kept', async () => {
    const r = await call('GET', '/login?x=1');
    expect(r.body).toMatchObject({ who: 'app', url: '/login?x=1', host: TUNNEL });
    expect(r.headers['set-cookie']).toEqual(['a=1', 'b=2']);
  });

  it('refuses a host it was not started for (DNS rebinding), on the app and on prune', async () => {
    expect((await call('GET', '/', { host: 'evil.example:3013' })).status).toBe(421);
    const r = await call('POST', '/__prune-dev/comments', { host: 'evil.example:3013', origin: 'http://evil.example:3013', 'content-type': 'application/json' }, comment);
    expect(r.status).toBe(421);
    expect(allowedHost('localhost:3013', [])).toBe(true);
    expect(allowedHost(`${TUNNEL.toUpperCase()}:443`, [TUNNEL])).toBe(true);
  });

  it('closes the client response when the app cuts it, and says so when the app is down', async () => {
    await expect(call('GET', '/cut')).rejects.toThrow();
    const down = createShare({ appPort: 1, hosts: [TUNNEL], prunePort: async () => null });
    const p = await listen(down);
    try {
      const r = await new Promise<{ status: number; raw: string }>((resolve, reject) => http.get({ host: '127.0.0.1', port: p, path: '/', headers: { host: TUNNEL } }, (res) => { let raw = ''; res.on('data', (d) => (raw += d)); res.on('end', () => resolve({ status: res.statusCode || 0, raw })); }).on('error', reject));
      expect(r.status).toBe(502);
      expect(r.raw).toMatch(/not answering on port 1/);
    } finally { down.close(); }
  });

  it('joins WebSocket upgrades to the app (hot reload), and drops one for a foreign host', async () => {
    const talk = (host: string) => new Promise<string>((resolve) => {
      const s = net.connect(sharePort, '127.0.0.1', () => s.write(`GET /_next/webpack-hmr HTTP/1.1\r\nHost: ${host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n`));
      let buf = '';
      s.on('data', (d) => { buf += d; if (buf.includes('101') && !buf.includes('app:')) s.write('ping'); if (buf.includes('app:')) s.destroy(); });
      s.on('close', () => resolve(buf));
      s.on('error', () => resolve(buf));
    });
    const got = await talk(TUNNEL);
    expect(got).toMatch(/101 Switching Protocols/);
    expect(got).toMatch(/app:\/_next\/webpack-hmr:ping/);
    expect(await talk('evil.example')).toBe('');
  });
});

describe('prune-dev share, the prune side (its real server)', () => {
  it('lets the page itself write and read comments', async () => {
    const post = await call('POST', '/__prune-dev/comments', PAGE, comment);
    expect(post.status).toBe(201);
    const get = await call('GET', '/__prune-dev/comments', { 'sec-fetch-site': 'same-origin' });
    expect(get.status).toBe(200);
    expect(JSON.stringify(get.body)).toContain('hello');
  });

  it('refuses a page on another site, with or without an Origin', async () => {
    const foreign = await call('POST', '/__prune-dev/comments', { ...PAGE, origin: 'https://evil.example' }, comment);
    expect(foreign.status).toBe(403);
    const noOrigin = await call('GET', '/__prune-dev/comments', { 'sec-fetch-site': 'cross-site' });
    expect(noOrigin.status).toBe(403);
    expect(pruneHeaders({ headers: { host: TUNNEL, 'sec-fetch-site': 'same-site' } }, 1, 2).origin).toBe('null');
  });

  it('never forwards the local-only routes, nor the app session', async () => {
    expect((await call('POST', '/__prune-dev/comments/status', PAGE, JSON.stringify({ id: 'x', status: 'resolved' }))).status).toBe(403);
    expect((await call('POST', '/__prune-dev/comments/reply', PAGE, JSON.stringify({ id: 'x', text: 'as the agent' }))).status).toBe(403);
    expect((await call('POST', '/__prune-dev/cases/check', PAGE, JSON.stringify({ files: [] }))).status).toBe(403);
    expect((await call('POST', '/__prune-dev/app-origin', {}, JSON.stringify({ origins: ['http://localhost:1'] }))).status).toBe(403);
    // written another way, the route prune's server would read is the same: still refused
    for (const p of ['/__prune-dev/comments%2Fstatus', '/__prune-dev/./comments/status', '/__prune-dev/x/../comments/status', '/__prune-dev/comments/status#x', '/__prune-dev/comments/status/', '/__prune-dev/%63omments/status']) {
      expect((await call('POST', p, PAGE, JSON.stringify({ id: 'x', status: 'resolved' }))).status, p).toBe(403);
    }
    expect((await call('GET', '/__prune-dev/%E0%A4%A')).status).toBe(400);
    const h = pruneHeaders({ headers: { host: TUNNEL, cookie: 's=1', authorization: 'x', connection: 'keep-alive', origin: `http://${TUNNEL}` } }, 1, 2);
    expect(h).toMatchObject({ host: '127.0.0.1:1', origin: 'http://localhost:2' });
    expect(h.cookie).toBeUndefined();
    expect(h.authorization).toBeUndefined();
    expect(h.connection).toBeUndefined();
  });

  it('says prune is not running when its server is down, and leaves the app reachable', async () => {
    const old = prunePort; prunePort = null;
    const cold = createShare({ appPort, hosts: [TUNNEL], prunePort: async () => prunePort });
    const p = await listen(cold);
    try {
      const r = await new Promise<{ status: number; raw: string }>((resolve, reject) => http.get({ host: '127.0.0.1', port: p, path: '/__prune-dev/dist/prune.js', headers: { host: TUNNEL } }, (res) => { let raw = ''; res.on('data', (d) => (raw += d)); res.on('end', () => resolve({ status: res.statusCode || 0, raw })); }).on('error', reject));
      expect(r.status).toBe(502);
      expect(r.raw).toMatch(/prune is not running/);
    } finally { prunePort = old; cold.close(); }
  });

  it('finds /__prune-dev/ under a base path (Vite `base`), and reads the tunnel origin', () => {
    expect(prunePath('/app/__prune-dev/dist/prune.js')).toBe('/dist/prune.js');
    expect(prunePath('/__prune-dev/comments?x=1')).toBe('/comments?x=1');
    expect(prunePath('/login')).toBeNull();
    expect(prunePath('/login?next=/__prune-dev/health')).toBeNull();
    expect(prunePath('/__prune-dev/comments?x=1#y')).toBe('/comments?x=1');
    expect(publicOrigin({ headers: { host: 'a.b', 'x-forwarded-proto': 'https' } })).toBe('https://a.b');
    expect(publicOrigin({ headers: { host: 'localhost:9' } })).toBe('http://localhost:9');
  });
});

describe('the loader away from localhost', () => {
  const run = (hostname: string, url: string) => {
    const g = globalThis as any;
    const saved = { window: g.window, location: g.location, document: g.document };
    const added: any[] = [];
    g.window = {}; g.location = { hostname };
    g.document = { createElement: () => ({ dataset: {} }), head: { appendChild: (e: any) => added.push(e) } };
    try { loadPrune(url, { version: '18.3.1' }, {}, {}); } finally { Object.assign(g, saved); }
    return added[0]?.src;
  };
  it('loads prune from the loopback server on localhost, from its own origin elsewhere', () => {
    for (const h of ['localhost', '127.0.0.1', '[::1]']) expect(run(h, 'http://127.0.0.1:44633')).toBe('http://127.0.0.1:44633/dist/prune.js');
    expect(run(TUNNEL, 'http://127.0.0.1:44633')).toBe('/__prune-dev/dist/prune.js');
    expect(run(TUNNEL, '/base/__prune-dev')).toBe('/base/__prune-dev/dist/prune.js');
  });
});
