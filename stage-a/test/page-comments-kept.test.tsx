// @vitest-environment jsdom
// A comment on a component's page stays with the page after leaving it. Going into the component again captures a new moment: the page shows the
// comments made before, pins included. After a reload of the app, the page takes them back from prune's server.
import * as ReactDOMClient from 'react-dom/client';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BatteryScreen } from '../canvas/BatteryScreen';
import { commentsStore, placeOf, setServer } from '../canvas/comments';
import { commentRoutes } from '../server/server.mjs';
import { undo } from '../ui/undo';

(globalThis as any).requestAnimationFrame = (f: FrameRequestCallback) => setTimeout(() => f(performance.now()), 4);
(globalThis as any).ResizeObserver ||= class { observe() {} unobserve() {} disconnect() {} };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function fakeRuntime(extra: any[] = []) {
  let n = 0;
  const variants = [{ id: 'base', family: 'reference', label: 'base', width: null, ref: true, place: { section: 'reference', title: { key: 'battery.reference' }, col: {} } }, ...extra];
  return {
    discover: async () => ({ pending: false }),
    propsInfo: () => ({ typed: true, unread: false, omitted: [] }),
    variants: () => variants,
    playProps: () => [],
    tests: () => [],
    examples: async () => ({ examples: [], more: 0, notDrawn: 0 }),
    doc: async () => null,
    mount: async () => ({ cell: 'c' + ++n, region: { x: 0, y: 0, width: 100, height: 40 } }),
    unmount: () => {},
    cell: () => ({ doc: { elementFromPoint: () => null }, content: document.createElement('div') }),
    compareCells: () => ({ equal: false }),
    componentAt: () => null,
    originalAt: () => null,
  };
}
function fakeHost() {
  const element = document.createElement('div');
  document.body.appendChild(element);
  const shadow = element.attachShadow({ mode: 'open' });
  const root = document.createElement('div');
  const portal = document.createElement('div');
  shadow.append(root, portal);
  return { element, shadow, root, portal, setTheme() {}, theme: () => 'light' as const, raise() {}, destroy() {} };
}

const input = (momentId: string, name = 'Card') => ({ momentId, name, file: 'src/' + name + '.tsx', defFile: '/app/src/' + name + '.tsx', chain: [name], viewport: { width: 800, height: 600 } });
async function open(momentId: string, name = 'Card') {
  const host = fakeHost();
  const r = ReactDOMClient.createRoot(host.root);
  await act(async () => { r.render(<BatteryScreen host={host as any} runtime={fakeRuntime()} onClose={() => {}} input={input(momentId, name)} />); });
  for (let i = 0; i < 50 && !host.root.querySelector('[data-frame][data-state=ready]'); i++) await act(async () => { await wait(20); });
  await act(async () => { await wait(20); });
  return { host, close: () => { r.unmount(); host.element.remove(); } };
}
async function comment(host: ReturnType<typeof fakeHost>, text: string) {
  const tool = [...host.root.querySelectorAll('button')].find((b) => b.getAttribute('aria-label')?.startsWith('Comment'))!;
  await act(async () => { tool.click(); await wait(10); });
  const frame = host.root.querySelector('[data-frame][data-state=ready]') as HTMLElement;
  await act(async () => { frame.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 10, clientY: 10 })); await wait(10); });
  const box = host.root.querySelector('textarea') as HTMLTextAreaElement;
  const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
  await act(async () => { setValue.call(box, text); box.dispatchEvent(new Event('input', { bubbles: true })); });
  const add = [...host.root.querySelectorAll('button')].find((b) => b.textContent === 'Add comment')!;
  await act(async () => { add.click(); await wait(10); });
}

afterEach(() => { setServer(''); vi.unstubAllGlobals(); });

describe("a comment on a component's page", () => {
  it('is there when the designer goes into the same component again (a new moment), and not on another one', async () => {
    const a = await open('visit1');
    await comment(a.host, 'More room between the title and the text');
    a.close();
    const b = await open('visit2');
    expect(b.host.root.textContent).toContain('More room between the title and the text');
    // its pin, on the same case
    expect(b.host.root.querySelector('button[data-status]')?.textContent).toBe('1');
    b.close();
    const other = await open('visit3', 'Badge');
    expect(other.host.root.textContent).not.toContain('More room between the title and the text');
    other.close();
  });

  it("comes back from prune's server after a reload of the app, with its case and point", async () => {
    const store: any[] = [];
    const [post, get] = commentRoutes(store);
    // what the page sends: the server keeps the page, the case and the point, and nothing else of the canvas
    const body = { component: 'Tile', file: 'src/Tile.tsx', chain: ['Tile'], selector: '', caseId: 'base', caseLabel: 'Base', change: '', text: 'Rounder corners', createdAt: '2026-01-04T10:00:00.000Z',
      n: 1, place: placeOf({ name: 'Tile', file: 'src/Tile.tsx', defFile: '/app/src/Tile.tsx' }), frame: 'base', x: 12, y: 30, momentId: 'm9' };
    const res = { status: 0, body: '', writeHead(s: number) { this.status = s; }, end(b: string) { this.body = b; } };
    const req: any = { on(ev: string, f: any) { if (ev === 'data') f(JSON.stringify(body)); if (ev === 'end') f(); } };
    await post.handle(req, res);
    expect(res.status).toBe(201);
    expect(store[0]).toMatchObject({ place: body.place, frame: 'base', x: 12, y: 30 });
    expect(store[0]).not.toHaveProperty('momentId');
    // the reloaded page asks the server for the comments
    const out = { status: 0, body: '', writeHead(s: number) { this.status = s; }, end(b: string) { this.body = b; } };
    get.handle({} as any, out, new URL('http://x/comments'));
    setServer('http://prune.test');
    vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => JSON.parse(out.body) }));
    const page = await open('after-reload', 'Tile');
    expect(page.host.root.textContent).toContain('Rounder corners');
    expect(page.host.root.querySelector('button[data-status]')?.textContent).toBe('1');
    expect(commentsStore.of(body.place)).toHaveLength(1);
    page.close();
    // opening it again does not repeat it
    const again = await open('after-reload-2', 'Tile');
    expect(commentsStore.of(body.place)).toHaveLength(1);
    again.close();
  });

  it('the server keeps no pin data of the wrong shape', async () => {
    const store: any[] = [];
    const [post] = commentRoutes(store);
    const body = { text: 'x', place: 'p'.repeat(3000), frame: { a: 1 }, x: 'NaN', y: 3 };
    const res = { status: 0, body: '', writeHead(s: number) { this.status = s; }, end(b: string) { this.body = b; } };
    await post.handle({ on(ev: string, f: any) { if (ev === 'data') f(JSON.stringify(body)); if (ev === 'end') f(); } } as any, res);
    expect(store[0]).not.toHaveProperty('place');
    expect(store[0]).not.toHaveProperty('frame');
    expect(store[0]).not.toHaveProperty('x');
  });
});

describe("a comment on a component's page, handled as on the app's screen", () => {
  it('says what the agent did, is marked done and deleted from the panel, with Undo before the server is told', async () => {
    const store: any[] = [];
    const routes = commentRoutes(store);
    const posted: string[] = [];
    // prune's server, in this test's memory: the routes themselves
    setServer('http://prune.test');
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const path = new URL(url).pathname;
      const r = routes.find((x: any) => x.path === path && x.method === (init?.method || 'GET'))!;
      const res = { status: 0, body: '', writeHead(st: number) { this.status = st; }, end(b: string) { this.body = b; } };
      if (init?.method === 'POST') posted.push(path);
      await r.handle({ on(ev: string, f: any) { if (ev === 'data') f(String(init?.body || '{}')); if (ev === 'end') f(); } } as any, res, new URL(url));
      return { ok: res.status < 300, status: res.status, headers: { get: () => 'run-1' }, json: async () => JSON.parse(res.body) };
    });
    const page = await open('handled', 'Chip');
    await comment(page.host, 'Rounder');
    await comment(page.host, 'Lighter');
    await act(async () => { await wait(20); });
    const panel = () => page.host.root.querySelector('[data-prune-page-comments]') as HTMLElement;
    const item = (text: string) => [...panel().querySelectorAll('[data-prune-comment]')].find((x) => x.textContent!.includes(text)) as HTMLElement;
    expect(item('Rounder').textContent).toContain('Waiting for the agent');
    // the agent reads it over MCP: the panel says so on its next look
    store[0].status = 'read';
    await act(async () => { await wait(2200); });
    expect(item('Rounder').textContent).toContain('Read by the agent');

    await act(async () => { (item('Rounder').querySelector('[data-prune-comment-done]') as HTMLElement).click(); await wait(10); });
    expect(posted).toContain('/comments/done');
    expect(item('Rounder').textContent).toContain('Marked as done');
    expect(store[0]).toMatchObject({ status: 'resolved', doneBy: 'designer' });

    await act(async () => { (item('Lighter').querySelector('[data-prune-comment-delete]') as HTMLElement).click(); await wait(10); });
    expect(item('Lighter')).toBeUndefined();
    expect(posted).not.toContain('/comments/delete');
    expect(panel().textContent).toContain('Comment 2 deleted');
    await act(async () => { (panel().querySelector('[data-prune-undo-button]') as HTMLElement).click(); await wait(10); });
    expect(item('Lighter')).toBeTruthy();
    await act(async () => { (item('Lighter').querySelector('[data-prune-comment-delete]') as HTMLElement).click(); await wait(10); });
    await act(async () => { undo.flush(); await wait(10); });
    expect(posted).toContain('/comments/delete');
    expect(store.map((c) => c.text)).toEqual(['Rounder']);
    // a new comment takes one past the highest number there is
    await comment(page.host, 'Again');
    expect(item('Again').querySelector('span[aria-hidden]')!.textContent).toBe('2');
    page.close();
  });
});
