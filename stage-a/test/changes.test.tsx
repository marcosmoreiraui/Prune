// @vitest-environment jsdom
// The review of a change in prune's toolbar: Changes appears once the agent sent a review, a
// component on the screen opens its page, one that is not says so with its screens and where the code uses it.
// The list follows the server (a newer review, none after a restart) and the screen (data that loads later).
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setServer } from '../canvas/comments';
import { createHost } from '../ui/host';
import { mountUi } from '../ui/mount';
import { App } from '../ui/App';
import { screenComments } from '../ui/ScreenComments';
import type { GateSelection } from '../ui/App';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock('@fontsource-variable/inter/files/inter-latin-opsz-normal.woff2?url', () => ({ default: 'inter.woff2' }));
vi.mock('@fontsource-variable/geist-mono/files/geist-mono-latin-wght-normal.woff2?url', () => ({ default: 'mono.woff2' }));

function Card() { return <article><button>Pay Ada</button></article>; }
function Late() { return <section>Loaded</section>; }
let showLate: (v: boolean) => void = () => {};
function Page() {
  const [late, setLate] = useState(false);
  showLate = setLate;
  return <main><h1>Invoices</h1><Card />{late && <Late />}</main>;
}

// what the server answers: the review (or a function that decides, to hold an answer back), and /usages
let review: unknown = null;
let answerReview: (() => Promise<Response>) | null = null;
let usagesFail = 0;
const asked: string[] = [];
const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200 });
beforeAll(() => {
  if (!(globalThis as any).CSSStyleSheet?.prototype?.replaceSync) (globalThis as any).CSSStyleSheet = class { replaceSync() {} };
  if (!(globalThis as any).ResizeObserver) (globalThis as any).ResizeObserver = class { observe() {} disconnect() {} };
  // jsdom lays nothing out: every element has a box, so what is mounted counts as shown
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ x: 0, y: 0, left: 0, top: 0, right: 100, bottom: 40, width: 100, height: 40, toJSON() {} } as DOMRect);
  (Element.prototype as any).scrollIntoView = () => {};
  setServer('http://prune.test/dist/');
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    asked.push(url);
    if (url.endsWith('/review')) return answerReview ? answerReview() : json(review);
    if (url.includes('/cases?')) return json({ files: [], broken: [] });
    if (url.includes('/usages?')) { if (usagesFail > 0) { usagesFail--; throw new TypeError('network'); } return json({ uses: [{ file: 'src/pages/users.tsx', line: 4 }] }); }
    return json([]);
  }));
});
afterEach(() => { vi.useRealTimers(); screenComments.reset(); answerReview = null; usagesFail = 0; asked.length = 0; try { sessionStorage.clear(); } catch { /* none */ } });

const wait0 = async () => { await act(async () => { await new Promise((r) => setTimeout(r, 1100)); }); };
const flush = async () => { for (let i = 0; i < 8; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
// the page's timers (the server asked every 3 s, the screen looked at every 1.5 s), moved on by hand
const wait = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };

async function setup() {
  document.body.innerHTML = '';
  const appEl = document.createElement('div'); document.body.appendChild(appEl);
  await act(async () => { createRoot(appEl).render(<Page />); });
  const host = createHost('');
  const ui = mountUi(host);
  const opened: GateSelection[] = [];
  await act(async () => { ui.render(<App host={host} supported battery={null} register={() => {}} onOpen={(s) => opened.push(s)} />); });
  await flush();
  const q = (s: string) => host.shadow.querySelector(s) as HTMLElement;
  return { host, q, opened, done: () => { ui.unmount(); host.destroy(); } };
}
const item = (name: string, more: Record<string, unknown> = {}) => ({ name, kind: 'changed', file: null, change: '', routes: [], ...more });

describe('Changes, in the panel of the toolbar\'s comments', () => {
  it('is not there until the agent sends a review: the button of comments and changes stays, off', async () => {
    review = null;
    const s = await setup();
    expect(s.q('[data-prune-changes-toggle]')).toBeNull();
    expect(s.q('[data-prune-screen-list]').getAttribute('aria-disabled')).toBe('true');
    expect(s.q('[data-prune-screen-list]').getAttribute('aria-label')).toBe('Comments');
    s.done();
  });

  it('a page asked for from a case opens over the cases; with no cases any more it is forgotten', async () => {
    const ask = () => { for (const k of ['prune:page-from-case']) sessionStorage.setItem(k, JSON.stringify({ name: 'Card', file: null, from: 'o.cases.tsx#Paid' })); };
    const withCases = { id: 'g1', at: '', title: '', notListed: '', items: [item('Card')], cases: [{ file: 'o.cases.tsx', components: [] }] };
    review = withCases; ask();
    let s = await setup(); await wait0();
    expect(s.q('[data-prune-cases]')).toBeTruthy(); expect(s.opened.map((o) => o.chain[o.selected].name)).toEqual(['Card']);
    s.done();
    // the server restarted: a review that comes later waits in Changes
    vi.useFakeTimers(); review = null; ask();
    document.body.innerHTML = '';
    const host = createHost(''), ui = mountUi(host); const opened: GateSelection[] = [];
    await act(async () => { ui.render(<App host={host} supported battery={null} register={() => {}} onOpen={(x) => opened.push(x)} />); });
    await wait(5000); review = { ...withCases, id: 'g2' }; await wait(8000);
    expect(host.shadow.querySelector('[data-prune-cases]')).toBeNull(); expect(opened).toEqual([]);
    ui.unmount(); host.destroy();
  });

  it('lists what the agent touched: one on the screen opens its page, one that is not says where it is', async () => {
    review = { id: 'r1', at: '', title: 'Search on the users page', notListed: '', items: [
      item('Card', { change: 'radius 8 to 12' }),
      item('SearchField', { kind: 'new', file: 'src/components/search-field.tsx', routes: ['/users', '//evil.test/x'] }),
      item('Badge', { file: 'src/components/badge.tsx' }),
    ] };
    const s = await setup();
    const toggle = s.q('[data-prune-screen-list]');
    expect(toggle.getAttribute('aria-label')).toBe('Comments and new changes');
    expect(toggle.getAttribute('aria-disabled')).toBeNull();
    // no comment: the panel opens on Changes, without tabs
    await act(async () => { toggle.click(); });
    await flush();
    expect(s.q('[data-prune-changes]').textContent).toContain('Search on the users page');
    expect(s.q('[role="tablist"]')).toBeNull();
    const ghost = s.q('[data-prune-change="SearchField"]');
    // the link to its screen says where it is: no «Not on this screen» beside it
    expect(ghost.textContent).not.toContain('Not on this screen');
    expect(s.q('[data-prune-change="Badge"]').textContent).toContain('Not on this screen');
    // only a path of the app becomes a link
    expect([...ghost.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(['/users']);
    // with a screen to go to, the link says enough: no «Used in …» beside it
    expect(ghost.textContent).not.toContain('Used in');
    // with none, where the code uses it
    expect(s.q('[data-prune-change="Badge"]').textContent).toContain('Used in src/pages/users.tsx:4');
    const open = s.q('[data-prune-change="Card"] button');
    expect(open.getAttribute('aria-label')).toBe('Open Card');
    // the button holds the name and its detail: its hover and focus ring hold both
    expect(open.textContent).toContain('radius 8 to 12');
    await act(async () => { open.click(); });
    await flush();
    expect(s.opened).toHaveLength(1);
    expect(s.opened[0].chain[s.opened[0].selected].name).toBe('Card');
    expect(s.q('[data-prune-changes]')).toBeNull();
    s.done();
  });

  it('opens above the toolbar, as high as the list of comments: the toolbar\'s lift included', async () => {
    review = { id: 'r-lift', at: '', title: '', notListed: '', items: [item('Card')] };
    // a floating button of the app under the toolbar's corner: the toolbar goes up 40 px
    const fab = document.createElement('div');
    const real = window.getComputedStyle.bind(window);
    const style = vi.spyOn(window, 'getComputedStyle').mockImplementation(((el: Element) => (el === fab ? { ...real(el), position: 'fixed' } : real(el))) as any);
    // its own box, not the prototype's (every element of this file has a box)
    fab.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: innerHeight - 16 - 40 - 32, right: 40, bottom: innerHeight - 16, width: 40, height: 72, toJSON() {} }) as DOMRect;
    (document as any).elementsFromPoint = () => [fab, document.body];
    try {
      const s = await setup();
      document.body.appendChild(fab);
      await wait0();
      const lift = parseInt(s.q('[data-prune-toolbar]').parentElement!.style.bottom, 10) - 16;
      expect(lift).toBeGreaterThan(0);
      await act(async () => { s.q('[data-prune-screen-list]').click(); });
      await flush();
      expect(s.q('[data-prune-changes]').style.bottom).toBe(16 + lift + 44 + 8 + 'px');
      s.done();
    } finally { style.mockRestore(); delete (document as any).elementsFromPoint; fab.remove(); }
  });
  it('opens one that appears on the screen after the list was opened', async () => {
    review = { id: 'r2', at: '', title: '', notListed: '', items: [item('Late')] };
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const s = await setup();
    await act(async () => { s.q('[data-prune-screen-list]').click(); });
    await flush();
    expect(s.q('[data-prune-change="Late"]').textContent).toContain('Not on this screen');
    await act(async () => { showLate(true); });
    await wait(1600);
    expect(s.q('[data-prune-change="Late"] button')).toBeTruthy();
    s.done();
  });

  it('asks again where the code uses one, after an answer that failed', async () => {
    review = { id: 'r3', at: '', title: '', notListed: '', items: [item('Ghost', { file: 'src/ghost.tsx' })] };
    usagesFail = 1;
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const s = await setup();
    await act(async () => { s.q('[data-prune-screen-list]').click(); });
    await flush();
    expect(s.q('[data-prune-change="Ghost"]').textContent).not.toContain('Used in');
    await wait(1600);
    await flush();
    expect(s.q('[data-prune-change="Ghost"]').textContent).toContain('Used in src/pages/users.tsx:4');
    expect(asked.filter((u) => u.includes('/usages?')).length).toBe(2);
    s.done();
  });

  it('follows the server: an answer held back never brings an older review back, and none clears it', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    // the first question is answered late, with the older review; one at a time, so the next waits for it
    let release: () => void = () => {};
    answerReview = () => new Promise((r) => { release = () => r(json({ id: 'old', at: '', title: 'old', notListed: '', items: [item('Card')] })); });
    const s = await setup();
    const reviews = () => asked.filter((u) => u.endsWith('/review')).length;
    const before = reviews();
    // while it is held back, no other question goes out
    await wait(7000);
    expect(reviews()).toBe(before);
    answerReview = null;
    review = { id: 'new', at: '', title: 'new', notListed: '', items: [item('Card')] };
    await act(async () => { release(); });
    await wait(3100);
    await act(async () => { s.q('[data-prune-screen-list]').click(); });
    await flush();
    expect(s.q('[data-prune-changes]').textContent).toContain('new');
    // the server restarted: no review any more
    review = null;
    await wait(3100);
    expect(s.q('[data-prune-changes]')).toBeNull();
    expect(s.q('[data-prune-screen-list]').getAttribute('aria-disabled')).toBe('true');
    s.done();
  });

  it('shows the dot for a review not opened yet, and again for the next one', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    review = { id: 'a', at: '', title: '', notListed: '', items: [item('Card')] };
    const s = await setup();
    const dot = () => s.host.shadow.querySelector('[data-prune-screen-list] [class*="changesDot"]');
    expect(dot()).toBeTruthy();
    await act(async () => { s.q('[data-prune-screen-list]').click(); });
    await act(async () => { s.q('[data-prune-screen-list]').click(); });
    expect(dot()).toBeNull();
    review = { id: 'b', at: '', title: '', notListed: '', items: [item('Card')] };
    await wait(3100);
    expect(dot()).toBeTruthy();
    s.done();
  });

  it('with comments and changes, two tabs: the panel opens on the comments, the dot moves to Changes and goes once it is seen', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    review = { id: 'tabs', at: '', title: 'Bigger card', notListed: '', items: [item('Card')] };
    const s = await setup();
    await act(async () => { screenComments.add({ id: 't1', n: 1, text: 'Darker', status: 'open', route: location.pathname, whole: true }, null); });
    const list = s.q('[data-prune-screen-list]');
    expect(list.getAttribute('aria-label')).toBe('Comments (1) and new changes');
    await act(async () => { list.click(); });
    await flush();
    const tab = (k: string) => s.q(`[data-prune-tab="${k}"]`);
    expect(tab('comments').getAttribute('aria-selected')).toBe('true');
    expect(s.q('[data-screen-list]')).toBeTruthy();
    // the button's dot is not shown twice: open, it is on the tab
    expect(s.q('[data-prune-screen-list] [class*="changesDot"]')).toBeNull();
    expect(tab('changes').querySelector('[class*="tabDot"]')).toBeTruthy();
    // the dot said in words too
    expect(tab('changes').getAttribute('aria-label')).toBe('Changes (new)');
    await act(async () => { tab('changes').click(); });
    await flush();
    expect(s.q('[data-prune-changes]').textContent).toContain('Bigger card');
    expect(tab('changes').getAttribute('aria-selected')).toBe('true');
    // the arrows move between the tabs, the focus stays on the tab picked
    await act(async () => { tab('changes').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, composed: true })); });
    await flush();
    expect(s.q('[data-screen-list]')).toBeTruthy();
    expect(s.host.shadow.activeElement).toBe(tab('comments'));
    // closed: seen, no dot anywhere
    await act(async () => { list.click(); });
    expect(s.q('[data-prune-screen-list] [class*="changesDot"]')).toBeNull();
    expect(s.q('[data-prune-screen-list]').getAttribute('aria-label')).toBe('Comments (1) and changes');
    s.done();
  });

  it('one thing at a time: Open closes the panel, and the panel turns Comment off', async () => {
    review = { id: 'one', at: '', title: '', notListed: '', items: [item('Card')] };
    const s = await setup();
    await act(async () => { s.q('[data-prune-screen-list]').click(); });
    await flush();
    expect(s.q('[data-prune-changes]')).toBeTruthy();
    await act(async () => { s.q('[data-prune-select-toggle]').click(); });
    expect(s.q('[data-prune-changes]')).toBeNull();
    await act(async () => { s.q('[data-prune-screen-toggle]').click(); });
    expect(s.q('[data-prune-screen-toggle]').getAttribute('aria-pressed')).toBe('true');
    await act(async () => { s.q('[data-prune-screen-list]').click(); });
    await flush();
    expect(s.q('[data-prune-changes]')).toBeTruthy();
    expect(s.q('[data-prune-screen-toggle]').getAttribute('aria-pressed')).toBe('false');
    expect(s.q('[data-prune-select-toggle]').getAttribute('aria-pressed')).toBe('false');
    s.done();
  });

  it('Open on closes the list of comments; the panel opened turns Open off without giving the focus to the app', async () => {
    review = { id: 'open', at: '', title: '', notListed: '', items: [item('Card')] };
    const s = await setup();
    await act(async () => { screenComments.add({ id: 'o1', n: 1, text: 'Darker', status: 'open', route: location.pathname, whole: true }, null); });
    await act(async () => { s.q('[data-prune-screen-list]').click(); });
    await flush();
    expect(s.q('[data-screen-list]')).toBeTruthy();
    await act(async () => { s.q('[data-prune-select-toggle]').click(); });
    expect(s.q('[data-screen-list]')).toBeNull();
    expect(s.q('[data-prune-select-toggle]').getAttribute('aria-pressed')).toBe('true');
    // an element of the app had the focus before the mode: opening the panel does not send it back there
    const field = document.createElement('input'); document.body.appendChild(field);
    const blurs: string[] = [];
    field.addEventListener('focus', () => blurs.push('focus'));
    await act(async () => { s.q('[data-prune-screen-list]').click(); });
    await flush();
    expect(s.q('[data-prune-select-toggle]').getAttribute('aria-pressed')).toBe('false');
    expect(s.q('[data-screen-list]')).toBeTruthy();
    expect(blurs).toEqual([]);
    expect(s.host.shadow.activeElement).toBe(s.q('[data-screen-list]'));
    // Esc in the panel with tabs closes it, the focus back on the inbox
    await act(async () => { s.q('[data-screen-list]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true })); });
    expect(s.q('[data-screen-list]')).toBeNull();
    expect(s.host.shadow.activeElement).toBe(s.q('[data-prune-screen-list]'));
    field.remove();
    s.done();
  });

  it('opens on Changes when every comment is resolved and the review is new', async () => {
    review = { id: 'resolved', at: '', title: 'New look', notListed: '', items: [item('Card')] };
    const s = await setup();
    await act(async () => { screenComments.add({ id: 'r1', n: 1, text: 'Done', status: 'resolved', route: location.pathname, whole: true }, null); });
    await act(async () => { s.q('[data-prune-screen-list]').click(); });
    await flush();
    expect(s.q('[data-prune-tab="changes"]').getAttribute('aria-selected')).toBe('true');
    expect(s.q('[data-prune-changes]').textContent).toContain('New look');
    s.done();
  });

  it('the review cleared while its tab shows, with comments: the list shows and takes the focus', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    review = { id: 'gone', at: '', title: '', notListed: '', items: [item('Card')] };
    const s = await setup();
    await act(async () => { screenComments.add({ id: 'g1', n: 1, text: 'Darker', status: 'open', route: location.pathname, whole: true }, null); });
    await act(async () => { s.q('[data-prune-screen-list]').click(); });
    await flush();
    await act(async () => { s.q('[data-prune-tab="changes"]').click(); });
    await flush();
    expect(s.q('[data-prune-changes]')).toBeTruthy();
    review = null;
    await wait(3100);
    expect(s.q('[data-prune-changes]')).toBeNull();
    expect(s.q('[role="tablist"]')).toBeNull();
    expect(s.q('[data-screen-list]')).toBeTruthy();
    expect(s.host.shadow.activeElement).toBe(s.q('[data-screen-list]'));
    s.done();
  });

  it('a press inside the Changes tab keeps the panel open: its tabs and its items work with the pointer', async () => {
    review = { id: 'press', at: '', title: '', notListed: '', items: [item('Card')] };
    const s = await setup();
    await act(async () => { screenComments.add({ id: 'p1', n: 1, text: 'Darker', status: 'open', route: location.pathname, whole: true }, null); });
    await act(async () => { s.q('[data-prune-screen-list]').click(); });
    await flush();
    const press = async (el: HTMLElement) => { await act(async () => { el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true })); el.click(); }); await flush(); };
    await press(s.q('[data-prune-tab="changes"]'));
    expect(s.q('[data-prune-changes]')).toBeTruthy();
    await press(s.q('[data-prune-tab="comments"]'));
    expect(s.q('[data-screen-list]')).toBeTruthy();
    await press(s.q('[data-prune-tab="changes"]'));
    await press(s.q('[data-prune-change="Card"] button'));
    expect(s.opened).toHaveLength(1);
    s.done();
  });
});
