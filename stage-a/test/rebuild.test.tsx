// @vitest-environment jsdom
// The battery builds every case, then builds them again when the types arrive. React runs the screen's
// effect twice in development: two runs built the same cases at once and left extra cells mounted. Only
// the last run builds, and one cell per case stays.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { BatteryScreen } from '../canvas/BatteryScreen';

(globalThis as any).requestAnimationFrame = (f: FrameRequestCallback) => setTimeout(() => f(performance.now()), 4);
(globalThis as any).ResizeObserver ||= class { observe() {} unobserve() {} disconnect() {} };

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function fakeRuntime() {
  let n = 0;
  const live = new Map<string, string>(); // cell -> case id
  const place = (id: string) => (id === 'base' ? { section: 'reference', title: { key: 'battery.reference' }, col: {} } : { section: 'prop:tone', title: { text: 'tone' }, col: { text: id } });
  const variants = ['base', 'a', 'b', 'c'].map((id) => ({ id, family: 'style', label: id, width: null, ref: id === 'base', place: place(id) }));
  let calls = 0;
  return {
    live,
    discover: async () => { await wait(5); return { pending: true }; },
    propsInfo: () => ({ typed: false, unread: false, omitted: [] }),
    // the types reorder the cases (the type's order, not the source's)
    variants: () => (++calls > 1 ? [variants[0], variants[3], variants[2], variants[1]] : variants),
    tests: () => [],
    // the first case of each build is slow, so a rebuild starts while it is still mounting
    mount: async (_m: string, id: string) => { const cell = 'c' + ++n; await wait(id === 'a' ? 60 : 5); live.set(cell, id); return { cell, region: { x: 0, y: 0, width: 100, height: 40 } }; },
    unmount: (cell: string) => { live.delete(cell); },
    cell: () => undefined,
    signature: () => ({}),
    compareToSignature: () => ({ equal: false }),
    compareCells: () => ({ equal: false }),
    typedLater: async () => { await wait(20); return 'cases'; },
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

describe('rebuilding the battery', () => {
  it('two runs build the same cases: the last one wins and one cell per case stays', async () => {
    const runtime = fakeRuntime();
    const host = fakeHost();
    const r = createRoot(host.root);
    r.render(<StrictMode><BatteryScreen host={host as any} runtime={runtime} onClose={() => {}}
        input={{ momentId: 'm1', name: 'Chip', file: null, chain: [], viewport: { width: 800, height: 600 } }} /></StrictMode>);
    // the first build, the types, the rebuild: waited for (up to 5 s), not a fixed time; then a moment more, so a
    // late cell of the first run would show up
    const done = () => [...runtime.live.values()].sort().join() === 'a,b,base,c';
    for (let i = 0; i < 100 && !done(); i++) await wait(50);
    await wait(200);
    const ids = [...runtime.live.values()].sort();
    expect(ids).toEqual(['a', 'b', 'base', 'c']);
    r.unmount();
  });
});

describe('a rebuild that reorders the cases', () => {
  it('moves no frame in the DOM (a moved iframe reloads blank)', async () => {
    const runtime = fakeRuntime();
    const host = fakeHost();
    const moved: string[] = [];
    const r = createRoot(host.root);
    r.render(<BatteryScreen host={host as any} runtime={runtime} onClose={() => {}}
      input={{ momentId: 'm2', name: 'Chip', file: null, chain: [], viewport: { width: 800, height: 600 } }} />);
    // a frame node removed and still in the page at the end was moved
    const removed = new Set<Element>();
    const mo = new MutationObserver((rs) => { for (const x of rs) for (const n of x.removedNodes) if ((n as HTMLElement).dataset?.frame) removed.add(n as Element); });
    mo.observe(host.root, { childList: true, subtree: true });
    await wait(900);
    mo.disconnect();
    for (const n of removed) if (n.isConnected) moved.push((n as HTMLElement).dataset.frame!);
    expect(moved).toEqual([]);
    r.unmount();
  });
});

describe('the cases and the Examples', () => {
  it('the cases are built while the Examples are still being read, every one on its own, and the Examples come after', async () => {
    const runtime: any = fakeRuntime();
    const opts: any[] = [];
    const mount = runtime.mount;
    runtime.mount = (m: string, id: string, o: any) => { opts.push(o); return mount(m, id); };
    let answer: (x: any) => void = () => {};
    runtime.examples = () => new Promise((r) => { answer = r; });
    runtime.discover = async () => ({ pending: false });
    const host = fakeHost();
    const r = createRoot(host.root);
    r.render(<BatteryScreen host={host as any} runtime={runtime} onClose={() => {}}
      input={{ momentId: 'm3', name: 'Chip', file: null, defFile: '/src/chip.tsx', chain: [], viewport: { width: 800, height: 600 } }} />);
    await wait(300);
    expect([...runtime.live.values()].sort()).toEqual(['a', 'b', 'base', 'c']);
    expect(opts.every((o) => o.isolated === true)).toBe(true);
    answer({ examples: [{ id: 'ex-01', family: 'other', label: 'used in Bar', width: null, ref: false, place: { section: 'examples', title: { key: 'battery.examples' }, col: { text: 'Bar', id: 'ex-01' } } }], more: 0, notDrawn: 0 });
    await wait(300);
    expect([...runtime.live.values()]).toContain('ex-01');
    r.unmount();
  });
});

describe('types that only change the notes', () => {
  it('rebuild the note of the props left out while the page is open', async () => {
    const runtime: any = fakeRuntime();
    let typed = false, variantsAfter = 0;
    const v0 = runtime.variants;
    runtime.variants = (...a: any[]) => { if (typed) variantsAfter++; return v0(...a); };
    runtime.typedLater = async () => { await wait(20); typed = true; return 'notes'; };
    const host = fakeHost();
    const r = createRoot(host.root);
    r.render(<BatteryScreen host={host as any} runtime={runtime} onClose={() => {}}
      input={{ momentId: 'm3', name: 'Chip', file: null, chain: [], viewport: { width: 800, height: 600 } }} />);
    await wait(800);
    expect(variantsAfter).toBeGreaterThan(0);
    r.unmount();
  });
});

describe('the end of the page', () => {
  it('names every prop with no case the designer can ask for, with its reason (none with nothing to do)', async () => {
    const runtime: any = fakeRuntime();
    runtime.discover = async () => ({ pending: false });
    runtime.propsInfo = () => ({ typed: true, unread: false, omitted: [{ prop: 'startIcon', reason: 'no-sample' }, { prop: 'onClick', reason: 'behaviour' }] });
    const host = fakeHost();
    const r = createRoot(host.root);
    r.render(<BatteryScreen host={host as any} runtime={runtime} onClose={() => {}}
      input={{ momentId: 'm9', name: 'Chip', file: null, chain: [], viewport: { width: 800, height: 600 } }} />);
    await wait(400);
    const footer = [...host.root.querySelectorAll('[data-kind="footer"]')].map((e) => e.textContent).join('\n');
    // in words, as the sections say it
    expect(footer).toMatch(/Start icon/);
    expect(footer).not.toMatch(/onClick/);
    r.unmount();
  });
});

describe('a main prop whose values look the same', () => {
  it('is searched for what it needs on its first column (its values are rows, the states columns)', async () => {
    const runtime: any = fakeRuntime();
    runtime.discover = async () => ({ pending: false });
    const grid = (id: string, row: string, col: string) => ({ id, family: 'style', label: id, width: null, ref: false, place: { section: 'prop:tone', title: { text: 'tone' }, row, col: { key: col } } });
    runtime.variants = () => [{ id: 'base', family: 'reference', label: 'base', width: null, ref: true, place: { section: 'reference', title: { key: 'battery.reference' }, col: {} } },
      grid('a', 'red', 'state.rest'), grid('a-h', 'red', 'state.hover'), grid('b', 'blue', 'state.rest'), grid('b-h', 'blue', 'state.hover'),
      grid('c', 'green', 'state.rest'), grid('c-h', 'green', 'state.hover')];
    runtime.compareCells = () => ({ equal: true });
    const asked: any[] = [];
    runtime.revealWith = async (_m: string, prop: string, ids: string[]) => { asked.push([prop, ids]); return null; };
    const host = fakeHost();
    const r = createRoot(host.root);
    r.render(<BatteryScreen host={host as any} runtime={runtime} onClose={() => {}}
      input={{ momentId: 'm10', name: 'Chip', file: null, chain: [], viewport: { width: 800, height: 600 } }} />);
    await wait(500);
    // all its values, not only two
    expect(asked).toEqual([['tone', ['a', 'b', 'c']]]);
    r.unmount();
  });
});

describe('the order of the built page', () => {
  it('puts the Examples after every variant, also when the page is built again with them known', async () => {
    const runtime: any = fakeRuntime();
    runtime.discover = async () => ({ pending: true });
    runtime.examples = async () => ({ examples: [{ id: 'ex-01', family: 'other', label: 'used in Bar', width: null, ref: false, place: { section: 'examples', title: { key: 'battery.examples' }, col: { text: 'Bar', id: 'ex-01' } } }], more: 0, notDrawn: 0 });
    // the types arrive after the Examples: the page is built again with both
    runtime.typedLater = async () => { await wait(400); return 'cases'; };
    const host = fakeHost();
    const r = createRoot(host.root);
    r.render(<BatteryScreen host={host as any} runtime={runtime} onClose={() => {}}
      input={{ momentId: 'm11', name: 'Chip', file: null, defFile: '/src/chip.tsx', chain: [], viewport: { width: 800, height: 600 } }} />);
    await wait(1200);
    const top = (id: string) => parseFloat((host.root.querySelector(`[data-frame="${id}"]`) as HTMLElement).style.top);
    for (const id of ['base', 'a', 'b', 'c']) expect(top('ex-01')).toBeGreaterThan(top(id));
    r.unmount();
  });
});

describe('a case prune could not draw', () => {
  it('keeps room for its line of text (at least 200 wide), never a narrow block', async () => {
    const runtime: any = fakeRuntime();
    runtime.discover = async () => ({ pending: false });
    const mount = runtime.mount;
    runtime.mount = async (m: string, id: string) => { if (id === 'b') throw new Error('nope'); return mount(m, id); };
    const host = fakeHost();
    const r = createRoot(host.root);
    r.render(<BatteryScreen host={host as any} runtime={runtime} onClose={() => {}}
      input={{ momentId: 'm12', name: 'Chip', file: null, chain: [], viewport: { width: 800, height: 600 } }} />);
    await wait(400);
    const f = host.root.querySelector('[data-frame="b"]') as HTMLElement;
    expect(f.dataset.state).toBe('unavailable');
    expect(parseFloat(f.style.width)).toBeGreaterThanOrEqual(200);
    r.unmount();
  });
});

describe('the «+» at the end of the page', () => {
  it('is one button whose menu asks the agent for a variant or a text section', async () => {
    const runtime: any = fakeRuntime();
    runtime.discover = async () => ({ pending: false });
    const host = fakeHost();
    const r = createRoot(host.root);
    r.render(<BatteryScreen host={host as any} runtime={runtime} onClose={() => {}}
      input={{ momentId: 'm13', name: 'Chip', file: null, chain: [], viewport: { width: 800, height: 600 } }} />);
    await wait(300);
    const adds = [...host.root.querySelectorAll('button')].filter((b) => b.getAttribute('aria-label') === 'Add');
    expect(adds).toHaveLength(1);
    expect([...host.root.querySelectorAll('button')].some((b) => /Add variant|Add text section/.test(b.textContent || ''))).toBe(false);
    adds[0].focus();
    adds[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await wait(50);
    const items = [...host.shadow.querySelectorAll('[role="menuitem"]'), ...document.querySelectorAll('[role="menuitem"]')].map((x) => x.textContent);
    expect(items).toEqual(['Variant', 'Text section']);
    r.unmount();
  });
});
