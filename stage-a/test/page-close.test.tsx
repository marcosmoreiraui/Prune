// @vitest-environment jsdom
// Closing a component's page closes every replica it made: one left open keeps the safety net on, and the app's own
// writes stay stopped until a reload.
import * as ReactDOMClient from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { BatteryScreen } from '../canvas/BatteryScreen';

(globalThis as any).requestAnimationFrame = (f: FrameRequestCallback) => setTimeout(() => f(performance.now()), 4);
(globalThis as any).ResizeObserver ||= class { observe() {} unobserve() {} disconnect() {} };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (f: () => unknown) => { for (let i = 0; i < 100 && !f(); i++) await wait(20); expect(f()).toBeTruthy(); };

type Mount = (cell: string, id: string, opts: any) => Promise<any>;
/** a runtime that counts the replicas open; `how` decides when each one is drawn */
function page(how: Mount) {
  const open = new Set<string>();
  let n = 0, told = 0;
  const variants = [
    { id: 'base', family: 'reference', label: 'base', width: null, ref: true, place: { section: 'reference', title: { key: 'battery.reference' }, col: {} } },
    { id: 'md-01', family: 'other', label: 'Big', width: null, ref: false, place: { section: 'doc:0', title: { text: 'Sizes' }, col: { text: 'Big', id: 'md-01' } } },
  ];
  const runtime = {
    discover: async () => ({ pending: false }), propsInfo: () => ({ typed: true, unread: false, omitted: [] }), variants: () => variants,
    playProps: () => [], tests: () => [], examples: async () => ({ examples: [], more: 0, notDrawn: 0 }), doc: async () => null,
    // a mount that fails leaves nothing open (runtime/replica.ts)
    mount: async (_m: string, id: string, opts: any) => { const cell = 'c' + ++n; const r = await how(cell, id, opts); open.add(cell); return r; },
    unmount: (c: string) => { open.delete(c); },
    closeDetached: () => { told++; },
    cell: () => ({ doc: { elementFromPoint: () => null }, content: document.createElement('div') }),
    compareCells: () => ({ equal: false }), docColors: () => [], componentAt: () => null, originalAt: () => null,
  };
  const element = document.createElement('div'); document.body.appendChild(element);
  const shadow = element.attachShadow({ mode: 'open' });
  const root = document.createElement('div'), portal = document.createElement('div'); shadow.append(root, portal);
  const host = { element, shadow, root, portal, setTheme() {}, theme: () => 'light' as const, raise() {}, destroy() {} };
  const r = ReactDOMClient.createRoot(root);
  r.render(<BatteryScreen host={host as any} runtime={runtime as any} onClose={() => {}} input={{ momentId: 'close' + Math.random(), name: 'Button', file: 'src/Button.tsx', chain: ['Button'], viewport: { width: 800, height: 600 } } as any} />);
  return { open, root, told: () => told, close: () => r.unmount() };
}
const drawn = (cell: string) => ({ cell, region: { x: 0, y: 0, width: 100, height: 40 } });

describe('a page closed', () => {
  it('closes a case drawn just before, not on the page yet', async () => {
    let finish: (() => void) | null = null;
    const p = page((cell, id) => (id === 'md-01' ? new Promise((r) => { finish = () => r(drawn(cell)); }) : Promise.resolve(drawn(cell))));
    await until(() => finish);
    await wait(30);
    finish!();
    // the page has the replica (its mount answered) and React has not drawn the page again
    for (let i = 0; i < 20; i++) await Promise.resolve();
    expect(p.open.size).toBe(2);
    p.close();
    await wait(50);
    expect([...p.open]).toEqual([]);
    // the ones still mounting have no id here: the runtime is told the page closed
    expect(p.told()).toBe(1);
  });

  it('closes the other theme of the theme check when one of the two is not drawn', async () => {
    let dark = '';
    const p = page(async (cell, _id, opts) => {
      if (opts.theme === 'light') throw new Error('closed while mounting');
      if (opts.theme === 'dark') { await wait(40); dark = cell; }
      return drawn(cell);
    });
    await until(() => dark);
    await wait(30);
    expect(p.open.has(dark)).toBe(false);
    p.close();
    await wait(50);
    expect([...p.open]).toEqual([]);
  });
});
