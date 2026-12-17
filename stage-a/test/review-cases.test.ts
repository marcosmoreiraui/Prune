// The cases of a review, the server's side: the project prune writes, the files it prepares for the
// browser, whose case an error is, and what the agent sends.
import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
// @ts-ignore plain ESM of the package
import { brokenFile, caseFiles, caseRoutes, createCases, entryCode, ignoreInGit, importBase, importPrefixes, pageScripts, readJsonc, workspaceRoot, writeProject } from '../../package/lib/cases.mjs';
// @ts-ignore
import { createCaseHost } from '../../package/lib/case-host.mjs';
// @ts-ignore
import { cleanReview, linkOf } from '../server/review.mjs';
import { casesBroken } from '../server/mcp.mjs';
// the parser is put there when the package is built (package/scripts/pack.mjs)
const parser = path.resolve(__dirname, '../../package/cases/kit/parser.cjs');
if (!fs.existsSync(parser)) fs.copyFileSync(createRequire(__filename).resolve('@babel/parser'), parser);
const loader = createRequire(__filename)('../../package/cases/kit/loader.cjs');

const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'prune-cases-')));
const put = (root: string, files: Record<string, string>) => { for (const [f, s] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), s); } return root; };

describe('what prune writes', () => {
  it('lists the case files, and loads each by its own import so a broken one leaves the rest', () => {
    const app = put(tmp(), { '.prune/cases/b.cases.tsx': '', '.prune/cases/a.cases.tsx': '', '.prune/cases/setup.tsx': '', '.prune/cases/data.ts': '' });
    expect(caseFiles(app)).toEqual(['a.cases.tsx', 'b.cases.tsx']);
    const code = entryCode({ files: ['a.cases.tsx', 'b.cases.tsx'], setup: 'setup.tsx', next: true, query: true, stamp: 'prune-mark-1' });
    expect(code).toContain('["a.cases.tsx", () => import("../cases/a.cases.tsx?prune-case")]');
    expect(code).toContain('window.__pruneCaseDoc');
    expect(code).toContain('"prune-mark-1"');
  });
  it('writes only under .prune/build, leaves out the files it is told to, and nothing of the app changes', () => {
    const app = put(tmp(), { 'package.json': '{}', 'app/page.tsx': '', 'next.config.mjs': 'export default {}', 'tsconfig.json': '{}', 'public/logo.svg': '<svg/>', '.prune/cases/a.cases.tsx': '', '.prune/cases/b.cases.tsx': '' });
    const before = fs.readdirSync(app).sort();
    const { dir, inApp } = writeProject(app, { kind: 'next', turbopack: true, without: ['a.cases.tsx'], stamp: 's' } as any);
    expect(dir).toBe(path.join(app, '.prune/build')); expect(inApp).toBe(true);
    expect(fs.readdirSync(app).sort()).toEqual(before);
    expect(fs.readdirSync(path.join(app, 'app'))).toEqual(['page.tsx']);
    const entry = fs.readFileSync(path.join(dir, 'entry.js'), 'utf8');
    expect(entry).not.toContain('a.cases.tsx'); expect(entry).toContain('b.cases.tsx');
    expect(fs.readFileSync(path.join(dir, 'public/logo.svg'), 'utf8')).toBe('<svg/>');
  });
  it('tells git to leave .prune alone without touching a file of the repository, once', () => {
    const app = tmp();
    execFileSync('git', ['init', '-q'], { cwd: app });
    put(app, { '.git/info/exclude': '# mine\n' });
    ignoreInGit(app); ignoreInGit(app);
    const text = fs.readFileSync(path.join(app, '.git/info/exclude'), 'utf8');
    expect(text.startsWith('# mine\n')).toBe(true);
    expect(text.match(/^\.prune\/$/gm)).toHaveLength(1);
    expect(fs.existsSync(path.join(app, '.gitignore'))).toBe(false);
    // an app that brings part of it back used to get one more line each time
    put(app, { '.gitignore': '!.prune/\n' });
    ignoreInGit(app); ignoreInGit(app);
    expect(fs.readFileSync(path.join(app, '.git/info/exclude'), 'utf8')).toBe(text);
  });
});

describe('the app around it', () => {
  it('reads import shortcuts from a tsconfig with comments, through extends', () => {
    const app = put(tmp(), { 'base.json': '{ "compilerOptions": { "paths": { "~/*": ["./src/*"] } } }', 'tsconfig.json': '{ // "a": 1\n "extends": "./base.json", "include": ["https://x//y"], }' });
    expect(readJsonc(path.join(app, 'tsconfig.json')).include).toEqual(['https://x//y']);
    expect(importPrefixes(app)).toEqual(['~/']);
    expect(importBase(app)).toBe(null);
    const other = put(tmp(), { 'package.json': '{"imports":{"#lib/*":"./lib/*.ts","#dep":"some-package"}}', 'jsconfig.json': '{"compilerOptions":{"baseUrl":"src"}}' });
    expect(importPrefixes(other)).toEqual(['#lib/']);
    expect(importBase(other)).toBe(path.join(other, 'src'));
  });
  it('finds the workspace that declares it, else the nearest lockfile, and never looks above the repository', () => {
    const home = put(tmp(), { 'package-lock.json': '{}', 'repo/.git/HEAD': '', 'repo/package.json': '{"workspaces":["apps/*"]}', 'repo/apps/web/package.json': '{}', 'repo/apps/web/package-lock.json': '{}', 'alone/.git/HEAD': '', 'alone/package.json': '{}' });
    expect(workspaceRoot(path.join(home, 'repo/apps/web'))).toBe(path.join(home, 'repo'));
    expect(workspaceRoot(path.join(home, 'alone'))).toBe(path.join(home, 'alone'));
  });
  it('takes a page\'s scripts as written, without the ones for old browsers', () => {
    expect(pageScripts('<script src="/_next/a.js?x=1&amp;y=2" async></script><script noModule="" src="/_next/old.js"></script><script>1</script><script src="https://cdn.test/x.js"></script>')).toEqual(['/_next/a.js?x=1&y=2']);
  });
  it('says whose file an error is', () => {
    expect(brokenFile('./.prune/cases/b.cases.tsx:3:1 Error', ['a.cases.tsx', 'b.cases.tsx'])).toBe('b.cases.tsx');
    expect(brokenFile('Import trace: ./.prune/cases/setup.tsx', ['a.cases.tsx'])).toBe('setup');
    expect(brokenFile('something else', ['a.cases.tsx'])).toBe(null);
  });
});

describe('a file on its way to a case', () => {
  const file = path.resolve(__dirname, '../../package/components/x.tsx');
  it('keeps the query through the app\'s own imports and leaves packages and styles', () => {
    const out = loader.prepare("import a from './a';\nimport b from 'react';\nimport './x.css';\nconst c = import('../c');\nexport * from './d';\n", file);
    expect(out).toContain("'./a?prune-case'"); expect(out).toContain("'react'"); expect(out).toContain("'./x.css'"); expect(out).toContain("'../c?prune-case'"); expect(out).toContain("'./d?prune-case'");
  });
  it('also an import with a note for the bundler, and never a sentence on the page or a comment', () => {
    const out = loader.prepare("const a = import(/* webpackChunkName: \"s\" */ './a');\n// import fs from './no'\nconst b = <p>Choose from './path'</p>;\n", file);
    expect(out).toContain("'./a?prune-case'"); expect(out).not.toContain('no?prune-case'); expect(out).toContain("from './path'<");
  });
  it('gives a stand-in to what only runs on the server: a server action, a file that uses Node, a data file of the server', () => {
    const action = loader.prepare("// the orders\n'use server';\nimport { db } from './db';\nexport async function archive(id: string) { return db(id); }\nexport type T = 1;\n", file);
    expect(action).not.toContain('./db'); expect(action).toContain('export const archive = (...args) => window.__pruneServer('); expect(action).toContain('#archive');
    expect(loader.onServer("import fs from 'fs';")).toBe(true);
    expect(loader.onServer("const p = require('node:path');")).toBe(true);
    expect(loader.onServer("import 'server-only';\nimport { Pool } from 'pg';\nexport const get = cache(async () => 1);", '/app/lib/data.ts')).toBe(true);
    expect(loader.onServer("import 'server-only';\nimport { cache } from 'react';\nimport { url } from './url';\nexport const get = cache(() => fetch(url));", '/app/lib/data.ts')).toBe(false);
    expect(loader.onServer("import 'server-only';\nexport async function Page() { return <p/>; }", '/app/page.tsx')).toBe(false);
  });
  it('leaves a browser file as it is, whatever it names', () => {
    for (const code of ["import x from './fs';", "import EventEmitter from 'events';", "import { Buffer } from 'buffer';", "import type { Stats } from 'fs';", "import { type Stats } from 'fs';", "// import fs from 'fs';", "/*\nimport fs from 'fs'\n*/", "const a = <p>Choose from 'fs'</p>;", "const s = \"import fs from 'fs'\";", "'use client';\nimport fs from 'fs';"]) expect([code, loader.onServer(code)]).toEqual([code, false]);
  });
  it('a stand-in keeps the fixed values as written, whatever their shape, and what comes from another file', () => {
    const out = loader.prepare(`import 'server-only';
import { Pool } from 'pg';
import { sum } from './sum';
export interface Order { id: string }
export type { Pool } from 'pg';
const HOUR = 60 * 60;
export enum Kind { A = 'a', B = 'b' }
export const PAGE = 20, MAX = HOUR * 2;
export const TITLE = \`a, b\`;
export const LABELS: Record<string, string> = { paid: 'Paid in full', [Kind.A]: 'A' };
export const TONES = ['ok', 'bad'] as const;
export const byId = new Map<string, Order>();
export const last = new Map<string, void>(), kinds = new Map<string, typeof sum>();
export const get = cache(async (a, b) => [a, b]);
export async function save(o: Order): Promise<void>;
export async function save(o: any) { await pool.query('x'); }
export const { auth, signIn: enter } = NextAuth({ a: 1 });
export * from './d';
export { sum, HOUR as hour, type Nothing };
export class Order2 {}
const db = new Pool();
export default db;
`, '/app/lib/data.ts');
    expect(out).not.toContain("'pg'"); expect(out).not.toContain('new Pool'); expect(out).not.toContain('interface');
    for (const x of ['const HOUR = 60 * 60;', "enum Kind { A = 'a', B = 'b' }", 'export { Kind as Kind };', 'const PAGE = 20;', 'export { MAX as MAX };', 'const MAX = HOUR * 2;', 'const TITLE = `a, b`;', "const LABELS = { paid: 'Paid in full', [Kind.A]: 'A' };", "const TONES = ['ok', 'bad'] as const;", "export * from './d?prune-case';", "export { sum as sum } from \"./sum?prune-case\";", 'export { HOUR as hour };']) expect(out).toContain(x);
    for (const n of ['byId', 'last', 'kinds', 'get', 'auth', 'enter']) expect(out).toMatch(new RegExp(`export const ${n} = __pruneValue\\("[^"]*lib/data#${n}"\\)`));
    expect(out).toMatch(/export default __pruneValue\("[^"]*#default"\)/);
    expect(out.match(/export const save = /g)).toHaveLength(1); expect(out).toMatch(/save = \(\.\.\.args\) => window\.__pruneServer/);
    expect(out).toContain('export const Order2 = class { constructor() { throw'); expect(out).not.toContain('Nothing');
  });
  it('leaves a file with an error as it is: the bundler says it better', () => {
    expect(loader.prepare("import a from './a';\nconst b = {", file)).toBe("import a from './a';\nconst b = {");
  });
  it('gives a case its own next/dynamic, and what Next only has on its server', () => {
    const out = loader.prepare("import dynamic from 'next/dynamic';\nimport { connection } from 'next/server';\nconst P = dynamic(() => import('./plain'), { ssr: false });\nexport async function A() { 'use cache'; await connection(); return <P/>; }", '/app/x.js');
    expect(out).toMatch(/from '[^']*\/kit\/dynamic\.js'/); expect(out).toMatch(/from '[^']*\/kit\/server\.js'/); expect(out).toContain("import('./plain?prune-case')"); expect(out).not.toContain('use cache');
    // a component in a .js file is awaited too
    expect(out).toContain('@jsxImportSource');
  });
  it('answers an action written inside a component', () => {
    const out = loader.prepare("export function Page() {\n  async function save(d) {\n    'use server';\n    await db(d);\n  }\n  const drop = async () => { 'use server'; };\n  return <form action={save} />;\n}\n", file);
    expect(out).toMatch(/async function save\(d\) \{ return window\.__pruneServer\("[^"]*x#save", \[\]\); \}/); expect(out).toMatch(/#drop"/); expect(out).not.toContain("'use server'");
  });
  it('a value of the server is called by parts, read when the case wrote it, and said as missing when it did not', async () => {
    // @ts-ignore
    const { drawn, value } = await import('../../package/cases/kit/value.js');
    const missing: string[] = [], w = ((globalThis as any).window ||= globalThis) as any;
    w.__pruneMissing = (s: string) => missing.push(s);
    w.__pruneServer = (n: string, a: unknown[]) => [n, a];
    w.__pruneCurrent = { server: { 'lib/x#LABELS': { paid: 'Paid' }, 'lib/x#db.size': 3 } };
    const db = value('lib/x#db') as any, labels = value('lib/x#LABELS') as any, other = value('lib/x#OTHER') as any;
    expect(db.user.findMany(1)).toEqual(['lib/x#db.user.findMany', [1]]);
    expect(db.size).toBe(3); expect(labels.paid).toBe('Paid'); expect('paid' in labels).toBe(true);
    await new Promise((r) => setTimeout(r, 80)); expect(missing).toEqual([]);
    void other.paid; await new Promise((r) => setTimeout(r, 80)); expect(missing).toEqual(['server lib/x#OTHER.paid']);
    expect([...other.list]).toEqual([]); expect(`${other.name}`).toBe(''); expect(missing).toContain('server lib/x#OTHER.list');
    // written as text on the page
    expect(drawn(value('lib/x#db.size'))).toBe(3); expect(drawn(value('lib/x#NOTHING'))).toBe(null); expect(missing).toContain('server lib/x#NOTHING'); expect(drawn('a')).toBe('a');
    for (const k of ['__pruneMissing', '__pruneServer', '__pruneCurrent']) delete w[k];
  });
});

describe('where a case lives', () => {
  let name = '';
  const ask = (port: number, at: string, headers: Record<string, string> = {}, method = 'GET') => new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }>((ok, no) => {
    http.request({ host: '127.0.0.1', port, path: at, method, headers: { host: `${name}:${port}`, ...headers } }, (r) => { let body = ''; r.on('data', (d) => { body += d; }); r.on('end', () => ok({ status: r.statusCode!, headers: r.headers, body })); }).on('error', no).end();
  });
  it('answers its own documents only: no other host, method, site, redirect or picture server, and no cookie goes on', async () => {
    const seen: http.IncomingMessage[] = [];
    const builder = http.createServer((q, r) => { seen.push(q); if (q.url === '/go') { r.writeHead(302, { location: 'https://other.test' }); r.end(); return; } r.writeHead(200, { 'content-type': 'text/javascript', 'set-cookie': 'a=1', 'access-control-allow-origin': '*' }); r.end('1'); });
    await new Promise<void>((ok) => { builder.listen(0, '127.0.0.1', ok); });
    const host = await createCaseHost({ builder: (builder.address() as any).port, origins: () => ['http://localhost:3000', 'https://a.test; script-src *'] });
    name = host.name;
    // its own, and never the app's or another project's
    expect(name).toMatch(/^prune-[0-9a-f]{12}\.localhost$/);
    try {
      const doc = await ask(host.port, '/orders/1', { 'sec-fetch-dest': 'iframe', 'sec-fetch-site': 'cross-site' });
      expect(doc.status).toBe(200); expect(doc.body).toContain('/__prune/case-frame.js');
      expect(doc.headers['content-security-policy']).toContain('frame-ancestors http://localhost:3000'); expect(doc.headers['content-security-policy']).not.toContain('a.test');
      expect(doc.headers['content-security-policy']).toContain('connect-src data: blob:;');
      const code = await ask(host.port, '/a.js', { cookie: 's=1', authorization: 'x', 'sec-fetch-site': 'same-origin' });
      expect(code.body).toBe('1'); expect(code.headers['set-cookie']).toBeUndefined(); expect(code.headers['access-control-allow-origin']).toBeUndefined(); expect(code.headers['content-security-policy']).toBeTruthy();
      expect(seen[0].headers.cookie).toBeUndefined(); expect(seen[0].headers.authorization).toBeUndefined();
      expect((await ask(host.port, '/a.js', { 'sec-fetch-site': 'cross-site' })).status).toBe(403);
      expect((await ask(host.port, '/a.js', { host: 'evil.example' })).status).toBe(403);
      expect((await ask(host.port, '/a.js', { host: `127.0.0.1:${host.port}` })).status).toBe(403);
      expect((await ask(host.port, '/a.js', {}, 'POST')).status).toBe(405);
      expect((await ask(host.port, '/_next/image?url=https://x.test/a.png')).status).toBe(404);
      expect((await ask(host.port, '/go')).status).toBe(404);
      expect(seen.map((q) => q.url)).toEqual(['/a.js', '/go']);
    } finally { host.close(); builder.close(); }
  });
});

describe('the process that builds them', () => {
  // a small Vite app: its Vite is this repository's
  const app = () => { const a = put(tmp(), { 'package.json': '{"type":"module"}', 'index.html': '<script type="module" src="/main.js"></script>', 'main.js': '', 'vite.config.js': "export default { base: '/panel/', server: { proxy: { '/api': 'http://127.0.0.1:9' } } };", '.prune/cases/a.cases.js': 'export default [];' }); fs.symlinkSync(path.resolve(__dirname, '../node_modules'), path.join(a, 'node_modules')); return a; };
  const make = (o = {}) => createCases({ app: app(), kind: 'vite', origins: () => ['http://localhost:3000'], log: () => {}, ...o });
  const get = ({ host, port }: { host: string; port: number }, at = '/@id/__x00__virtual:prune-cases') => new Promise<{ status: number; body: string }>((ok) => { http.get({ host: '127.0.0.1', port, path: at, headers: { host: `${host}:${port}` } }, (r) => { let body = ''; r.on('data', (d) => { body += d; }); r.on('end', () => ok({ status: r.statusCode!, body })); }).on('error', () => ok({ status: 0, body: '' })); });
  const up = (at: { host: string; port: number }) => get(at).then((r) => r.status);

  it('works with a base of its own and without React\'s plugin; closing one review leaves the other', async () => {
    const c = make();
    const [a, b] = await Promise.all([c.load('session-a'), c.load('session-b')]);
    expect([a.error, b.error, a.port === b.port]).toEqual([undefined, undefined, true]);
    expect(await up(a)).toBe(200);
    c.close('session-a'); expect(c.alive('session-a')).toBe(false); expect(c.alive('session-b')).toBe(true); expect(await up(a)).toBe(200);
    c.close('session-b'); expect(c.running()).toBe(false); expect(await up(a)).toBe(0);
  }, 60_000);
  it('closed while it starts, the next one starts clean', async () => {
    const c = make();
    const first = c.load('session-a').then(() => 'loaded', (e: Error) => e.message);
    await new Promise((r) => setTimeout(r, 120)); c.close('session-a');
    const next = await c.load('session-b');
    expect(await first).toBe('the review was closed'); expect(next.error).toBeUndefined(); expect(await up(next)).toBe(200);
    c.close('session-b');
  }, 60_000);
  it('goes by itself when nobody asks; a later list has a later mark', async () => {
    const c = make({ idleMs: 30_000 });
    const one = await c.load('session-a'), two = await c.load('session-a');
    expect(one.stamp).toMatch(/^prune-mark-/); expect(two.stamp > one.stamp).toBe(true);
    c.close('session-a');
    // the time runs from the last word, however long the start took
    const short = make({ idleMs: 100 });
    await short.load('session-b').catch(() => {});
    for (let i = 0; i < 100 && short.running(); i++) await new Promise((r) => setTimeout(r, 100));
    expect(short.running()).toBe(false);
  }, 60_000);
  it('takes the app\'s config from where the app has it, and lets no plugin of the app answer', async () => {
    const a = put(app(), {
      'src/index.html': '<script type="module" src="/main.js"></script>', 'src/card.js': 'export const card = "the card";', 'src/api.txt': '',
      'vite.config.js': "import path from 'node:path';\nexport default { root: 'src', resolve: { alias: { '@': path.resolve('src') } }, plugins: [{ name: 'api', configureServer(s) { s.middlewares.use('/api', (q, r) => r.end('the real api')); return () => { s.middlewares.use('/late', (q, r) => r.end('the real api')); }; } }] };",
      '.prune/cases/a.cases.jsx': "import { card } from '@/card';\nexport default [{ name: card, render: () => <p/> }];",
    });
    const c = createCases({ app: a, kind: 'vite', vite: { root: path.join(a, 'src'), configFile: path.join(a, 'vite.config.js'), mode: 'development', cwd: a }, origins: () => [], log: () => {} });
    const r = await c.load('session-a');
    expect(r.error).toBeUndefined();
    const code = await get(r, `/@fs${a}/.prune/cases/a.cases.jsx`);
    expect(code.body).toContain('/card.js'); expect(code.body).toContain('jsx'); expect(code.body).not.toContain('React.createElement');
    for (const at of ['/api/orders', '/late']) expect((await get(r, at)).body).not.toContain('the real api');
    c.close('session-a');
  }, 60_000);
  it('says which case files a shared broken part belongs to', async () => {
    const a = put(app(), { 'bad.ts': 'export const a = ;', '.prune/cases/a.cases.js': "import '../../bad.ts'; export default [];", '.prune/cases/b.cases.js': "import '../../bad.ts'; export default [];", '.prune/cases/c.cases.js': 'export default [];' });
    const c = createCases({ app: a, kind: 'vite', origins: () => [], log: () => {} });
    const r = await c.load('session-a');
    for (const f of ['a', 'b', 'c']) await get(r, `/@fs${a}/.prune/cases/${f}.cases.js`);
    await get(r, '/bad.ts');
    for (let i = 0; i < 50 && !c.errors().length; i++) await new Promise((ok) => setTimeout(ok, 50));
    expect(c.errors().at(-1).files.sort()).toEqual(['a.cases.js', 'b.cases.js']);
    c.close('session-a');
  }, 60_000);
  it('tries the files before the designer has the link: each one with its own reason, and off again', async () => {
    const files = {
      'bad.ts': 'export const a = ;', '.prune/cases/a.cases.js': "import '../../bad.ts'; export default [];", '.prune/cases/b.cases.js': "import '../../gone.ts'; export default [];", '.prune/cases/c.cases.js': "import '../../bad.ts'; export default [];",
      // what is asked for later is not the file's to load
      '.prune/cases/d.cases.js': "export const x = () => import('../../bad.ts').catch(() => {}); export default [];",
    };
    const c = createCases({ app: put(app(), files), kind: 'vite', origins: () => [], log: () => {} });
    const r = await c.check([]);
    expect(r.error).toBeUndefined();
    expect(r.broken.map((b: any) => b.file)).toEqual(['a.cases.js', 'b.cases.js', 'c.cases.js']);
    expect(r.broken[1].reason).toContain('gone.ts'); expect(r.broken[2].reason).not.toContain('gone.ts');
    expect((await c.check(['d.cases.js'])).broken).toEqual([]);
    expect(c.running()).toBe(false);
  }, 60_000);
  it('a try that takes too long says so, blames no file and leaves nothing on', async () => {
    const c = make({ checkMs: 1 });
    await expect(c.check([])).rejects.toThrow('took too long');
    for (let i = 0; i < 100 && c.running(); i++) await new Promise((ok) => setTimeout(ok, 50));
    expect(c.running()).toBe(false);
  }, 60_000);
  it('its routes want to know which review asks', async () => {
    const said: number[] = [];
    const res = { writeHead: (n: number) => { said.push(n); }, end: () => {} };
    for (const r of caseRoutes(make()).filter((r: any) => r.path !== '/cases/check')) await r.handle({ url: r.path }, res);
    expect(said).toEqual([400, 400, 400, 400]);
  });
});

describe('the cases of a review', () => {
  const components = [{ name: 'Orders' }, { name: 'Detail' }];
  it('keeps each file once with what it covers, by its name', () => {
    expect(cleanReview({ components, cases: [{ file: '.prune/cases/orders.cases.tsx', components: ['Orders', 'Orders'] }, { file: 'orders.cases.tsx' }] }, ['orders.cases.tsx'])!.cases).toEqual([{ file: 'orders.cases.tsx', components: ['Orders'] }]);
  });
  it('is optional: a small change goes without', () => { expect(cleanReview({ components })!.cases).toEqual([]); });
  it('says what is wrong: a file that is not there, one outside the folder, a component not in the review', () => {
    expect(cleanReview({ components, cases: [{ file: 'x.cases.tsx' }] }, []).error).toContain('write it before');
    for (const f of ['../x.cases.tsx', '/etc/passwd', 'orders.tsx', 5]) expect(cleanReview({ components, cases: [{ file: f }] }).error).toContain('bad case file');
    expect(cleanReview({ components, cases: [{ file: 'x.cases.tsx', components: ['Other'] }] }).error).toContain('not in components');
  });
});

describe('what the agent is told about the cases', () => {
  it('the link opens on a screen where what they show is, never on a pattern', () => {
    const r = cleanReview({ components: [{ name: 'Badge', routes: ['/home'] }, { name: 'Orders', routes: ['/orders/[id]', '/orders'] }], cases: [{ file: 'o.cases.tsx', components: ['Orders'] }] })!;
    expect(linkOf(r, 'http://localhost:3000')).toEqual({ link: 'http://localhost:3000/orders#prune-cases' });
    for (const base of ['/shop', '/shop/']) expect(linkOf(r, 'http://localhost:3000', base)!.link).toBe('http://localhost:3000/shop/orders#prune-cases');
    expect(linkOf(r, 'http://localhost:3000', '/')!.link).toBe('http://localhost:3000/orders#prune-cases');
    expect(linkOf(cleanReview({ components: [{ name: 'Badge' }] }), 'http://localhost:3000')).toBeNull();
  });
  it('a file that does not load is said with its reason, and the review is not opened', () => {
    expect(casesBroken({ broken: [{ file: 'setup', reason: 'no theme' }, { file: 'o.cases.tsx', reason: 'Unexpected token' }] })).toMatch(/not opened: \.prune\/cases\/setup does not load: no theme\n\.prune\/cases\/o\.cases\.tsx does not load: Unexpected token/);
    expect(casesBroken({ broken: [] })).toBe('');
  });
});
