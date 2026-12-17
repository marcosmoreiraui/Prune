// @vitest-environment jsdom
// «Comments (n)» in prune's toolbar lists the comments made on components' pages too: grouped
// by component, counted while still to do, each opening its component's page when the component is on the screen,
// or going to the screen its page was opened on, or saying it is not on this screen. Mark as done and delete (with
// Undo) work on them as on the screen's.
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setServer } from '../canvas/comments';
import { createHost } from '../ui/host';
import { mountUi } from '../ui/mount';
import { App } from '../ui/App';
import type { GateSelection } from '../ui/App';
import { screenComments } from '../ui/ScreenComments';
import { notePageRoute, toolbarPageComments } from '../ui/toolbar-page-comments';
import { undo } from '../ui/undo';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock('@fontsource-variable/inter/files/inter-latin-opsz-normal.woff2?url', () => ({ default: 'inter.woff2' }));
vi.mock('@fontsource-variable/geist-mono/files/geist-mono-latin-wght-normal.woff2?url', () => ({ default: 'mono.woff2' }));

function Card() { return <article><button>Pay Ada</button></article>; }
function Page() { return <main><h1>Invoices</h1><Card /></main>; }

// what prune's server has: comments made on pages (no `kind`), and one on the screen
let serverList: any[] = [];
const actions: string[] = [];
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status });
beforeAll(() => {
  if (!(globalThis as any).CSSStyleSheet?.prototype?.replaceSync) (globalThis as any).CSSStyleSheet = class { replaceSync() {} };
  if (!(globalThis as any).ResizeObserver) (globalThis as any).ResizeObserver = class { observe() {} disconnect() {} };
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ x: 0, y: 0, left: 0, top: 0, right: 100, bottom: 40, width: 100, height: 40, toJSON() {} } as DOMRect);
  (Element.prototype as any).scrollIntoView = () => {};
  setServer('http://prune.test/dist/');
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (init && init.method === 'POST') { const b = JSON.parse(String(init.body)); actions.push(url.split('/').pop() + ' ' + b.id); return json({ id: b.id }); }
    if (url.endsWith('/comments')) return json(serverList);
    if (url.endsWith('/review')) return json(null);
    return json([]);
  }));
});
afterEach(() => { screenComments.reset(); toolbarPageComments.reset(); undo.reset(); actions.length = 0; try { sessionStorage.clear(); } catch { /* none */ } });

const flush = async () => { for (let i = 0; i < 8; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
const page = (id: string, more: Record<string, unknown> = {}) => ({ id, n: 1, text: 'Rounder corners', status: 'open', component: 'Card', file: 'src/Card.tsx', place: 'src/Card.tsx#Card', caseLabel: 'size · sm', chain: ['Page', 'Card'], selector: '', ...more });

async function setup(route: string, withCard = true) {
  document.body.innerHTML = '';
  history.replaceState(null, '', route);
  const appEl = document.createElement('div'); document.body.appendChild(appEl);
  if (withCard) await act(async () => { createRoot(appEl).render(<Page />); });
  const host = createHost('');
  const ui = mountUi(host);
  const opened: GateSelection[] = [];
  await act(async () => { ui.render(<App host={host} supported battery={null} register={() => {}} onOpen={(s) => opened.push(s)} />); });
  await flush();
  const q = (s: string) => host.shadow.querySelector(s) as HTMLElement;
  const label = () => q('[data-prune-screen-list]').getAttribute('aria-label');
  const openList = async () => { await act(async () => { q('[data-prune-screen-list]').click(); }); await flush(); };
  const item = (id: string) => q(`[data-screen-list] [data-prune-comment="${id}"]`);
  return { host, q, label, openList, item, opened, done: () => { ui.unmount(); host.destroy(); } };
}

describe('Comments (n) lists the comments made on components\' pages', () => {
  it('counts the ones still to do with the screen\'s, groups them by component, and opens the page of one on the screen', async () => {
    serverList = [
      page('p1'),
      page('p2', { n: 2, text: 'Done already', status: 'resolved' }),
      { id: 's1', kind: 'screen', n: 1, text: 'Move it', status: 'open', route: '/invoices', whole: true },
    ];
    const s = await setup('/invoices');
    expect(s.label()).toBe('Comments (2)');
    await s.openList();
    const titles = [...s.q('[data-screen-list] ul').children].map((g) => (g.firstElementChild as HTMLElement).textContent);
    expect(titles).toEqual(['This screen', 'Card']);
    expect(s.item('p1').textContent).toContain('Rounder corners');
    expect(s.item('p1').textContent).toContain('size · sm');
    expect(s.item('p2').textContent).toContain('Resolved by the agent');
    // Card is on this screen: its page opens, for that instance
    await act(async () => { (s.item('p1').querySelector('button') as HTMLElement).click(); });
    await flush();
    expect(s.opened).toHaveLength(1);
    expect(s.opened[0].chain[s.opened[0].selected].name).toBe('Card');
    s.done();
  });

  it('one whose component is not here goes to the screen its page was opened on, and says it before', async () => {
    serverList = [page('p1')];
    notePageRoute('Card', '/cards');
    const s = await setup('/home', false);
    await s.openList();
    // said once, in its group's title, not again on each item
    expect(s.item('p1').closest('ul')?.parentElement?.textContent).toContain('/cards');
    expect(s.item('p1').textContent).not.toContain('Page opened on');
    expect(s.q('[data-prune-page-group]').parentElement!.textContent).toContain('/cards');
    await act(async () => { (s.item('p1').querySelector('button') as HTMLElement).click(); });
    await flush();
    // the app goes there (a full load, as a link of the app would) and the page opens once it is there
    expect(JSON.parse(sessionStorage.getItem('prune:open-page')!)).toMatchObject({ name: 'Card', file: 'src/Card.tsx', key: 'p1' });
    s.done();
    // the app is on that screen now, with the component: its page opens by itself
    const again = await setup('/cards');
    expect(again.opened).toHaveLength(1);
    expect(again.opened[0].chain[again.opened[0].selected].name).toBe('Card');
    expect(sessionStorage.getItem('prune:open-page')).toBeNull();
    again.done();
  });

  it('one with no screen to go to says it is not on this screen', async () => {
    serverList = [page('p1')];
    const s = await setup('/home', false);
    await s.openList();
    await act(async () => { (s.item('p1').querySelector('button') as HTMLElement).click(); });
    await flush();
    expect(s.item('p1').textContent).toContain('Not on this screen');
    expect(s.opened).toHaveLength(0);
    s.done();
  });

  it('mark as done and delete with Undo, on prune\'s server', async () => {
    serverList = [page('p1'), page('p3', { n: 3, text: 'Less padding' })];
    const s = await setup('/invoices');
    expect(s.label()).toBe('Comments (2)');
    await s.openList();
    await act(async () => { (s.item('p1').querySelector('[data-prune-comment-done]') as HTMLElement).click(); });
    await flush();
    expect(actions).toEqual(['done p1']);
    expect(s.item('p1').textContent).toContain('Marked as done');
    expect(s.label()).toBe('Comments (1)');
    await act(async () => { (s.item('p3').querySelector('[data-prune-comment-delete]') as HTMLElement).click(); });
    expect(s.item('p3')).toBeNull();
    expect(s.label()).toBe('Comments');
    // Undo puts it back; a delete is sent once its time is up
    await act(async () => { undo.undo(); });
    expect(s.item('p3')).not.toBeNull();
    await act(async () => { (s.item('p3').querySelector('[data-prune-comment-delete]') as HTMLElement).click(); });
    await act(async () => { undo.flush(); });
    await flush();
    expect(actions).toEqual(['done p1', 'delete p3']);
    s.done();
  });

  it('another screen with the same title as this one is named by its address', async () => {
    serverList = [];
    document.title = 'Acme';
    const s = await setup('/a', false);
    history.pushState(null, '', '/b');
    await act(async () => { await new Promise((r) => setTimeout(r, 350)); });
    await act(async () => {
      screenComments.add({ id: 'x', n: 1, text: 'Here', status: 'open', route: '/b', whole: true }, null);
      screenComments.add({ id: 'y', n: 2, text: 'There', status: 'open', route: '/a', whole: true }, null);
    });
    await s.openList();
    const titles = [...s.q('[data-screen-list] ul').children].map((g) => (g.firstElementChild as HTMLElement).textContent);
    expect(titles).toEqual(['This screen', '/a']);
    s.done();
    document.title = '';
  });
});
