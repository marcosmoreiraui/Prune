// @vitest-environment jsdom
// The app's dark theme: the main
// example drawn once more in the other theme prune turns on; when it looks the same, the page says so at the end.
import * as ReactDOMClient from 'react-dom/client';
import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { BatteryScreen } from '../canvas/BatteryScreen';

(globalThis as any).requestAnimationFrame = (f: FrameRequestCallback) => setTimeout(() => f(performance.now()), 4);
(globalThis as any).ResizeObserver ||= class { observe() {} unobserve() {} disconnect() {} };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function fakeRuntime(changes: boolean) {
  let n = 0;
  const live = new Map<string, string[]>();
  const variants = [{ id: 'base', family: 'reference', label: 'base', width: null, ref: true, place: { section: 'reference', title: { key: 'battery.reference' }, col: {} } }];
  return {
    live,
    discover: async () => ({ pending: false }),
    propsInfo: () => ({ typed: true, unread: false, omitted: [] }),
    variants: () => variants,
    playProps: () => [],
    tests: () => [{ id: 'width-375', width: 375 }, { id: 'dark', width: null }],
    examples: async () => ({ examples: [], more: 0, notDrawn: 0 }),
    doc: async () => null,
    mount: async (_m: string, _id: string, opts: any) => { const cell = 'c' + ++n; live.set(cell, opts.theme ? [opts.theme] : []); return { cell, region: { x: 0, y: 0, width: 100, height: 40 } }; },
    unmount: (cell: string) => { live.delete(cell); },
    cell: () => undefined,
    compareCells: () => ({ equal: !changes }),
    docColors: (cell: string) => (live.get(cell)?.includes('dark') && changes ? ['rgb(0, 0, 0)'] : ['rgba(0, 0, 0, 0)']),
    revealWith: async () => null,
    // the page's «Dark theme» gives the cases a dark ground; the page tells the runtime when the app has no dark
    caseBackground: () => 'rgb(17, 17, 17)',
    noTheme: vi.fn(),
    lookingIn: () => look, lookIn: vi.fn((x: typeof look) => { look = x; }), appDark: () => false,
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
  return { element, shadow, root, portal, setTheme: vi.fn(), theme: () => 'system' as const, raise() {}, destroy() {} };
}
// the page's «Dark theme»: the note is said only while it is on
let look: 'light' | 'dark' | null = 'dark';
async function open(changes: boolean, appDark = false) {
  const runtime = { ...fakeRuntime(changes), appDark: () => appDark };
  const host = fakeHost();
  const r = ReactDOMClient.createRoot(host.root);
  (window as any).__prune = {};
  await act(async () => { r.render(<BatteryScreen host={host as any} runtime={runtime} onClose={() => {}} input={{ momentId: 'th' + changes, name: 'Card', file: null, chain: [], viewport: { width: 800, height: 600 } }} />); });
  for (let i = 0; i < 50 && (window as any).__prune.revealing !== false; i++) await act(async () => { await wait(20); });
  await act(async () => { await wait(20); });
  const footer = [...host.root.querySelectorAll('[data-kind="footer"]')].map((x) => x.textContent);
  const ground = (host.root.querySelector('[data-kind]') && [...host.root.querySelectorAll('div')].find((d) => d.className.includes('box') && d.style.background)?.style.background) || null;
  return { runtime, host, footer, ground, done: () => r.unmount() };
}

describe('the dark theme prune turns on', () => {
  it('says so at the end when the main example looks the same in it, and takes the trial down', async () => {
    const { runtime, footer, done } = await open(false);
    expect(footer).toEqual([expect.stringMatching(/^No dark version: prune can't switch this example/)]);
    expect(footer.join()).not.toMatch(/\.dark/);
    expect([...runtime.live.values()]).toEqual([[]]);
    done();
  });
  it('says nothing when the app changes with it', async () => {
    const { footer, runtime, ground, done } = await open(true);
    expect(footer).toEqual([]);
    expect(runtime.noTheme).toHaveBeenCalledWith('thtrue', false);
    // the app has a dark: its cases' ground is the dark one
    expect(ground).toBe('rgb(17, 17, 17)');
    done();
  });
  it('keeps the app\'s ground around its cases when the app has no dark, and tells the runtime', async () => {
    const { runtime, ground, done } = await open(false);
    expect(runtime.noTheme).toHaveBeenCalledWith('thfalse', true);
    expect(ground).not.toBe('rgb(17, 17, 17)');
    done();
  });
  it('says nothing while the designer looks at the page in light', async () => {
    look = null;
    try {
      const { footer, done } = await open(false);
      expect(footer).toEqual([]);
      done();
    } finally { look = 'dark'; }
  });
  it('starts pressed on an app in dark, says nothing there, and its other theme is light', async () => {
    look = null;
    try {
      const { runtime, host, footer, done } = await open(false, true);
      const button = () => [...host.root.querySelectorAll('button')].find((x) => x.getAttribute('aria-label') === 'Dark theme')!;
      expect(button().getAttribute('aria-pressed')).toBe('true'); expect(footer).toEqual([]);
      await act(async () => { button().click(); });
      expect(runtime.lookIn).toHaveBeenLastCalledWith('light'); expect(button().getAttribute('aria-pressed')).toBe('false');
      done();
    } finally { look = 'dark'; }
  });
  it('is the app\'s only: the button changes the cases and leaves prune\'s panels, bar and menus as they were', async () => {
    look = null;
    try {
      const { runtime, host, done } = await open(true);
      const button = () => [...host.root.querySelectorAll('button')].find((x) => x.getAttribute('aria-label') === 'Dark theme')!;
      expect(button().getAttribute('aria-pressed')).toBe('false');
      await act(async () => { button().click(); });
      expect(runtime.lookIn).toHaveBeenLastCalledWith('dark');
      expect(button().getAttribute('aria-pressed')).toBe('true');
      // back: the app's own theme, not light forced on it
      await act(async () => { button().click(); });
      expect(runtime.lookIn).toHaveBeenLastCalledWith(null);
      expect(host.setTheme).not.toHaveBeenCalled();
      done();
    } finally { look = 'dark'; }
  });
});
