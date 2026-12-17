// @vitest-environment jsdom
// The view of the cases of a review: all of them small, one big, the keys, what is left to look at, and
// what prune says when a case, a file or the setup can't be drawn. The documents themselves are made up here
// (test/review-cases.test.ts tries the real ones).
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CasesScreen, inGroups } from '../ui/Cases';
import { NAMED, between, columnsFor, keepInSight, overview, place, seeAll, seeOne, spaced, widthForNames } from '../ui/cases-camera';
import type { CaseDoc, CaseInfo, CaseSpot } from '../runtime/case-doc';
import type { CasesSession } from '../runtime/cases';
import { commentsStore, setServer } from '../canvas/comments';
import { drafts } from '../ui/drafts';
import type { Review } from '../ui/Changes';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
// what is on the screen behind, by name
const behind = vi.hoisted(() => ({ on: {} as Record<string, unknown> }));
vi.mock('../runtime/gate', async (real) => ({ ...(await real() as object), mountedOnScreen: async (l: { name: string }[]) => l.map((x) => behind.on[x.name] ?? null), fileOf: async () => null }));
beforeAll(() => {
  (globalThis as any).ResizeObserver ||= class { observe() {} disconnect() {} unobserve() {} };
  (globalThis as any).matchMedia ||= () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
});

const review: Review = { id: 'r1', at: '', title: 'Order detail', notListed: '', items: [{ name: 'Order', kind: 'changed', file: null, change: '', routes: [] }], cases: [{ file: 'orders.cases.tsx', components: ['Order'] }] };
const info = (index: number, name: string, group = '', file = 'orders.cases.tsx', look = ''): CaseInfo => ({ file, index, name, group, look, path: '/' });

let made: { doc: CaseDoc; drew: string[]; dark: (boolean | null)[] }[];
let closed: number;
/** what the agent left, for the next time the cases are asked for: the list, and how a case looks */
let now1: { list?: CaseInfo[]; looks: Record<string, string>; error?: string; blind?: boolean; wait?: Promise<void>; /** what a case's first looks say, while it still loads */ loading?: boolean; /** a document that never opens, from the one after this many */ stuckAfter?: number; watching?: Promise<void> };
let watched: { now: number; most: number };
function session(list: CaseInfo[], more: { broken?: { file: string; reason: string }[]; fails?: Record<string, string>; missing?: Record<string, string[]>; unused?: Record<string, string[]>; both?: boolean; error?: string; files?: string[]; spot?: CaseSpot; slow?: Promise<void> } = {}): () => Promise<CasesSession> {
  return async () => ({
    src: { files: more.files ?? ['orders.cases.tsx'], scripts: ['/x.js'], broken: [], error: more.error },
    refresh: async () => ({ files: ['orders.cases.tsx'], scripts: ['/x.js'], broken: [], error: now1.error }),
    close: () => { closed++; },
    open: async (box) => {
      if (now1.stuckAfter !== undefined && now1.stuckAfter-- <= 0) return new Promise<never>(() => {});
      const frame = document.createElement('iframe'); box.append(frame);
      // a document keeps the version it was opened with
      const own = now1.list || list, looks = { ...now1.looks }; const later = now1.wait; let drawn = '', times = 0; const loading = now1.loading;
      const one = { drew: [] as string[], dark: [] as (boolean | null)[] } as (typeof made)[number];
      one.doc = { frame, report: { missing: [], unused: [], stopped: [], left: [], errors: [] }, list: own, broken: more.broken || [], stale: false, lost: false, failed: null, onReport: null, tall: null, onHeight: null, onWheel: null, onKey: null,        themes: async () => ({ dark: false, both: !!more.both }), setDark: (d) => { one.dark.push(d); }, spot: async () => { if (more.slow) await more.slow; return more.spot ?? null; }, rects: async (l) => l.map(() => more.spot?.rect ?? null), close: () => frame.remove(),
        look: async () => [[[looks[drawn] === 'random' ? 'r' + ++times + Math.random() : loading && ++times <= 2 ? 'loading' : drawn + (looks[drawn] || '') + (one.dark.at(-1) ? ' dark' : ''), 0, 0, 10, 10]]], again: async () => {}, size: async (w, h) => { frame.style.width = w + 'px'; frame.style.height = h + 'px'; return !now1.blind; },
        watch: async (c) => { drawn = (c as CaseInfo).name; if (now1.blind) return null; watched.most = Math.max(watched.most, ++watched.now); await now1.watching; watched.now--; times = 2; const m = (await one.doc.look(390, false))!; return [{ seen: m, steady: m }]; },
        draw: async ({ file, index }) => {
          const name = own.find((c) => c.file === file && c.index === index)!.name; one.drew.push(name); drawn = name; if (later) await later;
          if (more.fails?.[name]) throw new Error(more.fails[name]);
          if (more.unused?.[name]) { one.doc.report.unused = more.unused[name]; one.doc.onReport?.(); }
          if (more.missing?.[name]) { one.doc.report.missing = more.missing[name]; one.doc.onReport?.(); }
        } };
      made.push(one);
      return one.doc;
    },
  });
}

let root: Root; let box: HTMLElement; let left: number; let start0: () => Promise<CasesSession>;
const settle = async () => { for (let i = 0; i < 12; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
async function show(start: () => Promise<CasesSession>, r: Review = review) {
  box = document.createElement('div'); document.body.append(box); left = 0; start0 = start;
  root = createRoot(box);
  await act(async () => { root.render(<CasesScreen review={r} start={start} onOpenPage={() => {}} onClose={() => { left++; }} />); });
  await settle();
}
const key = async (k: string) => { await act(async () => { document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })); }); await settle(); };
const press = async (el: Element | null) => { expect(el).toBeTruthy(); await act(async () => { (el as HTMLElement).click(); }); await settle(); };
const button = (name: string) => [...box.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') || b.textContent) === name) || null;
const view = () => box.querySelector('[data-prune-cases]')!.getAttribute('data-prune-cases');
const caption = (name: string) => box.querySelector(`[data-prune-case="${name}"]`)!;

// the seconds the cases are given to load what they ask for go by at once
let clock = Date.now();
beforeEach(() => { vi.spyOn(Date, 'now').mockImplementation(() => (clock += 5000)); setServer('http://prune.test'); vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ id: 'c' + Math.random() }), { status: 200 })); made = []; closed = 0; now1 = { looks: {} }; watched = { now: 0, most: 0 }; drafts.reset(); sessionStorage.clear(); commentsStore.reset(); });
afterEach(async () => { await act(async () => { root.unmount(); }); document.body.innerHTML = ''; vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const four = [info(0, 'Paid', 'Payments'), info(1, 'In review', 'Identity'), info(2, 'Unpaid', 'Payments'), info(3, 'Rejected', 'Identity')];

describe('all the cases', () => {
  it('draws each one in a document of its own, grouped, and says how many are left not viewed', async () => {
    await show(session(four));
    expect(view()).toBe('all');
    expect([...box.querySelectorAll('h2')].map((h) => h.textContent)).toEqual(['Payments', 'Identity']);
    expect([...box.querySelectorAll('[data-prune-case]')].map((c) => c.getAttribute('data-prune-case'))).toEqual(['Paid', 'Unpaid', 'In review', 'Rejected']);
    expect(made.map((m) => m.drew).flat().sort()).toEqual(['In review', 'Paid', 'Rejected', 'Unpaid']);
    // the document that said which cases there are draws the first one: it is not opened twice
    expect(made).toHaveLength(4);
    expect(box.querySelector('header')!.textContent).toContain('4 not viewed');
  });

  it('shows only the files of this review', async () => {
    await show(session([...four, info(0, 'Another task', '', 'other.cases.tsx')]));
    expect(box.querySelector('[data-prune-case="Another task"]')).toBeNull();
  });

  it('a small case can not be pressed nor take the focus; a big one can', async () => {
    await show(session(four));
    const stage = () => made[0].doc.frame.parentElement!;
    expect(stage().hasAttribute('inert')).toBe(true);
    await press(button('Paid, not viewed'));
    expect(stage().hasAttribute('inert')).toBe(false);
    expect(made[0].doc.frame.isConnected).toBe(true);
    expect(made).toHaveLength(4);
  });

  it('closing the view lets the session go', async () => {
    await show(session(four));
    await press(button('Close'));
    expect(left).toBe(1);
    await act(async () => { root.render(null); });
    expect(closed).toBe(1);
  });
});

describe('the keys', () => {
  it('arrows and Enter in the grid, arrows between cases, Esc back to all and then to the app', async () => {
    await show(session(four));
    await key('ArrowRight');
    expect(document.activeElement!.getAttribute('aria-label')).toBe('Unpaid, not viewed');
    await press(document.activeElement);
    expect(view()).toBe('one');
    expect(document.activeElement!.textContent).toBe('Unpaid');
    expect(button('Case 2 of 4. Show all cases')).toBeTruthy();
    await key('ArrowRight'); await key('ArrowRight'); await key('ArrowRight');
    expect(button('Case 4 of 4. Show all cases')).toBeTruthy();
    await key('ArrowLeft');
    expect(button('Case 3 of 4. Show all cases')).toBeTruthy();
    await key('Escape');
    expect(view()).toBe('all'); expect(left).toBe(0);
    expect(document.activeElement!.getAttribute('aria-label')).toBe('In review');
    expect(box.querySelector('header')!.textContent).toContain('1 not viewed');
    await key('Escape');
    expect(left).toBe(1);
  });

  it('what was looked at is kept for the same review, not for the next one', async () => {
    await show(session(four));
    await press(button('Paid, not viewed'));
    await act(async () => { root.unmount(); }); box.remove();
    await show(session(four));
    expect(caption('Paid').hasAttribute('data-unseen')).toBe(false);
    await act(async () => { root.unmount(); }); box.remove();
    await show(session(four), { ...review, id: 'r2' });
    expect(caption('Paid').hasAttribute('data-unseen')).toBe(true);
  });
});

describe('the toolbar', () => {
  it('changes the width of every document', async () => {
    await show(session(four));
    expect(made.map((m) => m.doc.frame.style.width)).toEqual(Array(4).fill('390px'));
    await press(button('Desktop, 1280 px'));
    expect(made.map((m) => m.doc.frame.style.width)).toEqual(Array(4).fill('1280px'));
  });

  it('is the same with all the cases and with one open: icons only, none comes or goes', async () => {
    await show(session(four, { both: true }));
    const bar = () => [...box.querySelectorAll('[role="toolbar"] button')].map((b) => b.getAttribute('aria-label')!.replace(/\d+%/, 'n%'));
    const all = bar();
    expect(all).toEqual(['Open a component', 'Comment', 'Dark theme', 'Zoom: n%', 'Phone, 390 px', 'Desktop, 1280 px', 'Components that changed']);
    expect(box.querySelector('[role="toolbar"]')!.textContent).toBe('');
    const icon = () => button('Dark theme')!.innerHTML, was = icon();
    await press(button('Dark theme'));
    expect(button('Dark theme')!.getAttribute('aria-pressed')).toBe('true'); expect(icon()).toBe(was);
    await press(button('Paid, not viewed'));
    expect(view()).toBe('one'); expect(bar()).toEqual(all);
    // what goes from one case to the next is on the top bar, and keeps the focus there
    const next = button('Next case')!;
    expect(next.closest('header')).toBeTruthy();
    next.focus(); await press(next);
    expect(button('Case 2 of 4. Show all cases')).toBeTruthy(); expect(document.activeElement).toBe(next);
  });

  it('has the theme in its place, off when the app has no other one', async () => {
    await show(session(four));
    expect(button('Dark theme')!.getAttribute('aria-disabled')).toBe('true');
    await press(button('Dark theme'));
    expect(button('Dark theme')!.getAttribute('aria-pressed')).toBe('false');
    await act(async () => { root.unmount(); }); box.remove(); made = [];
    await show(session(four, { both: true }));
    await press(button('Dark theme'));
    expect(made.every((m) => m.dark.at(-1) === true)).toBe(true);
  });
});

describe('what can not be drawn', () => {
  it('says why in its place, and the agent can be asked', async () => {
    await show(session(four, { fails: { Paid: 'user is undefined' }, broken: [{ file: 'orders.cases.tsx', reason: 'Unexpected token' }] }));
    expect(caption('Paid').textContent).toContain('user is undefined');
    // a file that can't be loaded has a place too, and is nothing to look at
    expect(caption('orders.cases.tsx').textContent).toContain('Unexpected token');
    expect(caption('orders.cases.tsx').hasAttribute('data-unseen')).toBe(false);
    expect(caption('Unpaid').textContent).toBe('Unpaid');
    await press(button('Paid, not viewed'));
    await press(button('Ask the agent'));
    const [c] = commentsStore.pending();
    expect(c).toMatchObject({ component: 'Order', file: '.prune/cases/orders.cases.tsx', caseLabel: 'Paid' });
    expect(c.text).toContain('user is undefined');
    expect(box.textContent).toContain('You asked the agent');
  });

  it('names the request with no answer', async () => {
    await show(session(four, { missing: { Unpaid: ['GET /api/orders/1'] } }));
    expect(caption('Unpaid').textContent).toContain('Some data is missing');
    await press(button('Unpaid, not viewed'));
    expect(box.textContent).toContain('GET /api/orders/1');
    await press(button('Ask the agent'));
    expect(commentsStore.pending()[0].text).toContain('GET /api/orders/1');
  });

  it('says once that the setup does not load', async () => {
    await show(session([], { broken: [{ file: 'setup', reason: 'no provider' }] }));
    expect(view()).toBe('stopped');
    expect(box.textContent!.split('no provider')).toHaveLength(2);
    expect(box.querySelectorAll('[data-prune-case]')).toHaveLength(0);
  });

  it('says it when there are none, or when they could not be prepared', async () => {
    await show(session([], { files: [] }));
    expect(box.textContent).toContain('There are no cases to show');
    await act(async () => { root.unmount(); }); box.remove();
    await show(async () => { throw new Error('port in use'); });
    expect(box.textContent).toContain('port in use');
  });
});

describe('what can go wrong meanwhile', () => {
  it('a key with the focus in the app behind types nothing there, and Tab stays in prune', async () => {
    const app = document.createElement('input'); document.body.append(app);
    await show(session(four));
    app.focus();
    const e = new KeyboardEvent('keydown', { key: 'h', bubbles: true, cancelable: true });
    await act(async () => { app.dispatchEvent(e); });
    expect(e.defaultPrevented).toBe(true);
    expect(box.contains(document.activeElement)).toBe(true);
  });

  it('a case is drawn by its name when the files changed, and one that is gone says so', async () => {
    const base = session(four); let n = 0;
    await show(async () => {
      const s = await base(); const open = s.open;
      return { ...s, open: async (b, z) => { const d = await open(b, z); if (n++) d.list = [info(1, 'Paid', 'Payments'), info(2, 'In review', 'Identity'), info(3, 'Unpaid', 'Payments')]; d.draw = async (c) => { made.find((m) => m.doc === d)!.drew.push(`${d.list.find((x) => x.index === c.index)!.name}@${c.index}`); }; return d; } };
    });
    expect(made.map((m) => m.drew).flat().sort()).toEqual(['In review@2', 'Paid@0', 'Unpaid@3']);
    expect(caption('Rejected').textContent).toContain('The cases changed');
  });

  it('a document that can not be opened says why; the first one stops the view, and it can be tried again', async () => {
    const base = session(four); let n = 0;
    await show(async () => { const s = await base(); const open = s.open; return { ...s, open: async (b, z) => { if (n++ === 1) throw new Error('server gone'); return open(b, z); } }; });
    expect(box.textContent!.split('server gone')).toHaveLength(2);
    expect(view()).toBe('all');
    await act(async () => { root.unmount(); }); box.remove();
    let bad = true;
    await show(async () => { const s = await base(); const open = s.open; return { ...s, open: async (b, z) => { if (bad) throw new Error('server gone'); return open(b, z); } }; });
    expect(view()).toBe('stopped');
    bad = false;
    await press(button('Try again'));
    expect(view()).toBe('all');
  });

  it('a comment that did not reach the agent says so and can be sent again', async () => {
    commentsStore.reset(); setServer('');
    await show(session(four, { missing: { Paid: ['GET /a'] } }));
    await press(button('Paid, not viewed')); await press(button('Ask the agent'));
    expect(box.textContent).toContain("It didn't reach the agent");
    await press(button('Ask the agent'));
    expect(commentsStore.pending()).toHaveLength(1);
  });

  it("covered by a component's page, it keeps its place and leaves the keys", async () => {
    await show(session(four));
    await press(button('Paid, not viewed'));
    await act(async () => { root.render(<CasesScreen covered review={review} onOpenPage={() => {}} onClose={() => { left++; }} start={start0} />); });
    expect(view()).toBe('one'); expect(made).toHaveLength(4);
    expect(box.querySelector('[data-prune-cases]')!.hasAttribute('inert')).toBe(true);
  });

  it("the app's theme is not touched until one is picked", async () => {
    await show(session(four, { both: true }));
    expect(made.every((m) => m.dark.length === 0)).toBe(true);
    await press(button('Dark theme')); await press(button('Dark theme'));
    expect(made.every((m) => m.dark.at(-1) === null)).toBe(true);
  });
});

describe('commenting on a case', () => {
  const spot: CaseSpot = { rect: { x: 20, y: 30, width: 100, height: 40 }, selector: 'body > div > button', tag: 'button', label: 'Pay', chain: [{ name: 'PayButton', rect: { x: 20, y: 30, width: 100, height: 40 } }, { name: 'ThemeProvider', rect: { x: 0, y: 0, width: 390, height: 800 } }, { name: 'Order', rect: { x: 0, y: 0, width: 390, height: 600 } }] };
  const aim = (name: string) => caption(name).querySelector('[data-prune-aim]')!;
  const write = async (text: string) => {
    const el = box.querySelector('textarea')!;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(el, text); el.dispatchEvent(new Event('input', { bubbles: true })); });
    await press(button('Add comment'));
  };
  const talk = () => box.querySelector('[data-prune-talk]');

  it('a spot of it: goes in, and the agent gets the case, the width, the theme and the element; its pin is only there', async () => {
    await show(session(four, { spot }));
    await press(button('Comment')); await press(aim('Unpaid'));
    expect(view()).toBe('one');
    expect(document.activeElement!.tagName).toBe('TEXTAREA');
    await write('Bigger');
    expect(commentsStore.pending()[0]).toMatchObject({ component: 'PayButton', chain: ['Order', 'PayButton'], file: '.prune/cases/orders.cases.tsx', caseLabel: 'Unpaid', at: '390 px, light theme', where: 'button «Pay» in Order › PayButton', selector: spot.selector, text: 'Bigger' });
    expect(caption('Unpaid').querySelector('[aria-label="Comment 1"]')).toBeTruthy();
    expect(caption('Paid').querySelector('[aria-label="Comment 1"]')).toBeNull();
    expect(talk()!.textContent).toContain('Bigger');
    // it stays on, for the next one; Esc turns it off before it leaves the case
    expect(button('Comment')!.getAttribute('aria-pressed')).toBe('true');
    await key('Escape'); expect(button('Comment')!.getAttribute('aria-pressed')).toBe('false'); expect(view()).toBe('one');
  });

  it('the whole case, by its name; the arrows move in the text, not between cases', async () => {
    await show(session(four, { spot }));
    await press(button('Paid, not viewed')); await press(button('Comment')); await press(button('Comment on Paid'));
    await key('ArrowRight'); expect(box.querySelector('h3')!.textContent).toBe('Paid');
    await write('Too long');
    expect(commentsStore.pending()[0]).toMatchObject({ component: 'Order', selector: '', caseLabel: 'Paid', at: '390 px, light theme' });
    expect(caption('Paid').querySelector('[aria-label="Comment 1"]')).toBeNull();
    expect(talk()!.textContent).toContain('Too long');
  });

  it('the conversation: what the agent wrote, the comment, its answers in order and what it did', async () => {
    let list: any[] = [];
    vi.stubGlobal('fetch', async (_: string, init?: RequestInit) => { if (init?.method === 'POST') { const c = { ...JSON.parse(String(init.body)), id: 's1', status: 'open' }; list = [c]; return new Response(JSON.stringify(c)); } return new Response(JSON.stringify(list)); });
    await show(session([info(0, 'Paid', '', undefined, 'What an owner sees once it is paid.'), info(1, 'Empty')], { spot }));
    await press(button('Empty, not viewed')); expect(talk()).toBeNull();
    await key('ArrowLeft'); expect(talk()!.textContent).toContain('What an owner sees');
    await press(button('Comment')); await press(aim('Paid')); await write('Bigger');
    list = [{ ...list[0], status: 'resolved', replies: ['How much?', 'I will try 48.'], note: 'Now 48 px.' }];
    await act(async () => { await new Promise((ok) => setTimeout(ok, 2100)); }); await settle();
    expect(talk()!.textContent).toMatch(/What an owner sees.*Bigger.*Resolved by the agent.*How much\?.*I will try 48\..*Now 48 px\./);
  });

  const type = async (text: string) => { const el = box.querySelector('textarea')!; await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(el, text); el.dispatchEvent(new Event('input', { bubbles: true })); }); };

  it('what was being written is still there after going to another case; Cancel throws it away', async () => {
    await show(session(four, { spot }));
    await press(button('Comment')); await press(aim('Paid')); await type('Half a thought');
    await press(button('Next case')); expect(box.querySelector('textarea')).toBeNull();
    await press(button('Previous case')); await press(aim('Paid'));
    expect(box.querySelector('textarea')!.value).toBe('Half a thought');
    // also when the cases are shown again after a change
    await act(async () => { root.unmount(); }); box.remove();
    await show(session(four, { spot }));
    await press(button('Comment')); await press(aim('Paid'));
    expect(box.querySelector('textarea')!.value).toBe('Half a thought');
    { const el = box.querySelector('textarea')!; expect([el.selectionStart, el.selectionEnd]).toEqual([0, 14]); }
    await press(button('Cancel')); await press(aim('Paid'));
    expect(box.querySelector('textarea')!.value).toBe('');
  });

  it('a press answered after the tool was turned off does nothing', async () => {
    let answer = () => {}; const slow = new Promise<void>((ok) => { answer = ok; });
    await show(session(four, { spot, slow }));
    await press(button('Comment')); await press(aim('Paid')); await press(button('Comment'));
    answer(); await settle();
    expect(view()).toBe('all'); expect(box.querySelector('textarea')).toBeNull();
  });

  it('a comment stays on its case when another is written before it in the file', async () => {
    await show(session([info(0, 'Paid')], { spot }));
    await press(button('Comment')); await press(aim('Paid')); await write('Bigger');
    await act(async () => { root.unmount(); }); box.remove();
    await show(session([info(0, 'New one'), info(1, 'Paid')], { spot }));
    await press(button('Paid, 1 comment')); expect(talk()!.textContent).toContain('Bigger');
  });

  it('the arrow opens the nearest component that is on the screen behind', async () => {
    const order = { fiber: {}, element: document.createElement('div') }; document.body.append(order.element);
    behind.on = { Order: order };
    const opened: unknown[] = [];
    await show(session(four, { spot }));
    await act(async () => { root.render(<CasesScreen review={review} start={start0} onOpenPage={(x) => { opened.push(x); }} onClose={() => {}} />); });
    await press(button('Open a component')); await press(aim('Paid'));
    // a click picks it and stays on the canvas; its name opens the page
    expect(opened).toEqual([]); expect(view()).toBe('all');
    await press(button('Open page: Order'));
    expect(opened).toEqual([order]);
    // so does a double click
    await press(button('Open a component'));
    await act(async () => { aim('Paid')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, detail: 2 })); }); await settle();
    expect(opened).toEqual([order, order]); behind.on = {};
  });

  it('a component on another screen of the app: asked for with the case to come back to', async () => {
    const gone: unknown[] = [];
    const far: Review = { ...review, items: [{ ...review.items[0], file: 'src/order.tsx', routes: ['/orders'] }] };
    await show(session(four, { spot }), far);
    await act(async () => { root.render(<CasesScreen review={far} start={start0} onOpenPage={() => {}} onGoPage={(...a) => { gone.push(a); }} onClose={() => {}} />); });
    await press(button('Open a component')); await press(aim('Paid'));
    await press(button('Open page: Order (on /orders)'));
    expect(gone).toEqual([['/orders', { name: 'Order', file: 'src/order.tsx' }, 'orders.cases.tsx#Paid']]);
  });

  it('a case whose answers nobody asked for says that what it shows is not its data, and can be asked to the agent', async () => {
    await show(session(four, { unused: { Paid: ['GET /api/orders'] } }));
    expect(caption('Paid').textContent).toContain('Data not used'); expect(caption('Unpaid').textContent).not.toContain('Data not used');
    await press(button('Paid, not viewed'));
    expect(box.querySelector('[data-prune-talk]')!.textContent).toContain('GET /api/orders'); expect(button('Ask the agent')).toBeTruthy();
  });

  describe('after the agent\'s change', () => {
    const next: Review = { ...review, id: 'r2' };
    const change = async (r: Review = next) => { await act(async () => { root.render(<CasesScreen review={review} latest={r} start={start0} onOpenPage={() => {}} onClose={() => {}} />); }); await act(async () => { await new Promise((ok) => setTimeout(ok, 600)); }); await quiet(); };
    // until nothing is being drawn or compared
    const quiet = async () => { for (let same = 0, i = 0; same < 5 && i < (now1.wait ? 5 : 100); i++) { await act(async () => { await new Promise((ok) => setTimeout(ok, 20)); }); same = /Drawing|Checking/.test(box.textContent!) || box.querySelector('[data-prune-case] iframe + iframe') ? 0 : same + 1; } await settle(); };
    const begin = async (r: Review) => { await act(async () => { root.render(<CasesScreen review={review} latest={r} start={start0} onOpenPage={() => {}} onClose={() => {}} />); }); };
    const until = async (f: () => boolean) => { for (let i = 0; i < 150 && !f(); i++) await act(async () => { await new Promise((ok) => setTimeout(ok, 20)); }); expect(f()).toBe(true); };
    const says = () => box.querySelector('header')!.textContent!;
    const marked = () => [...box.querySelectorAll('[data-changed]')].map((e) => e.getAttribute('data-prune-case'));
    const old = () => box.querySelector('[data-prune-cases-old]');

    it('one that could not be compared goes back to not viewed, with no mark, and nothing is left open or being checked', async () => {
      await show(session(four));
      now1.looks = { Unpaid: 'red' }; now1.blind = true;
      await change();
      expect(marked()).toEqual([]); expect(button('Unpaid, not viewed')).toBeTruthy();
      expect(box.querySelectorAll('[data-prune-case] iframe')).toHaveLength(4);
      expect(box.querySelector('header')!.textContent).not.toContain('Checking');
    });

    it('with the tab behind another one nothing is drawn nor compared until it is back', async () => {
      await show(session(four));
      now1.looks = { Unpaid: 'red' };
      const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true); const docs = made.length;
      await change(); expect(marked()).toEqual([]); expect(made.length - docs).toBe(1);
      hidden.mockReturnValue(false);
      await act(async () => { document.dispatchEvent(new Event('visibilitychange')); }); await settle();
      expect(marked()).toEqual(['Unpaid']);
    });

    it('all are drawn again by themselves, and only the ones that look another way are marked', async () => {
      await show(session(four));
      const docs = made.length;
      now1.looks = { Unpaid: 'red' };
      await change();
      // one to read the list, and one for each case
      expect(made.length - docs).toBe(5);
      expect(box.querySelectorAll('[data-prune-case] iframe')).toHaveLength(4);
      expect(marked()).toEqual(['Unpaid']); expect(old()).toBeNull();
      expect(box.querySelector('header')!.textContent).toContain('1 changed · 3 not viewed');
      expect(caption('Unpaid').textContent).toContain('Changed');
      // opened, it is a case as the others
      await press(button('Unpaid, changed')); expect(marked()).toEqual([]);
    });

    it('in the theme picked here, the two are compared in the same one: the theme is not a change', async () => {
      await show(session(four, { both: true }));
      await press(button('Dark theme'));
      // the new ones look another way only while they load
      now1.loading = true; await change();
      expect(marked()).toEqual([]);
      // and a real one still is
      now1.looks = { Paid: 'red' }; await change({ ...review, id: 'r3' });
      expect(marked()).toEqual(['Paid']);
    });

    it('the long comparisons leave a place to draw, and two changes in a row are compared one after the other', async () => {
      await show(session(four));
      let go = () => {}; now1.watching = new Promise((ok) => { go = ok; }); now1.loading = true;
      await begin(next); await until(() => says().includes('Checking'));
      // two documents for each comparison
      await until(() => watched.most > 0); expect(watched.most).toBeLessThanOrEqual(2 * 3);
      now1.looks = { Unpaid: 'red' };
      await begin({ ...review, id: 'r3' });
      // drawn already, though the comparisons of the change before are not done
      await until(() => made.filter((m) => m.drew.includes('Unpaid')).length >= 3);
      go(); now1.watching = undefined; await quiet();
      expect(marked()).toEqual(['Unpaid']);
      expect(box.querySelectorAll('[data-prune-case] iframe')).toHaveLength(4);
    });

    it('two changes of one case are compared one after the other', async () => {
      await show(session([info(0, 'Paid')]));
      let go = () => {}; now1.watching = new Promise((ok) => { go = ok; }); now1.loading = true;
      await begin(next); await until(() => watched.now === 2);
      await begin({ ...review, id: 'r3' });
      const n = made.length; await until(() => made.length > n);
      // time enough for the second to start, with places free
      for (let i = 0; i < 10; i++) await act(async () => { await new Promise((ok) => setTimeout(ok, 20)); });
      expect(watched.most).toBe(2);
      go(); now1.watching = undefined; await quiet(); expect(marked()).toEqual([]);
    });

    it('a case that goes away while its document opens is not waited for', async () => {
      await show(session(four));
      // one for the list and one for each case open; the ones of the comparisons do not
      now1.loading = true; now1.stuckAfter = 5;
      await begin(next); await until(() => says().includes('Checking'));
      now1.stuckAfter = undefined; now1.loading = false; now1.list = [info(0, 'Other', 'Payments')];
      await change({ ...review, id: 'r3' });
      expect([...box.querySelectorAll('[data-prune-case]')].map((c) => c.getAttribute('data-prune-case'))).toEqual(['Other']);
      expect(box.querySelector('header')!.textContent).not.toContain('Checking');
    });

    it('what is never the same twice is not a change', async () => {
      now1.looks = { Paid: 'random' };
      await show(session(four)); await change();
      expect(marked()).toEqual([]);
    });

    it('the open one says it is from before and waits; asked for, or left, it is drawn again', async () => {
      await show(session(four));
      await press(button('Paid, not viewed'));
      const frame = caption('Paid').querySelector('iframe');
      now1.looks = { Paid: 'big' };
      await change();
      expect(view()).toBe('one'); expect(old()!.textContent).toContain('from before the latest change');
      expect(caption('Paid').querySelector('iframe')).toBe(frame); expect(marked()).toEqual([]);
      await press(button('Show the latest version')); await quiet();
      expect(old()).toBeNull(); expect(view()).toBe('one');
      expect(caption('Paid').querySelector('iframe')).not.toBe(frame); expect(caption('Paid').querySelectorAll('iframe')).toHaveLength(1);
      // left without asking: the same, and marked, since it was not seen as it is now
      now1.looks = { Paid: 'bigger' };
      await change({ ...review, id: 'r3' }); await key('Escape'); await quiet();
      expect(view()).toBe('all'); expect(marked()).toEqual(['Paid']);
    });

    it('a case that is new, and one that is gone: the rest keep their document, the open one its place', async () => {
      await show(session(four));
      await press(button('Rejected, not viewed'));
      now1.list = [info(0, 'Refunded', 'Payments'), info(1, 'Paid', 'Payments'), info(2, 'Unpaid', 'Payments')];
      await change();
      expect([...box.querySelectorAll('[data-prune-case]')].map((c) => c.getAttribute('data-prune-case')).sort()).toEqual(['Paid', 'Refunded', 'Rejected', 'Unpaid']);
      expect(view()).toBe('one'); expect(caption('Rejected').querySelectorAll('iframe')).toHaveLength(1);
      await press(button('Show the latest version')); await settle();
      expect(view()).toBe('all'); expect(caption('Rejected')).toBeNull(); expect(marked()).toEqual([]);
    });

    it('one entered before its turn came keeps what the designer is using, and says it', async () => {
      await show(session(four));
      let go = () => {}; now1.wait = new Promise((ok) => { go = ok; }); now1.looks = { Paid: 'x' };
      await change();
      const frame = caption('Paid').querySelector('iframe');
      await press(button('Paid, not viewed'));
      go(); now1.wait = undefined; await quiet();
      expect(caption('Paid').querySelector('iframe')).toBe(frame); expect(old()!.textContent).toContain('from before the latest change');
      await key('Escape'); await quiet();
      expect(caption('Paid').querySelectorAll('iframe')).toHaveLength(1); expect(marked()).toEqual(['Paid']);
    });

    it('one that had not finished drawing leaves no document behind', async () => {
      let go = () => {}; now1.wait = new Promise((ok) => { go = ok; });
      await show(session(four));
      now1.wait = undefined; await change(); go(); now1.wait = undefined; await quiet();
      expect(box.querySelectorAll('[data-prune-case] iframe')).toHaveLength(4);
    });

    it('one that was never drawn here is to look at again, though it was looked at before', async () => {
      sessionStorage.setItem('prune:cases-seen', JSON.stringify({ review: 'r1', keys: four.map((c) => `${c.file}#${c.name}`), changed: [] }));
      // only the first one is near the window
      vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} });
      await show(session(four));
      expect(box.querySelectorAll('[data-unseen]')).toHaveLength(0);
      await change();
      expect([...box.querySelectorAll('[data-unseen]')].map((e) => e.getAttribute('data-prune-case')).sort()).toEqual(['In review', 'Rejected', 'Unpaid']);
      expect(marked()).toEqual([]);
    });

    it('a marked case that is gone is not counted, and a new one before the open one does not take the focus from it', async () => {
      await show(session(four));
      now1.looks = { Unpaid: 'red' }; await change(); expect(marked()).toEqual(['Unpaid']);
      await press(button('Paid, not viewed'));
      const inside = caption('Paid').querySelector('iframe')!; inside.focus(); expect(document.activeElement).toBe(inside);
      now1.list = [info(0, 'Refunded', 'Payments'), info(1, 'Paid', 'Payments')];
      await change({ ...review, id: 'r3' });
      expect(document.activeElement).toBe(inside);
      await key('Escape'); await quiet();
      expect(box.querySelector('header')!.textContent).not.toContain('changed');
    });

    it('when it can\'t be drawn, the old ones stay, said as old, with the reason', async () => {
      await show(session(four));
      now1.error = 'Unexpected token'; await change();
      expect(old()!.textContent).toContain('from before it'); expect(old()!.textContent).toContain('Unexpected token');
      expect(box.querySelectorAll('[data-prune-case] iframe')).toHaveLength(4);
      expect(button('Ask the agent')).toBeTruthy();
      now1.error = undefined; now1.looks = { Paid: 'x' };
      await press(button('Try again')); await act(async () => { await new Promise((ok) => setTimeout(ok, 600)); }); await quiet();
      expect(old()).toBeNull(); expect(marked()).toEqual(['Paid']);
    });
  });

  it('a comment the agent closed before this was opened does not make the cases old; one closed meanwhile does', async () => {
    const of = (status: string, id: string) => ({ id, place: 'case:orders.cases.tsx#Paid', n: 1, text: id, status, createdAt: id });
    let list = [of('resolved', 's1'), of('open', 's2')];
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify(list), { status: 200 }));
    await show(session(four));
    await act(async () => { await new Promise((ok) => setTimeout(ok, 600)); }); await settle();
    const docs = made.length;
    expect(docs).toBe(4);
    list = [of('resolved', 's1'), of('resolved', 's2')];
    await act(async () => { await new Promise((ok) => setTimeout(ok, 2700)); }); await settle(); await settle();
    expect(made.length).toBe(docs + 5);
    // deleted by the designer, or gone with its case: nothing of the agent's
    list = [of('resolved', 's1')];
    await act(async () => { await new Promise((ok) => setTimeout(ok, 2700)); }); await settle();
    expect(made.length).toBe(docs + 5);
  }, 20000);

  it('a comment on a case that is gone is said', async () => {
    let said = 0;
    await show(session(four));
    await act(async () => { root.unmount(); }); box.remove();
    box = document.createElement('div'); document.body.append(box); root = createRoot(box);
    await act(async () => { root.render(<CasesScreen review={review} start={start0} first="orders.cases.tsx#Gone" onNoFirst={() => { said++; }} onOpenPage={() => {}} onClose={() => {}} />); });
    await settle();
    expect(said).toBe(1); expect(view()).toBe('all');
  });

  it('the arrow says which component it would open, and opens nothing when none is on a screen', async () => {
    let opened = 0;
    await show(session(four, { spot }));
    await act(async () => { root.render(<CasesScreen review={review} start={start0} onOpenPage={() => { opened++; }} onClose={() => {}} />); });
    await press(button('Open a component')); await press(aim('Paid'));
    expect(caption('Paid').textContent).toContain('Open Order in the app to see its page');
    expect(opened).toBe(0); expect(view()).toBe('all');
  });
});

describe('the canvas', () => {
  const camera = () => { const m = box.querySelector<HTMLElement>('[data-prune-canvas] > div')!.style.transform.match(/translate\((.+)px, (.+)px\) scale\((.+)\)/)!; return { x: +m[1], y: +m[2], k: +m[3] }; };
  const wheel = async (more: WheelEventInit) => { const e = new WheelEvent('wheel', { bubbles: true, cancelable: true, ...more }); await act(async () => { box.querySelector('[data-prune-canvas]')!.dispatchEvent(e); }); return e; };
  const click = async (el: Element, detail: number, type = 'click') => { await act(async () => { el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, detail })); }); await settle(); };

  it('the wheel moves it, and with ⌘ or a pinch it zooms where the pointer is', async () => {
    await show(session(four));
    const a = camera();
    expect((await wheel({ deltaX: 5, deltaY: 30 })).defaultPrevented).toBe(true);
    expect(camera()).toMatchObject({ k: a.k, x: a.x - 5, y: a.y - 30 });
    const b = camera();
    await wheel({ deltaY: -20, ctrlKey: true, clientX: 300, clientY: 200 });
    const c = camera();
    expect(c.k).toBeGreaterThan(b.k);
    expect((300 - c.x) / c.k).toBeCloseTo((300 - b.x) / b.k, 3);
    // Esc sees them all again, and only then leaves
    await key('Escape'); expect(left).toBe(0); expect(camera().k).toBeCloseTo(a.k, 5);
    await key('Escape'); expect(left).toBe(1);
  });

  it('on a phone the first group is at the top: no room is kept for names at a zoom that hides them', () => {
    const room = { width: 390, height: 844, top: 64, side: 16, bottom: 76 }, sizes = [5, 5, 2].map((n) => Array(n).fill(844) as number[]);
    const { first } = spaced(sizes, 390, 3, room);
    expect(first * (72 / 390)).toBeLessThan(130);
  });

  it('a click picks a case, a double click goes in, a click outside leaves it without moving', async () => {
    await show(session(four));
    const hit = button('Paid, not viewed')!;
    await click(hit, 1); expect(view()).toBe('all'); expect(document.activeElement).toBe(hit);
    const all = JSON.stringify(camera());
    await click(hit, 2, 'dblclick'); expect(view()).toBe('one');
    // until the camera got there: jsdom's frames have a clock of their own, behind this one, and it can start late
    for (let was = '', same = 0; same < 4 || was === all;) { const c = JSON.stringify(camera()); same = c === was ? same + 1 : 0; was = c; await act(async () => { await new Promise((ok) => setTimeout(ok, 150)); }); }
    const at = camera();
    await click(box.querySelector('[data-prune-canvas]')!, 1);
    expect(view()).toBe('all'); expect(camera()).toEqual(at);
  });

  it("a wheel the open case does not use moves the canvas, and a page taller than a screen is shown whole", async () => {
    await show(session(four));
    await press(button('Paid, not viewed'));
    const a = camera();
    await act(async () => { made[0].doc.onWheel!({ dx: 0, dy: 40, x: 10, y: 10, zoom: false }); });
    expect(camera().y).toBeCloseTo(a.y - 40, 5);
    await act(async () => { made[0].doc.tall = { width: 390, height: 2000 }; made[0].doc.onHeight!(); await new Promise((ok) => setTimeout(ok, 250)); });
    expect(made[0].doc.frame.style.height).toBe('2000px');
    // once: one that grows with its window would never stop
    await act(async () => { made[0].doc.tall = { width: 390, height: 3000 }; made[0].doc.onHeight!(); await new Promise((ok) => setTimeout(ok, 250)); });
    expect(made[0].doc.frame.style.height).toBe('2000px');
  });

  it('a height said before the case was drawn counts, and one measured at another width does not', async () => {
    const base = session(four); let n = 0;
    await show(async () => { const s = await base(); const open = s.open; return { ...s, open: async (b, z) => { const d = await open(b, z); d.tall = { width: n++ ? 1280 : 390, height: 1500 }; return d; } }; });
    await act(async () => { await new Promise((ok) => setTimeout(ok, 250)); });
    expect(made.map((m) => m.doc.frame.style.height)).toEqual(['1500px', '844px', '844px', '844px']);
  });

  it('an Esc the open case had no use for, and the zoom keys, are prune\'s', async () => {
    await show(session(four));
    await press(button('Paid, not viewed'));
    const k = camera().k;
    await act(async () => { made[0].doc.onKey!({ key: '-', metaKey: true, ctrlKey: false }); });
    expect(camera().k).toBeCloseTo(k * .8, 5); expect(view()).toBe('one');
    await act(async () => { made[0].doc.onKey!({ key: 'Escape', metaKey: false, ctrlKey: false }); });
    expect(view()).toBe('all');
  });

  it('with one open, a click on another picks that one', async () => {
    await show(session(four));
    await press(button('Paid, not viewed'));
    const other = button('Rejected, not viewed')!;
    await act(async () => { other.focus(); }); await click(other, 1);
    expect(view()).toBe('all'); expect(document.activeElement!.getAttribute('aria-label')).toBe('Rejected, not viewed');
  });

  it('at another width the open case is brought back whole, moved or not', async () => {
    await show(session(four));
    await press(button('Rejected, not viewed'));
    await wheel({ deltaY: 20 });
    await press(button('Desktop, 1280 px'));
    const c = camera(); const li = caption('Rejected') as HTMLElement;
    const top = c.y + parseFloat(li.style.top) * c.k;
    expect(top).toBeGreaterThan(0); expect(top).toBeLessThan(window.innerHeight);
  });
});

describe('the camera', () => {
  const room = { width: 1440, height: 900, top: 72, bottom: 84, side: 32 };
  it('everything fits, with no case over another', () => {
    const sizes = [7, 2, 4].map((n) => Array(n).fill(844)); sizes[0][2] = 3000;
    const c = spaced(sizes, 390, columnsFor([7, 2, 4], 390, 844, room), room);
    const p = place(sizes, 390, c);
    // the names still fit between two rows
    expect(c.row * seeAll(p, room).k).toBeGreaterThan(50);
    const cam = seeAll(p, room);
    expect(p.boxes).toHaveLength(13);
    for (const [i, a] of p.boxes.entries()) for (const b of p.boxes.slice(i + 1)) expect(a.left + a.width <= b.left || b.left + b.width <= a.left || a.top + a.height <= b.top || b.top + b.height <= a.top).toBe(true);
    expect(cam.x + p.width * cam.k).toBeLessThanOrEqual(1440 - 31); expect(cam.y + p.height * cam.k).toBeLessThanOrEqual(900 - 83);
  });
  it('as wide as its names need to be whole in two lines, and never past what is given', () => {
    const px = (x: string) => x.length * 7;
    expect(widthForNames([{ name: 'Paid', beside: 12 }], px, 160)).toBe(NAMED);
    // «Identity / verification»: the longest word, not the whole name
    expect(widthForNames([{ name: 'Identity verification', beside: 12 }], px, 160)).toBe(12 * 7);
    // before the first line goes its mark
    expect(widthForNames([{ name: 'Verification failed', beside: 42 }], px, 160)).toBe(42 + 12 * 7);
    expect(widthForNames([{ name: 'x'.repeat(60), beside: 12 }], px, 160)).toBe(160);
    // and the cases are as wide as that when seen all
    const phone = { width: 390, height: 844, top: 68, bottom: 84, side: 16 }, counts = [7, 2, 4], sizes = counts.map((n) => Array(n).fill(844));
    const c = columnsFor(counts, 390, 844, phone, 140);
    expect(overview(place(sizes, 390, spaced(sizes, 390, c, phone, 72, 140)), 390, phone, 140).k * 390).toBeGreaterThanOrEqual(139.5);
  });
  it('on a phone the cases on the screen take that width, and in a wide window they do not', async () => {
    const size = [innerWidth, innerHeight], wide = async (names: string[], w: number) => {
      Object.assign(window, { innerWidth: w, innerHeight: 844 });
      await show(session(names.map((x, i) => info(i, x))));
      const k = Number([...box.querySelectorAll('*')].map((x) => (x as HTMLElement).style.getPropertyValue('--k')).find(Boolean));
      await act(async () => { root.unmount(); }); box.remove(); root = createRoot(document.createElement('div')); return k;
    };
    try {
      const short = Array.from({ length: 9 }, (_, i) => 'Case ' + i), long = short.map((x) => x + ' of identity verifications');
      expect(await wide(long, 390)).toBeGreaterThan(await wide(short, 390));
      expect(await wide(long, 1440)).toBe(await wide(short, 1440));
    } finally { Object.assign(window, { innerWidth: size[0], innerHeight: size[1] }); }
  });
  it('on a phone each case keeps its name, from the top down', () => {
    const phone = { width: 390, height: 844, top: 64, bottom: 84, side: 16 };
    const c = columnsFor([7, 2, 4], 390, 844, phone), sizes = [7, 2, 4].map((n) => Array(n).fill(844));
    const cam = overview(place(sizes, 390, spaced(sizes, 390, c, phone)), 390, phone);
    expect(cam.k * 390).toBeGreaterThanOrEqual(72); expect(cam.x).toBeGreaterThanOrEqual(15.9);
  });
  it('one is whole, and a taller one starts at its top', () => {
    const b = { left: 1000, top: 500, width: 390, height: 844 };
    const c = seeOne(b, 844, room);
    expect(c.y + b.top * c.k).toBeCloseTo(72); expect(c.y + (b.top + b.height) * c.k).toBeCloseTo(816);
    const tall = seeOne({ ...b, height: 3000 }, 844, room);
    expect(tall.k).toBe(c.k); expect(tall.y + 500 * tall.k).toBeCloseTo(72);
  });
  it('can not be lost, and the way between two starts and ends at them', () => {
    expect(keepInSight({ x: 9999, y: -9999, k: 1 }, { width: 100, height: 100 }, room)).toEqual({ k: 1, x: 1360, y: -20 });
    const a = { x: 10, y: 20, k: .2 }, b = { x: -500, y: 40, k: 1 };
    for (const [t, want] of [[0, a], [1, b]] as const) { const got = between(a, b, t, room); for (const k of ['x', 'y', 'k'] as const) expect(got[k]).toBeCloseTo(want[k], 5); }
  });
  it('a group is where its first case is', () => { expect(inGroups(four).map((g) => [g.name, g.items.length])).toEqual([['Payments', 2], ['Identity', 2]]); });
});
