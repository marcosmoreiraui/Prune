import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, appOrigins, commentRoutes } from '../server/server.mjs';
import { docPathFor, docRoutes, readDoc } from '../server/doc.mjs';

let port = 0;
let server: any;
const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'prune-dist-'));
fs.writeFileSync(path.join(dist, 'prune.js'), 'window.__prune = 1;');
fs.writeFileSync(path.join(os.tmpdir(), 'prune-secret.txt'), 'secret');

// Raw requests: fetch() would normalize ".." and "%2e%2e" before sending them.
function raw(rawPath: string, headers: Record<string, string> = {}, method = 'GET'): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: rawPath, method, headers: { host: `localhost:${port}`, ...headers } }, (res) => {
      let body = '';
      res.on('data', (d) => { body += d; });
      res.on('end', () => resolve({ status: res.statusCode!, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

beforeAll(async () => {
  server = createServer({ dist, origins: appOrigins(3600, '') });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as AddressInfo).port;
});
afterAll(() => server.close());

describe('the app origins', () => {
  it('take the app opened as localhost or as 127.0.0.1', () => {
    expect(appOrigins(null, 'http://localhost:3810')).toEqual(['http://localhost:3810', 'http://127.0.0.1:3810']);
  });
});

describe('prune dev server', () => {
  it('serves the bundle to the app origin, on both loopback forms', async () => {
    for (const origin of ['http://localhost:3600', 'http://127.0.0.1:3600']) {
      const r = await fetch(`http://127.0.0.1:${port}/dist/prune.js`, { headers: { origin } });
      expect(r.status).toBe(200);
      expect(r.headers.get('access-control-allow-origin')).toBe(origin);
    }
  });

  it('rejects other origins and says how to allow one', async () => {
    const r = await raw('/dist/prune.js', { origin: 'http://evil.test' });
    expect(r.status).toBe(403);
    expect(r.body).toContain('PRUNE_APP_ORIGIN');
  });

  it('rejects non-loopback hosts (DNS rebinding)', async () => {
    const r = await raw('/dist/prune.js', { host: `evil.test:${port}` });
    expect(r.status).toBe(421);
  });

  it.each(['/dist/../../etc/passwd', '/dist/..%2F..%2Fetc%2Fpasswd', '/dist/%2e%2e/prune-secret.txt', '/dist/', '/dist/..'])('does not serve %s', async (p) => {
    expect((await raw(p)).status).toBe(404);
  });

  it('answers 400 to a malformed path and keeps running', async () => {
    expect((await raw('/dist/%E0%A4%A')).status).toBe(400);
    expect((await raw('/health')).status).toBe(200);
  });
});

// A request for the component's .md: the server turns where the component is defined into the
// .md's path inside the app, keeps nothing else of it, and reads back only *.prune.md files inside the root
describe('the .md: the request and the reading', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'prune-app-'));
  fs.mkdirSync(path.join(root, 'src/ui'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src/ui/Button.prune.md'), '# Button\n\nStarts an action.\n');
  let s: any, p = 0;
  const origin = 'http://localhost:3600';
  beforeAll(async () => {
    s = createServer({ dist, origins: appOrigins(3600, ''), routes: [...commentRoutes([], root), ...docRoutes(root)] });
    await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
    p = (s.address() as AddressInfo).port;
  });
  afterAll(() => s.close());
  const post = (body: any) => fetch(`http://127.0.0.1:${p}/comments`, { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());

  it('says where to write: next to an app component, under prune/<package>/ for a library one', () => {
    expect(docPathFor(root, path.join(root, 'src/ui/button.tsx'), 'Button')).toBe(path.join(root, 'src/ui/Button.prune.md'));
    expect(docPathFor(root, path.join(root, 'node_modules/@mui/material/Fab/Fab.js'), 'Fab')).toBe(path.join(root, 'prune/@mui/material/Fab.prune.md'));
    expect(docPathFor(root, path.join(root, 'node_modules/antd/es/button/button.js'), 'Button')).toBe(path.join(root, 'prune/antd/Button.prune.md'));
    // a path from the app root, as Vite's source maps give it, and webpack's
    fs.writeFileSync(path.join(root, 'src/ui/card.tsx'), '');
    expect(docPathFor(root, '/src/ui/card.tsx', 'Card')).toBe(path.join(root, 'src/ui/Card.prune.md'));
    expect(docPathFor(root, 'webpack://app/./src/ui/card.tsx', 'Card')).toBe(path.join(root, 'src/ui/Card.prune.md'));
    expect(docPathFor(root, '/served-at/src/ui/card.tsx', 'Card')).toBe(path.join(root, 'src/ui/Card.prune.md'));
    // a bundler's folder of pre-built packages names none; outside the app there is no .md; a name is a name
    expect(docPathFor(root, path.join(root, 'node_modules/.vite/deps/antd.js'), 'Button')).toBeNull();
    expect(docPathFor(root, '/elsewhere/button.tsx', 'Button')).toBeNull();
    expect(docPathFor(root, path.join(root, 'src/ui/button.tsx'), '../../x')).toBeNull();
  });
  it('a request carries its kind, the component, the .md path and the designer\'s text; not where it is defined', async () => {
    const c = await post({ component: 'Button', file: 'src/ui/button.tsx:3', defFile: path.join(root, 'src/ui/button.tsx'), caseId: 'variant', caseLabel: 'New variant of Button', change: 'Add this variant', text: 'On a dark background', selector: '', chain: ['Button'], props: { secret: 1 } });
    expect(c).toMatchObject({ component: 'Button', caseId: 'variant', doc: path.join('src', 'ui', 'Button.prune.md'), text: 'On a dark background' });
    expect(c.defFile).toBeUndefined();
    expect(c.props).toBeUndefined();
    // a comment on a case is not a request for the .md
    const plain = await post({ component: 'Button', defFile: path.join(root, 'src/ui/button.tsx'), caseId: 'base', text: 'Bigger' });
    expect(plain.doc).toBeUndefined();
    // a comment on a case the .md draws says which .md it is
    const fromMd = await post({ component: 'Button', defFile: path.join(root, 'src/ui/button.tsx'), caseId: 'md-01', caseLabel: 'Sizes · Big', text: '48 px, not 64' });
    expect(fromMd).toMatchObject({ caseId: 'md-01', caseLabel: 'Sizes · Big', doc: path.join('src', 'ui', 'Button.prune.md') });
    // a value the code has that the page did not draw, to document: it carries the .md too
    const toDoc = await post({ component: 'Button', defFile: path.join(root, 'src/ui/button.tsx'), caseId: 'document', caseLabel: 'size · xl', text: 'Show this one' });
    expect(toDoc).toMatchObject({ caseId: 'document', doc: path.join('src', 'ui', 'Button.prune.md') });
  });
  it('reads the .md back for the page, and nothing else', async () => {
    const get = (q: string) => fetch(`http://127.0.0.1:${p}/doc?${q}`, { headers: { origin } }).then(async (r) => ({ status: r.status, body: await r.json() }));
    const ok = await get(new URLSearchParams({ file: path.join(root, 'src/ui/button.tsx'), name: 'Button' }).toString());
    expect(ok.body).toEqual({ path: path.join('src', 'ui', 'Button.prune.md'), exists: true, text: '# Button\n\nStarts an action.\n' });
    const none = await get(new URLSearchParams({ file: path.join(root, 'src/ui/card.tsx'), name: 'Card' }).toString());
    expect(none.body).toEqual({ path: path.join('src', 'ui', 'Card.prune.md'), exists: false });
    const out = await get(new URLSearchParams({ file: path.join(os.tmpdir(), 'prune-secret.txt'), name: 'x' }).toString());
    expect(out.body).toEqual({ path: null, exists: false });
    expect(readDoc(root, path.join(os.tmpdir(), 'prune-secret.txt')).error).toBeTruthy();
    // a link that leads out of the app is not read
    fs.writeFileSync(path.join(os.tmpdir(), 'prune-outside.prune.md'), 'secret');
    fs.symlinkSync(path.join(os.tmpdir(), 'prune-outside.prune.md'), path.join(root, 'src/ui/Link.prune.md'));
    expect(readDoc(root, path.join(root, 'src/ui/Link.prune.md'))).toEqual({ path: path.join('src', 'ui', 'Link.prune.md'), exists: false });
    expect(readDoc(root, path.join(root, 'src/ui/button.tsx')).error).toBeTruthy();
    const other = await fetch(`http://127.0.0.1:${p}/doc?name=Button&file=x`, { headers: { origin: 'http://evil.test' } });
    expect(other.status).toBe(403);
  });
});

// Comments on the app's screen: the route without query or hash, where, no captured
// values; the agent marks them read and resolved over the same server
describe('screen comments and their status', () => {
  let s: any, p = 0;
  const origin = 'http://localhost:3600';
  const store: any[] = [];
  beforeAll(async () => {
    s = createServer({ dist, origins: appOrigins(3600, ''), routes: commentRoutes(store) });
    await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
    p = (s.address() as AddressInfo).port;
  });
  afterAll(() => s.close());
  const req = (pathName: string, body: any, headers: Record<string, string> = { origin }) => fetch(`http://127.0.0.1:${p}${pathName}`, { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(body) });

  it('keeps the route without its query, where it is and the file; drops anything else', async () => {
    const r = await req('/comments', { kind: 'screen', route: '/settings/profile?email=a@b.c#x', where: 'div in Header', selector: 'main > div:nth-of-type(2)', file: 'src/Header.tsx:4', usedAt: 'src/Layout.tsx:12', which: 'item 7 of 9 · key "help"', chain: ['Layout', 'Header'], point: [0.25, 0.5], vpoint: [0.1, 0.2], text: 'More air here', value: 'secret', props: { a: 1 }, n: 99, id: 'x', status: 'resolved' });
    expect(r.status).toBe(201);
    const c = await r.json();
    expect(c).toMatchObject({ kind: 'screen', caseId: 'screen', route: '/settings/profile', where: 'div in Header', file: 'src/Header.tsx:4', usedAt: 'src/Layout.tsx:12', which: 'item 7 of 9 · key "help"', point: [0.25, 0.5], vpoint: [0.1, 0.2], text: 'More air here', status: 'open', n: 99 });
    expect(c.id).not.toBe('x');
    expect(c.value).toBeUndefined();
    expect(c.props).toBeUndefined();
    // the number the page showed (99) is kept when no other comment has it; without one, one past the highest
    const second = await (await req('/comments', { kind: 'screen', route: '/', text: 'Whole screen: darker' })).json();
    expect(second.n).toBe(100);
  });
  it('numbers a screen comment as its pin showed it, never past a deleted one', async () => {
    const own: any[] = [];
    const routes = commentRoutes(own);
    const call = async (path: string, body: unknown) => {
      const r = routes.find((x: any) => x.method === 'POST' && x.path === path)!;
      const res = { status: 0, body: '', writeHead(st: number) { this.status = st; }, end(b: string) { this.body = b; } };
      await r.handle({ on(ev: string, f: any) { if (ev === 'data') f(JSON.stringify(body)); if (ev === 'end') f(); } } as any, res);
      return JSON.parse(res.body);
    };
    const one = await call('/comments', { kind: 'screen', route: '/', text: 'a', n: 1 });
    const two = await call('/comments', { kind: 'screen', route: '/', text: 'b', n: 2 });
    expect([one.n, two.n]).toEqual([1, 2]);
    await call('/comments/delete', { id: two.id });
    // the page shows 2 on the next pin: it stays 2, not 3
    expect((await call('/comments', { kind: 'screen', route: '/', text: 'c', n: 2 })).n).toBe(2);
    // a number another comment has: one past the highest
    expect((await call('/comments', { kind: 'screen', route: '/', text: 'd', n: 1 })).n).toBe(3);
  });
  it('says which run of the server answered, so the page can tell a restart', async () => {
    const r = await fetch(`http://127.0.0.1:${p}/comments`, { headers: { origin } });
    expect(r.headers.get('x-prune-boot')).toMatch(/^[0-9a-f-]{36}$/);
    expect(r.headers.get('access-control-expose-headers')).toBe('x-prune-boot');
  });
  it('refuses a screen comment without a route, and drops bad points', async () => {
    expect((await req('/comments', { kind: 'screen', text: 'x' })).status).toBe(400);
    expect((await req('/comments', { kind: 'screen', route: 'http://elsewhere/', text: 'x' })).status).toBe(400);
    const c = await (await req('/comments', { kind: 'screen', route: '/', point: [2, 'a'], text: 'x' })).json();
    expect(c.point).toBeUndefined();
  });
  it('the designer marks one done (by the designer) or deletes it, only from the app\'s origin', async () => {
    const c = await (await req('/comments', { kind: 'screen', route: '/', text: 'to mark' })).json();
    const d = await (await req('/comments', { kind: 'screen', route: '/', text: 'to delete' })).json();
    expect((await req('/comments/done', { id: c.id }, { origin: 'http://evil.test' })).status).toBe(403);
    expect(await (await req('/comments/done', { id: c.id })).json()).toMatchObject({ status: 'resolved', doneBy: 'designer' });
    expect((await req('/comments/delete', { id: d.id }, { origin: 'http://evil.test' })).status).toBe(403);
    expect((await req('/comments/delete', { id: d.id })).status).toBe(200);
    expect(store.find((x) => x.id === d.id)).toBeUndefined();
    expect((await req('/comments/delete', { id: d.id })).status).toBe(404);
    expect((await req('/comments/done', { id: { x: 1 } })).status).toBe(400);
    // the agent opening it again: no longer «by the designer»
    const reopened = await (await req('/comments/status', { id: c.id, status: 'open' }, {})).json();
    expect(reopened.doneBy).toBeUndefined();
  });
  it('keeps a cut of the screen with a screen comment, in memory, out of the list, from the app\'s origin only', async () => {
    const c = await (await req('/comments', { kind: 'screen', route: '/', text: 'with a cut' })).json();
    const img = 'data:image/jpeg;base64,' + 'A'.repeat(200 * 1024);
    expect((await req('/comments/image', { id: c.id, image: img }, { origin: 'http://evil.test' })).status).toBe(403);
    expect((await req('/comments/image', { id: c.id, image: 'data:text/html;base64,AAAA' })).status).toBe(400);
    expect((await req('/comments/image', { id: c.id, image: img })).status).toBe(200);
    const list = await (await fetch(`http://127.0.0.1:${p}/comments`, { headers: { origin } })).json();
    const inList = list.find((x: any) => x.id === c.id);
    expect(inList.image).toBeUndefined();
    expect(inList.hasImage).toBe(true);
    const one = await (await fetch(`http://127.0.0.1:${p}/comments?id=${c.id}`, { headers: { origin } })).json();
    expect(one.image).toBe(img);
    // answers never carry it, and once done it is gone
    const read = await (await req('/comments/status', { id: c.id, status: 'read' }, {})).json();
    expect(read.image).toBeUndefined();
    expect(read.hasImage).toBe(true);
    const done = await (await req('/comments/done', { id: c.id })).json();
    expect(done.image).toBeUndefined();
    expect(store.find((x) => x.id === c.id)!.image).toBeUndefined();
    expect((await req('/comments/image', { id: 'nope', image: 'data:image/png;base64,AAAA' })).status).toBe(404);
  });
  it('refuses a route that a link would take to another site', async () => {
    expect((await req('/comments', { kind: 'screen', route: '//evil.example/x', text: 'x' })).status).toBe(400);
    expect((await req('/comments', { kind: 'screen', route: '/\\evil.example', text: 'x' })).status).toBe(400);
  });
  it('keeps which item of a list, cut at 512 characters, and only as text', async () => {
    const long = await (await req('/comments', { kind: 'screen', route: '/', text: 'x', which: 'w'.repeat(600) })).json();
    expect(long.which).toHaveLength(512);
    const odd = await (await req('/comments', { kind: 'screen', route: '/', text: 'x', which: { index: 1 } })).json();
    expect(odd.which).toBeUndefined();
  });
  it('the agent marks one read and resolved, with a note; reading again does not reopen it', async () => {
    const c = store[0];
    // the MCP server sends no origin
    const read = await (await req('/comments/status', { id: c.id, status: 'read' }, {})).json();
    expect(read.status).toBe('read');
    const done = await (await req('/comments/status', { id: c.id, status: 'resolved', note: 'Padding 24 px' }, {})).json();
    expect(done).toMatchObject({ status: 'resolved', note: 'Padding 24 px' });
    expect((await (await req('/comments/status', { id: c.id, status: 'read' }, {})).json()).status).toBe('resolved');
    expect((await req('/comments/status', { id: 'nope', status: 'resolved' }, {})).status).toBe(404);
    expect((await req('/comments/status', { id: c.id, status: 'gone' }, {})).status).toBe(400);
    // a page on another origin can neither resolve nor create
    expect((await req('/comments/status', { id: c.id, status: 'open' }, { origin: 'http://evil.test' })).status).toBe(403);
    expect((await req('/comments', { kind: 'screen', route: '/', text: 'x' }, { origin: 'http://evil.test' })).status).toBe(403);
  });
  it('the agent answers without closing it: kept in order, the last one as its note; the width, theme and element go along', async () => {
    const c = await (await req('/comments', { component: 'Pay', caseId: 'a.tsx#0#Paid', caseLabel: 'Paid', at: '390 px, dark theme', where: 'button «Pay» in Order', text: 'bigger' })).json();
    expect(c).toMatchObject({ at: '390 px, dark theme', where: 'button «Pay» in Order' });
    await req('/comments/reply', { id: c.id, text: 'How much?' }, {});
    expect(await (await req('/comments/reply', { id: c.id, text: 'I will try 48.' }, {})).json()).toMatchObject({ status: 'read', replies: ['How much?', 'I will try 48.'], note: 'I will try 48.' });
    // what it said when it resolved it stays before a later answer
    await req('/comments/status', { id: c.id, status: 'resolved', note: 'Now 48 px.' }, {});
    expect((await (await req('/comments/reply', { id: c.id, text: 'Also on desktop.' }, {})).json()).replies).toEqual(['How much?', 'I will try 48.', 'Now 48 px.', 'Also on desktop.']);
    expect((await req('/comments/reply', { id: c.id, text: ' ' }, {})).status).toBe(400);
    expect((await req('/comments/reply', { id: 'nope', text: 'x' }, {})).status).toBe(404);
    expect((await req('/comments/reply', { id: c.id, text: 'x' }, { origin: 'http://evil.test' })).status).toBe(403);
    store.splice(store.findIndex((x) => x.id === c.id), 1);
  });
  it('over MCP: get_comment marks it read, resolve_comment resolves it, open_only leaves resolved ones out', async () => {
    const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
    const { StdioClientTransport } = await import('@modelcontextprotocol/sdk/client/stdio.js');
    const client = new Client({ name: 'test', version: '0' });
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.resolve(__dirname, '../server/mcp.mjs')], env: { ...process.env, PRUNE_URL: `http://127.0.0.1:${p}` } as Record<string, string> }));
    const call = async (name: string, args: any = {}) => ((await client.callTool({ name, arguments: args })) as any).content.map((c: any) => c.text).join('\n');
    const fresh = store.find((c) => c.status === 'open')!;
    expect(JSON.parse(await call('get_comment', { id: fresh.id })).status).toBe('read');
    expect(await call('reply_comment', { id: fresh.id, text: 'Which one?' })).toContain(`Answered #${fresh.n}`);
    expect(fresh).toMatchObject({ status: 'read', replies: ['Which one?'] });
    expect(await call('resolve_comment', { id: fresh.id, note: 'Darker' })).toContain(`Resolved #${fresh.n}`);
    expect(fresh).toMatchObject({ status: 'resolved', note: 'Darker' });
    for (const c of store) c.status = 'resolved';
    expect(await call('list_comments', { open_only: true })).toBe('No open comments.');
    expect(await call('list_comments')).toContain('(resolved) Screen /');
    await client.close();
  }, 20000);
  it('bounds what says where', async () => {
    const c = await (await req('/comments', { kind: 'screen', route: '/', text: 'x', selector: 'a'.repeat(5000), chain: ['A', 2, 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'B'.repeat(200)], component: 'X'.repeat(500) })).json();
    expect(c.selector).toHaveLength(1024);
    expect(c.chain).toHaveLength(8);
    expect(c.chain[0]).toBe('A');
    expect(c.chain[7]).toHaveLength(80);
    expect(c.component).toHaveLength(80);
  });
  it('the MCP line says the status, the route and where', async () => {
    const { line } = await import('../server/mcp.mjs');
    expect(line(store[0])).toContain('(resolved) Screen /settings/profile · div in Header · main > div:nth-of-type(2) · src/Header.tsx:4');
    expect(line({ n: 1, id: 'a', component: 'Button', caseLabel: 'Base', text: 'Bigger' })).toContain('(open) Button · Base');
  });
});
