// The props checker can run out of memory on a big app (one took 3 GB). It must die alone: the
// server keeps serving the bundle and the comments, and the next question starts a new checker.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = path.dirname(fileURLToPath(import.meta.url));
const server = path.resolve(here, '../server/server.mjs');

const root = path.resolve(here, 'fixtures/oom');

describe('the props checker out of memory', () => {
  it('stops alone: the server answers and the question gets an error', async () => {
    // a free port the system picks (PRUNE_PORT=0), read from the server's first line
    let port = 0;
    const app = 'http://localhost:3601';
    const p = spawn(process.execPath, [server], { env: { ...process.env, PRUNE_PORT: '0', PRUNE_APP_PORT: '3601', PRUNE_APP_ROOT: root, PRUNE_PROPS_HEAP_MB: '256' }, stdio: ['ignore', 'pipe', 'pipe'] });
    let exited = false; p.on('exit', () => { exited = true; });
    try {
      await new Promise<void>((ok, ko) => { p.stdout!.on('data', (d) => { const m = String(d).match(/serving .* on http:\/\/localhost:(\d+)/); if (m) { port = +m[1]; ok(); } }); setTimeout(() => ko(new Error('server did not start')), 10_000); });
      const r = await fetch(`http://localhost:${port}/props?file=${encodeURIComponent(path.join(root, 'Big.tsx'))}&line=1&column=17`, { headers: { origin: app } });
      expect(r.status).toBe(422);
      expect((await r.json()).error).toMatch(/stopped/);
      await new Promise((ok) => setTimeout(ok, 300));
      expect(exited).toBe(false);
      expect((await fetch(`http://localhost:${port}/health`)).status).toBe(200);
    } finally { p.kill(); }
  }, 30_000);
});
