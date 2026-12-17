// @vitest-environment jsdom
// Double-clicking a component inside a case opens the app's own one, even before the pick comes back
// (AvatarFallback opened Radix's).
import * as ReactDOMClient from 'react-dom/client';
import { act } from 'react';
import { describe, expect, it } from 'vitest';
import { BatteryScreen } from '../canvas/BatteryScreen';

(globalThis as any).requestAnimationFrame = (f: FrameRequestCallback) => setTimeout(() => f(performance.now()), 4);
(globalThis as any).ResizeObserver ||= class { observe() {} unobserve() {} disconnect() {} };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));


describe('going into a component inside a case', () => {
  it('waits for the pick: the app\'s component, not the library one the pointer hit first', async () => {
    const element = document.createElement('div'); document.body.appendChild(element);
    const shadow = element.attachShadow({ mode: 'open' });
    const root = document.createElement('div'); const portal = document.createElement('div'); shadow.append(root, portal);
    const host = { element, shadow, root, portal, setTheme() {}, theme: () => 'light' as const, raise() {}, destroy() {} };
    let release: (v: unknown) => void = () => {};
    const variants = [{ id: 'base', family: 'reference', label: 'base', width: null, ref: true, place: { section: 'reference', title: { key: 'battery.reference' }, col: {} } }];
    const runtime = {
      discover: async () => ({ pending: false }), propsInfo: () => ({ typed: true, unread: false, omitted: [] }), variants: () => variants,
      playProps: () => [], tests: () => [], examples: async () => ({ examples: [], more: 0, notDrawn: 0 }), doc: async () => null,
      mount: async () => ({ cell: 'c1', region: { x: 0, y: 0, width: 100, height: 40 } }), unmount: () => {},
      cell: () => ({ doc: { elementFromPoint: () => null }, content: document.createElement('div') }), compareCells: () => ({ equal: false }),
      // the pointer hits the library's piece first; the pick (reading files) says the app's wrapper around it
      componentAt: () => ({ name: 'AvatarFallback', isRoot: false, path: 'lib', rect: { x: 0, y: 0, width: 10, height: 10 } }),
      componentPick: () => new Promise((r) => { release = () => r({ name: 'AvatarFallback', isRoot: false, path: 'app', rect: { x: 0, y: 0, width: 10, height: 10 } }); }),
      originalAt: (_m: string, path: string) => ({ path }),
    };
    const went: unknown[] = [];
    const r = ReactDOMClient.createRoot(host.root);
    await act(async () => { r.render(<BatteryScreen host={host as any} runtime={runtime} onClose={() => {}} onGoTo={(f) => went.push(f)} input={{ momentId: 'm1', name: 'RecentSales', file: 'src/sales.tsx', chain: ['RecentSales'], viewport: { width: 800, height: 600 } }} />); });
    for (let i = 0; i < 50 && !host.root.querySelector('[data-frame][data-state=ready]'); i++) await act(async () => { await wait(20); });
    const frame = host.root.querySelector('[data-frame][data-state=ready]') as HTMLElement;
    await act(async () => { frame.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 5, clientY: 5 })); });
    // the double click comes before the pick
    await act(async () => { frame.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 5, clientY: 5 })); await wait(10); });
    expect(went).toEqual([]);
    await act(async () => { release(null); await wait(10); });
    expect(went).toEqual([{ path: 'app' }]);
    r.unmount();
  });
});
