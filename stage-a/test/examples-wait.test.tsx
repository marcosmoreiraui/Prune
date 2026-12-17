// @vitest-environment jsdom
// The page builds its own cases without waiting for the Examples: reading them from the app's code
// (`/usages`) can take long or fail, and the component's cases are drawn all the same.
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { BatteryScreen } from '../canvas/BatteryScreen';

(globalThis as any).requestAnimationFrame = (f: FrameRequestCallback) => setTimeout(() => f(performance.now()), 4);
(globalThis as any).ResizeObserver ||= class { observe() {} unobserve() {} disconnect() {} };

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function fakeRuntime(examples: () => Promise<any>) {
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
    mount: async (_m: string, id: string) => { const cell = 'c' + ++n; await wait(5); live.set(cell, id); return { cell, region: { x: 0, y: 0, width: 100, height: 40 } }; },
    unmount: (cell: string) => { live.delete(cell); },
    cell: () => undefined,
    signature: () => ({}),
    compareToSignature: () => ({ equal: false }),
    compareCells: () => ({ equal: false }),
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

describe('the cases do not wait for the Examples', () => {
  for (const [what, examples] of [
    ['never answer', () => new Promise(() => {})],
    ['fail', () => Promise.reject(new Error('usages failed'))],
  ] as const) {
    it(`are built when the Examples ${what}`, async () => {
      const runtime = fakeRuntime(examples);
      const r = createRoot(fakeHost().root);
      r.render(<BatteryScreen host={fakeHost() as any} runtime={runtime} onClose={() => {}}
        input={{ momentId: 'm-' + what, name: 'Chip', file: null, chain: [], viewport: { width: 800, height: 600 } }} />);
      // the cases come without the Examples: wait for them (up to 5 s), not for a fixed time
      for (let i = 0; i < 100 && runtime.live.size < 3; i++) await wait(50);
      expect([...runtime.live.values()].sort()).toEqual(['a', 'b', 'base']);
      r.unmount();
    });
  }
});
