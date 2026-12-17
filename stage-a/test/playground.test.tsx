// @vitest-environment jsdom
// The main example's playground: a control per design prop the page varies, with every value
// it knows, starting at the opened use; a change draws only the main example again, with the picks on top.
import React from 'react';
import ReactDOM from 'react-dom';
import * as ReactDOMClient from 'react-dom/client';
import { act } from 'react';
import { describe, expect, it } from 'vitest';
import { playCase, stageA } from '../runtime/variants';
import { BatteryScreen } from '../canvas/BatteryScreen';
import { optionLabel, playHeight, shownIndex } from '../canvas/Playground';

(window as any).__pruneBridge = { React: { ...React }, ReactDOM: { ...ReactDOM }, ReactDOMClient };
(globalThis as any).requestAnimationFrame = (f: FrameRequestCallback) => setTimeout(() => f(performance.now()), 4);
(globalThis as any).ResizeObserver ||= class { observe() {} unobserve() {} disconnect() {} };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// a Badge-like moment: four tones (a long list: two sampled), a size, a dot the type forbids with an icon, an icon slot
const moment = (): any => ({
  props: { tone: 'red', icon: { $$typeof: Symbol.for('react.element') } }, typed: true, interactive: false,
  options: {
    tone: { values: ['red', 'blue'], every: ['red', 'blue', 'green', 'gold'], from: 'type', total: 20, def: 'red' },
    size: { values: ['s', 'm'], from: 'type', def: 'm' },
    withDot: { values: [true, false], from: 'type' },
    icon: { values: [], node: true, from: 'type', accepts: 'element' },
    label: { values: [], node: true, from: 'type', accepts: 'text' },
  },
  branches: [{ never: ['withDot'], required: [] }, { never: ['icon'], required: [] }],
});

describe('the playground\'s controls', () => {
  const m = moment();
  stageA(m);
  const by = (k: string) => m.play.find((p: any) => p.prop === k);
  it('one per design prop the page varies: the lists, the on/off props and the slots', () => {
    expect(m.play.map((p: any) => p.prop).sort()).toEqual(['icon', 'label', 'size', 'tone', 'withDot']);
  });
  it('with every value the type reader read, not the page\'s sample of a long list', () => {
    expect(by('tone').values).toEqual(['red', 'blue', 'green', 'gold']);
  });
  it('starting at the opened use: what it passes, else the default', () => {
    expect(by('tone').values[by('tone').current]).toBe('red');
    expect(by('size').values[by('size').current]).toBe('m');
    expect(by('withDot').values[by('withDot').current]).toBe(false);
    // a slot the use fills shows its own content; one it leaves out, the page's sample, said so
    expect(by('icon').current).toBe(0);
    expect(by('label').values[by('label').current]).toBeUndefined();
    expect(by('label').generic).toBe(true);
  });
  it('reads a value the way the page names it', () => {
    const tone = { prop: 'tone', kind: 'values' as const, values: ['red', null], current: 0, def: 'red', generic: false };
    expect(optionLabel(tone, 'red')).toBe('red (default)');
    expect(optionLabel(tone, null)).toBe('not set');
    expect(optionLabel(tone, '')).toBe('not set');
    expect(optionLabel({ ...tone, kind: 'flag', def: null }, 'true')).toBe('On');
    expect(optionLabel({ ...tone, kind: 'flag', def: 'false' }, 'false')).toBe('Off (default)');
    expect(optionLabel({ ...tone, kind: 'slot', generic: true }, '')).toBe('sample content');
  });
  it('takes room for its rows at the box\'s width, none with no controls', () => {
    expect(playHeight(0, 800)).toBe(0);
    expect(playHeight(5, 800)).toBeLessThan(playHeight(5, 300));
  });
});

describe('the main example with the playground\'s picks', () => {
  it('sets the picks on top of the opened use', () => {
    const m = moment(); stageA(m);
    const c = playCase(m, { tone: 3 })!;
    expect(c.variant.id).toBe('play');
    expect(c.variant.at!.path).toEqual(['tone']);
    expect(c.variant.at!.fn(undefined)).toBe('gold');
    expect(c.cleared).toEqual([]);
  });
  it('never clears a pick: what the type forbids with it is cleared from the opened use, and said', () => {
    const m = moment(); stageA(m);
    const dot = m.play.find((p: any) => p.prop === 'withDot');
    const c = playCase(m, { withDot: dot.values.indexOf(true) })!;
    expect(c.cleared).toEqual(['icon']);
    expect(shownIndex({ prop: 'icon', kind: 'slot', values: ['', null], current: 0, def: null, generic: false }, {}, c.cleared)).toBe(1);
  });
  it('admits nothing the type forbids between two picks: no case, the page says why', () => {
    const m = moment(); stageA(m);
    const dot = m.play.find((p: any) => p.prop === 'withDot');
    expect(playCase(m, { withDot: dot.values.indexOf(true), icon: 0 })).toBeNull();
  });
});

function fakeRuntime() {
  let n = 0;
  const mounts: { id: string; play?: Record<string, number> }[] = [];
  const live = new Map<string, string>();
  const place = (id: string) => (id === 'base' ? { section: 'reference', title: { key: 'battery.reference' }, col: {} } : { section: 'prop:tone', title: { text: 'tone' }, col: { text: id } });
  const variants = ['base', 'a', 'b'].map((id) => ({ id, family: 'style', label: id, width: null, ref: id === 'base', place: place(id) }));
  return {
    mounts, live,
    discover: async () => ({ pending: false }),
    propsInfo: () => ({ typed: true, unread: false, omitted: [] }),
    variants: () => variants,
    playProps: () => [{ prop: 'tone', kind: 'values', values: ['red', 'blue'], current: 0, def: 'red', generic: false }, { prop: 'size', kind: 'values', values: ['s', 'm'], current: 1, def: 'm', generic: false }],
    play: (_m: string, picks: Record<string, number>) => (picks.size === 0 && picks.tone === 1 ? { ok: false, reason: 'no-branch' } : { ok: true, cleared: [] }),
    tests: () => [],
    examples: async () => ({ examples: [], more: 0, notDrawn: 0 }),
    doc: async () => null,
    // the theme check's two drawings (light, dark) are the page's own, gone once compared: not counted
    mount: async (_m: string, id: string, opts: any) => { const cell = 'c' + ++n; if (!opts.theme) mounts.push({ id, play: opts.play }); await wait(5); if (!opts.theme) live.set(cell, id); return { cell, region: { x: 0, y: 0, width: 100, height: 40 } }; },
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

describe('the playground on the page', () => {
  it('changing a control draws only the main example again, with the picks; a pick the type refuses says why', async () => {
    const runtime = fakeRuntime();
    const host = fakeHost();
    const r = ReactDOMClient.createRoot(host.root);
    await act(async () => { r.render(<BatteryScreen host={host as any} runtime={runtime} onClose={() => {}} input={{ momentId: 'm1', name: 'Badge', file: null, chain: [], viewport: { width: 800, height: 600 } }} />); });
    for (let i = 0; i < 100 && runtime.live.size < 3; i++) await act(async () => { await wait(20); });
    const sel = () => host.root.querySelector('select[data-play="tone"]') as HTMLSelectElement;
    // the playground starts folded: a control shows once the page has judged that it changes the drawing
    for (let i = 0; i < 100 && !sel(); i++) await act(async () => { await wait(20); });
    expect(sel()).toBeTruthy();
    expect(host.root.querySelectorAll('select[data-play]').length).toBe(2);
    const before = runtime.mounts.length;
    await act(async () => { sel().value = '1'; sel().dispatchEvent(new Event('change', { bubbles: true })); await wait(60); });
    const after = runtime.mounts.slice(before);
    expect(after).toEqual([{ id: 'play', play: { tone: 1 } }]);
    expect([...runtime.live.values()].sort()).toEqual(['a', 'b', 'play']);
    // size s with tone blue: no branch admits it, the main example says so instead of drawing
    const size = host.root.querySelector('select[data-play="size"]') as HTMLSelectElement;
    await act(async () => { size.value = '0'; size.dispatchEvent(new Event('change', { bubbles: true })); await wait(60); });
    expect(runtime.mounts.length).toBe(before + 1);
    const main = host.root.querySelector('[data-frame="base"]') as HTMLElement;
    expect(main.dataset.state).toBe('unavailable');
    expect(main.textContent).toContain("The props don't allow this combination");
    // reset: the opened use again, and every other case as it was
    await act(async () => { (host.root.querySelector('[data-play-reset]') as HTMLButtonElement).click(); await wait(60); });
    expect(runtime.mounts.at(-1)).toEqual({ id: 'base', play: undefined });
    expect([...runtime.live.values()].sort()).toEqual(['a', 'b', 'base']);
    r.unmount();
  });
});

describe('the playground\'s content on the whole page', () => {
  it('a text written in the playground draws every case made from the opened use again with it; reset takes it back', async () => {
    const runtime: any = fakeRuntime();
    const set: (Record<string, unknown> | null)[] = [];
    runtime.setPageContent = (_m: string, c: Record<string, unknown> | null) => { set.push(c); };
    runtime.setPageText = () => {};
    runtime.playProps = () => [{ prop: 'children', kind: 'content', values: [], current: 0, def: null, generic: false }];
    const host = fakeHost();
    const r = ReactDOMClient.createRoot(host.root);
    await act(async () => { r.render(<BatteryScreen host={host as any} runtime={runtime} onClose={() => {}} input={{ momentId: 'm1', name: 'Badge', file: null, chain: [], viewport: { width: 800, height: 600 } }} />); });
    for (let i = 0; i < 100 && (runtime.live.size < 3 || host.root.querySelector('[data-state="building"]')); i++) await act(async () => { await wait(20); });
    const input = host.root.querySelector('input[data-play="children"]') as HTMLInputElement;
    expect(input).toBeTruthy();
    const before = runtime.mounts.length;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'Save');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await wait(500);
    });
    expect(set.at(-1)).toEqual({ children: { text: 'Save', mode: 'text', icon: 0 } });
    // the main example with the playground, and the page's other cases again
    expect(runtime.mounts.slice(before).map((x: any) => x.id).sort()).toEqual(['a', 'b', 'play']);
    expect([...runtime.live.values()].sort()).toEqual(['a', 'b', 'play']);
    const again = runtime.mounts.length;
    await act(async () => { (host.root.querySelector('[data-play-reset]') as HTMLButtonElement).click(); await wait(120); });
    expect(set.at(-1)).toBeNull();
    expect(runtime.mounts.slice(again).map((x: any) => x.id).sort()).toEqual(['a', 'b', 'base']);
    expect([...runtime.live.values()].sort()).toEqual(['a', 'b', 'base']);
    r.unmount();
  });
  it('a text written while the page is still being drawn leaves one case per frame, every one drawn', async () => {
    const runtime: any = fakeRuntime();
    runtime.setPageContent = () => {};
    runtime.setPageText = () => {};
    runtime.playProps = () => [{ prop: 'children', kind: 'content', values: [], current: 0, def: null, generic: false }];
    const host = fakeHost();
    const r = ReactDOMClient.createRoot(host.root);
    await act(async () => { r.render(<BatteryScreen host={host as any} runtime={runtime} onClose={() => {}} input={{ momentId: 'm1', name: 'Badge', file: null, chain: [], viewport: { width: 800, height: 600 } }} />); });
    // as soon as the playground is there, before the cases are all drawn
    for (let i = 0; i < 100 && !host.root.querySelector('input[data-play="children"]'); i++) await act(async () => { await wait(2); });
    const input = host.root.querySelector('input[data-play="children"]') as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'Save');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await wait(30);
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'Saved');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await wait(500);
    });
    for (let i = 0; i < 150 && host.root.querySelector('[data-state="building"]'); i++) await act(async () => { await wait(20); });
    await act(async () => { await wait(100); });
    expect(host.root.querySelector('[data-state="building"]')).toBeNull();
    expect([...runtime.live.values()].sort()).toEqual(['a', 'b', 'play']);
    r.unmount();
  });
});
