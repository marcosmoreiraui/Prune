// @vitest-environment jsdom
// The theme check: a component that does not draw the same twice (an id or a path made at
// random each time) is compared by its colours, not taken for one the theme changed; the page's «Dark theme» turns the
// theme on in the cases; the case's document starts from the font of the app's <body>.
import React from 'react';
import ReactDOM from 'react-dom';
import * as ReactDOMClient from 'react-dom/client';
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { runtime } from '../runtime/index';
import { getCell } from '../runtime/replica';
import { findComponentsByName } from '../runtime/react-internals';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
(window as any).__pruneBridge = { React: { ...React }, ReactDOM: { ...ReactDOM }, ReactDOMClient };
(globalThis as any).requestAnimationFrame ||= (f: FrameRequestCallback) => setTimeout(() => f(performance.now()), 4);

let n = 0;
const random = () => String(++n * 7919 % 200);
function Steady() { return <div className="steady">Go</div>; }
// a chart whose shape changes on every draw (an animation run by script, a random id), with a fill the theme may change
function Wobbly() { return <svg width="40" height="20"><path className="bar" data-id={random()} d={`M0 0 L${random()} 10`} /></svg>; }
// even its colours change on every draw: nothing can be told
function Shifty() { return <div style={{ color: `rgb(${random()}, 0, 0)` }}>Go</div>; }
const ALL: Record<string, () => React.ReactElement> = { Steady, Wobbly, Shifty };

const added: Element[] = [];
afterEach(() => { for (const e of added.splice(0)) e.remove(); });
async function captured(name: string, css = '', parentStyle = '') {
  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style); added.push(style);
  const el = document.createElement('div'); el.style.cssText = parentStyle; document.body.appendChild(el); added.push(el);
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  const C = ALL[name];
  await act(async () => { ReactDOMClient.createRoot(el).render(<C />); });
  const m = runtime.capture(findComponentsByName(name).at(-1));
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = false;
  const box = document.createElement('div'); document.body.appendChild(box); added.push(box);
  return { m, place: { container: box, viewport: { width: 400, height: 300 }, offset: { x: 0, y: 0 } } as any };
}
// what the page does: light and dark, hidden, compared by what is seen
async function check(name: string, css = '') {
  const { m, place } = await captured(name, css);
  const [a, b] = await Promise.all((['light', 'dark'] as const).map((theme) => runtime.mount(m.id, 'base', { settle: 20, isolated: true, place, theme })));
  const cmp = runtime.compareCells(a.cell, b.cell, true);
  const how = runtime.themeCompare();
  runtime.unmount(a.cell); runtime.unmount(b.cell);
  return { equal: cmp.equal, how };
}

describe('the theme check', () => {
  it('a component that draws the same twice is compared as before', async () => {
    expect(await check('Steady')).toEqual({ equal: true, how: { how: 'seen', equal: true } });
  });
  it('one whose shape changes on every draw is compared by its colours: the same when the theme changes none', async () => {
    const r = await check('Wobbly', 'path.bar { fill: rgb(200, 0, 0); }');
    expect(r.equal).toBe(true);
    expect(r.how).toMatchObject({ how: 'colors', equal: true });
  });
  it('and different when the theme changes one', async () => {
    const r = await check('Wobbly', 'path.bar { fill: rgb(200, 0, 0); } html.dark path.bar { fill: rgb(0, 0, 200); }');
    expect(r.equal).toBe(false);
    expect(r.how).toMatchObject({ how: 'colors', equal: false });
  });
  it('one whose colours change on every draw tells nothing: not said', async () => {
    const r = await check('Shifty');
    expect(r.equal).toBe(false);
    expect(r.how).toMatchObject({ how: 'unknown' });
  });
});

describe('the page\'s «Dark theme»', () => {
  it('turns the theme on in the cases, the ones already drawn too, and back to the app\'s', async () => {
    const { m, place } = await captured('Steady', 'body { background-color: rgb(255, 255, 255); } html.dark body { background-color: rgb(10, 10, 10); }');
    const drawn = await runtime.mount(m.id, 'base', { settle: 20, isolated: true, place });
    const html = () => getCell(drawn.cell)!.doc.documentElement;
    const bg = () => getCell(drawn.cell)!.doc.body.style.background;
    expect(html().classList.contains('dark')).toBe(false);
    runtime.lookIn('dark');
    expect(html().classList.contains('dark')).toBe(true);
    // and the background its theme gives it, not the one it had; the page's frames get it too
    expect(bg()).toBe('rgb(10, 10, 10)');
    expect(runtime.caseBackground()).toBe('rgb(10, 10, 10)');
    // a case drawn now starts in it
    const later = await runtime.mount(m.id, 'base', { settle: 20, isolated: true, place });
    expect(getCell(later.cell)!.doc.documentElement.classList.contains('dark')).toBe(true);
    runtime.lookIn(null);
    expect(runtime.caseBackground()).toBeNull();
    expect(html().classList.contains('dark')).toBe(false);
    runtime.unmount(drawn.cell); runtime.unmount(later.cell);
  });

  it('leaves the cases of an app with no other theme as captured: no theme, no fallback background', async () => {
    // an app that sets nothing for a dark theme: the body has no background in either
    const { m, place } = await captured('Steady');
    const drawn = await runtime.mount(m.id, 'base', { settle: 20, isolated: true, place });
    const cell = () => getCell(drawn.cell)!;
    const captured0 = cell().doc.body.style.background;
    runtime.lookIn('dark');
    // before the page's check: prune's fallback for a dark it turned on
    expect(cell().doc.body.style.background).toBe('rgb(17, 17, 17)');
    // the page saw both themes alike: back as captured, at once
    runtime.noTheme(m.id, true);
    expect(cell().doc.documentElement.classList.contains('dark')).toBe(false);
    expect(cell().doc.body.style.background).toBe(captured0);
    expect(runtime.caseBackground()).toBeNull();
    // a case drawn now too
    const later = await runtime.mount(m.id, 'base', { settle: 20, isolated: true, place });
    expect(getCell(later.cell)!.doc.documentElement.classList.contains('dark')).toBe(false);
    expect(getCell(later.cell)!.doc.body.style.background).toBe(captured0);
    // and undone
    runtime.noTheme(m.id, false);
    expect(cell().doc.documentElement.classList.contains('dark')).toBe(true);
    runtime.unmount(drawn.cell); runtime.unmount(later.cell);
    runtime.lookIn(null);
  });
});

describe('the app\'s theme', () => {
  it('is read from how it was captured, and turning it on changes nothing of prune\'s own theme', async () => {
    const root = document.createElement('div');
    root.className = 'pr-root'; root.dataset.theme = 'system';
    document.body.appendChild(root); added.push(root);
    document.documentElement.classList.add('dark');
    let m: any, place: any;
    try { ({ m, place } = await captured('Steady')); } finally { document.documentElement.classList.remove('dark'); }
    expect(runtime.appDark(m.id)).toBe(true);
    const drawn = await runtime.mount(m.id, 'base', { settle: 20, isolated: true, place });
    runtime.lookIn('light');
    expect(getCell(drawn.cell)!.doc.documentElement.classList.contains('dark')).toBe(false);
    expect(runtime.lookingIn()).toBe('light');
    expect(root.dataset.theme).toBe('system');
    // and prune's has no say in the cases
    root.dataset.theme = 'dark';
    await new Promise((r) => setTimeout(r, 10));
    expect(getCell(drawn.cell)!.doc.documentElement.classList.contains('dark')).toBe(false);
    runtime.lookIn(null);
    expect(getCell(drawn.cell)!.doc.documentElement.classList.contains('dark')).toBe(true);
    runtime.unmount(drawn.cell);
  });
  it('kept in `data-theme` too is turned on there', async () => {
    document.documentElement.dataset.theme = 'light';
    let m: any, place: any;
    try { ({ m, place } = await captured('Steady')); } finally { delete document.documentElement.dataset.theme; }
    const drawn = await runtime.mount(m.id, 'base', { settle: 20, isolated: true, place });
    runtime.lookIn('dark');
    expect(getCell(drawn.cell)!.doc.documentElement.dataset.theme).toBe('dark');
    runtime.lookIn(null);
    expect(getCell(drawn.cell)!.doc.documentElement.dataset.theme).toBe('light');
    runtime.unmount(drawn.cell);
  });
});

describe('a background the page pinned on a case', () => {
  it('(a .md variant\'s own) stays when the theme changes and when the app has no other theme', async () => {
    const { m, place } = await captured('Steady');
    const drawn = await runtime.mount(m.id, 'base', { settle: 20, isolated: true, place });
    const doc = getCell(drawn.cell)!.doc;
    for (const el of [doc.documentElement, doc.body]) el.style.setProperty('background', 'rgb(20, 30, 40)', 'important');
    runtime.lookIn('dark');
    runtime.noTheme(m.id, true);
    for (const el of [doc.documentElement, doc.body]) expect(el.style.getPropertyValue('background-color')).toBe('rgb(20, 30, 40)');
    runtime.noTheme(m.id, false);
    runtime.unmount(drawn.cell);
    runtime.lookIn(null);
  });
});

describe('the case\'s document', () => {
  it('starts from the font of the app\'s <body>, even one its stylesheets do not give (an inline style)', async () => {
    document.body.style.fontFamily = 'Georgia';
    document.body.style.fontSize = '15px';
    try {
      const { m, place } = await captured('Steady');
      const drawn = await runtime.mount(m.id, 'base', { settle: 20, isolated: true, place });
      const body = getCell(drawn.cell)!.doc.body;
      expect(body.style.fontFamily).toBe('Georgia');
      expect(body.style.fontSize).toBe('15px');
      runtime.unmount(drawn.cell);
    } finally { document.body.style.fontFamily = ''; document.body.style.fontSize = ''; }
  });
  it('on its own, the case\'s box takes the font and colour of the box it sat in (its parent in the app); a theme case not its colour', async () => {
    document.body.style.fontFamily = 'Georgia';
    try {
      const { m, place } = await captured('Steady', '', 'font-family: Palatino; font-size: 13px; color: rgb(10, 20, 30)');
      const drawn = await runtime.mount(m.id, 'base', { settle: 20, isolated: true, place });
      const cell = getCell(drawn.cell)!;
      expect(cell.doc.body.style.fontFamily).toBe('Georgia');
      expect(cell.content.style.fontFamily).toBe('Palatino');
      expect(cell.content.style.fontSize).toBe('13px');
      expect(cell.content.style.color).toBe('rgb(10, 20, 30)');
      const themed = await runtime.mount(m.id, 'base', { settle: 20, isolated: true, place, theme: 'dark' });
      const tc = getCell(themed.cell)!;
      expect(tc.content.style.fontFamily).toBe('Palatino');
      expect(tc.content.style.color).toBe('');
      runtime.unmount(drawn.cell); runtime.unmount(themed.cell);
    } finally { document.body.style.fontFamily = ''; }
  });
});
