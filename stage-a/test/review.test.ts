// The review of a change and the search for components the app already has.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanReview, reviewRoutes } from '../server/review.mjs';
import { createServer, appOrigins } from '../server/server.mjs';
import { createPropsService, wordsOf } from '../server/props.mjs';
import { reviewText } from '../server/mcp.mjs';
import { sameFile } from '../runtime/gate';

describe('the review the agent sends', () => {
  it('keeps names, files, a line of change and the routes, bounded', () => {
    const r = cleanReview({ title: ' Search on the users page ', components: [
      { name: 'SearchField', kind: 'new', file: 'src/components/search-field.tsx', change: 'new field with an icon', routes: ['/users?q=ana#top', '/users', 'users', 7] },
      { name: 'Button', change: 'size xl' },
    ] });
    expect(r).toEqual({ title: 'Search on the users page', notListed: '', cases: [], items: [
      { name: 'SearchField', kind: 'new', file: 'src/components/search-field.tsx', change: 'new field with an icon', routes: ['/users'] },
      { name: 'Button', kind: 'changed', file: null, change: 'size xl', routes: [] },
    ] });
  });
  it('keeps only paths of the app as routes: never another origin', () => {
    const r = cleanReview({ components: [{ name: 'A', routes: ['/users', '//evil.test/p', '/\\evil.test/p', '/a b', '/tab\tx', 'https://evil.test/'] }] }) as any;
    expect(r.items[0].routes).toEqual(['/users']);
  });
  it('refuses an empty list, a bad name and too many components', () => {
    expect(cleanReview({ components: [] }).error).toBeTruthy();
    expect(cleanReview({ components: [{ name: '<img src=x>' }] }).error).toMatch(/bad component name/);
    expect(cleanReview({ components: Array.from({ length: 41 }, (_, i) => ({ name: 'C' + i })) }).error).toMatch(/at most 40/);
  });
  it('tells the agent what the designer sees', () => {
    const r = cleanReview({ components: [{ name: 'Card' }] }) as any;
    expect(reviewText(r)).toContain('1 component: Card');
    expect(reviewText(r)).not.toContain('cases');
    // never dropped in silence
    expect(reviewText({ ...r, cases: [{ file: 'orders.cases.tsx', components: [] }] })).toContain('#prune-cases');
  });
});

describe('the review routes', () => {
  let server: any; let port = 0;
  beforeAll(async () => {
    server = createServer({ dist: os.tmpdir(), origins: appOrigins(3600, ''), routes: reviewRoutes() });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(() => server.close());
  const url = (p: string) => `http://127.0.0.1:${port}${p}`;

  it('keeps the latest review in memory; the app reads it', async () => {
    expect(await (await fetch(url('/review'))).json()).toBe(null);
    const first = await (await fetch(url('/review'), { method: 'POST', body: JSON.stringify({ components: [{ name: 'A' }] }) })).json();
    const second = await (await fetch(url('/review'), { method: 'POST', body: JSON.stringify({ components: [{ name: 'B' }] }) })).json();
    // ids the page can tell apart even after the server restarts
    expect(typeof first.id).toBe('string');
    expect(second.id).not.toBe(first.id);
    const read = await (await fetch(url('/review'), { headers: { origin: 'http://localhost:3600' } })).json();
    expect(read.items.map((i: any) => i.name)).toEqual(['B']);
  });
  it('refuses a page of another origin', async () => {
    const r = await fetch(url('/review'), { method: 'POST', headers: { origin: 'http://evil.test' }, body: JSON.stringify({ components: [{ name: 'X' }] }) });
    expect(r.status).toBe(403);
    expect((await fetch(url('/review'), { headers: { origin: 'http://evil.test' } })).status).toBe(403);
  });
  it('says why a review is refused', async () => {
    const r = await fetch(url('/review'), { method: 'POST', body: '{"components":[]}' });
    expect(r.status).toBe(400);
  });
});

describe('components the app already has', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'prune-reuse-'));
  const write = (f: string, s: string) => { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), s); };
  write('src/components/ui/input.tsx', 'export function Input() { return <input /> }\nexport const InputGroup = () => <div />;\n');
  write('src/components/search/SearchBox.tsx', 'export default function SearchBox() { return <div /> }\n');
  write('src/lib/api.ts', 'export const SearchClient = 1;\n');
  write('src/components/Card.tsx', 'export const API_URL = "x";\nexport function Card() { return <div /> }\n');
  write('src/components/Table.tsx', 'export const THead = (p) => <thead {...p} />;\nexport const TBody = (p) => <tbody {...p} />;\nexport const TableContext = createContext(null);\nconst RowContext = React.createContext<string | null>(null);\nexport const Row = () => <RowContext value="x"><tr /></RowContext>;\nexport function Table() { return <TableContext.Provider value={1}><table><THead /><TBody/><Row /></table></TableContext.Provider> }\nexport function Unused() { return null }\n');
  // what the app writes: every component above but Unused
  write('src/App.tsx', 'export default function App() { return <><Input /><InputGroup>x</InputGroup><SearchBox/><Card /><Table /></> }\n');
  afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

  it('splits names and paths into words', () => {
    expect(wordsOf('SearchInput')).toEqual(['search', 'input']);
    expect(wordsOf('ui/date-picker')).toEqual(['ui', 'date', 'picker']);
    expect(wordsOf('HTMLInput')).toEqual(['html', 'input']);
  });
  it('lists the components whose name or folder share words, the name first', () => {
    const svc = createPropsService({ root });
    const r = svc.components({ words: ['search', 'input'] }) as any;
    expect(r.components.map((c: any) => c.name)).toEqual(['Input', 'InputGroup', 'SearchBox']);
    expect(r.components[2]).toMatchObject({ file: path.join('src', 'components', 'search', 'SearchBox.tsx'), line: 1, matched: ['search'] });
  });
  it('lists the components the code writes as an element, whatever their name looks like', () => {
    const r = createPropsService({ root }).components({ words: ['table', 'head', 'body'] }) as any;
    expect(r.components.map((c: any) => c.name).sort()).toEqual(['Row', 'TBody', 'THead', 'Table']);
    // a context written as an element (React 19) is still a context
    const ctx = createPropsService({ root }).components({ words: ['row', 'context'] }) as any;
    expect(ctx.components.map((c: any) => c.name)).toEqual(['Row']);
  });
  it('leaves out contexts, constants and components no file writes yet', () => {
    const r = createPropsService({ root }).components({ words: ['table', 'context', 'unused', 'api', 'url'] }) as any;
    expect(r.components.map((c: any) => c.name)).not.toEqual(expect.arrayContaining(['TableContext']));
    expect(r.components.map((c: any) => c.name)).not.toContain('Unused');
    expect(r.components.map((c: any) => c.name)).not.toContain('API_URL');
  });
  it('leaves out declarations of .ts files and all-caps names', () => {
    const svc = createPropsService({ root });
    expect((svc.components({ words: ['api', 'url', 'client'] }) as any).components).toEqual([]);
  });
  it('needs words', () => {
    expect((createPropsService({ root }).components({ words: [] }) as any).error).toBeTruthy();
  });
});

describe('the same file, written two ways', () => {
  it('matches a path from the app root with a bundler URL and an absolute path', () => {
    expect(sameFile('http://localhost:5173/src/components/Card.tsx?t=1', 'src/components/Card.tsx')).toBe(true);
    expect(sameFile('/Users/a/app/src/components/Card.tsx', './src/components/Card.tsx')).toBe(true);
    expect(sameFile('src/components/Card.tsx', 'src/components/OtherCard.tsx')).toBe(false);
  });
});

describe('the two MCP tools, called over stdio', () => {
  it('open_review sends the review to the server and find_components reads the app', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'prune-mcp-review-'));
    fs.mkdirSync(path.join(root, 'src'));
    fs.writeFileSync(path.join(root, 'src', 'Button.tsx'), 'export function Button() { return <button /> }\nexport const App = () => <Button />;\n');
    const { propsRoutes } = await import('../server/server.mjs');
    // what trying the cases answers; null: there is nothing here to try them with
    let checked: object | null = null;
    const check = { method: 'POST', path: '/cases/check', local: true, handle: (_: any, res: any) => { res.writeHead(checked ? 200 : 500, { 'content-type': 'application/json' }); res.end(JSON.stringify(checked || { error: 'no cases server' })); } };
    const server: any = createServer({ dist: os.tmpdir(), origins: appOrigins(3600, ''), routes: [...reviewRoutes(), check, ...propsRoutes(root, { worker: false })] });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as AddressInfo).port;
    const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
    const { StdioClientTransport } = await import('@modelcontextprotocol/sdk/client/stdio.js');
    const client = new Client({ name: 'test', version: '0' });
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.resolve(__dirname, '../server/mcp.mjs')], env: { ...process.env, PRUNE_URL: `http://127.0.0.1:${port}` } as Record<string, string> }));
    try {
      const sent: any = await client.callTool({ name: 'open_review', arguments: { title: 'Bigger buttons', components: [{ name: 'Button', file: 'src/Button.tsx', change: 'new xl size' }] } });
      expect(sent.content[0].text).toContain('1 component: Button');
      // no second server here: the cases can't be tried, the review opens and the answer says so
      const untried: any = await client.callTool({ name: 'open_review', arguments: { components: [{ name: 'Button', file: 'src/Button.tsx', change: 'new xl size' }], cases: [{ file: 'o.cases.tsx' }] } });
      expect(untried.isError).toBeFalsy(); expect(untried.content[0].text).toContain('could not check that the cases load');
      // a case file that does not load: said, and the review the designer has stays
      checked = { broken: [{ file: 'o.cases.tsx', reason: 'Unexpected token' }] };
      const broken: any = await client.callTool({ name: 'open_review', arguments: { components: [{ name: 'Other' }], cases: [{ file: 'o.cases.tsx' }] } });
      expect(broken.isError).toBe(true); expect(broken.content[0].text).toContain('.prune/cases/o.cases.tsx does not load: Unexpected token');
      const kept = await (await fetch(`http://127.0.0.1:${port}/review`)).json();
      expect(kept.items[0]).toMatchObject({ name: 'Button', file: 'src/Button.tsx', change: 'new xl size' });
      const found: any = await client.callTool({ name: 'find_components', arguments: { words: ['button'] } });
      expect(found.content[0].text).toContain(`Button · ${path.join('src', 'Button.tsx')}:1`);
    } finally {
      await client.close();
      server.close();
      fs.rmSync(root, { recursive: true, force: true });
    }
  }, 20000);
});
