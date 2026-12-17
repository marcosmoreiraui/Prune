// The installed package's server start (package/lib/serve.mjs): once per app folder, reused, the origin a
// process that knows the app's port tells it, and an invalid PRUNE_PORT that leaves the app running.
// package/server is what pack.mjs copies from stage-a/server; copied here the same way.
import { beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PKG = path.resolve(__dirname, '../../package');
const PORT = 4398; // this worktree's block of ports
let serve: any;
let root: string;

beforeAll(async () => {
  fs.mkdirSync(path.join(PKG, 'server'), { recursive: true });
  for (const f of fs.readdirSync(path.resolve(__dirname, '../server'))) if (f.endsWith('.mjs') && f !== 'mcp.mjs') fs.copyFileSync(path.resolve(__dirname, '../server', f), path.join(PKG, 'server', f));
  // @ts-ignore plain ESM of the package
  serve = await import('../../package/lib/serve.mjs');
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'prune-serve-'));
});

const withPort = async (port: string, f: () => Promise<any>): Promise<any> => { const old = process.env.PRUNE_PORT; process.env.PRUNE_PORT = port; try { return await f(); } finally { if (old === undefined) delete process.env.PRUNE_PORT; else process.env.PRUNE_PORT = old; } };

describe('startPrune', () => {
  it('an invalid PRUNE_PORT says so and leaves the app running without prune', async () => {
    const said: string[] = [];
    const r = await withPort('abc', () => serve.startPrune({ root, origins: () => [], log: (s: string) => said.push(s) }));
    expect(r).toBeNull();
    expect(said[0]).toMatch(/PRUNE_PORT must be a port number.*runs without prune/);
  });
  it('starts once per folder on 127.0.0.1, says whose it is, and is reused', async () => {
    const a = await withPort(String(PORT), () => serve.startPrune({ root, origins: () => ['http://localhost:4397'] }));
    expect(a).toMatchObject({ url: `http://127.0.0.1:${PORT}`, reused: false });
    const h = await (await fetch(`http://127.0.0.1:${PORT}/health`)).json();
    expect(h.name).toBe('prune-dev');
    expect(h.root).toMatch(/^[0-9a-f]{16}$/);
    expect(JSON.stringify(h)).not.toContain(root);
    const b = await withPort(String(PORT), () => serve.startPrune({ root, origins: () => [] }));
    expect(b.url).toBe(a.url);
  });
  it('takes the app origin from a local process, never from a page, and only loopback http origins', async () => {
    const post = (body: unknown, headers: Record<string, string> = {}) => fetch(`http://127.0.0.1:${PORT}/app-origin`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
    expect((await post({ origins: ['http://localhost:4396'] }, { origin: 'http://localhost:4397' })).status).toBe(403);
    for (const bad of ['http://192.168.1.5:3000', 'https://localhost:3000', 'http://localhost.evil.com:80']) expect((await post({ origins: [bad] })).status).toBe(400);
    expect((await fetch(`http://127.0.0.1:${PORT}/comments`, { headers: { origin: 'http://127.0.0.1:4396' } })).status).toBe(403);
    expect((await post({ origins: ['http://127.0.0.1:4396'] })).status).toBe(200);
    expect((await fetch(`http://127.0.0.1:${PORT}/comments`, { headers: { origin: 'http://127.0.0.1:4396' } })).status).toBe(200);
    const big = await fetch(`http://127.0.0.1:${PORT}/app-origin`, { method: 'POST', body: 'x'.repeat(10000), signal: AbortSignal.timeout(5000) });
    expect(big.status).toBe(413);
  });
});
