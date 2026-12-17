// @vitest-environment jsdom
// The component page's speed: the app's styles are parsed once per text and copied into a
// case's document again only when they changed, and the page says the rest is still loading until it settles.
import * as ReactDOMClient from 'react-dom/client';
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { BatteryScreen } from '../canvas/BatteryScreen';
import { ruleCount, stylesPrint } from '../runtime/replica';

(globalThis as any).requestAnimationFrame = (f: FrameRequestCallback) => setTimeout(() => f(performance.now()), 4);
(globalThis as any).ResizeObserver ||= class { observe() {} unobserve() {} disconnect() {} };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const G = globalThis as any;
const real = G.CSSStyleSheet;
afterEach(() => { G.CSSStyleSheet = real; for (const s of document.querySelectorAll('style')) s.remove(); });

describe('the app styles copied into the cases', () => {
  it('parses a text once to count its rules', () => {
    let parses = 0;
    G.CSSStyleSheet = class { cssRules: unknown[] = []; replaceSync(t: string) { parses++; this.cssRules = t.split('}').filter((x) => x.trim()); } };
    const text = '.speed-a { color: red; } .speed-b { color: blue; }';
    expect(ruleCount(text)).toBe(2);
    expect(ruleCount(text)).toBe(2);
    expect(parses).toBe(1);
    expect(ruleCount(text + ' .speed-c { color: green; }')).toBe(3);
    expect(parses).toBe(2);
  });
  it('tells when they changed: a style added, its text, a rule inserted, an attribute', () => {
    const s = document.createElement('style');
    s.textContent = '.x { color: red; }';
    document.head.appendChild(s);
    const a = stylesPrint();
    expect(stylesPrint()).toBe(a);
    s.textContent = '.x { color: blue; }';
    const b = stylesPrint();
    expect(b).not.toBe(a);
    s.sheet!.insertRule('.y { color: green; }', 0);
    const c = stylesPrint();
    expect(c).not.toBe(b);
    s.setAttribute('media', 'print');
    const d = stylesPrint();
    expect(d).not.toBe(c);
    const t = document.createElement('style');
    t.textContent = '.z {}';
    document.head.appendChild(t);
    expect(stylesPrint()).not.toBe(d);
    // a style added and taken out again leaves them as they were
    t.remove();
    expect(stylesPrint()).toBe(d);
  });
  it('a sheet a library fills through the CSSOM: a rule replaced by another, the same count, is seen', () => {
    const s = document.createElement('style');
    document.head.appendChild(s);
    s.sheet!.insertRule('.lib-a { color: red; }', 0);
    const a = stylesPrint();
    s.sheet!.deleteRule(0);
    s.sheet!.insertRule('.lib-a { color: blue; }', 0);
    expect(s.sheet!.cssRules.length).toBe(1);
    expect(stylesPrint()).not.toBe(a);
  });
  it('the print is a few characters per style, never the CSS itself', () => {
    const big = '.big { color: red; }\n'.repeat(5000);
    const s = document.createElement('style');
    s.textContent = big;
    document.head.appendChild(s);
    const p = stylesPrint();
    expect(p.length).toBeLessThan(200);
    expect(p).not.toContain('.big');
  });
});

function fakeRuntime(slow: { release: () => void }) {
  let n = 0;
  const variants = [
    { id: 'base', family: 'reference', label: 'base', width: null, ref: true, place: { section: 'reference', title: { key: 'battery.reference' }, col: {} } },
    // two values of a prop that look the same: the page searches for a value of another prop that shows them apart
    { id: 'tone-a', family: 'prop', label: 'a', width: null, place: { section: 'prop:tone', title: { text: 'tone' }, col: { text: 'a' } } },
    { id: 'tone-b', family: 'prop', label: 'b', width: null, place: { section: 'prop:tone', title: { text: 'tone' }, col: { text: 'b' } } },
  ];
  let searched = 0;
  return {
    searched: () => searched,
    discover: async () => ({ pending: false }),
    propsInfo: () => ({ typed: true, unread: false, omitted: [] }),
    variants: () => variants,
    playProps: () => [],
    tests: () => [],
    examples: async () => ({ examples: [], more: 0, notDrawn: 0 }),
    doc: async () => null,
    mount: async () => ({ cell: 'c' + ++n, region: { x: 0, y: 0, width: 100, height: 40 } }),
    unmount: () => {},
    cell: () => undefined,
    compareCells: () => ({ equal: true }),
    docColors: () => ['rgb(0, 0, 0)'],
    // the search for the value that shows most is the slow part: it waits until the test lets it go
    revealWith: () => { searched++; return new Promise<null>((r) => { slow.release = () => r(null); }); },
    componentAt: () => null,
    originalAt: () => null,
  };
}

describe('the page while it settles', () => {
  it('draws the main example first and says the rest is still loading, until it is done', async () => {
    const slow = { release: () => {} };
    const runtime = fakeRuntime(slow);
    const element = document.createElement('div');
    document.body.appendChild(element);
    const shadow = element.attachShadow({ mode: 'open' });
    const root = document.createElement('div');
    const portal = document.createElement('div');
    shadow.append(root, portal);
    const host = { element, shadow, root, portal, setTheme() {}, theme: () => 'light' as const, raise() {}, destroy() {} };
    (window as any).__prune = {};
    const r = ReactDOMClient.createRoot(root);
    await act(async () => { r.render(<BatteryScreen host={host as any} runtime={runtime as any} onClose={() => {}} input={{ momentId: 'speed', name: 'Card', file: null, chain: [], viewport: { width: 800, height: 600 } }} />); });
    for (let i = 0; i < 20 && root.querySelector('[data-frame="base"]')?.getAttribute('data-state') !== 'ready'; i++) await act(async () => { await wait(20); });
    expect(root.querySelector('[data-frame="base"]')?.getAttribute('data-state')).toBe('ready');
    for (let i = 0; i < 50 && !runtime.searched(); i++) await act(async () => { await wait(20); });
    expect(runtime.searched()).toBe(1);
    expect(root.querySelector('[data-page-loading]')?.textContent).toBe('Loading the rest of the page');
    await act(async () => { await wait(100); });
    expect(root.querySelector('[data-page-loading]')).not.toBeNull();
    await act(async () => { slow.release(); });
    for (let i = 0; i < 50 && (window as any).__prune.revealing !== false; i++) await act(async () => { await wait(20); });
    await act(async () => { await wait(20); });
    expect(root.querySelector('[data-page-loading]')).toBeNull();
    r.unmount();
  });
});
