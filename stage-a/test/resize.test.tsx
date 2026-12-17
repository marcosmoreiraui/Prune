// @vitest-environment jsdom
// The window changes size with a component's page open: the cases that fill the column are drawn again with the room
// there is now; the ones narrower than it keep the drawing they have.
import * as ReactDOMClient from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { BatteryScreen } from '../canvas/BatteryScreen';
import { commentsStore } from '../canvas/comments';

(globalThis as any).requestAnimationFrame = (f: FrameRequestCallback) => setTimeout(() => f(performance.now()), 4);
const watching = new Set<() => void>();
(globalThis as any).ResizeObserver = class { f: () => void; constructor(f: any) { this.f = () => f([]); } observe() { watching.add(this.f); } unobserve() {} disconnect() { watching.delete(this.f); } };
let width = 1500;
Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => width });
const resize = (w: number) => { width = w; for (const f of [...watching]) f(); };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (f: () => unknown) => { for (let i = 0; i < 150 && !f(); i++) await wait(20); expect(f()).toBeTruthy(); };

const type = (el: HTMLInputElement | HTMLTextAreaElement, v: string) => { Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); };

async function page(had: number, more: any = {}, settle = true) {
  const open = new Set<string>(), rooms: number[] = [];
  let n = 0;
  const variants = [{ id: 'base', family: 'reference', label: 'base', width: null, ref: true, place: { section: 'reference', title: { key: 'battery.reference' }, col: {} } }];
  const runtime = {
    discover: async () => ({ pending: false }), propsInfo: () => ({ typed: true, unread: false, omitted: [] }), variants: () => variants,
    playProps: () => [], appIcons: () => [], tests: () => [], examples: async () => ({ examples: [], more: 0, notDrawn: 0 }), doc: async () => null,
    mount: async (_m: string, _id: string, o: any) => { const cell = 'c' + ++n; open.add(cell); /* the page's cases say their room; the theme check's copies have none */ if (o.place.maxWidth) rooms.push(o.place.maxWidth); return { cell, had, region: { x: 0, y: 0, width: Math.min(had, o.place.maxWidth || had), height: 40 } }; },
    unmount: (c: string) => { open.delete(c); }, closeDetached: () => {},
    cell: () => ({ doc: { elementFromPoint: () => null }, content: document.createElement('div') }),
    compareCells: () => ({ equal: false }), docColors: () => [], componentAt: () => null, originalAt: () => null, ...more,
  };
  const element = document.createElement('div'); document.body.appendChild(element);
  const shadow = element.attachShadow({ mode: 'open' });
  const root = document.createElement('div'), portal = document.createElement('div'); shadow.append(root, portal);
  const host = { element, shadow, root, portal, setTheme() {}, theme: () => 'light' as const, raise() {}, destroy() {} };
  const r = ReactDOMClient.createRoot(root);
  r.render(<BatteryScreen host={host as any} runtime={runtime as any} onClose={() => {}} input={{ momentId: 'size' + Math.random(), name: 'Card', file: 'src/Card.tsx', chain: ['Card'], viewport: { width: 1500, height: 900 } } as any} />);
  if (settle) { await until(() => rooms.length && open.size === 1); await until(() => !root.querySelector('[data-page-loading]')); await wait(400); }
  return { open, rooms, root, close: () => r.unmount() };
}

describe('the window changes size with the page open', () => {
  it('a case that fills the column is drawn again at its new width, once, narrower and wider', async () => {
    width = 1500;
    const p = await page(1400);
    const before = p.rooms.length, wide = p.rooms[before - 1];
    resize(1100); resize(1050); resize(1000);
    await until(() => p.rooms.length > before);
    await wait(500);
    expect(p.rooms.length).toBe(before + 1);
    expect(p.rooms[before]).toBeLessThan(wide);
    expect(p.open.size).toBe(1);
    resize(1500);
    await until(() => p.rooms.length === before + 2);
    expect(p.rooms[before + 1]).toBe(wide);
    p.close();
  });
  it('the drawing there is stays in view until the new one is ready, in the width it will have', async () => {
    width = 1500;
    const { p, log, live } = await busy();
    const frame = () => p.root.querySelector('[data-frame=a]') as HTMLElement, was = parseFloat(frame().style.width), old = live.a.slice();
    log.slow.a = 400;
    const at = log.started.a;
    resize(1000);
    // narrower in the same frame the window changes, with no scrollbar of its own meanwhile
    expect(parseFloat(frame().style.width)).toBeLessThan(was);
    expect(p.root.querySelector('[data-hscroll]')).toBeNull();
    await until(() => log.started.a > at);
    await wait(50);
    expect(frame().dataset.state).toBe('ready');
    expect(live.a).toEqual(old);
    await until(() => live.a.length === 1 && live.a[0] !== old[0]);
    expect(frame().dataset.state).toBe('ready');
    // once each, though the others finished while this one was being drawn
    await wait(600);
    expect(log.started.a).toBe(at + 1);
    p.close();
  });
  it('a drawing that fails at the new width leaves the one there was', async () => {
    width = 1500;
    const { p, log, live } = await busy();
    const old = live.a.slice(), at = log.started.a;
    log.fails.a = true;
    resize(1000);
    await until(() => log.started.a > at);
    await wait(400);
    expect((p.root.querySelector('[data-frame=a]') as HTMLElement).dataset.state).toBe('ready');
    expect(live.a).toEqual(old);
    expect(log.started.a).toBe(at + 1);
    p.close();
  });
  it('two picks of the playground in a row: the one in view is the last, though the first is still being drawn', async () => {
    width = 1500;
    const { p, log } = await busy();
    const input = () => p.root.querySelector('input[data-play="children"]') as HTMLInputElement, at = log.started.play || 0;
    const shown = () => [...p.root.querySelectorAll('[data-frame=base] iframe[data-shown]')].map((i) => (i as HTMLElement).dataset.cell);
    log.slow.play = 1200;
    type(input(), 'One');
    await until(() => log.started.play === at + 1);
    log.slow.play = 0;
    type(input(), 'Two');
    await until(() => log.started.play === at + 2 && (p.root.querySelector('[data-frame=base]') as HTMLElement).dataset.state === 'ready');
    expect(p.root.querySelectorAll('[data-frame=base] iframe')).toHaveLength(2);
    expect(shown()).toEqual([log.last.play]);
    await until(() => p.root.querySelectorAll('[data-frame=base] iframe').length === 1);
    expect(shown()).toEqual([log.last.play]);
    p.close();
  });
  it('in a window narrower than the page, the comment box opens in what is in view', async () => {
    width = 700;
    const p = await page(1400);
    const frame = p.root.querySelector('[data-frame=base]') as HTMLElement;
    ([...p.root.querySelectorAll('button')].find((b) => b.getAttribute('aria-label')?.startsWith('Comment')) as HTMLElement).click();
    await wait(50);
    frame.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 430 - parseFloat(frame.style.left), clientY: 10 }));
    await wait(50);
    expect(parseFloat((p.root.querySelector('[data-composer]') as HTMLElement).style.left) + 320).toBeLessThanOrEqual(700);
    p.close();
  });
  it('the comment box opens whole: on the other side of the spot near the page\'s right edge', async () => {
    width = 1500;
    const p = await page(1400);
    const frame = p.root.querySelector('[data-frame=base]') as HTMLElement, w = parseFloat(frame.style.width);
    ([...p.root.querySelectorAll('button')].find((b) => b.getAttribute('aria-label')?.startsWith('Comment')) as HTMLElement).click();
    await wait(50);
    const room = parseFloat((frame.parentElement!.parentElement as HTMLElement).style.width);
    for (const x of [40, w - 20]) {
      frame.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: x, clientY: 10 }));
      await wait(50);
      const left = parseFloat((p.root.querySelector('[data-composer]') as HTMLElement).style.left), spot = parseFloat(frame.style.left) + x;
      if (x === 40) expect(left).toBeGreaterThan(spot); else expect(left + 320).toBeLessThan(spot);
      expect(left + 320).toBeLessThanOrEqual(room);
    }
    p.close();
  });
  it('a case narrower than the column is left as it is', async () => {
    width = 1500;
    const p = await page(300);
    const before = p.rooms.length;
    resize(1000);
    await wait(600);
    expect(p.rooms.length).toBe(before);
    p.close();
  });
  it('a change of size while the page still loads waits for it, and the main example never stays loading', async () => {
    width = 1500;
    let types: null | ((x: unknown) => void) = null;
    const p = await page(1400, { discover: async () => ({ pending: true }), typedLater: () => new Promise((ok) => { types = ok; }) }, false);
    await until(() => p.rooms.length === 1 && types);
    resize(1000);
    await wait(400);
    // still settling: nothing is drawn again under the page's checks
    expect(p.rooms.length).toBe(1);
    types!('cases');
    await until(() => p.rooms.length === 2);
    await wait(500);
    expect(p.root.querySelector('[data-page-loading]')).toBeNull();
    expect(p.rooms[1]).toBeLessThan(p.rooms[0]);
    expect(p.open.size).toBe(1);
    p.close();
  });
  it('a main example being drawn when the cases are made again is drawn, not kept half built', async () => {
    width = 1500;
    let types: null | ((x: unknown) => void) = null, slow = false, n = 0;
    const started: string[] = [], open = new Set<string>();
    const p = await page(300, {
      discover: async () => ({ pending: true }), typedLater: () => new Promise((ok) => { types = ok; }),
      playProps: () => [{ prop: 'size', kind: 'values', values: ['a', 'b'], current: 0, def: 'a' }], play: () => ({ ok: true }),
      mount: async () => { const cell = 'm' + ++n; started.push(cell); if (slow) await wait(300); open.add(cell); return { cell, had: 300, region: { x: 0, y: 0, width: 300, height: 40 } }; },
      unmount: (c: string) => { open.delete(c); },
    }, false);
    await until(() => types && open.size === 1 && p.root.querySelector('select'));
    slow = true;
    const sel = p.root.querySelector('select') as HTMLSelectElement;
    const at = started.length;
    sel.value = sel.options[sel.options.length - 1].value;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    await until(() => started.length > at);
    types!('cases');
    await wait(1500);
    // drawn again by the new build, and one only
    expect(started.length).toBeGreaterThan(at + 1);
    expect(open.size).toBe(1);
    p.close();
  });
  it('a comment\'s pin stays on the element it was put on when its case is drawn again at another width', async () => {
    width = 1500;
    // a case whose button starts at the middle of the case: it moves with the width
    const cells = new Map<string, number>(), rooms: number[] = [];
    let n = 0;
    const doc = (w: number) => {
      const d = document.implementation.createHTMLDocument(''), content = d.createElement('div');
      content.innerHTML = '<button>Save</button>'; d.body.append(content);
      const b = content.querySelector('button')!;
      b.getBoundingClientRect = () => ({ left: w / 2, top: 0, width: 100, height: 40, right: w / 2 + 100, bottom: 40, x: w / 2, y: 0 } as DOMRect);
      (d as any).elementFromPoint = () => b;
      return { doc: d, content };
    };
    const p = await page(1400, {
      mount: async (_m: string, _id: string, o: any) => { const cell = 'p' + ++n, w = o.place.maxWidth || 1400; cells.set(cell, w); if (o.place.maxWidth) rooms.push(w); return { cell, had: 1400, region: { x: 0, y: 0, width: w, height: 40 } }; },
      unmount: () => {}, cell: (c: string) => doc(cells.get(c)!),
    }, false);
    await until(() => rooms.length && !p.root.querySelector('[data-page-loading]') && p.root.querySelector('[data-frame=base][data-state=ready]'));
    await wait(400);
    const before = rooms.length, wide = rooms[before - 1];
    const frame = () => p.root.querySelector('[data-frame=base]') as HTMLElement;
    ([...p.root.querySelectorAll('button')].find((b) => b.getAttribute('aria-label')?.startsWith('Comment')) as HTMLElement).click();
    await wait(50);
    frame().dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: wide / 2 + 50, clientY: 20 }));
    await until(() => p.root.querySelector('textarea'));
    type(p.root.querySelector('textarea')!, 'Bigger');
    await wait(50);
    ([...p.root.querySelectorAll('button')].find((b) => b.textContent === 'Add comment') as HTMLElement).click();
    const pin = () => p.root.querySelector('[data-page-pin] > *') as HTMLElement | null;
    const across = () => parseFloat(pin()!.style.left) - parseFloat(frame().style.left);
    await until(pin);
    const was = across();
    resize(1000);
    await until(() => rooms.length > before && p.root.querySelector('[data-frame=base][data-state=ready]'));
    await wait(50);
    const now = rooms[rooms.length - 1];
    expect(now).toBeLessThan(wide);
    // as much as the button moved
    expect(Math.abs(across() - was - (now - wide) / 2)).toBeLessThanOrEqual(1);
    for (const c of commentsStore.list()) await commentsStore.drop(c.id);
    p.close();
  });
  it('a text written in the playground while the cases are drawn at a new width never mounts a case twice at once', async () => {
    width = 1500;
    const { p, log, most } = await busy();
    log.slow.a = 600;
    const at = log.started.a;
    resize(1000);
    await until(() => log.started.a > at);
    type(p.root.querySelector('input[data-play="children"]')!, 'Save');
    await until(() => log.started.a > at + 1 && !p.root.querySelector('[data-state=building]'));
    expect(most.a).toBe(1);
    p.close();
  });
  it('a change of size while the playground\'s text is being drawn waits for it', async () => {
    width = 1500;
    const { p, log } = await busy();
    log.slow.b = 1200;
    const at = { ...log.started };
    type(p.root.querySelector('input[data-play="children"]')!, 'Save');
    await until(() => log.started.b > at.b && log.started.a > at.a);
    resize(1000);
    await wait(500);
    expect(log.started.a).toBe(at.a + 1);
    await until(() => log.started.a === at.a + 2 && !p.root.querySelector('[data-state=building]'));
    p.close();
  });
});

// a page with two cases that fill the column besides the main one, and a text in the playground; what it mounts, how slow
async function busy() {
  const log = { started: { base: 0, a: 0, b: 0 } as Record<string, number>, slow: {} as Record<string, number>, fails: {} as Record<string, boolean>, last: {} as Record<string, string> }, going: Record<string, number> = {}, most: Record<string, number> = {}, live: Record<string, string[]> = {}, idOf = new Map<string, string>(), frames = new Map<string, HTMLIFrameElement>();
  let n = 0;
  const one = (id: string) => ({ id, family: 'reference', label: id, width: null, ref: id === 'base', place: { section: id === 'base' ? 'reference' : 'variants', title: id === 'base' ? { key: 'battery.reference' } : { text: 'Kinds' }, col: id === 'base' ? {} : { text: id } } });
  const p = await page(1400, {
    variants: () => ['base', 'a', 'b'].map(one), play: () => ({ ok: true }), setPageContent: () => {}, setPageText: () => {},
    playProps: () => [{ prop: 'children', kind: 'content', values: [], current: 0, def: null, generic: false }],
    mount: async (_m: string, id: string, o: any) => {
      const cell = 'b' + ++n;
      if (o.place.maxWidth) { log.started[id] = (log.started[id] || 0) + 1; going[id] = (going[id] || 0) + 1; most[id] = Math.max(most[id] || 0, going[id]); }
      const frame = document.createElement('iframe'); frame.dataset.cell = cell; frames.set(cell, frame); if (o.place.maxWidth) log.last[id] = cell;
      o.place.container.appendChild(frame);
      if (log.slow[id]) await wait(log.slow[id]);
      if (o.place.maxWidth) { going[id]--; idOf.set(cell, id); (live[id] ||= []).push(cell); }
      if (log.fails[id]) return { cell, errors: [{ kind: 'render', msg: 'no' }] };
      return { cell, had: 1400, region: { x: 0, y: 0, width: Math.min(1400, o.place.maxWidth || 1400), height: 40 } };
    },
    cell: (c: string) => ({ iframe: frames.get(c), doc: document, content: document.createElement('div') }),
    unmount: (c: string) => { frames.get(c)?.remove(); const id = idOf.get(c); if (id) live[id] = live[id].filter((x) => x !== c); },
  }, false);
  await until(() => p.root.querySelectorAll('[data-frame][data-state=ready]').length === 3 && !p.root.querySelector('[data-page-loading]'));
  await wait(400);
  return { p, log, most, live };
}
