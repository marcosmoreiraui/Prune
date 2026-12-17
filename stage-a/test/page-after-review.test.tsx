// @vitest-environment jsdom
// The component page: the «+»'s box keeps
// the focus and Esc closes only it, a case's comment box says the case in words and stays above the dock, a pin opens its
// card, the page's pins hide, «Copy as Markdown» copies the ones to do, a case prune couldn't draw does not stretch its
// row, two props that show the same are one section, the component's own props are not shown, the .md's sections read
// as text with their names, and the Examples keep their place on the bar.
import * as ReactDOMClient from 'react-dom/client';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BatteryScreen } from '../canvas/BatteryScreen';
import { commentsStore, placeOf } from '../canvas/comments';

(globalThis as any).requestAnimationFrame = (f: FrameRequestCallback) => setTimeout(() => f(performance.now()), 4);
(globalThis as any).ResizeObserver ||= class { observe() {} unobserve() {} disconnect() {} };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

type V = { id: string; place: any };
const v = (id: string, section: string, title: any, col: any, extra: any = {}): V => ({ id, place: { section, title, col, ...extra } });
const base: V = { id: 'base', place: { section: 'reference', title: { key: 'battery.reference' }, col: {} } };
function fakeRuntime(o: { variants?: V[]; play?: any[]; doc?: any; examples?: () => Promise<any>; equal?: (a: string, b: string) => boolean; failing?: string[]; heights?: Record<string, number> } = {}) {
  let n = 0;
  const cases = [base, ...(o.variants || [])].map((x) => ({ family: 'style', label: x.id, width: null, ref: x.id === 'base', ...x }));
  const content = document.createElement('div');
  content.appendChild(document.createElement('span'));
  return {
    discover: async () => ({ pending: false }),
    propsInfo: () => ({ typed: true, unread: false, omitted: [] }),
    variants: () => cases,
    playProps: () => o.play || [],
    tests: () => [],
    examples: o.examples || (async () => ({ examples: [], more: 0, notDrawn: 0 })),
    doc: async () => o.doc || null,
    mount: async (_m: string, id: string, opts: any) => {
      const h = (o.heights || {})[id] ?? 12;
      if (opts && opts.theme) return { cell: 'theme-' + opts.theme + ++n, region: { x: 0, y: 0, width: 80, height: h } };
      return (o.failing || []).includes(id) ? { cell: 'cell:' + id, errors: [{ kind: 'render', msg: 'x' }], region: { x: 0, y: 0, width: 80, height: 4 } } : { cell: 'cell:' + id, region: { x: 0, y: 0, width: 80, height: h } };
    },
    unmount: () => {},
    cell: () => ({ doc: { elementFromPoint: () => null }, content }),
    compareCells: (a: string, b: string) => ({ equal: o.equal ? o.equal(a, b) : false }),
    revealWith: async () => null,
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
const mounted: (() => void)[] = [];
afterEach(() => { for (const u of mounted.splice(0)) act(() => u()); });
async function open(runtime: any, id: string, onClose = () => {}, input: any = {}) {
  const host = fakeHost();
  const r = ReactDOMClient.createRoot(host.root);
  (window as any).__prune = {};
  const inp = { momentId: id, name: 'Button', file: 'src/Button.tsx', defFile: 'src/Button.tsx', chain: ['Button'], viewport: { width: 800, height: 600 }, ...input };
  await act(async () => { r.render(<BatteryScreen host={host as any} runtime={runtime} onClose={onClose} input={inp} />); });
  for (let i = 0; i < 150 && (window as any).__prune.revealing !== false; i++) await act(async () => { await wait(20); });
  await act(async () => { await wait(30); });
  mounted.push(() => r.unmount());
  return { host, input: inp };
}
const titles = (host: { root: HTMLElement }) => [...host.root.querySelectorAll('[data-kind="section"]')].map((s) => s.firstElementChild!.textContent);
const active = (host: { shadow: ShadowRoot }) => host.shadow.activeElement;
const key = (el: Element, k: string) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, composed: true }));

describe('the «+» on the page', () => {
  it('leaves the focus in the request box (not on the «+»), and Esc closes only the box', async () => {
    const onClose = vi.fn();
    const { host } = await open(fakeRuntime(), 'ar1', onClose);
    const add = [...host.root.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Add')!;
    add.focus();
    await act(async () => { key(add, 'Enter'); await wait(30); });
    const item = [...host.shadow.querySelectorAll('[role="menuitem"]'), ...document.querySelectorAll('[role="menuitem"]')].find((x) => x.textContent === 'Variant') as HTMLElement;
    // as in a browser: the click's update and its effects run at once (the box takes the focus), then Radix gives the
    // focus back after a timeout; outside act, so nothing waits to the end. (jsdom does not run Radix's onItemLeave, which
    // in Chromium took the focus back into the closing menu before it went to the «+»: that was measured on Ant's Button
    // page; this checks the box keeps it)
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = false;
    try { item.click(); await wait(60); } finally { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; }
    await act(async () => { await wait(5); });
    const box = host.root.querySelector('textarea')!;
    expect(box).toBeTruthy();
    expect(active(host)).toBe(box);
    // Esc in the box: the box closes, the page stays
    await act(async () => { key(box, 'Escape'); await wait(10); });
    expect(host.root.querySelector('textarea')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });
  it('closes the box first when Esc reaches the page with the box open (its focus elsewhere)', async () => {
    const onClose = vi.fn();
    const { host } = await open(fakeRuntime(), 'ar1b', onClose);
    const add = [...host.root.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Add')!;
    add.focus();
    await act(async () => { key(add, 'Enter'); await wait(30); });
    const item = [...host.shadow.querySelectorAll('[role="menuitem"]'), ...document.querySelectorAll('[role="menuitem"]')].find((x) => x.textContent === 'Variant') as HTMLElement;
    await act(async () => { item.click(); await wait(60); });
    const view = host.root.querySelector('[data-tool]') as HTMLElement;
    await act(async () => { key(view, 'Escape'); await wait(10); });
    expect(host.root.querySelector('textarea')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => { key(view, 'Escape'); await wait(10); });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('a comment on a case', () => {
  it('says the case in words, not the code\'s chain, and opens above the dock when it would cover it', async () => {
    const rt = fakeRuntime({ variants: [v('opt-a', 'prop:loadingPosition', { text: 'loadingPosition' }, { text: 'start' }), v('opt-b', 'prop:loadingPosition', { text: 'loadingPosition' }, { text: 'end' })] });
    const { host } = await open(rt, 'ar2');
    expect(titles(host)).toContain('Loading position');
    await act(async () => { key(host.root.querySelector('[data-tool]')!, 'c'); await wait(5); });
    // the dock 100 px under the page's top: a box under the case would pass it
    const dock = host.root.querySelector('[data-page-dock]') as HTMLElement;
    dock.getBoundingClientRect = () => ({ top: 100, left: 0, right: 0, bottom: 152, width: 0, height: 52, x: 0, y: 100, toJSON() {} }) as DOMRect;
    const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) { return this.hasAttribute('data-composer') ? 180 : 0; });
    try {
      const frame = host.root.querySelector('[data-frame="opt-b"]') as HTMLElement;
      await act(async () => { frame.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 10, clientY: 10 })); await wait(10); });
      const composer = host.root.querySelector('[data-composer]') as HTMLElement;
      expect(composer.textContent).toContain('Loading position: end');
      expect(composer.textContent).not.toContain('›');
      const pinY = parseFloat(frame.style.top) + 10;
      // its bottom 8 px above the pin's point, never past the dock
      expect(parseFloat(composer.style.top) + 180).toBeLessThanOrEqual(pinY);
    } finally { height.mockRestore(); }
  });
});

describe('the page\'s pins', () => {
  it('open a card beside the pin with done and delete; hide; and «Copy as Markdown» copies the ones to do', async () => {
    const rt = fakeRuntime({ variants: [v('opt-a', 'prop:tone', { text: 'tone' }, { text: 'a' })] });
    const input = { momentId: 'ar3', name: 'Chip', file: 'src/Chip.tsx', defFile: 'src/Chip.tsx', chain: ['Chip'] };
    const place = placeOf(input);
    const mk = (text: string) => commentsStore.add({ momentId: 'ar3', place, component: 'Chip', file: 'src/Chip.tsx', chain: ['Chip'], selector: '', caseId: 'opt-a', caseLabel: 'Tone · a', change: '', frame: 'opt-a', x: 4, y: 4, text });
    const first = mk('Too dark'), second = mk('Rounder');
    await commentsStore.done(second.id);
    const write = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: write } });
    const { host } = await open(rt, 'ar3', () => {}, input);
    const pins = () => [...host.root.querySelectorAll('[data-page-pin] button')] as HTMLButtonElement[];
    expect(pins()).toHaveLength(2);
    await act(async () => { pins()[0].click(); await wait(10); });
    const card = host.root.querySelector('[data-page-card]') as HTMLElement;
    expect(card.textContent).toContain('Too dark');
    expect(card.querySelector('[data-prune-comment-done]')).toBeTruthy();
    expect(card.querySelector('[data-prune-comment-delete]')).toBeTruthy();
    // Esc closes the card, not the page
    await act(async () => { key(card, 'Escape'); await wait(10); });
    expect(host.root.querySelector('[data-page-card]')).toBeNull();
    // copy: the one to do only
    const copy = [...host.root.querySelectorAll('button')].find((b) => /Copy as Markdown/.test(b.textContent || ''))!;
    await act(async () => { copy.click(); await wait(10); });
    expect(write).toHaveBeenCalledTimes(1);
    const md = (write.mock.calls[0] as unknown as [string])[0];
    expect(md).toContain('Too dark');
    expect(md).not.toContain('Rounder');
    // hide the pins
    const toggle = host.root.querySelector('[data-page-pins-toggle]') as HTMLButtonElement;
    expect(toggle.textContent).toBe('Hide pins');
    await act(async () => { toggle.click(); await wait(10); });
    expect(pins()).toHaveLength(0);
    expect(toggle.textContent).toBe('Show pins');
    void first;
  });
});

describe('the page\'s grid', () => {
  it('keeps a case prune couldn\'t draw to its row\'s height', async () => {
    const rt = fakeRuntime({ variants: [v('opt-a', 'prop:tone', { text: 'tone' }, { text: 'a' }), v('opt-b', 'prop:tone', { text: 'tone' }, { text: 'b' })], failing: ['opt-b'] });
    const { host } = await open(rt, 'ar4');
    const a = host.root.querySelector('[data-frame="opt-a"]') as HTMLElement, b = host.root.querySelector('[data-frame="opt-b"]') as HTMLElement;
    expect(b.getAttribute('data-state')).toBe('unavailable');
    expect(parseFloat(b.style.height)).toBeLessThanOrEqual(parseFloat(a.style.height));
  });
  it('shows once two props whose cases are the same value by value, and names the other beside it', async () => {
    // a case of one prop is the same as the case of the other prop with the same value
    const same = (a: string, b: string) => { const x = /^cell:(pos|place)-(\w+)$/.exec(a), y = /^cell:(pos|place)-(\w+)$/.exec(b); return !!x && !!y && x[1] !== y[1] && x[2] === y[2]; };
    const rt = fakeRuntime({
      variants: [v('pos-start', 'prop:iconPosition', { text: 'iconPosition' }, { text: 'start' }), v('pos-end', 'prop:iconPosition', { text: 'iconPosition' }, { text: 'end' }),
        v('place-start', 'prop:iconPlacement', { text: 'iconPlacement' }, { text: 'start' }), v('place-end', 'prop:iconPlacement', { text: 'iconPlacement' }, { text: 'end' }),
        v('size-start', 'prop:size', { text: 'size' }, { text: 'start' }), v('size-end', 'prop:size', { text: 'size' }, { text: 'end' })],
      equal: same,
    });
    const { host } = await open(rt, 'ar5');
    expect(titles(host)).toEqual(['Icon position', 'Size']);
    const pos = [...host.root.querySelectorAll('[data-kind="section"]')].find((s) => s.firstElementChild!.textContent === 'Icon position')!;
    expect(pos.textContent).toContain('also Icon placement');
    expect((window as any).__prune.playAliases).toEqual({ 'prop:iconPlacement': 'prop:iconPosition' });
  });
  it('has no section or control for a prop the component keeps for itself («_»)', async () => {
    const ctl = (prop: string) => ({ prop, kind: 'values', values: ['a', 'b'], current: 0, def: null, generic: false });
    const rt = fakeRuntime({ variants: [v('skip-a', 'prop:_skipSemantic', { text: '_skipSemantic' }, { text: 'a' }), v('skip-b', 'prop:_skipSemantic', { text: '_skipSemantic' }, { text: 'b' }), v('tone-a', 'prop:tone', { text: 'tone' }, { text: 'a' }), v('tone-b', 'prop:tone', { text: 'tone' }, { text: 'b' })],
      play: [ctl('_skipSemantic'), ctl('tone'), ctl('size')] });
    const { host } = await open(rt, 'ar6');
    expect(titles(host)).toEqual(['Tone']);
    const more = host.root.querySelector('[data-play-more]') as HTMLButtonElement | null;
    if (more) await act(async () => { more.click(); await wait(5); });
    const labels = [...host.root.querySelectorAll('[data-playground] label > span')].map((s) => s.getAttribute('title'));
    expect(labels).not.toContain('_skipSemantic');
    expect(labels).toEqual(expect.arrayContaining(['tone', 'size']));
  });
});

describe('the .md\'s sections and the Examples on the bar', () => {
  it('reads a .md section as text, its name with a capital and told apart from the page\'s section of that name', async () => {
    const rt = fakeRuntime({ variants: [v('opt-a', 'prop:variant', { text: 'variant' }, { text: 'a' }), v('opt-b', 'prop:variant', { text: 'variant' }, { text: 'b' })],
      doc: { description: '', cases: [], sections: [{ id: 'doc:0', title: 'variant', text: '### destructive\nUse with care.' }, { id: 'doc:1', title: 'Usage', text: 'One' }, { id: 'doc:2', title: 'usage', text: 'Two' }] } });
    const { host } = await open(rt, 'ar7');
    expect(titles(host)).toEqual(['Variant', 'Variant (documentation)', 'Usage', 'Usage 2']);
    const heading = host.root.querySelector('[data-heading]')!;
    expect(heading.textContent).toBe('destructive');
    expect(host.root.textContent).not.toContain('###');
  });
  it('keeps the Examples\' place on the bar while the app\'s code is read', async () => {
    let release: (x: any) => void = () => {};
    const ex = { id: 'ex-01', family: 'other', label: 'x', width: null, ref: false, place: { section: 'examples', title: { key: 'battery.examples' }, col: { text: 'Header', id: 'ex-01' } }, where: [{ file: 'a.tsx', line: 1 }] };
    const rt = fakeRuntime({ variants: [v('opt-a', 'prop:tone', { text: 'tone' }, { text: 'a' }), v('opt-b', 'prop:tone', { text: 'tone' }, { text: 'b' })],
      examples: () => new Promise((r) => { release = r; }) });
    const host = fakeHost();
    const r = ReactDOMClient.createRoot(host.root);
    (window as any).__prune = {};
    await act(async () => { r.render(<BatteryScreen host={host as any} runtime={rt} onClose={() => {}} input={{ momentId: 'ar8', name: 'Button', file: null, chain: [], viewport: { width: 800, height: 600 } }} />); });
    for (let i = 0; i < 40 && !host.root.querySelector('nav'); i++) await act(async () => { await wait(10); });
    const links = () => [...host.root.querySelectorAll('nav button')] as HTMLButtonElement[];
    expect(links().map((b) => b.textContent)).toEqual(['Tone', 'Examples']);
    expect(links()[1].disabled).toBe(true);
    await act(async () => { release({ examples: [ex], more: 0, notDrawn: 0 }); await wait(200); });
    expect(links().map((b) => b.textContent)).toEqual(['Tone', 'Examples']);
    expect(links()[1].disabled).toBe(false);
    r.unmount();
  });
});
