// @vitest-environment jsdom
// A replica mounted for real (jsdom): the elements around the component are rebuilt (ancestors as boxless
// shells, the parent's attributes on the content box, stand-ins for the siblings), and the focus the
// moment had shows in its cases, except the ones that name a state.
import * as React from 'react';
import * as ReactDOM from 'react-dom';
import * as ReactDOMClient from 'react-dom/client';
import { act } from 'react';
import { describe, expect, it } from 'vitest';
import { runtime } from '../runtime/index';
import { findComponentsByName } from '../runtime/react-internals';
import { fontsOf, getCell, layoutOf, replicaRegions } from '../runtime/replica';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
(window as any).__pruneBridge = { React: { ...React }, ReactDOM: { ...ReactDOM }, ReactDOMClient };
(globalThis as any).requestAnimationFrame ||= (f: FrameRequestCallback) => setTimeout(() => f(performance.now()), 4);

function Field({ compact }: { compact: boolean }) { return <div className={compact ? 'item compact' : 'item'}><input id="f" /></div>; }
function Page() { return <main className="dark"><form className="space-y-4" data-x="1"><label>a</label><Field compact={false} /><p>b</p></form></main>; }

describe('a replica in its surroundings', () => {
  it('rebuilds what is around the component and shows the captured focus in the reference', async () => {
    const el = document.createElement('div'); document.body.appendChild(el);
    await act(async () => { ReactDOMClient.createRoot(el).render(<Page />); });
    (document.getElementById('f') as HTMLInputElement).focus();
    const m = runtime.capture(findComponentsByName('Field')[0]);
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = false;
    const r = await runtime.mount(m.id, 'base', { settle: 0 });
    const cell = getCell(r.cell)!;
    const content = cell.content;
    const shells = [...cell.doc.querySelectorAll('[data-prune-shell]')].map((s) => s.tagName.toLowerCase());
    expect(shells).toEqual(['div', 'main', 'form']);
    expect(cell.doc.querySelector('main')!.className).toBe('dark');
    expect(content.className).toBe('space-y-4');
    expect(content.getAttribute('data-x')).toBe('1');
    expect([...content.children].map((c) => c.tagName.toLowerCase() + (c.hasAttribute('data-prune-sibling') ? '*' : ''))).toEqual(['label*', 'div', 'p*']);
    expect(content.querySelector('input')!.closest('form')).not.toBeNull();
    expect(content.querySelector('input')!.hasAttribute('data-pr-focus')).toBe(true);
    runtime.unmount(r.cell);
  });
});

describe('a replica mounted on its own, like a story', () => {
  it('keeps of where the component sat only the empty boxes around it (tag and class), no siblings, no data, its own size', async () => {
    const el = document.createElement('div'); document.body.appendChild(el);
    await act(async () => { ReactDOMClient.createRoot(el).render(<Page />); });
    const m = runtime.capture(findComponentsByName('Field')[0]);
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = false;
    const r = await runtime.mount(m.id, 'base', { settle: 0, isolated: true });
    const cell = getCell(r.cell)!;
    // a rule by place (`.todo-list li`, `.dark .x`) still reaches it: the ancestors as boxless shells with
    // their class only, the parent's class on the content box
    const shells = [...cell.doc.querySelectorAll('[data-prune-shell]')].map((s) => s.tagName.toLowerCase());
    // the parent is the case's own box (its tag and class): a rule that runs through it reaches the component
    expect(shells).toEqual(['div', 'main']);
    expect(cell.doc.querySelector('main')!.className).toBe('dark');
    expect(cell.content.tagName.toLowerCase()).toBe('form');
    expect(cell.content.className).toBe('space-y-4');
    expect(cell.doc.querySelector('.dark > .space-y-4 .item input')).not.toBeNull();
    expect(cell.content.getAttribute('data-x')).toBeNull();
    // and the parent's own box styles do not reach it
    for (const k of ['translate', 'scale', 'rotate', 'clip-path', 'backdrop-filter', 'animation', 'mask', 'contain']) expect(cell.content.style.getPropertyValue(k), k).toMatch(/^none/);
    expect(cell.content.style.getPropertyValue('outline')).toMatch(/none/);
    // and it is never a query container, whatever would make it one
    expect(cell.content.style.getPropertyPriority('container-type') + cell.content.style.getPropertyValue('container-type')).toBe('importantnormal');
    expect(cell.content.style.getPropertyValue('aspect-ratio')).toBe('auto');
    // the siblings as boxless stand-ins, so `:last-child` and `~` rules match as in the app
    const kids = [...cell.content.children].map((c) => c.tagName.toLowerCase() + (c.hasAttribute('data-prune-sibling') ? '*' : ''));
    expect(kids).toEqual(['label*', 'div', 'p*']);
    expect([...cell.content.querySelectorAll<HTMLElement>('[data-prune-sibling]')].every((x) => x.style.display === 'none' && !x.className)).toBe(true);
    expect(cell.content.style.display).toBe('inline-block');
    expect(cell.content.style.position).toBe('static');
    expect(cell.content.querySelector('input')).not.toBeNull();
    expect(cell.noSeed).toBe(true);
    // the text it shows, for the check of something drawn twice: the same as the original's
    expect(runtime.visibleText(r.cell, 'cell')).toBe(runtime.visibleText(m.id, 'moment'));
    expect(runtime.visibleText('nope', 'cell')).toBeNull();
    runtime.unmount(r.cell);
  });
});

describe('a case on its own whose parent draws what it holds its own way', () => {
  it('keeps a div as its box, inside a boxless shell of the parent (a closed <details> would hide it)', async () => {
    function Inner() { return <span className="inner">x</span>; }
    const el = document.createElement('div'); document.body.appendChild(el);
    await act(async () => { ReactDOMClient.createRoot(el).render(<section className="s"><details className="d" open><Inner /></details></section>); });
    const m = runtime.capture(findComponentsByName('Inner')[0]);
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = false;
    const r = await runtime.mount(m.id, 'base', { settle: 0, isolated: true });
    const cell = getCell(r.cell)!;
    expect(cell.content.tagName.toLowerCase()).toBe('div');
    expect(cell.content.className).toBe('d');
    expect([...cell.doc.querySelectorAll('[data-prune-shell]')].map((s) => s.tagName.toLowerCase())).toEqual(['div', 'section', 'details']);
    expect(cell.doc.querySelector('details')!.style.display).toBe('contents');
    // the text it shows, for the check of something drawn twice
    expect(runtime.visibleText(r.cell, 'cell')).toBe('x');
    expect(runtime.visibleText(m.id, 'moment')).toBe('x');
    runtime.unmount(r.cell);
  });
  it('gets no boxless shell of an element a browser does not draw as `contents` (it would hide the case)', async () => {
    function Held() { return <span className="inner">x</span>; }
    const el = document.createElement('div'); document.body.appendChild(el);
    await act(async () => { ReactDOMClient.createRoot(el).render(<section><object className="o"><Held /></object></section>); });
    const m = runtime.capture(findComponentsByName('Held')[0]);
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = false;
    const r = await runtime.mount(m.id, 'base', { settle: 0, isolated: true });
    const cell = getCell(r.cell)!;
    expect(cell.content.tagName.toLowerCase()).toBe('div');
    expect(cell.doc.querySelector('object')).toBeNull();
    expect(cell.content.className).toBe('o');
    runtime.unmount(r.cell);
  });
});

describe('a theme case on its own', () => {
  it('keeps the empty boxes and the stand-ins, without their classes (its colors come from the theme)', async () => {
    const el = document.createElement('div'); document.body.appendChild(el);
    await act(async () => { ReactDOMClient.createRoot(el).render(<Page />); });
    const m = runtime.capture(findComponentsByName('Field')[0]);
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = false;
    const r = await runtime.mount(m.id, 'dark', { settle: 0, isolated: true });
    const cell = getCell(r.cell)!;
    expect([...cell.doc.querySelectorAll('[data-prune-shell]')].map((s) => s.tagName.toLowerCase())).toEqual(['div', 'main']);
    expect(cell.content.tagName.toLowerCase()).toBe('form');
    expect([...cell.doc.querySelectorAll('[data-prune-shell]')].every((s) => !s.className)).toBe(true);
    expect(cell.content.className).toBe('');
    expect(cell.content.querySelectorAll('[data-prune-sibling]')).toHaveLength(2);
    runtime.unmount(r.cell);
  });
});

describe('a replica on its own inside a zoomed box', () => {
  it('keeps the zoom its boxes gave it, once (an app that draws its window at ×3 with `zoom`)', async () => {
    // the browser's effective zoom: ×3 from <main> down (jsdom has none: reported as a browser would)
    Object.defineProperty(Element.prototype, 'currentCSSZoom', { configurable: true, get(this: Element) { return this.closest('main') ? 3 : 1; } });
    try {
      const el = document.createElement('div'); document.body.appendChild(el);
      await act(async () => { ReactDOMClient.createRoot(el).render(<Page />); });
      const m = runtime.capture(findComponentsByName('Field')[0]);
      (globalThis as any).IS_REACT_ACT_ENVIRONMENT = false;
      const r = await runtime.mount(m.id, 'base', { settle: 0, isolated: true });
      const cell = getCell(r.cell)!;
      expect(cell.content.style.zoom).toBe('3');
      // the empty boxes do not zoom it again
      expect([...cell.doc.querySelectorAll<HTMLElement>('[data-prune-shell]')].every((s) => s.style.zoom === '1')).toBe(true);
      runtime.unmount(r.cell);
    } finally { delete (Element.prototype as any).currentCSSZoom; }
  });
});

describe('a replica on its own whose height its place gave it', () => {
  function Zone({ scroll }: { scroll?: boolean }) { return <div className="zone" style={scroll ? { overflowY: 'auto' } : undefined}>z</div>; }
  function Shell({ align, scroll }: { align?: string; scroll?: boolean }) { return <main style={{ display: 'grid', ...(align ? { alignItems: align } : {}) }}><Zone scroll={scroll} /></main>; }
  const mountIn = async (align?: string, scroll?: boolean) => {
    const el = document.createElement('div'); document.body.appendChild(el);
    await act(async () => { ReactDOMClient.createRoot(el).render(<Shell align={align} scroll={scroll} />); });
    const m = runtime.capture(findComponentsByName('Zone').slice(-1)[0]);
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = false;
    return runtime.mount(m.id, 'base', { settle: 0, isolated: true });
  };
  it('keeps the height a grid stretched it to (a page whose zones are its rows)', async () => {
    const orig = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () { return new DOMRect(0, 0, 300, 56); };
    // its own height is auto (jsdom has no typed OM: reported as a browser would)
    (Element.prototype as any).computedStyleMap = function () { return { get: (p: string) => (p === 'height' ? { toString: () => 'auto' } : null) }; };
    try {
      const r = await mountIn();
      const cell = getCell(r.cell)!;
      expect(cell.content.style.display).toBe('grid');
      expect(cell.content.style.gridTemplateRows).toBe('56px');
      runtime.unmount(r.cell);
    } finally { Element.prototype.getBoundingClientRect = orig; delete (Element.prototype as any).computedStyleMap; }
  });
  it('grows past that height when its content does not fit and does not scroll (a variant with a long text), not when it scrolls', async () => {
    const orig = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () { return new DOMRect(0, 0, 300, 56); };
    (Element.prototype as any).computedStyleMap = function () { return { get: (p: string) => (p === 'height' ? { toString: () => 'auto' } : null) }; };
    // its content is 300 tall (jsdom has no layout: reported as a browser would)
    const realSH = layoutOf.scrollHeight;
    layoutOf.scrollHeight = (el) => (el.classList.contains('zone') ? 300 : 0);
    try {
      const r = await mountIn();
      const cell = getCell(r.cell)!;
      expect(cell.content.style.gridTemplateRows).toBe('minmax(56px, auto)');
      runtime.unmount(r.cell);
      // a zone that scrolls in its place (a sidebar) stays that tall: a taller row would grow to all of it
      const r2 = await mountIn(undefined, true);
      expect(getCell(r2.cell)!.content.style.gridTemplateRows).toBe('56px');
      runtime.unmount(r2.cell);
    } finally { Element.prototype.getBoundingClientRect = orig; delete (Element.prototype as any).computedStyleMap; layoutOf.scrollHeight = realSH; }
  });
  it('keeps its own height when the grid does not stretch it (a row of controls centred)', async () => {
    const orig = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () { return new DOMRect(0, 0, 300, 56); };
    (Element.prototype as any).computedStyleMap = function () { return { get: (p: string) => (p === 'height' ? { toString: () => 'auto' } : null) }; };
    try {
      const r = await mountIn('center');
      const cell = getCell(r.cell)!;
      expect(cell.content.style.gridTemplateRows).toBe('');
      runtime.unmount(r.cell);
    } finally { Element.prototype.getBoundingClientRect = orig; delete (Element.prototype as any).computedStyleMap; }
  });
});

describe('a replica and the web fonts of the app', () => {
  it('is ready only once the fonts its text uses have loaded (they load on first use, in its own document)', async () => {
    let loaded = false;
    let release!: () => void;
    const ready = new Promise<void>((r) => { release = () => { loaded = true; r(); }; });
    const real = fontsOf.get;
    fontsOf.get = () => ({ ready, status: loaded ? 'loaded' : 'loading' });
    try {
      const el = document.createElement('div'); document.body.appendChild(el);
      await act(async () => { ReactDOMClient.createRoot(el).render(<Page />); });
      const m = runtime.capture(findComponentsByName('Field')[0]);
      (globalThis as any).IS_REACT_ACT_ENVIRONMENT = false;
      let done = false;
      const p = runtime.mount(m.id, 'base', { settle: 0, isolated: true }).then((r) => { done = true; return r; });
      await new Promise((r) => setTimeout(r, 60));
      expect(done).toBe(false);
      release();
      const r = await p;
      expect(done).toBe(true);
      runtime.unmount(r.cell);
    } finally { fontsOf.get = real; }
  });

  it('gives the app its document back before waiting for the fonts (the wait can take seconds)', async () => {
    let release!: () => void;
    const ready = new Promise<void>((r) => { release = r; });
    const real = fontsOf.get;
    fontsOf.get = () => ({ ready, status: 'loading' });
    function Locks() { React.useEffect(() => { document.body.setAttribute('data-scroll-locked', '1'); }, []); return <div className="item"><input /></div>; }
    try {
      const el = document.createElement('div'); document.body.appendChild(el);
      await act(async () => { ReactDOMClient.createRoot(el).render(<form><Locks /></form>); });
      document.body.removeAttribute('data-scroll-locked');
      const m = runtime.capture(findComponentsByName('Locks')[0]);
      (globalThis as any).IS_REACT_ACT_ENVIRONMENT = false;
      const p = runtime.mount(m.id, 'base', { settle: 0, isolated: true });
      await new Promise((r) => setTimeout(r, 60));
      expect(document.body.hasAttribute('data-scroll-locked')).toBe(false);
      release();
      runtime.unmount((await p).cell);
    } finally { fontsOf.get = real; }
  });
});

describe('a replica on its own keeps the room it had', () => {
  it('is as wide as it was and its box as tall as the one it sat in (a chart that fills its column, a tab at 100% of its list)', async () => {
    const orig = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () { return new DOMRect(0, 0, 300, 20); };
    // the parent's height is a set length in the app (jsdom has no typed OM: reported as a browser would)
    (Element.prototype as any).computedStyleMap = function () { return { get: (p: string) => (p === 'height' ? { value: 20, unit: 'px', toString: () => '20px' } : null) }; };
    try {
      const el = document.createElement('div'); document.body.appendChild(el);
      await act(async () => { ReactDOMClient.createRoot(el).render(<Page />); });
      const m = runtime.capture(findComponentsByName('Field')[0]);
      (globalThis as any).IS_REACT_ACT_ENVIRONMENT = false;
      const r = await runtime.mount(m.id, 'base', { settle: 0, isolated: true });
      const cell = getCell(r.cell)!;
      expect((cell.doc.querySelector('[data-prune-containing]') as HTMLElement).style.width).toBe('300px');
      expect(cell.content.style.display).toBe('block');
      // and as tall as the box it sat in, so a height in percent resolves as in the app
      expect(cell.content.style.height).toBe('20px');
      runtime.unmount(r.cell);
    } finally { Element.prototype.getBoundingClientRect = orig; delete (Element.prototype as any).computedStyleMap; }
  });
  it('fits the page when it filled a container wider than the page has room for', async () => {
    const orig = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () { return new DOMRect(0, 0, 300, 20); };
    try {
      const el = document.createElement('div'); document.body.appendChild(el);
      await act(async () => { ReactDOMClient.createRoot(el).render(<Page />); });
      const m = runtime.capture(findComponentsByName('Field')[0]);
      (globalThis as any).IS_REACT_ACT_ENVIRONMENT = false;
      const host = document.createElement('div'); document.body.appendChild(host);
      const place = { container: host, viewport: { width: 1440, height: 900 }, offset: { x: 20, y: 20 } };
      const r = await runtime.mount(m.id, 'base', { settle: 0, isolated: true, place: { ...place, maxWidth: 200 } });
      expect((getCell(r.cell)!.doc.querySelector('[data-prune-containing]') as HTMLElement).style.width).toBe('200px');
      runtime.unmount(r.cell);
      // with more room than it had: as wide as it was
      const r2 = await runtime.mount(m.id, 'base', { settle: 0, isolated: true, place: { ...place, maxWidth: 900 } });
      expect((getCell(r2.cell)!.doc.querySelector('[data-prune-containing]') as HTMLElement).style.width).toBe('300px');
      runtime.unmount(r2.cell);
    } finally { Element.prototype.getBoundingClientRect = orig; }
  });
  it('grows past that width when a variant draws wider and does not scroll (more pages), by what it spills', async () => {
    const orig = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () { return new DOMRect(0, 0, 300, 20); };
    const real = { ...layoutOf };
    // what it draws is 80 wider than its 300, until it has that room (jsdom has no layout: reported as a browser would)
    let asked = 0;
    layoutOf.spillX = (el) => (el.classList.contains('item') && asked++ === 0 ? 80 : 0);
    layoutOf.clientWidth = () => 300;
    try {
      const el = document.createElement('div'); document.body.appendChild(el);
      await act(async () => { ReactDOMClient.createRoot(el).render(<Page />); });
      const m = runtime.capture(findComponentsByName('Field').slice(-1)[0]);
      (globalThis as any).IS_REACT_ACT_ENVIRONMENT = false;
      const r = await runtime.mount(m.id, 'base', { settle: 0, isolated: true });
      const cell = getCell(r.cell)!;
      expect(cell.content.style.width).toBe('380px');
      expect((cell.doc.querySelector('[data-prune-containing]') as HTMLElement).style.width).toBe('');
      runtime.unmount(r.cell);
      // what does not shrink when it widens (a spill on the left of a box aligned to the start) grows it once
      layoutOf.spillX = (el) => (el.classList.contains('item') ? 80 : 0);
      layoutOf.clientWidth = (el) => parseFloat(el.style.width) || 300;
      const r3 = await runtime.mount(m.id, 'base', { settle: 0, isolated: true });
      expect(getCell(r3.cell)!.content.style.width).toBe('380px');
      runtime.unmount(r3.cell);
      // a case that fits keeps its width
      layoutOf.spillX = () => 0;
      const r2 = await runtime.mount(m.id, 'base', { settle: 0, isolated: true });
      expect((getCell(r2.cell)!.doc.querySelector('[data-prune-containing]') as HTMLElement).style.width).toBe('300px');
      runtime.unmount(r2.cell);
    } finally { Element.prototype.getBoundingClientRect = orig; Object.assign(layoutOf, real); }
  });
  it('takes no height from a box that grew with its content (a percent there gave the case its own height)', async () => {
    const orig = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () { return new DOMRect(0, 0, 300, 400); };
    (Element.prototype as any).computedStyleMap = function () { return { get: (p: string) => (p === 'height' ? { value: 'auto', toString: () => 'auto' } : null) }; };
    try {
      const el = document.createElement('div'); document.body.appendChild(el);
      await act(async () => { ReactDOMClient.createRoot(el).render(<Page />); });
      const m = runtime.capture(findComponentsByName('Field')[0]);
      (globalThis as any).IS_REACT_ACT_ENVIRONMENT = false;
      const r = await runtime.mount(m.id, 'base', { settle: 0, isolated: true });
      expect(getCell(r.cell)!.content.style.height).toMatch(/^(auto)?$/);
      runtime.unmount(r.cell);
    } finally { Element.prototype.getBoundingClientRect = orig; delete (Element.prototype as any).computedStyleMap; }
  });
});

describe('a replica on its own whose box had a height in calc()', () => {
  it('takes no height when the calc() holds a percent of a box that grew with its content', async () => {
    const orig = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () { return new DOMRect(0, 0, 300, 400); };
    // the parent (the form) is calc(100% - 1px) of <main>, which grew with its content
    (Element.prototype as any).computedStyleMap = function (this: Element) { const v = this.tagName === 'FORM' ? 'calc(100% - 1px)' : 'auto'; return { get: (p: string) => (p === 'height' ? { toString: () => v } : null) }; };
    try {
      const el = document.createElement('div'); document.body.appendChild(el);
      await act(async () => { ReactDOMClient.createRoot(el).render(<Page />); });
      const m = runtime.capture(findComponentsByName('Field')[0]);
      (globalThis as any).IS_REACT_ACT_ENVIRONMENT = false;
      const r = await runtime.mount(m.id, 'base', { settle: 0, isolated: true });
      expect(getCell(r.cell)!.content.style.height).toMatch(/^(auto)?$/);
      runtime.unmount(r.cell);
    } finally { Element.prototype.getBoundingClientRect = orig; delete (Element.prototype as any).computedStyleMap; }
  });
});

describe('a replica on its own whose box had a height in calc() of a set one', () => {
  it('takes the height when the calc() holds a percent of a box with a set height', async () => {
    const orig = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () { return new DOMRect(0, 0, 300, 35); };
    // the parent (the form) is calc(100% - 1px) of <main>, whose height is a set length
    (Element.prototype as any).computedStyleMap = function (this: Element) { const v = this.tagName === 'FORM' ? 'calc(100% - 1px)' : this.tagName === 'MAIN' ? '36px' : 'auto'; return { get: (p: string) => (p === 'height' ? { toString: () => v } : null) }; };
    try {
      const el = document.createElement('div'); document.body.appendChild(el);
      await act(async () => { ReactDOMClient.createRoot(el).render(<Page />); });
      const m = runtime.capture(findComponentsByName('Field')[0]);
      (globalThis as any).IS_REACT_ACT_ENVIRONMENT = false;
      const r = await runtime.mount(m.id, 'base', { settle: 0, isolated: true });
      expect(getCell(r.cell)!.content.style.height).toBe('35px');
      runtime.unmount(r.cell);
    } finally { Element.prototype.getBoundingClientRect = orig; delete (Element.prototype as any).computedStyleMap; }
  });
});

describe('a replica on its own drawn inline', () => {
  it('sits in a flex box, so no text line moves it (a badge would sit lower)', async () => {
    function Chip() { return <span style={{ display: 'inline-flex' }}>3</span>; }
    function Row() { return <div style={{ display: 'flex' }}><Chip /></div>; }
    const el = document.createElement('div'); document.body.appendChild(el);
    await act(async () => { ReactDOMClient.createRoot(el).render(<Row />); });
    const m = runtime.capture(findComponentsByName('Chip')[0]);
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = false;
    const r = await runtime.mount(m.id, 'base', { settle: 0, isolated: true });
    expect(getCell(r.cell)!.content.style.display).toBe('flex');
    // its own width, at least the one it had (a spinner added to a button does not wrap its label)
    expect(getCell(r.cell)!.content.style.width).toBe('max-content');
    runtime.unmount(r.cell);
  });
});

describe('a mounted replica, at rest and honest about portals', () => {
  it('runs the frame\'s animations to their end while mounting, and counts a portal the app never shows', async () => {
    const finished: string[] = [];
    // jsdom has no animations API: each replica frame's document gets a fake one as soon as it is added
    const fake = () => [{ finish: () => finished.push('t'), pause() {}, currentTime: 0 }];
    const watch = new MutationObserver((recs) => { for (const r of recs) for (const n of Array.from(r.addedNodes)) {
      const frames = n instanceof Element ? [n, ...Array.from(n.querySelectorAll('iframe'))].filter((x) => x.tagName === 'IFRAME') : [];
      for (const f of frames) { const d = (f as HTMLIFrameElement).contentDocument as any; if (d) d.getAnimations = fake; }
    } });
    watch.observe(document, { childList: true, subtree: true });
    const nowhere = document.createElement('div');
    // the app's own react-dom, the one prune patches (the bridge)
    function Floating() { return (window as any).__pruneBridge.ReactDOM.createPortal(<span>tip</span>, nowhere); }
    function Host() { return <div className="h"><Floating /></div>; }
    const el = document.createElement('div'); document.body.appendChild(el);
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    await act(async () => { ReactDOMClient.createRoot(el).render(<Host />); });
    const m = runtime.capture(findComponentsByName('Host')[0]);
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = false;
    const r = await runtime.mount(m.id, 'base', { settle: 0 });
    expect(finished.length).toBeGreaterThan(0);
    expect(r.stats.animationsSettled).toBeGreaterThan(0);
    expect(r.stats.portalsNeverShownInApp).toBe(1);
    runtime.unmount(r.cell);
    watch.disconnect();
  });
});


describe('a seeded control on a mounted replica', () => {
  it('is read after the transition its change starts', async () => {
    // jsdom has no layout nor animations: each replica frame gets boxes and a fake animations API
    const finished: string[] = [];
    const fake = () => [{ finish: () => finished.push('t'), pause() {}, currentTime: 0 }];
    const watch = new MutationObserver((recs) => { for (const r of recs) for (const n of Array.from(r.addedNodes)) {
      const frames = n instanceof Element ? [n, ...Array.from(n.querySelectorAll('iframe'))].filter((x) => x.tagName === 'IFRAME') : [];
      for (const f of frames) { const d = (f as HTMLIFrameElement).contentDocument as any; const w = (f as HTMLIFrameElement).contentWindow as any; if (d) d.getAnimations = fake; if (w) w.Element.prototype.getBoundingClientRect = () => ({ left: 0, top: 0, width: 40, height: 20, right: 40, bottom: 20 }); }
    } });
    watch.observe(document, { childList: true, subtree: true });
    function Pill() { return <span>tag</span>; }
    const el = document.createElement('div'); document.body.appendChild(el);
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    await act(async () => { ReactDOMClient.createRoot(el).render(<div><Pill /></div>); });
    const m = runtime.capture(findComponentsByName('Pill')[0]);
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = false;
    const r = await runtime.mount(m.id, 'base', { settle: 0 });
    const before = finished.length;
    expect(runtime.seedControl(r.cell, 'background')).toMatchObject({ property: 'background-color' });
    expect(finished.length).toBeGreaterThan(before);
    runtime.unmount(r.cell);
    watch.disconnect();
  });
});

describe('a replica whose component portals into a node of its own', () => {
  // the app's react-dom is the one prune patches (the bridge): the component calls it, as recharts does
  it('keeps that portal where the component put it (a chart drawing into layers of its own svg)', async () => {
    function Chart() {
      const [layer, setLayer] = React.useState<SVGGElement | null>(null);
      return <svg width={100} height={40}><g ref={setLayer} className="layer" />{layer && (window as any).__pruneBridge.ReactDOM.createPortal(<text x={4} y={20}>Jan</text>, layer)}</svg>;
    }
    function Dash() { return <section><Chart /></section>; }
    const el = document.createElement('div'); document.body.appendChild(el);
    await act(async () => { ReactDOMClient.createRoot(el).render(<Dash />); });
    const m = runtime.capture(findComponentsByName('Chart')[0]);
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = false;
    const r = await runtime.mount(m.id, 'base', { settle: 0, isolated: true });
    const cell = getCell(r.cell)!;
    const text = cell.content.querySelector('text');
    expect(text).not.toBeNull();
    expect(text!.parentElement!.getAttribute('class')).toBe('layer');
    expect(text!.namespaceURI).toBe('http://www.w3.org/2000/svg');
    expect(cell.portalHost.querySelector('text')).toBeNull();
    runtime.unmount(r.cell);
  });
});

describe('a replica of a modal', () => {
  it('is framed on the dialog, not on the backdrop that covers the whole window', async () => {
    // the backdrop and the dialog are the component's own top boxes (as a Radix dialog's overlay and content)
    function Modal() { return <><div className="backdrop" style={{ position: 'fixed' }} /><div className="box">Add user</div></>; }
    const el = document.createElement('div'); document.body.appendChild(el);
    await act(async () => { ReactDOMClient.createRoot(el).render(<Modal />); });
    const m = runtime.capture(findComponentsByName('Modal')[0]);
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = false;
    const r = await runtime.mount(m.id, 'base', { settle: 0, isolated: true });
    const cell = getCell(r.cell)!;
    // the replica's own window: its boxes measured as a browser would
    const proto = (cell.win as any).Element.prototype;
    const orig = proto.getBoundingClientRect;
    proto.getBoundingClientRect = function (this: Element) {
      if (this.className === 'backdrop') return new DOMRect(0, 0, cell.win.innerWidth, cell.win.innerHeight);
      if (this.className === 'box') return new DOMRect(100, 120, 300, 200);
      return new DOMRect(0, 0, 0, 0);
    };
    try { expect(replicaRegions(cell).region).toEqual({ x: 100, y: 120, width: 300, height: 200 }); }
    finally { proto.getBoundingClientRect = orig; runtime.unmount(r.cell); }
  });
});

describe('a replica on its own inside a query container', () => {
  it('is drawn inside a box with that container\'s name and size, so its container queries apply', async () => {
    function Pager() { return <nav className="pager">1 2 3</nav>; }
    function Main() { return <main data-ct="content"><section><Pager /></section></main>; }
    // jsdom has no container queries: the app's container is reported as a browser would
    const realCS = window.getComputedStyle, realRect = Element.prototype.getBoundingClientRect;
    (window as any).getComputedStyle = (el: Element, p?: string) => {
      const s = realCS(el, p);
      if (!(el as HTMLElement).dataset || !(el as HTMLElement).dataset.ct) return s;
      const name = (el as HTMLElement).dataset.ct!;
      return new Proxy(s, { get: (t: any, k) => (k === 'getPropertyValue' ? (p: string) => (p === 'container-type' ? 'inline-size' : p === 'container-name' ? name : t.getPropertyValue(p)) : typeof t[k] === 'function' ? t[k].bind(t) : t[k]) });
    };
    Element.prototype.getBoundingClientRect = function (this: Element) { return (this as HTMLElement).dataset && (this as HTMLElement).dataset.ct ? new DOMRect(0, 0, 500, 80) : new DOMRect(0, 0, 0, 0); };
    let m: any;
    try {
      const el = document.createElement('div'); document.body.appendChild(el);
      await act(async () => { ReactDOMClient.createRoot(el).render(<Main />); });
      m = runtime.capture(findComponentsByName('Pager')[0]);
    } finally { (window as any).getComputedStyle = realCS; Element.prototype.getBoundingClientRect = realRect; }
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = false;
    const r = await runtime.mount(m.id, 'base', { settle: 0, isolated: true });
    const cell = getCell(r.cell)!;
    const shell = cell.doc.querySelector('[data-prune-container]') as HTMLElement;
    expect(shell).not.toBeNull();
    expect(shell.style.width).toBe('500px');
    expect(shell.contains(cell.content)).toBe(true);
    expect(cell.content.querySelector('.pager')).not.toBeNull();
    // the boxless shells keep their classes but are never the nearest container (it would read no size)
    for (const s of cell.doc.querySelectorAll('[data-prune-shell]')) expect((s as HTMLElement).style.getPropertyPriority('container-type') + (s as HTMLElement).style.getPropertyValue('container-type')).toBe('importantnormal');
    runtime.unmount(r.cell);
  });
});

describe('a case on its own measured where the original is', () => {
  it('lands its root box on the original\'s, even when a transform or margin moved it (counted once)', async () => {
    function Tick() { return <button className="tick">x</button>; }
    function Row() { return <div><Tick /></div>; }
    const realRect = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function (this: Element) { return this.className === 'tick' ? new DOMRect(100, 50, 40, 20) : new DOMRect(0, 0, 0, 0); };
    let m: any;
    try {
      const el = document.createElement('div'); document.body.appendChild(el);
      await act(async () => { ReactDOMClient.createRoot(el).render(<Row />); });
      m = runtime.capture(findComponentsByName('Tick')[0]);
    } finally { Element.prototype.getBoundingClientRect = realRect; }
    // in the replica the root comes out 3 px right and 2 px down of where it was put (its own transform)
    const iframes = new Set<Window>();
    const realCreate = document.createElement.bind(document);
    (document as any).createElement = (tag: string, o?: any) => {
      const e = realCreate(tag, o);
      if (tag === 'iframe') queueMicrotask(() => { const w = (e as HTMLIFrameElement).contentWindow; if (w && !iframes.has(w)) { iframes.add(w); const P = (w as any).Element.prototype; P.getBoundingClientRect = function (this: Element) { return this.className === 'tick' ? new DOMRect(103, 52, 40, 20) : new DOMRect(0, 0, 0, 0); }; } });
      return e;
    };
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = false;
    try {
      const r = await runtime.mount(m.id, 'base', { settle: 0, isolated: true });
      const outer = getCell(r.cell)!.doc.querySelector('[data-prune-containing]') as HTMLElement;
      expect(outer.style.left).toBe('97px');
      expect(outer.style.top).toBe('48px');
      runtime.unmount(r.cell);
    } finally { (document as any).createElement = realCreate; }
  });
});
