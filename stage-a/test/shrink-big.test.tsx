// @vitest-environment jsdom
// A section with a big case (a dialog) is shown smaller on the component page, all its cases at one zoom, says by how
// much after its title; that «NN %» shows it at full size and back. The main
// example is never shown smaller.
import React from 'react';
import ReactDOM from 'react-dom';
import * as ReactDOMClient from 'react-dom/client';
import { act } from 'react';
import { describe, expect, it } from 'vitest';
import { BatteryScreen } from '../canvas/BatteryScreen';

(window as any).__pruneBridge = { React: { ...React }, ReactDOM: { ...ReactDOM }, ReactDOMClient };
(globalThis as any).requestAnimationFrame = (f: FrameRequestCallback) => setTimeout(() => f(performance.now()), 4);
(globalThis as any).ResizeObserver ||= class { observe() {} unobserve() {} disconnect() {} };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function fakeRuntime() {
  let n = 0;
  const live = new Map<string, string>();
  const place = (id: string) => (id === 'base' ? { section: 'reference', title: { key: 'battery.reference' }, col: {} } : { section: 'prop:open', title: { text: 'open' }, col: { text: id } });
  const variants = ['base', 'tall', 'short'].map((id) => ({ id, family: 'style', label: id, width: null, ref: id === 'base', place: place(id) }));
  return {
    live,
    discover: async () => ({ pending: false }),
    propsInfo: () => ({ typed: true, unread: false, omitted: [] }),
    variants: () => variants,
    playProps: () => [],
    tests: () => [],
    examples: async () => ({ examples: [], more: 0, notDrawn: 0 }),
    doc: async () => null,
    mount: async (_m: string, id: string) => { const cell = 'c' + ++n; await wait(5); live.set(cell, id); return { cell, region: { x: 0, y: 0, width: 500, height: id === 'short' ? 40 : 600 } }; },
    unmount: (cell: string) => { live.delete(cell); },
    cell: () => undefined,
    compareCells: () => ({ equal: false }),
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

describe('big cases on the component page', () => {
  it('a section with a tall case is smaller, says by how much, and its percent shows it at full size and back; the main example is whole', async () => {
    const runtime = fakeRuntime();
    const host = fakeHost();
    const r = ReactDOMClient.createRoot(host.root);
    await act(async () => { r.render(<BatteryScreen host={host as any} runtime={runtime} onClose={() => {}} input={{ momentId: 'm1', name: 'Dialog', file: null, chain: [], viewport: { width: 800, height: 600 } }} />); });
    for (let i = 0; i < 100 && runtime.live.size < 3; i++) await act(async () => { await wait(20); });
    await act(async () => { await wait(50); });
    const frame = (id: string) => host.root.querySelector(`[data-frame="${id}"]`) as HTMLElement;
    const note = () => [...host.root.querySelectorAll('[data-kind="section"]')].map((x) => x.textContent).join('|');
    expect(frame('base').hasAttribute('data-shrunk')).toBe(false);
    expect(frame('short').hasAttribute('data-shrunk')).toBe(true);
    const tall = frame('tall');
    expect(tall.hasAttribute('data-shrunk')).toBe(true);
    expect(parseInt(tall.style.height)).toBeLessThanOrEqual(320 + 4);
    expect(note()).toMatch(/Open\s*\d+%/);
    // a click on a case is the case's own (select, comment): it does not change the zoom
    await act(async () => { tall.click(); await wait(20); });
    expect(frame('tall').hasAttribute('data-shrunk')).toBe(true);
    const toggle = () => host.root.querySelector('[data-kind="section"] button') as HTMLButtonElement;
    expect(toggle().getAttribute('aria-pressed')).toBe('false');
    await act(async () => { toggle().click(); await wait(20); });
    expect(frame('tall').hasAttribute('data-shrunk')).toBe(false);
    expect(frame('short').hasAttribute('data-shrunk')).toBe(false);
    expect(parseInt(frame('tall').style.height)).toBe(640);
    expect(note()).toMatch(/Open\s*100%/);
    expect(toggle().getAttribute('aria-pressed')).toBe('true');
    await act(async () => { toggle().click(); await wait(20); });
    expect(frame('tall').hasAttribute('data-shrunk')).toBe(true);
    r.unmount();
  });
});
