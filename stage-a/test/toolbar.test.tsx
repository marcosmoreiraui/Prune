// @vitest-environment jsdom
// prune's toolbar on the app's view: visible, can be hidden (kept for the tab's life), no key of
// the app's is prune's (no ⌥ + click), and with a mode on a click pins and a double click opens the page.
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setServer } from '../canvas/comments';
import { createHost } from '../ui/host';
import { mountUi } from '../ui/mount';
import { App } from '../ui/App';
import type { GateApi, GateSelection } from '../ui/App';
import { screenComments } from '../ui/ScreenComments';
import { installSafetyNet, setSafetyNet, uninstallSafetyNet } from '../runtime/isolation';
import { drafts } from '../ui/drafts';
import { besideToolbar, liftOver, useLift, scrollerAt } from '../ui/screen-target';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock('@fontsource-variable/inter/files/inter-latin-opsz-normal.woff2?url', () => ({ default: 'inter.woff2' }));
vi.mock('@fontsource-variable/geist-mono/files/geist-mono-latin-wght-normal.woff2?url', () => ({ default: 'mono.woff2' }));

function Card() { return <article><button data-testid="go">Pay Ada</button></article>; }
function Page() { return <main><h1>Invoices</h1><Card /></main>; }

const posts: any[] = [];
beforeAll(() => {
  if (!(document as any).elementsFromPoint) (document as any).elementsFromPoint = () => [];
  if (!(globalThis as any).CSSStyleSheet?.prototype?.replaceSync) (globalThis as any).CSSStyleSheet = class { replaceSync() {} };
  if (!(globalThis as any).ResizeObserver) (globalThis as any).ResizeObserver = class { observe() {} disconnect() {} };
  setServer('http://prune.test/dist/');
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
    if (init && init.method === 'POST') {
      const body = JSON.parse(String(init.body));
      posts.push(body);
      return new Response(JSON.stringify({ ...body, id: 'srv-' + posts.length, n: posts.length, status: 'open' }), { status: 201 });
    }
    return new Response('[]', { status: 200 });
  }));
});
afterEach(() => { screenComments.reset(); drafts.reset(); vi.restoreAllMocks(); try { sessionStorage.clear(); } catch { /* none */ } });

const flush = async () => { for (let i = 0; i < 5; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };

async function setup() {
  document.body.innerHTML = '';
  const appEl = document.createElement('div'); document.body.appendChild(appEl);
  await act(async () => { createRoot(appEl).render(<Page />); });
  const button = appEl.querySelector('[data-testid="go"]') as HTMLElement;
  const host = createHost('');
  const ui = mountUi(host);
  let gate: GateApi | null = null;
  const opened: GateSelection[] = [];
  const render = () => ui.render(<App host={host} supported battery={null} register={(g) => { gate = g; }} onOpen={(s) => opened.push(s)} />);
  await act(async () => { render(); });
  const q = (s: string) => host.shadow.querySelector(s) as HTMLElement;
  const done = () => { ui.unmount(); host.destroy(); };
  return { appEl, button, host, q, gate: () => gate!, opened, render, done };
}

const click = (el: Element, detail = 1, x = 10, y = 10) => el.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, detail, clientX: x, clientY: y }));

// Hide toolbar lives in the toolbar's menu: opened with Enter, as a keyboard user would
async function hideToolbar(shadow: ShadowRoot, keyboard = true) {
  const more = shadow.querySelector('[data-prune-toolbar-more]') as HTMLElement;
  more.focus();
  await act(async () => { more.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true })); await new Promise((r) => setTimeout(r, 30)); });
  const item = [...shadow.querySelectorAll('[role="menuitem"]'), ...document.querySelectorAll('[role="menuitem"]')].find((x) => x.textContent === 'Hide toolbar') as HTMLElement;
  // picked with the pointer: a press on the item first (jsdom's Radix opens the menu by keyboard only)
  if (!keyboard) item.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }));
  await act(async () => { item.click(); await new Promise((r) => setTimeout(r, 30)); });
}

describe("prune's toolbar on the app", () => {
  it('is there when the app loads, with Open and Comment in words, and no mode on', async () => {
    const s = await setup();
    const bar = s.q('[data-prune-toolbar]');
    expect(bar).toBeTruthy();
    expect(bar.getAttribute('role')).toBe('toolbar');
    expect(s.q('[data-prune-select-toggle]').getAttribute('aria-pressed')).toBe('false');
    expect(s.q('[data-prune-screen-toggle]').getAttribute('aria-pressed')).toBe('false');
    expect(s.gate().toolbar.tool()).toBe('none');
    expect(s.q('[data-prune-select-layer]')).toBeNull();
    s.done();
  });

  it('with no mode on, ⌥ + click is the app\'s: nothing pinned, every event reaches the app', async () => {
    const s = await setup();
    const seen: string[] = [];
    for (const type of ['keydown', 'keyup', 'pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) document.addEventListener(type, () => seen.push(type));
    vi.spyOn(document as any, 'elementsFromPoint').mockReturnValue([s.host.element, s.button, document.body]);
    await act(async () => {
      s.button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Alt', altKey: true, bubbles: true }));
      for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) s.button.dispatchEvent(new MouseEvent(type, { bubbles: true, altKey: true, clientX: 10, clientY: 10 }));
      s.button.dispatchEvent(new MouseEvent('click', { bubbles: true, altKey: true, clientX: 10, clientY: 10 }));
      s.button.dispatchEvent(new KeyboardEvent('keyup', { key: 'Alt', bubbles: true }));
      s.button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    await flush();
    expect(seen).toEqual(['keydown', 'pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'keyup', 'keydown']);
    expect(s.gate().state().mode).toBe('idle');
    expect(s.opened).toHaveLength(0);
    s.done();
  });

  it('Select: a click pins the component and shows the menu, a double click opens its page; Esc unpins, then leaves', async () => {
    const s = await setup();
    await act(async () => { s.q('[data-prune-select-toggle]').click(); });
    expect(s.gate().toolbar.tool()).toBe('select');
    expect(s.q('[data-prune-select-toggle]').getAttribute('aria-pressed')).toBe('true');
    const layer = s.q('[data-prune-select-layer]');
    expect(layer).toBeTruthy();
    expect(s.host.shadow.activeElement).toBe(layer);
    expect(s.q('[role="status"]').textContent).toBe('Click for menu · Double-click to open');
    const seen: string[] = [];
    for (const type of ['pointerdown', 'mousedown', 'click', 'keydown']) document.addEventListener(type, () => seen.push(type));
    vi.spyOn(document as any, 'elementsFromPoint').mockReturnValue([s.host.element, s.button, s.button.parentElement, document.body]);
    await act(async () => { click(layer, 1); });
    await flush();
    expect(s.gate().state().mode).toBe('pinned');
    expect(s.gate().state().chain).toContain('Card');
    await act(async () => { click(layer, 2); });
    await flush();
    expect(s.opened).toHaveLength(1);
    expect(s.opened[0].element).toBe(s.button);
    // opening the page ends the select mode: the app gets its clicks back when the page closes
    expect(s.gate().toolbar.tool()).toBe('none');
    expect(seen).toEqual([]);

    await act(async () => { s.q('[data-prune-select-toggle]').click(); });
    await act(async () => { click(s.q('[data-prune-select-layer]'), 1); });
    await flush();
    expect(s.gate().state().mode).toBe('pinned');
    await act(async () => { s.q('[data-prune-select-layer]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    expect(s.gate().state().mode).toBe('inspect');
    await act(async () => { s.q('[data-prune-select-layer]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    expect(s.gate().toolbar.tool()).toBe('none');
    expect(s.q('[data-prune-select-layer]')).toBeNull();
    s.done();
  });

  it('Select and Comment exclude each other', async () => {
    const s = await setup();
    await act(async () => { s.q('[data-prune-select-toggle]').click(); });
    await act(async () => { s.q('[data-prune-screen-toggle]').click(); });
    expect(s.gate().toolbar.tool()).toBe('comment');
    expect(s.q('[data-prune-select-layer]')).toBeNull();
    expect(s.q('[data-prune-screen-layer]')).toBeTruthy();
    await act(async () => { s.q('[data-prune-select-toggle]').click(); });
    expect(s.q('[data-prune-screen-layer]')).toBeNull();
    expect(s.q('[data-prune-select-layer]')).toBeTruthy();
    s.done();
  });

  it('Comment stays on: three comments in a row, then off with the button, and with Esc; letters do nothing', async () => {
    const s = await setup();
    s.button.getBoundingClientRect = () => ({ left: 0, top: 0, width: 80, height: 32, right: 80, bottom: 32, x: 0, y: 0, toJSON() {} }) as DOMRect;
    vi.spyOn(document as any, 'elementsFromPoint').mockReturnValue([s.host.element, s.button, document.body]);
    posts.length = 0;
    await act(async () => { s.q('[data-prune-screen-toggle]').click(); });
    for (const text of ['One', 'Two', 'Three']) {
      await act(async () => { click(s.q('[data-prune-screen-layer]')); });
      await flush();
      const textarea = s.q('textarea') as HTMLTextAreaElement;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(textarea, text);
        textarea.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await act(async () => { textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', metaKey: true, bubbles: true })); });
      await flush();
      expect(s.q('[data-prune-screen-layer]')).toBeTruthy();
    }
    expect(posts.map((p) => p.text)).toEqual(['One', 'Two', 'Three']);
    expect(s.gate().toolbar.tool()).toBe('comment');
    await act(async () => { s.q('[data-prune-screen-toggle]').click(); });
    expect(s.gate().toolbar.tool()).toBe('none');
    expect(s.q('[data-prune-screen-layer]')).toBeNull();
    // on again, Esc on prune's layer turns it off too (no other key does anything: there are no shortcuts)
    await act(async () => { s.q('[data-prune-screen-toggle]').click(); });
    for (const k of ['c', 'o', 'h', 'v']) await act(async () => { s.q('[data-prune-screen-layer]').dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, composed: true })); });
    expect(s.gate().toolbar.tool()).toBe('comment');
    await act(async () => { s.q('[data-prune-screen-layer]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true })); });
    expect(s.gate().toolbar.tool()).toBe('none');
    expect(s.q('[data-prune-screen-layer]')).toBeNull();
    s.done();
  });

  describe('writing a comment', () => {
    const type = async (s: Awaited<ReturnType<typeof setup>>, text: string) => { const el = s.q('textarea') as HTMLTextAreaElement; await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(el, text); el.dispatchEvent(new Event('input', { bubbles: true })); }); };
    const esc = (s: Awaited<ReturnType<typeof setup>>, where: string) => act(async () => { s.q(where).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable: true })); });
    const open = async (s: Awaited<ReturnType<typeof setup>>) => { await act(async () => { click(s.q('[data-prune-screen-layer]')); }); await flush(); };
    const begin = async () => {
      const s = await setup();
      s.button.getBoundingClientRect = () => ({ left: 0, top: 0, width: 80, height: 32, right: 80, bottom: 32, x: 0, y: 0, toJSON() {} }) as DOMRect;
      vi.spyOn(document as any, 'elementsFromPoint').mockReturnValue([s.host.element, s.button, document.body]);
      posts.length = 0;
      await act(async () => { s.q('[data-prune-screen-toggle]').click(); });
      await open(s);
      return s;
    };
    const text = (s: Awaited<ReturnType<typeof setup>>) => (s.q('textarea') as HTMLTextAreaElement | null)?.value;

    it('Esc goes back one step at a time: the box, then Comment; also with the focus out of the box', async () => {
      const s = await begin();
      await esc(s, 'textarea');
      expect(s.q('textarea')).toBeNull(); expect(s.gate().toolbar.tool()).toBe('comment');
      await open(s); await esc(s, '[data-prune-screen-layer]');
      expect(s.q('textarea')).toBeNull(); expect(s.gate().toolbar.tool()).toBe('comment');
      await esc(s, '[data-prune-screen-layer]');
      expect(s.gate().toolbar.tool()).toBe('none');
      s.done();
    });
    it('a click outside does not throw away what is written; Cancel and Esc do', async () => {
      const s = await begin();
      // nothing written: it closes
      await open(s); expect(s.q('textarea')).toBeNull();
      await open(s); await type(s, 'Too close');
      await open(s); expect(text(s)).toBe('Too close');
      // Comment off and on: it is there in the next box
      await act(async () => { s.q('[data-prune-screen-toggle]').click(); }); expect(s.q('textarea')).toBeNull();
      await act(async () => { s.q('[data-prune-screen-toggle]').click(); }); await open(s); expect(text(s)).toBe('Too close');
      await act(async () => { [...s.host.shadow.querySelectorAll('button')].find((b) => b.textContent === 'Cancel')!.click(); });
      await open(s); expect(text(s)).toBe('');
      await type(s, 'Again'); await esc(s, 'textarea'); await open(s); expect(text(s)).toBe('');
      s.done();
    });
    it('one sent while the app still loads says it is on its way, is sent once, and can be called off', async () => {
      const target = await import('../ui/screen-target');
      const real = target.describeScreenTarget;
      let go = () => {};
      const slow = vi.spyOn(target, 'describeScreenTarget').mockImplementation(async (el) => { await new Promise<void>((ok) => { go = ok; }); return real(el); });
      const s = await begin();
      const add = () => [...s.host.shadow.querySelectorAll('button')].find((b) => /^Add/.test(b.textContent || ''))!;
      await type(s, 'Too close');
      await act(async () => { add().click(); });
      await act(async () => { await new Promise((r) => setTimeout(r, 260)); });
      expect(add().textContent).toBe('Adding…'); expect(add().getAttribute('aria-disabled')).toBe('true');
      expect(s.host.shadow.querySelector('[data-composer] [role=status]')!.textContent).toBe('Adding…');
      await act(async () => { add().click(); });
      await act(async () => { go(); }); await flush();
      expect(posts.map((p) => p.text)).toEqual(['Too close']); expect(s.q('textarea')).toBeNull();
      await open(s); await type(s, 'Not this one'); await act(async () => { add().click(); });
      await esc(s, 'textarea'); await act(async () => { go(); }); await flush();
      expect(posts).toHaveLength(1); expect(s.q('textarea')).toBeNull();
      // another box opened and left meanwhile does not bring the first one back
      await open(s); await type(s, 'Nor this one'); await act(async () => { add().click(); }); const first = go;
      await esc(s, 'textarea'); await open(s); await type(s, 'Nor the other'); await act(async () => { add().click(); }); await esc(s, 'textarea'); await act(async () => { first(); go(); }); await flush();
      expect(posts).toHaveLength(1);
      slow.mockRestore(); s.done();
    });
    it('one called off while the server takes it goes from there too, with no pin', async () => {
      const s = await begin(), real = globalThis.fetch; let go = () => {}; const asked: [string, any][] = [];
      vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => { if (init?.method === 'POST') { asked.push([new URL(url).pathname, JSON.parse(String(init.body))]); if (/comments$/.test(url)) await new Promise<void>((ok) => { go = ok; }); } return real(url, init); });
      try {
        await type(s, 'Too close'); await act(async () => { [...s.host.shadow.querySelectorAll('button')].find((b) => b.textContent === 'Add comment')!.click(); }); await flush();
        await esc(s, 'textarea'); await act(async () => { go(); }); await flush();
        expect(asked.map(([p]) => p)).toEqual([expect.stringMatching(/comments$/), expect.stringMatching(/comments\/delete$/)]);
        expect(asked[1][1].id).toMatch(/^srv-/); expect(screenComments.all()).toEqual([]);
      } finally { vi.stubGlobal('fetch', real); s.done(); }
    });
    it('goes to the screen its box was opened on, though the app went to another; a click there takes the box and its text along', async () => {
      const s = await begin(), from = location.pathname;
      const add = () => [...s.host.shadow.querySelectorAll('button')].find((b) => b.textContent === 'Add comment')!;
      try {
        await type(s, 'Too close'); history.pushState(null, '', '/other');
        await act(async () => { add().click(); }); await flush(); expect(posts[0].route).toBe(from);
        history.pushState(null, '', from); await open(s); await type(s, 'This one'); history.pushState(null, '', '/other');
        await open(s); expect(text(s)).toBe('This one');
        // written for another element: selected, so typing replaces it
        const t = s.host.shadow.querySelector('textarea')!; expect([t.selectionStart, t.selectionEnd]).toEqual([0, 8]); await act(async () => { add().click(); }); await flush();
        expect(posts[1]).toMatchObject({ text: 'This one', route: '/other' });
      } finally { history.pushState(null, '', from); s.done(); }
    });
  });

  it('with a native modal of the app open, it is inside it, on top, and back once it closes or goes away', async () => {
    const s = await setup();
    const modal = new Set<Element>(), matches = Element.prototype.matches;
    vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, q: string) { return q === ':modal' ? modal.has(this) : matches.call(this, q); });
    const dialog = (parent: Element) => { const d = document.createElement('dialog'); parent.append(d); modal.add(d); d.setAttribute('open', ''); return d; };
    const at = () => s.host.element.parentNode;
    expect(at()).toBe(document.documentElement);
    const one = dialog(document.body); await flush(); expect(at()).toBe(one);
    // the app's first and last elements are still the first and the last
    const full = document.createElement('dialog'); full.innerHTML = '<h2></h2><p></p>'; document.body.append(full); modal.add(full); full.setAttribute('open', ''); await flush();
    expect(at()).toBe(full); expect([full.firstElementChild!.tagName, full.lastElementChild!.tagName]).toEqual(['H2', 'P']); modal.delete(full); full.remove(); await flush();
    const two = dialog(document.body); await flush(); expect(at()).toBe(two);
    two.removeAttribute('open'); modal.delete(two); await flush(); expect(at()).toBe(one);
    // two in the same turn, the last one first in the page
    const last = document.createElement('dialog'); document.body.prepend(last); const before = document.createElement('dialog'); document.body.append(before);
    for (const d of [before, last]) { modal.add(d); d.setAttribute('open', ''); } await flush(); expect(at()).toBe(last);
    // the one under closed and opened again at once is on top
    before.removeAttribute('open'); before.setAttribute('open', ''); await flush(); expect(at()).toBe(before);
    for (const d of [before, last]) { modal.delete(d); d.removeAttribute('open'); } await flush(); expect(at()).toBe(one);
    // the app takes it out without closing it
    one.remove(); await flush(); expect(at()).toBe(document.documentElement);
    // one that is not modal leaves the rest of the page alive
    const plain = document.createElement('dialog'); document.body.append(plain); plain.setAttribute('open', ''); await flush();
    expect(at()).toBe(document.documentElement);
    expect(s.q('[data-prune-screen-toggle]')).toBeTruthy();
    s.done();
  });

  it('hides to a handle and comes back; hidden is kept for the tab (a reload keeps it), under one key of prune\'s', async () => {
    const s = await setup();
    await act(async () => { s.q('[data-prune-screen-toggle]').click(); });
    await hideToolbar(s.host.shadow);
    expect(s.q('[data-prune-toolbar]')).toBeNull();
    expect(s.gate().toolbar.tool()).toBe('none');
    expect(s.q('[data-prune-screen-layer]')).toBeNull();
    const handle = s.q('[data-prune-toolbar-handle]');
    expect(handle.getAttribute('aria-label')).toBe("Show prune's toolbar");
    expect(handle.textContent).toBe('prune');
    expect(Object.keys(sessionStorage)).toEqual(['prune:toolbar']);
    expect(localStorage.length).toBe(0);
    s.done();
    // a reload: a new toolbar starts hidden
    const again = await setup();
    expect(again.q('[data-prune-toolbar]')).toBeNull();
    await act(async () => { again.q('[data-prune-toolbar-handle]').click(); });
    expect(again.q('[data-prune-toolbar]')).toBeTruthy();
    expect(sessionStorage.length).toBe(0);
    again.done();
  });

  it('hidden and shown while the net holds the page\'s writes (a page closing) is kept all the same', async () => {
    installSafetyNet();
    try {
      setSafetyNet(true);
      const s = await setup();
      await hideToolbar(s.host.shadow);
      expect(sessionStorage.getItem('prune:toolbar')).toBe('hidden');
      await act(async () => { s.q('[data-prune-toolbar-handle]').click(); });
      expect(sessionStorage.getItem('prune:toolbar')).toBeNull();
      s.done();
    } finally { setSafetyNet(false); uninstallSafetyNet(); }
  });

  it("the menu: a click on it right after a click on the app is a double click (opens); two clicks on the menu alone stay clicks", async () => {
    const s = await setup();
    const box = { left: 100, top: 100, width: 80, height: 32, right: 180, bottom: 132, x: 100, y: 100, toJSON() {} } as DOMRect;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(box);
    vi.spyOn(document as any, 'elementsFromPoint').mockReturnValue([s.host.element, s.button, document.body]);
    await act(async () => { s.q('[data-prune-select-toggle]').click(); });
    await act(async () => { click(s.q('[data-prune-select-layer]'), 1, 120, 110); });
    await flush();
    await act(async () => { await new Promise((r) => setTimeout(r, 200)); });
    const menu = s.q('[data-prune-gate-bar]');
    expect(menu).toBeTruthy();
    // the pinned component's name is in the menu; the label over the outline is not repeated
    expect(s.host.shadow.querySelectorAll('[data-pinned]').length).toBeLessThanOrEqual(1);
    await act(async () => { await new Promise((r) => setTimeout(r, 600)); });
    const parent = Array.from(menu.querySelectorAll('button')).pop()!;
    await act(async () => { click(parent, 2); });
    await flush();
    expect(s.opened).toHaveLength(0);
    await act(async () => { click(s.q('[data-prune-select-layer]'), 1, 120, 110); });
    await flush();
    await act(async () => { click(s.q('[data-prune-gate-bar] button'), 2); });
    await flush();
    expect(s.opened).toHaveLength(1);
    s.done();
  });

  it('turning a mode off gives the focus back to the app element that had it', async () => {
    const s = await setup();
    // no key left down from another test (a window that loses the focus forgets them)
    window.dispatchEvent(new Event('blur'));
    const input = document.createElement('input'); s.appEl.appendChild(input); input.focus();
    const bar = s.q('[data-prune-toolbar]');
    await act(async () => { bar.dispatchEvent(new Event('pointerdown', { bubbles: true, composed: true })); s.q('[data-prune-select-toggle]').click(); });
    expect(document.activeElement).not.toBe(input);
    await act(async () => { s.q('[data-prune-select-toggle]').click(); });
    await flush();
    expect(document.activeElement).toBe(input);
    s.done();
  });

  it('with a mode on, the focus does not leave prune for the app', async () => {
    const s = await setup();
    const input = document.createElement('input'); s.appEl.appendChild(input);
    await act(async () => { s.q('[data-prune-select-toggle]').click(); });
    const layer = s.q('[data-prune-select-layer]');
    expect(s.host.shadow.activeElement).toBe(layer);
    await act(async () => { layer.dispatchEvent(new FocusEvent('focusout', { bubbles: true, composed: true, relatedTarget: input })); });
    expect(s.host.shadow.activeElement).toBe(layer);
    s.done();
  });

  it('hiding moves the focus to the handle, showing to Open', async () => {
    const s = await setup();
    await hideToolbar(s.host.shadow);
    expect(s.host.shadow.activeElement).toBe(s.q('[data-prune-toolbar-handle]'));
    await act(async () => { s.q('[data-prune-toolbar-handle]').click(); });
    expect(s.host.shadow.activeElement).toBe(s.q('[data-prune-select-toggle]'));
    s.done();
  });

  it('on a React prune does not run on: Open off, the versions said beside it; the menu to hide still there; no comment mode', async () => {
    document.body.innerHTML = '';
    const host = createHost('');
    const ui = mountUi(host);
    await act(async () => { ui.render(<App host={host} supported={false} battery={null} register={() => {}} onOpen={() => {}} />); });
    const sel = host.shadow.querySelector('[data-prune-select-toggle]')!;
    expect(sel.getAttribute('aria-label')).toBe('Open a component');
    expect(sel.getAttribute('aria-disabled')).toBe('true');
    expect(host.shadow.querySelector('[data-prune-toolbar-more]')).toBeTruthy();
    expect(host.shadow.querySelector('[data-prune-screen-toggle]')).toBeNull();
    await act(async () => { (sel as HTMLElement).click(); });
    expect(host.shadow.querySelector('[data-prune-select-layer]')).toBeNull();
    ui.unmount(); host.destroy();
  });
});

describe('under prune\'s layer', () => {
  const styled = (el: Element, css: Record<string, string>) => { (el as any).__css = css; };
  beforeEach(() => {
    const real = window.getComputedStyle.bind(window);
    vi.spyOn(window, 'getComputedStyle').mockImplementation(((el: Element) => ({ ...real(el), ...((el as any).__css || {}), getPropertyValue: () => '' })) as any);
  });

  it('the wheel finds the app container that scrolls that way, not the page', () => {
    document.body.innerHTML = '<div id="list"><p id="row">x</p></div>';
    const list = document.getElementById('list')!, row = document.getElementById('row')!;
    styled(list, { overflowY: 'auto', overflowX: 'visible' });
    Object.defineProperties(list, { scrollHeight: { value: 500, configurable: true }, clientHeight: { value: 100, configurable: true }, scrollTop: { value: 0, writable: true, configurable: true } });
    vi.spyOn(document as any, 'elementsFromPoint').mockReturnValue([document.createElement('prune-root'), row, list, document.body]);
    expect(scrollerAt(1, 1, 0, 40)).toBe(list);
    // at its top it can't go further up: the window takes it
    expect(scrollerAt(1, 1, 0, -40)).toBeNull();
    list.scrollTop = 400;
    expect(scrollerAt(1, 1, 0, 40)).toBeNull();
    expect(scrollerAt(1, 1, 0, -40)).toBe(list);
  });

  it('finds a 40 px floating button between where five points across would look', () => {
    document.body.innerHTML = '<div id="fab"></div>';
    const fab = document.getElementById('fab')!;
    styled(fab, { position: 'fixed' });
    fab.getBoundingClientRect = () => ({ top: 700, left: 930, width: 40, height: 40, bottom: 740, right: 970, x: 930, y: 700, toJSON() {} }) as DOMRect;
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
    Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true });
    // a toolbar 380 px wide from x = 884: five points across fall at 884, 979, 1074…, none on the button
    const box = { x: 884, y: 740, width: 380, height: 44 };
    vi.spyOn(document as any, 'elementsFromPoint').mockImplementation(((x: number, y: number) => (x >= 930 && x <= 970 && y >= 700 && y <= 790 ? [fab, document.body] : [document.body])) as any);
    expect(liftOver(box)).toBe(740 + 44 - 700 + 8);
  });
  it("the toolbar goes up over the app's floating button under its corner, not over a tall fixed panel", () => {
    document.body.innerHTML = '<div id="fab"><button id="b">+</button></div><aside id="side"></aside>';
    const fab = document.getElementById('fab')!, b = document.getElementById('b')!, side = document.getElementById('side')!;
    styled(fab, { position: 'fixed' }); styled(b, { position: 'static' }); styled(side, { position: 'fixed' });
    fab.getBoundingClientRect = () => ({ top: 700, left: 1200, width: 40, height: 40, bottom: 740, right: 1240, x: 1200, y: 700, toJSON() {} }) as DOMRect;
    side.getBoundingClientRect = () => ({ top: 0, left: 1000, width: 280, height: 800, bottom: 800, right: 1280, x: 1000, y: 0, toJSON() {} }) as DOMRect;
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
    Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true });
    const box = { x: 1124, y: 740, width: 140, height: 44 };
    vi.spyOn(document as any, 'elementsFromPoint').mockReturnValue([b, fab, document.body]);
    expect(liftOver(box)).toBe(740 + 44 - 700 + 8);
    (document as any).elementsFromPoint.mockReturnValue([side, document.body]);
    expect(liftOver(box)).toBe(0);
    (document as any).elementsFromPoint.mockReturnValue([document.body]);
    expect(liftOver(box)).toBe(0);
  });

  it('hidden with the pointer: the handle takes no focus (no ring, no tooltip nobody asked for)', async () => {
    const s = await setup();
    await hideToolbar(s.host.shadow, false);
    expect(s.q('[data-prune-toolbar-handle]')).toBeTruthy();
    expect(s.host.shadow.activeElement).not.toBe(s.q('[data-prune-toolbar-handle]'));
    s.done();
  });

  // a window of 1280 × 800 drawn by boxes: what is under a point is the last box that holds it
  function drawn(boxes: [HTMLElement, [number, number, number, number], Record<string, string>?][]) {
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
    Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true });
    for (const [el, [x, y, width, height], css] of boxes) {
      el.getBoundingClientRect = () => ({ x, y, width, height, left: x, top: y, right: x + width, bottom: y + height, toJSON() {} }) as DOMRect;
      styled(el, css || {});
    }
    const at = (x: number, y: number) => [...boxes].reverse().filter(([, [bx, by, w, h], css]) => css?.pointerEvents !== 'none' && x >= bx && x < bx + w && y >= by && y < by + h).map(([el]) => el);
    vi.spyOn(document as any, 'elementsFromPoint').mockImplementation(((x: number, y: number) => [...at(x, y), document.body]) as any);
  }
  const scrolls = (el: Element, scrollHeight: number, clientHeight: number, scrollTop: number) => Object.defineProperties(el, {
    scrollHeight: { value: scrollHeight, configurable: true }, clientHeight: { value: clientHeight, configurable: true }, scrollTop: { value: scrollTop, writable: true, configurable: true },
  });
  const bar = { x: 948, y: 740, width: 316, height: 44 };

  it('goes over the message field whose send button is beside it, off or not, and over its frame', () => {
    document.body.innerHTML = '<form><button disabled>Send</button></form>';
    const form = document.querySelector('form')!, send = document.querySelector('button')!;
    drawn([[form, [322, 718, 636, 64], { backgroundColor: 'rgb(255, 255, 255)' }], [send, [910, 734, 36, 36]]]);
    expect(liftOver(bar)).toBe(784 - 718 + 8);
  });

  it('a control inside a card: over the control, not over the whole card; text alone moves nothing', () => {
    document.body.innerHTML = '<section><p>$99.00</p><button>Save</button></section>';
    const card = document.querySelector('section')!, text = document.querySelector('p')!, save = document.querySelector('button')!;
    drawn([[card, [800, 500, 480, 300], { backgroundColor: 'rgb(255, 255, 255)' }], [text, [1100, 750, 60, 20]], [save, [1000, 745, 80, 32]]]);
    expect(liftOver(bar)).toBe(784 - 745 + 8);
    drawn([[card, [800, 500, 480, 300]], [text, [1100, 750, 60, 20]]]);
    expect(liftOver(bar)).toBe(0);
  });

  it('what scrolls by is left alone; at the end of the scroll, where it can\'t be brought out, the toolbar goes over it', () => {
    document.body.innerHTML = '<main><button>Last</button></main>';
    const main = document.querySelector('main')!, last = document.querySelector('button')!;
    drawn([[main, [0, 0, 1280, 800], { overflowY: 'auto' }], [last, [1000, 750, 80, 32]]]);
    scrolls(main, 2000, 800, 0);
    expect(liftOver(bar)).toBe(0);
    scrolls(main, 2000, 800, 1200);
    expect(liftOver(bar)).toBe(784 - 750 + 8);
    // a few pixels left are not enough to bring it out
    scrolls(main, 2000, 800, 1190);
    expect(liftOver(bar)).toBe(784 - 750 + 8);
  });

  it('looks again where it goes, and with no free place it covers the fewest controls, nearest its corner; the same place every time', () => {
    document.body.innerHTML = '<button>0</button>'.repeat(16);
    const all = [...document.querySelectorAll('button')];
    drawn([[all[0], [1000, 750, 80, 32]], [all[1], [1000, 690, 80, 32]]]);
    expect(liftOver(bar)).toBe(784 - 690 + 8);
    // one every 50 px up to the top: two under the corner, one under the next place up, and so on
    drawn(all.map((b, i) => [b, [1000, 760 - i * 50, 80, 40]]));
    const places: number[] = [];
    for (let i = 0; i < 5; i++) places.push(liftOver(bar));
    expect(places).toEqual(Array(5).fill(784 - 710 + 8));
    // never over something fixed when there is another place
    const footer = document.createElement('footer'); document.body.append(footer);
    drawn([...all.map((b, i) => [b, [1000, 760 - i * 50, 80, 40]] as [HTMLElement, [number, number, number, number]]), [footer, [0, 640, 1280, 64], { position: 'fixed' }]]);
    expect(liftOver(bar)).toBe(784 - 560 + 8);
  });

  it('an area that only takes the focus is not a control; a control 2 px over the toolbar is in its way (8 px of air all around)', () => {
    document.body.innerHTML = '<button>Near</button><div tabindex="0"></div>';
    const near = document.querySelector('button')!, area = document.querySelector('div')!;
    drawn([[area, [900, 600, 380, 200]]]);
    expect(liftOver(bar)).toBe(0);
    drawn([[near, [1000, 706, 80, 32]]]);
    expect(liftOver(bar)).toBe(784 - 706 + 8);
    drawn([[near, [1000, 700, 80, 32]]]);
    expect(liftOver(bar)).toBe(0);
  });

  it('a control that is off and lets the pointer through still counts; a hidden or covered one does not', () => {
    document.body.innerHTML = '<main><button disabled>Send</button></main><aside></aside>';
    const main = document.querySelector('main')!, send = document.querySelector('button')!, over = document.querySelector('aside')!;
    const page: [HTMLElement, [number, number, number, number]] = [main, [0, 0, 1280, 800]];
    drawn([page, [send, [1000, 745, 36, 36], { pointerEvents: 'none' }]]);
    expect(liftOver(bar)).toBe(784 - 745 + 8);
    drawn([page, [send, [1000, 745, 36, 36], { pointerEvents: 'none', visibility: 'hidden' }]]);
    expect(liftOver(bar)).toBe(0);
    drawn([page, [send, [1000, 745, 36, 36], { pointerEvents: 'none' }], [over, [900, 700, 380, 100]]]);
    expect(liftOver(bar)).toBe(0);
  });

  it('knows what scroll is left: a sticky side panel, a chat drawn from its end, a page that scrolls in <body>', () => {
    document.body.innerHTML = '<aside><button>Save</button></aside>';
    const aside = document.querySelector('aside')!, save = document.querySelector('button')!;
    const root = document.documentElement;
    scrolls(root, 3000, 800, 0);
    try {
      drawn([[aside, [980, 0, 300, 800], { position: 'sticky' }], [save, [1000, 745, 80, 32]]]);
      expect(liftOver(bar)).toBe(784 - 745 + 8);
      drawn([[aside, [980, 0, 300, 800], { position: 'static' }], [save, [1000, 745, 80, 32]]]);
      expect(liftOver(bar)).toBe(0);
      scrolls(root, 800, 800, 0);
      drawn([[aside, [0, 0, 1280, 800], { overflowY: 'auto', display: 'flex', flexDirection: 'column-reverse' }], [save, [1000, 745, 80, 32]]]);
      scrolls(aside, 2000, 800, 0);
      expect(liftOver(bar)).toBe(784 - 745 + 8);
      scrolls(aside, 2000, 800, -600);
      expect(liftOver(bar)).toBe(0);
      drawn([[aside, [0, 0, 1280, 800], {}], [save, [1000, 745, 80, 32]]]);
      styled(root, { overflowY: 'hidden' }); styled(document.body, { overflowY: 'auto' });
      scrolls(document.body, 2000, 800, 0);
      expect(liftOver(bar)).toBe(0);
      scrolls(document.body, 2000, 800, 1200);
      expect(liftOver(bar)).toBe(784 - 745 + 8);
    } finally {
      for (const e of [root, document.body] as any[]) { delete e.__css; delete e.scrollHeight; delete e.clientHeight; delete e.scrollTop; }
    }
  });

  it('near the end of the scroll it stays in its corner while what is left brings the control out, and no far place counts as free', () => {
    document.body.innerHTML = '<main>' + '<button>x</button>'.repeat(16) + '</main>';
    const main = document.querySelector('main')!, all = [...document.querySelectorAll('button')];
    const boxes = (from: number): [HTMLElement, [number, number, number, number], Record<string, string>?][] => [[main, [0, 0, 1280, 800], { overflowY: 'auto' }], ...all.map((b, i) => [b, [1215, from - i * 49, 32, 32]] as [HTMLElement, [number, number, number, number]])];
    scrolls(main, 840, 800, 0);
    drawn(boxes(745));
    expect(liftOver(bar)).toBe(0);
    // 20 px left bring out some of the buttons far up, not the one under the corner: it doesn't go there
    scrolls(main, 820, 800, 0);
    expect(liftOver(bar)).toBeLessThan(150);
  });

  it("with a button on every row and no free place, at the end of the scroll the last row's stays in reach", () => {
    document.body.innerHTML = '<main>' + '<button>⋯</button>'.repeat(16) + '</main>';
    const main = document.querySelector('main')!, rows = [...document.querySelectorAll('button')].reverse();
    // rows of 49 px; the last one ends under the toolbar's corner and scrolling back 40 px leaves it there
    const at = (scrolled: number) => { drawn([[main, [0, 0, 1280, 800], { overflowY: 'auto' }], ...rows.map((b, i) => [b, [1215, 745 - i * 49 + 40 - scrolled, 32, 32]] as [HTMLElement, [number, number, number, number]])]); scrolls(main, 840, 800, scrolled); };
    at(40);
    const y = 740 - liftOver(bar);
    // off the last row, on the one above: that one is free of the toolbar's corner as soon as the page goes back
    expect(y + 44 + 8).toBeLessThanOrEqual(745);
    expect(rows.filter((b) => { const r = b.getBoundingClientRect(); return r.bottom > y && r.top < y + 44; })).toEqual([rows[1]]);
  });

  it('looks one place at a time when the page is slow to read, and ends in the same place', async () => {
    document.body.innerHTML = '<main>' + '<button>x</button>'.repeat(6) + '</main>';
    const all = [...document.querySelectorAll('button')];
    const box = (top: number): [HTMLElement, [number, number, number, number]][] => all.map((b, i) => [b, [1000, top - i * 49, 80, 32]]);
    const wait = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
    drawn(box(750));
    let t = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => (t += 20));
    const slices = vi.spyOn(window, 'setTimeout');
    const ref = { current: document.createElement('div') };
    ref.current.getBoundingClientRect = () => ({ ...bar, left: bar.x, top: bar.y, right: bar.x + bar.width, bottom: bar.y + bar.height, toJSON() {} }) as DOMRect;
    let lift = -1;
    const Probe = () => { lift = useLift(ref); return null; };
    const at = document.createElement('div'); const root = createRoot(at);
    try {
      await act(async () => { root.render(<Probe />); });
      expect(lift).toBe(0);
      await wait(60);
      expect(lift).toBe(liftOver(bar));
      expect(lift).toBeGreaterThan(200);
      expect(slices.mock.calls.filter(([, ms]) => ms === 0).length).toBeGreaterThan(3);
    } finally { await act(async () => { root.unmount(); }); clock.mockRestore(); slices.mockRestore(); document.body.innerHTML = ''; }
  });

  describe('when the toolbar moves', () => {
    const wait = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
    const tick = (ms: number) => act(async () => { vi.advanceTimersByTime(ms); });
    const say = (type: string, on: EventTarget = document, more = {}) => on.dispatchEvent(Object.assign(new Event(type, { bubbles: true }), more));
    /** useLift alone, on a box in the corner; `busy` as in the app with a mode on */
    const probe = async () => {
      document.body.innerHTML = '<button id="b">x</button><div id="list"></div>';
      const ref = { current: document.createElement('div') }, at = { lift: -1, busy: (_: boolean) => {}, done: async () => {} };
      ref.current.getBoundingClientRect = () => ({ ...bar, left: bar.x, top: bar.y, right: bar.x + bar.width, bottom: bar.y + bar.height, toJSON() {} }) as DOMRect;
      const Probe = ({ busy }: { busy: boolean }) => { at.lift = useLift(ref, busy); return null; };
      const root = createRoot(document.createElement('div'));
      drawn([]);
      await act(async () => { root.render(<Probe busy={false} />); });
      at.busy = (busy) => act(() => { root.render(<Probe busy={busy} />); });
      at.done = async () => { await act(async () => { root.unmount(); }); document.body.innerHTML = ''; };
      return at;
    };
    const covered = () => drawn([[document.getElementById('b')!, [1000, 750, 80, 32]]]);
    const up = 784 - 750 + 8;

    it("stays with the browser's own drag: it cancels the pointer while the button is down", async () => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
      const p = await probe();
      try {
        say('pointerdown'); say('dragstart'); say('pointercancel');
        covered();
        await tick(5000);
        expect(p.lift).toBe(0);
        say('dragend');
        await tick(2000);
        expect(p.lift).toBe(up);
        drawn([]);
        say('pointerdown'); say('dragstart'); say('pointercancel');
        await tick(5000);
        expect(p.lift).toBe(up);
        // dropped where nobody said
        say('pointermove', document, { buttons: 0 });
        await tick(2000);
        expect(p.lift).toBe(0);
      } finally { await p.done(); vi.useRealTimers(); }
    });

    it('a strip that scrolls by itself at the top does not hold it, one under it does', async () => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
      const p = await probe();
      try {
        const list = document.getElementById('list')!;
        const strip = (top: number) => { list.getBoundingClientRect = () => ({ x: 0, y: top, left: 0, top, right: 1280, bottom: top + 40, width: 1280, height: 40, toJSON() {} }) as DOMRect; };
        covered();
        strip(745);
        for (let i = 0; i < 12; i++) { say('scroll', list); await tick(500); }
        expect(p.lift).toBe(0);
        strip(0);
        for (let i = 0; i < 6; i++) { say('scroll', list); await tick(500); }
        expect(p.lift).toBe(up);
      } finally { await p.done(); vi.useRealTimers(); }
    });

    it('a resize places it even with a mode on and when a scroll or a press cuts its look; a check does not cut it', async () => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
      const p = await probe();
      let t = 0;
      const clock = vi.spyOn(performance, 'now').mockImplementation(() => (t += 20));
      try {
        for (const cut of [() => say('scroll'), () => say('pointerdown'), () => { vi.advanceTimersByTime(1000); }]) {
          p.busy(true);
          drawn([]);
          await act(async () => { window.dispatchEvent(new Event('resize')); }); await wait(20);
          expect(p.lift).toBe(0);
          covered();
          await act(async () => { window.dispatchEvent(new Event('resize')); cut(); });
          await tick(1000); await wait(20);
          expect(p.lift).toBe(up);
          say('pointerup');
        }
        // the mode that starts between the two parts of a look stops a move that nobody asked for
        p.busy(false);
        drawn([]);
        await tick(1000); await wait(20); await tick(1000); await wait(20);
        expect(p.lift).toBe(0);
        covered();
        await tick(1000); await wait(20);
        vi.advanceTimersByTime(1000); p.busy(true); await wait(20);
        expect(p.lift).toBe(0);
        p.busy(false);
        await tick(1000); await wait(20); await tick(1000); await wait(20);
        expect(p.lift).toBe(up);
      } finally { clock.mockRestore(); await p.done(); vi.useRealTimers(); }
    });

    it('a look longer than the second between two checks still ends', async () => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
      const p = await probe();
      let t = 0;
      const clock = vi.spyOn(performance, 'now').mockImplementation(() => (t += 20));
      try {
        const list = document.getElementById('list')!;
        list.innerHTML = '<button>x</button>'.repeat(8);
        drawn([...list.children].map((b, i) => [b as HTMLElement, [1000, 750 - i * 49, 80, 32]] as [HTMLElement, [number, number, number, number]]));
        // a check between every two parts of it
        for (let i = 0; i < 40; i++) { await tick(1000); await wait(0); }
        expect(p.lift).toBe(liftOver(bar));
        expect(p.lift).toBeGreaterThan(300);
      } finally { clock.mockRestore(); await p.done(); vi.useRealTimers(); }
    });

    it('takes every listener and timer with it', async () => {
      const on = vi.spyOn(window, 'addEventListener'), off = vi.spyOn(window, 'removeEventListener');
      const start = vi.spyOn(window, 'setInterval'), end = vi.spyOn(window, 'clearInterval');
      const p = await probe();
      say('scroll'); say('scrollend');
      await p.done();
      const key = (c: any[]) => c[0] + (c[2] === true || c[2]?.capture === true);
      const mine = on.mock.calls.filter((c) => ['resize', 'pointerdown', 'pointerup', 'pointercancel', 'dragstart', 'dragend', 'blur', 'pointermove', 'scroll', 'scrollend'].includes(c[0] as string));
      expect(mine.length).toBe(10);
      for (const c of mine) expect(off.mock.calls.some((o) => key(o) === key(c) && o[1] === c[1]), String(c[0])).toBe(true);
      expect(start.mock.results.length).toBe(3);
      for (const r of start.mock.results) expect(end.mock.calls.some((c) => c[0] === r.value)).toBe(true);
      for (const m of [on, off, start, end]) m.mockRestore();
    });
  });

  it('what opens beside the toolbar goes above it, or below when it is up, and never past the window', () => {
    expect(besideToolbar(0, 800)).toEqual({ bottom: 68, '--room': 'calc(100vh - 96px)' });
    expect(besideToolbar(600, 800)).toEqual({ top: 192, '--room': '592px' });
  });

  it('never moves while it is used: a mode on, the focus or the pointer on it, a button down, its menu open, a scroll; after, once two checks agree', async () => {
    const s = await setup();
    document.body.insertAdjacentHTML('beforeend', '<button id="under">Send</button>');
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      const proto = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(() => ({ x: 948, y: 740, left: 948, top: 740, right: 1264, bottom: 784, width: 316, height: 44, toJSON() {} }) as DOMRect);
      const corner = () => s.q('[data-prune-toolbar]').parentElement!.style.bottom;
      // remount the checks on the fake clock: hide and show
      await hideToolbar(s.host.shadow);
      await act(async () => { s.q('[data-prune-toolbar-handle]').click(); });
      (s.host.shadow.activeElement as HTMLElement | null)?.blur();
      expect(corner()).toBe('');
      await act(async () => { s.gate().toolbar.setTool('comment'); });
      drawn([[document.getElementById('under')!, [1000, 750, 80, 32]]]);
      await act(async () => { vi.advanceTimersByTime(5000); });
      expect(corner()).toBe('');
      await act(async () => { s.gate().toolbar.setTool('none'); });
      s.q('[data-prune-select-toggle]').focus();
      await act(async () => { vi.advanceTimersByTime(5000); });
      expect(corner()).toBe('');
      s.q('[data-prune-select-toggle]').blur();
      // the pointer on it, or on a notice beside it
      const bar2 = s.q('[data-prune-toolbar]').parentElement!, real = bar2.matches.bind(bar2);
      bar2.matches = ((q: string) => q === ':hover' || real(q)) as any;
      await act(async () => { vi.advanceTimersByTime(5000); });
      expect(corner()).toBe('');
      bar2.matches = real as any;
      // a button of the mouse down, on the app: the field that had the focus loses it, the button is still down
      window.dispatchEvent(new Event('pointerdown'));
      document.getElementById('under')!.dispatchEvent(new FocusEvent('blur'));
      await act(async () => { vi.advanceTimersByTime(5000); });
      expect(corner()).toBe('');
      // it went up where nobody said: the next move of the pointer tells
      window.dispatchEvent(Object.assign(new Event('pointermove'), { buttons: 0 }));
      // Open on
      await act(async () => { s.gate().toolbar.setTool('select'); });
      await act(async () => { vi.advanceTimersByTime(5000); });
      expect(corner()).toBe('');
      await act(async () => { s.gate().toolbar.setTool('none'); });
      (s.host.shadow.activeElement as HTMLElement | null)?.blur();
      // the panel open, then a comment's card
      await act(async () => { screenComments.add({ id: 'c1', n: 1, text: 'Bigger', status: 'open', route: location.pathname, selector: '#under', point: [0.5, 0.5], local: true }, document.getElementById('under')); });
      for (const [open, shown] of [['[data-prune-screen-list]', '[data-screen-list]'], ['[data-screen-pin] button', '[data-screen-card]']]) {
        await act(async () => { s.q(open).click(); });
        expect(s.q(shown)).not.toBeNull();
        (s.host.shadow.activeElement as HTMLElement | null)?.blur();
        await act(async () => { vi.advanceTimersByTime(5000); });
        expect(corner()).toBe('');
        await act(async () => { s.q(shown).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true })); });
        expect(s.q(shown)).toBeNull();
      }
      await act(async () => { screenComments.remove('c1'); });
      (s.host.shadow.activeElement as HTMLElement | null)?.blur();
      // its menu open
      const more = s.q('[data-prune-toolbar-more]');
      await act(async () => { more.focus(); more.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true })); });
      expect(more.getAttribute('aria-expanded')).toBe('true');
      (s.host.shadow.activeElement as HTMLElement | null)?.blur();
      await act(async () => { vi.advanceTimersByTime(5000); });
      expect(corner()).toBe('');
      await act(async () => { (s.q('[role="menu"]') || document.querySelector('[role="menu"]'))!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true })); await new Promise((r) => setTimeout(r, 30)); });
      (s.host.shadow.activeElement as HTMLElement | null)?.blur();
      expect(more.getAttribute('aria-expanded')).toBe('false');
      // the app scrolling, a list or the page
      for (let i = 0; i < 4; i++) { document.getElementById('under')!.dispatchEvent(new Event('scroll')); await act(async () => { vi.advanceTimersByTime(1000); }); }
      expect(corner()).toBe('');
      // turns of the wheel, each with its end: no two of them are the two looks that agree, nor one and a check between them
      for (let i = 0; i < 12; i++) { await act(async () => { document.dispatchEvent(new Event('scroll')); document.dispatchEvent(new Event('scrollend')); vi.advanceTimersByTime(400); }); expect(corner()).toBe(''); }
      await act(async () => { vi.advanceTimersByTime(500); });
      expect(corner()).toBe('');
      await act(async () => { vi.advanceTimersByTime(100); });
      expect(corner()).toBe(16 + 784 - 750 + 8 + 'px');
      // back to its corner once two checks see it free
      drawn([]);
      await act(async () => { vi.advanceTimersByTime(1000); });
      expect(corner()).not.toBe('');
      await act(async () => { vi.advanceTimersByTime(1000); });
      expect(corner()).toBe('');
      // the window changes size: at once
      drawn([[document.getElementById('under')!, [1000, 750, 80, 32]]]);
      await act(async () => { window.dispatchEvent(new Event('resize')); });
      expect(corner()).toBe(16 + 784 - 750 + 8 + 'px');
      // a list that scrolls by itself away from the toolbar doesn't hold it; the end of a scroll is a check
      drawn([]);
      const far = document.createElement('div'); document.body.append(far);
      far.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: 300, bottom: 300, width: 300, height: 300, toJSON() {} }) as DOMRect;
      for (let i = 0; i < 2; i++) { far.dispatchEvent(new Event('scroll')); await act(async () => { vi.advanceTimersByTime(1000); }); }
      expect(corner()).toBe('');
      drawn([[document.getElementById('under')!, [1000, 750, 80, 32]]]);
      await act(async () => { document.dispatchEvent(new Event('scroll')); document.dispatchEvent(new Event('scrollend')); vi.advanceTimersByTime(1000); });
      expect(corner()).toBe(16 + 784 - 750 + 8 + 'px');
      proto.mockRestore();
    } finally { vi.useRealTimers(); s.done(); }
  });
});
