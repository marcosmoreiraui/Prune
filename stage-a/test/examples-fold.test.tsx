// @vitest-environment jsdom
// Once drawn, an Example that looks like the main one is counted with those, and one that, on its own, draws nothing
// (a class hides it) is counted with that reason: neither is shown.
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { BatteryScreen } from '../canvas/BatteryScreen';

(globalThis as any).requestAnimationFrame = (f: FrameRequestCallback) => setTimeout(() => f(performance.now()), 4);
(globalThis as any).ResizeObserver ||= class { observe() {} unobserve() {} disconnect() {} };

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function fakeRuntime(examples: () => Promise<any>, drawn: (id: string) => any = () => ({ x: 0, y: 0, width: 100, height: 40 })) {
  let n = 0;
  const live = new Map<string, string>();
  const place = (id: string) => (id === 'base' ? { section: 'reference', title: { key: 'battery.reference' }, col: {} } : { section: 'prop:tone', title: { text: 'tone' }, col: { text: id } });
  const variants = ['base', 'a', 'b'].map((id) => ({ id, family: 'style', label: id, width: null, ref: id === 'base', place: place(id) }));
  return {
    live,
    examples,
    discover: async () => ({ pending: false }),
    propsInfo: () => ({ typed: false, unread: false, omitted: [] }),
    variants: () => variants,
    tests: () => [],
    mount: async (_m: string, id: string) => { const cell = 'c' + ++n; await wait(5); live.set(cell, id); return { cell, region: drawn(id), errors: [] }; },
    unmount: (cell: string) => { live.delete(cell); },
    cell: () => undefined,
    signature: () => ({}),
    compareToSignature: () => ({ equal: false }),
    compareCells: (a: string, b: string) => ({ equal: live.get(a) === 'base' && live.get(b) === 'ex-01' }),
    typedLater: async () => null,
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

describe('Examples once drawn', () => {
  it('one like the main example and one that draws nothing on its own are counted, not shown', async () => {
    // waits share one budget of 4 s (vitest stops a test at 5 s): if the fold breaks, the assertions say so
    const ex = (id: string, text: string) => ({ id, family: 'other', label: text, width: null, ref: false, place: { section: 'examples', title: { key: 'battery.examples' }, col: { text, id } }, where: [{ file: 'a.tsx', line: 1 }, { file: 'b.tsx', line: 2 }] });
    const runtime = fakeRuntime(async () => ({ examples: [ex('ex-01', 'Same'), ex('ex-02', 'Hidden'), ex('ex-03', 'Other')], more: 0, notDrawn: 0, sameAsMain: 0, failed: null, unread: null }),
      (id) => (id === 'ex-02' ? null : { x: 0, y: 0, width: 100, height: 40 }));
    const host = fakeHost();
    const r = createRoot(host.root);
    r.render(<BatteryScreen host={host as any} runtime={runtime as any} onClose={() => {}}
      input={{ momentId: 'm-fold', name: 'Chip', file: null, chain: [], viewport: { width: 800, height: 600 } }} />);
    let budget = 80;
    while (budget-- > 0 && ![...runtime.live.values()].includes('ex-03')) await wait(50);
    while (budget-- > 0 && [...runtime.live.values()].includes('ex-01')) await wait(50);
    // and the last lines drawn with the count (React commits them after the frames)
    while (budget-- > 0 && !(host.root.textContent || '').includes('show nothing on')) await wait(50);
    expect([...runtime.live.values()]).toContain('ex-03');
    expect([...runtime.live.values()]).not.toContain('ex-01');
    const text = host.root.textContent || '';
    expect(text).toContain('2 more uses look like the one at the top');
    expect(text).toContain('2 uses show nothing on their own');
    // every column label carries its whole text as a title (the cut one shows whole on hover)
    const other = [...host.root.querySelectorAll('[data-kind="col"]')].find((e) => (e.textContent || '').includes('Other'));
    expect(other?.getAttribute('title')).toBe('Other');
    r.unmount();
  });
});

describe('Examples when the types arrive after the first build', () => {
  it('are grouped again and the page shows the new ones (BatteryScreen regroup)', async () => {
    const ex = (id: string, text: string) => ({ id, family: 'other', label: text, width: null, ref: false, place: { section: 'examples', title: { key: 'battery.examples' }, col: { text, id } }, where: [{ file: 'a.tsx', line: 1 }] });
    let calls = 0;
    const runtime: any = fakeRuntime(async () => (++calls === 1
      ? { examples: [ex('ex-05', 'Before types')], more: 0, notDrawn: 0, failed: null, unread: null }
      : { examples: [ex('ex-05', 'After types'), ex('ex-06', 'Also')], more: 0, notDrawn: 0, failed: null, unread: null }));
    // (not ex-01: this file's fake runtime makes ex-01 look like the main example, folded on purpose above)
    runtime.discover = async () => ({ pending: true });
    runtime.typedLater = async () => { await wait(100); return 'cases'; };
    const host = fakeHost();
    const r = createRoot(host.root);
    r.render(<BatteryScreen host={host as any} runtime={runtime} onClose={() => {}}
      input={{ momentId: 'm-regroup', name: 'Chip', file: null, chain: [], viewport: { width: 800, height: 600 } }} />);
    let budget = 80;
    while (budget-- > 0 && !(host.root.textContent || '').includes('After types')) await wait(50);
    expect(calls).toBe(2);
    expect(host.root.textContent).toContain('After types');
    expect(host.root.textContent).not.toContain('Before types');
    r.unmount();
  });
});
