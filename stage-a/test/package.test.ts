// The installable package (package/): what init writes, where the server lives, the build check and the
// same-origin proxy. No app is started here; package/scripts/smoke.mjs does that.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import http from 'node:http';
import path from 'node:path';
// @ts-ignore plain ESM of the package
import { editVite, editNext, editMcpJson, editCodexToml, init, packageManager, skillHash } from '../../package/lib/init.mjs';
// @ts-ignore
import { portsFor, rootId, findRoot, NAME, BASE_PORT, SPAN, TRIES } from '../../package/lib/where.mjs';
// @ts-ignore
import { scanBuild, markersIn, MARKERS } from '../../package/lib/check.mjs';
// @ts-ignore
import { proxiedPath, forwardHeaders, pruneProxy } from '../../package/lib/proxy.mjs';
// @ts-ignore
import prunePlugin, { offReason } from '../../package/vite.mjs';
import { createRequire } from 'node:module';
const nextCjs = createRequire(__filename)('../../package/next.cjs');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'prune-pkg-'));

describe('init edits the config, once', () => {
  it('adds prune() to the one plugins array of a Vite config, with its import after the others', () => {
    const src = "import { defineConfig } from 'vite';\nimport react from '@vitejs/plugin-react';\n\nexport default defineConfig({\n  plugins: [react()],\n});\n";
    const r = editVite(src)!;
    expect(r.src).toContain(`import react from '@vitejs/plugin-react';\nimport prune from '${NAME}/vite';\n`);
    expect(r.src).toContain('plugins: [prune(), react()]');
    expect(editVite(r.src)).toEqual({ src: r.src, already: true });
  });
  it('keeps the file\'s style: no semicolon where its imports have none, one plugin per line where the array opens a line', () => {
    const r = editVite("import { defineConfig } from 'vite'\nimport react from '@vitejs/plugin-react'\n\nexport default defineConfig({\n  plugins: [\n    react(),\n  ],\n})\n")!;
    expect(r.src).toContain(`import prune from '${NAME}/vite'\n`);
    expect(r.src).toContain('plugins: [\n    prune(),\n    react(),');
    expect(r.src).not.toMatch(/ \n/);
  });
  it('leaves a Vite config alone when its one plugins array is the bundler\'s', () => {
    expect(editVite("import { defineConfig } from 'vite';\nexport default defineConfig({ build: { rollupOptions: { plugins: [visualizer()] } } });\n")).toBeNull();
  });
  it('leaves a Vite config with two plugins arrays alone', () => {
    expect(editVite("import x from 'y';\nexport default { plugins: [a()], test: { plugins: [b()] } };\n")).toBeNull();
  });
  it('wraps a Next config exported by name; in .mjs the import is one a production install without the package survives', () => {
    const r = editNext("const nextConfig = { reactStrictMode: true };\n\nexport default nextConfig;\n", 'next.config.mjs')!;
    expect(r.src).toContain('export default withPrune(nextConfig);');
    expect(r.src).toContain(`const { withPrune } = await import('${NAME}/next').catch(() => ({ withPrune: (config) => config }));\n`);
    expect(editNext(r.src)!.already).toBe(true);
  });
  it('in a .ts config the import stays plain (its types), after the other imports', () => {
    const ts = editNext("import type { NextConfig } from 'next';\n\nexport default {\n  images: { unoptimized: true },\n} satisfies NextConfig;\n", 'next.config.ts')!;
    expect(ts.src.startsWith(`import type { NextConfig } from 'next';\nimport { withPrune } from '${NAME}/next';\n`)).toBe(true);
    expect(ts.src).toContain('const configWithoutPrune = {\n  images: { unoptimized: true },\n} satisfies NextConfig;');
    expect(ts.src).toContain('export default withPrune(configWithoutPrune);');
  });
  it('a CommonJS config gets a require that a missing package does not break, after a leading use strict', () => {
    const cjs = editNext("'use strict';\nmodule.exports = {\n  reactStrictMode: true,\n};\n", 'next.config.js')!;
    expect(cjs.src.startsWith("'use strict';\n")).toBe(true);
    expect(cjs.src).toContain(`let withPrune = (config) => config;\ntry { ({ withPrune } = require('${NAME}/next')); } catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; }\n`);
    expect(cjs.src).toContain('module.exports = withPrune(configWithoutPrune);');
    // and it runs: without the package the config is the same object
    const mod: any = { exports: {} };
    new Function('module', 'exports', 'require', cjs.src)(mod, mod.exports, (id: string) => { const e: any = new Error('nope ' + id); e.code = 'MODULE_NOT_FOUND'; throw e; });
    expect(mod.exports).toEqual({ reactStrictMode: true });
  });
  it('leaves alone a CommonJS config that writes more to module.exports', () => {
    expect(editNext('module.exports = {};\nmodule.exports.extra = 1;\n', 'next.config.js')).toBeNull();
  });
  it('leaves a Next config with two exports alone', () => {
    expect(editNext('export default a;\nmodule.exports = b;\n')).toBeNull();
  });
});

describe('init writes the MCP entry for Claude Code, Cursor and Codex', () => {
  it('adds its entry and keeps the others; never rewrites an entry already there', () => {
    const r = editMcpJson(JSON.stringify({ mcpServers: { other: { command: 'x' } } }))!;
    const data = JSON.parse(r.text);
    expect(data.mcpServers.other).toEqual({ command: 'x' });
    expect(data.mcpServers[NAME]).toEqual({ command: 'npx', args: ['--no-install', NAME, 'mcp'] });
    expect(editMcpJson(r.text)!.already).toBe(true);
    expect(editMcpJson('{ not json')).toBeNull();
    expect(editMcpJson('{ "mcpServers": [] }')).toBeNull();
  });
  it('leaves a skill the app already has with its own text as it is', () => {
    const dir = tmp();
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ dependencies: { react: '19.0.0' }, devDependencies: { vite: '8.0.0', [NAME]: '0.1.0' } }));
    fs.writeFileSync(path.join(dir, 'vite.config.ts'), "import { defineConfig } from 'vite';\nexport default defineConfig({ plugins: [] });\n");
    const own = path.join(dir, '.claude', 'skills', 'reuse', 'SKILL.md');
    fs.mkdirSync(path.dirname(own), { recursive: true });
    fs.writeFileSync(own, 'the team\'s own');
    const log: string[] = [];
    const r = init({ cwd: dir, log: (s: string) => log.push(s) });
    expect(fs.readFileSync(own, 'utf8')).toBe('the team\'s own');
    expect(r.changed).toContain(path.join('.claude', 'skills', 'design-review', 'SKILL.md'));
    expect(log.join('\n')).toContain('has text of your own; not changed');
  });
  it('appends a block to config.toml without touching what is there', () => {
    const r = editCodexToml('model = "o3"\n');
    expect(r.text).toBe(`model = "o3"\n\n[mcp_servers.${NAME}]\ncommand = "npx"\nargs = ["--no-install", "${NAME}", "mcp"]\n`);
    expect(editCodexToml(r.text).already).toBe(true);
    expect(editCodexToml(`[mcp_servers."${NAME}"]\ncommand = "x"\n`).already).toBe(true);
  });
  it('brings up to date a skill prune gave before, and only when nobody changed it', () => {
    const dir = tmp();
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ dependencies: { react: '19.0.0' }, devDependencies: { vite: '8.0.0', [NAME]: '0.1.0' } }));
    fs.writeFileSync(path.join(dir, 'vite.config.ts'), "import { defineConfig } from 'vite';\nexport default defineConfig({ plugins: [] });\n");
    const at = path.join(dir, '.claude', 'skills', 'design-review', 'SKILL.md'), rel = path.relative(dir, at);
    const now = fs.readFileSync(path.join(__dirname, '../../package/skills/design-review/SKILL.md'), 'utf8');
    // the versions prune gave before
    const [old, second, third] = ['first', 'second', 'third'].map((n) => fs.readFileSync(path.join(__dirname, `fixtures/design-review-${n}.md`), 'utf8'));
    expect([old, second, third]).not.toContain(now);
    init({ cwd: dir, log: () => {} });
    for (const text of [old, old.replace(/\n/g, '\r\n'), second, third]) {
      fs.writeFileSync(at, text);
      const log: string[] = [];
      expect(init({ cwd: dir, log: (s: string) => log.push(s) }).changed).toContain(rel);
      expect(fs.readFileSync(at, 'utf8')).toBe(now);
      expect(log.join('\n')).toContain('skills /design-review brought up to date');
      expect(init({ cwd: dir, log: () => {} }).changed).toEqual([]);
    }
    fs.writeFileSync(at, old + 'Ask Ana first.\n');
    const log: string[] = [];
    expect(init({ cwd: dir, log: (s: string) => log.push(s) }).changed).toEqual([]);
    expect(fs.readFileSync(at, 'utf8')).toBe(old + 'Ask Ana first.\n');
    expect(log.join('\n')).toContain('has text of your own; not changed');
  });

  it('knows the text of every skill it gives: a changed one adds its hash to skills/versions.json, and the old stay', () => {
    const skills = path.join(__dirname, '../../package/skills'), given = JSON.parse(fs.readFileSync(path.join(skills, 'versions.json'), 'utf8'));
    for (const name of fs.readdirSync(skills).filter((n) => fs.existsSync(path.join(skills, n, 'SKILL.md')))) {
      const hash = skillHash(fs.readFileSync(path.join(skills, name, 'SKILL.md'), 'utf8'));
      expect(given[name], `add ${hash} at the end of "${name}" in package/skills/versions.json`).toContain(hash);
    }
  });

  it('in an app folder, touches only its config, the three MCP files and the two skills, and the second run changes nothing', () => {
    const dir = tmp();
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ dependencies: { react: '19.0.0' }, devDependencies: { vite: '8.0.0', [NAME]: '0.1.0' } }));
    fs.writeFileSync(path.join(dir, 'vite.config.ts'), "import { defineConfig } from 'vite';\nexport default defineConfig({ plugins: [] });\n");
    const log: string[] = [];
    const r = init({ cwd: dir, log: (s: string) => log.push(s) });
    expect(r.ok).toBe(true);
    expect(r.changed.sort()).toEqual(['.claude/skills/design-review/SKILL.md', '.claude/skills/reuse/SKILL.md', '.codex/config.toml', '.cursor/mcp.json', '.mcp.json', 'vite.config.ts'].map((f) => f.split('/').join(path.sep)).sort());
    const files = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(d, e.name)) : [path.relative(dir, path.join(d, e.name))]));
    const before = Object.fromEntries(files(dir).map((f) => [f, fs.readFileSync(path.join(dir, f), 'utf8')]));
    expect(init({ cwd: dir, log: () => {} }).changed).toEqual([]);
    expect(Object.fromEntries(files(dir).map((f) => [f, fs.readFileSync(path.join(dir, f), 'utf8')]))).toEqual(before);
    // nothing absolute in what it wrote
    for (const text of Object.values(before)) expect(text).not.toContain(dir);
  });
  it('with neither Vite nor Next, says so and changes nothing', () => {
    const dir = tmp();
    fs.writeFileSync(path.join(dir, 'package.json'), '{"dependencies":{"react":"19.0.0"}}');
    const log: string[] = [];
    expect(init({ cwd: dir, log: (s: string) => log.push(s) }).ok).toBe(false);
    expect(fs.readdirSync(dir)).toEqual(['package.json']);
    expect(log.join('\n')).toContain('Found neither');
  });
  it('in a Vite app without React, says so and changes nothing', () => {
    const dir = tmp();
    fs.writeFileSync(path.join(dir, 'package.json'), '{"dependencies":{"vue":"3.0.0"},"devDependencies":{"vite":"8.0.0"}}');
    const log: string[] = [];
    expect(init({ cwd: dir, log: (s: string) => log.push(s) }).ok).toBe(false);
    expect(fs.readdirSync(dir)).toEqual(['package.json']);
    expect(log.join('\n')).toContain('for React apps');
  });
  it('installs with the package manager of the lockfile', () => {
    const dir = tmp();
    fs.writeFileSync(path.join(dir, 'pnpm-lock.yaml'), '');
    expect(packageManager(dir)).toBe('pnpm');
  });
});

describe('where the server lives', () => {
  it('derives ten ports from the app folder, the same every time; PRUNE_PORT alone when set', () => {
    const a = portsFor('/some/app', {}), b = portsFor('/some/app', {});
    expect(a).toEqual(b);
    expect(a).toHaveLength(TRIES);
    expect(a[0]).toBeGreaterThanOrEqual(BASE_PORT);
    expect(a[0]).toBeLessThan(BASE_PORT + SPAN);
    expect(portsFor('/some/other-app', {})).not.toEqual(a);
    expect(portsFor('/some/app', { PRUNE_PORT: '4311' })).toEqual([4311]);
    expect(() => portsFor('/x', { PRUNE_PORT: 'abc' })).toThrow(/PRUNE_PORT/);
    expect(rootId('/some/app')).toMatch(/^[0-9a-f]{16}$/);
  });
  it('finds the app folder from a subfolder, by the package.json that has the package', () => {
    const dir = tmp();
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ devDependencies: { [NAME]: '0.1.0' } }));
    fs.mkdirSync(path.join(dir, 'src', 'deep'), { recursive: true });
    expect(findRoot(path.join(dir, 'src', 'deep'))).toBe(dir);
  });
});

describe('nothing of prune in a build', () => {
  it('finds the loader in emitted files and skips caches', () => {
    const dir = tmp();
    fs.mkdirSync(path.join(dir, 'assets'));
    fs.mkdirSync(path.join(dir, 'cache'));
    fs.writeFileSync(path.join(dir, 'assets', 'a.js'), 'console.log(1)');
    fs.writeFileSync(path.join(dir, 'cache', 'old.js'), 'window.__pruneBridge = {}');
    expect(scanBuild(dir)).toEqual([]);
    expect(() => scanBuild(path.join(dir, 'missing'))).toThrow(/no build folder/);
    fs.writeFileSync(path.join(dir, 'assets', 'b.js'), 'window.__pruneBridge = {}');
    expect(scanBuild(dir)).toEqual([[path.join('assets', 'b.js'), ['__pruneBridge']]]);
    expect(markersIn(`import '${NAME}/loader'`)).toEqual([`${NAME}/loader`]);
    // a route of the app called dev or cache is part of the build
    fs.mkdirSync(path.join(dir, 'server', 'app', 'dev'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'server', 'app', 'dev', 'page.js'), 'PRUNE_DEV_URL');
    expect(scanBuild(dir).map(([f]: [string]) => f)).toContain(path.join('server', 'app', 'dev', 'page.js'));
    // next.cjs keeps its own copy of the list (it loads with require)
    expect(nextCjs.MARKERS).toEqual(MARKERS);
  });
  it('stays off with PRUNE=0, under Vitest and under Storybook', () => {
    expect(offReason({ PRUNE: '0' })).toBe('PRUNE=0');
    expect(offReason({ VITEST: 'true' })).toBe('Vitest');
    expect(offReason({ STORYBOOK: 'true' })).toBe('Storybook');
    expect(offReason({})).toBeNull();
  });
});

describe('the same-origin proxy', () => {
  it('takes only its own prefix, also under the app base', () => {
    expect(proxiedPath('/__prune-dev/dist/prune.js')).toBe('/dist/prune.js');
    expect(proxiedPath('/chat/__prune-dev/comments', '/chat/')).toBe('/comments');
    expect(proxiedPath('/api/__prune-dev/x')).toBeNull();
    expect(proxiedPath('/src/main.tsx')).toBeNull();
  });
});

describe('the proxy only forwards connections from this machine', () => {
  const req = (peer: string, headers: Record<string, string>) => ({ url: '/__prune-dev/comments', method: 'GET', socket: { remoteAddress: peer }, headers } as any);
  it('a connection from the network is left to Vite, whatever Host it says', () => {
    expect(forwardHeaders(req('192.168.1.50', { host: 'localhost:5173' }), 4311)).toBeNull();
    let forwarded = false, nexted = false;
    pruneProxy({ port: () => 4311, request: (() => { forwarded = true; }) as any })(req('192.168.1.50', { host: 'localhost:5173' }), {} as any, () => { nexted = true; });
    expect(forwarded).toBe(false);
    expect(nexted).toBe(true);
  });
  it('the page\'s same-origin request gets the app origin; one without Sec-Fetch-Site does not', () => {
    expect(forwardHeaders(req('127.0.0.1', { host: 'localhost:5173', 'sec-fetch-site': 'same-origin' }), 4311)!.origin).toBe('http://localhost:5173');
    expect(forwardHeaders(req('::1', { host: 'localhost:5173' }), 4311)!.origin).toBeUndefined();
    expect(forwardHeaders(req('127.0.0.1', { host: '192.168.1.40:5173', 'sec-fetch-site': 'same-origin' }), 4311)).toBeNull();
  });
});

describe('an answer of prune\'s server cut halfway', () => {
  it('ends the page\'s request in an error, never leaves it waiting', async () => {
    const listen = (s: http.Server) => new Promise<number>((ok) => s.listen(0, '127.0.0.1', () => ok((s.address() as any).port)));
    const up = http.createServer((_req, res) => { res.writeHead(200, { 'content-type': 'text/plain' }); res.write('partial'); setTimeout(() => res.socket!.destroy(), 20); });
    const upPort = await listen(up);
    const vite = http.createServer((req, res) => pruneProxy({ port: () => upPort })(req, res, () => res.end()));
    const port = await listen(vite);
    const how = await new Promise<string>((ok) => {
      const late = setTimeout(() => ok('still waiting'), 2000);
      const end = (x: string) => { clearTimeout(late); ok(x); };
      http.get({ host: '127.0.0.1', port, path: '/__prune-dev/x', headers: { host: 'localhost' } }, (r) => { r.resume(); r.on('end', () => end('ended')); r.on('error', () => end('error')); }).on('error', () => end('error'));
    });
    expect(how).toBe('error');
    vite.close(); up.close();
  });
});

describe('withPrune by phase', () => {
  const base = { reactStrictMode: true, env: { A: '1' } };
  it('a build gets the build check and no loader', async () => {
    const c = await nextCjs.withPrune(base, { nextVersion: '16.4.6' })('phase-production-build', {});
    expect(c.env).toEqual({ A: '1' });
    expect(c.instrumentationClientInject).toBeUndefined();
    expect(typeof c.compiler.runAfterProductionCompile).toBe('function');
    const old = await nextCjs.withPrune(base, { nextVersion: '14.2.33' })('phase-production-build', {});
    expect(typeof old.webpack).toBe('function');
    expect(old.env).toEqual({ A: '1' });
  });
  it('next start, and next dev with PRUNE=0, get the config as it was', async () => {
    expect(await nextCjs.withPrune(base, { nextVersion: '16.4.6' })('phase-production-server', {})).toBe(base);
    process.env.PRUNE = '0';
    try { expect(await nextCjs.withPrune(base, { nextVersion: '16.4.6' })('phase-development-server', {})).toBe(base); }
    finally { delete process.env.PRUNE; }
  });
  it('stays off under Vitest and Storybook; with no known port it allows no origin (no guessed 3000)', async () => {
    for (const k of ['VITEST', 'STORYBOOK']) {
      const old = process.env[k]; process.env[k] = 'true';
      try { expect(await nextCjs.withPrune(base, { nextVersion: '16.4.6' })('phase-development-server', {})).toBe(base); }
      finally { if (old === undefined) delete process.env[k]; else process.env[k] = old; }
    }
    const port = process.env.PORT; delete process.env.PORT;
    try { expect(nextCjs.nextOrigins()).toEqual([]); process.env.PORT = '4000'; expect(nextCjs.nextOrigins()).toEqual(['http://localhost:4000', 'http://127.0.0.1:4000']); }
    finally { if (port === undefined) delete process.env.PORT; else process.env.PORT = port; }
  });
  it('Turbopack before 16.4 is told how to run instead, and the config stays as it was', async () => {
    process.env.TURBOPACK = '1';
    const vt = process.env.VITEST; delete process.env.VITEST;
    const warn = console.warn; const said: string[] = []; console.warn = (s: string) => said.push(s);
    try { expect(await nextCjs.withPrune(base, { nextVersion: '15.3.0' })('phase-development-server', {})).toBe(base); }
    finally { delete process.env.TURBOPACK; console.warn = warn; process.env.VITEST = vt; }
    expect(said.join()).toMatch(/without --turbopack/);
  });
});

describe('the Vite plugin', () => {
  it('serves only in dev, and its build check fails a bundle that carries prune', () => {
    const vt = process.env.VITEST; delete process.env.VITEST;
    const [serve, check] = prunePlugin() as any[];
    process.env.VITEST = vt;
    expect((prunePlugin() as any[]).map((p) => p.apply)).toEqual(['build']);  // under Vitest, only the check
    expect(serve.apply).toBe('serve');
    expect(check.apply).toBe('build');
    const errors: string[] = [];
    check.generateBundle.call({ error: (s: string) => errors.push(s) }, {}, { 'a.js': { type: 'chunk', code: 'ok' } });
    expect(errors).toEqual([]);
    check.generateBundle.call({ error: (s: string) => errors.push(s) }, {}, { 'b.js': { type: 'chunk', code: 'window.__pruneBridge=1' } });
    expect(errors[0]).toMatch(/carries prune/);
    check.generateBundle.call({ error: (s: string) => errors.push(s) }, {}, { 'c.bin': { type: 'asset', source: new TextEncoder().encode('__pruneBridge') } });
    expect(errors).toHaveLength(2);
  });
});

