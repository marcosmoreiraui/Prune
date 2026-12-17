// What a comment on the app's screen points at: the element under the point, read without
// touching the app (no style, no event): its tag, a selector from the document, the app components around
// it, the file of the one whose code wrote it, and what tells it from the others when the same line draws
// several (a list): its label (aria-label, title or visible text, cut short), which one of how many, its
// key and the props that differ. Never what someone typed in a field, nor anything else the app holds.
import { chainOf, fileOf, isPruneNode, lineThatUses, lineThatWrote, repeatOf } from '../runtime/gate';
import type { Repeat } from '../runtime/gate';
import type { ChainItem } from '../runtime/gate';
import { labelOf, selectorOf } from '../runtime/element';
import { offAt } from '../runtime/hit';
import { PLUMBING } from './App';
export { labelOf, selectorOf, TYPED } from '../runtime/element';
import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, RefObject } from 'react';

/** The app's element at a point, under prune's own layer. elementsFromPoint, not elementFromPoint plus a
 *  style change: the app's styles stay as they are. An element that takes no pointer events is skipped,
 *  as the browser skips it, except a control that is off (hit.ts). */
export function appElementAt(x: number, y: number, doc: Document = document): Element | null {
  const all = typeof doc.elementsFromPoint === 'function' ? doc.elementsFromPoint(x, y) : [];
  const el = all.find((e) => !isPruneNode(e));
  return el && el !== doc.documentElement && el !== doc.body ? offAt(el, x, y) : null;
}

export interface ScreenTarget {
  selector: string;
  /** the app's components around the element, outermost first (at most three) */
  chain: string[];
  /** the file and line that wrote the element, in the app component whose code wrote it (just the file when
   *  the line is not known) */
  file: string | null;
  /** with more than one of that component on the page, the line that renders this one (`<Card …>`), when it
   *  is not the line of `file` */
  usedAt?: string | null;
  /** the element's tag, as the agent reads it in the code */
  tag: string;
  /** its label as the person sees it: aria-label, title or visible text, at most 60 characters */
  label?: string | null;
  /** when it is one of several items of a list: which one, its key and the props that tell it apart */
  instance?: Repeat | null;
}

/** The app's components around an element and the file to change. Waits for the source maps. */
export async function describeScreenTarget(el: Element): Promise<ScreenTarget> {
  const chain = chainOf(el).slice(0, 40);
  await Promise.all(chain.map((c) => fileOf(c.fiber).then((loc) => { c.file = loc; if (loc && loc.name) c.name = loc.name; }).catch(() => {})));
  const app = chain.filter((c) => c.file && !c.file.library && !PLUMBING.test(c.name));
  // the one whose JSX wrote the element: the code that draws it, even when a library component wraps it
  const writer = app.reduce<ChainItem | null>((best, c) => (c.wrote !== undefined && (!best || best.wrote === undefined || c.wrote < best.wrote) ? c : best), null) || app[0] || null;
  const names = (app.length ? app : chain.filter((c) => !PLUMBING.test(c.name))).slice(0, 3).map((c) => c.name).reverse();
  // the line that wrote the element; without it, the file alone (the line prune has is not the element's)
  const wrote = writer ? await lineThatWrote(el, writer).catch(() => null) : null;
  const file = wrote && !wrote.library ? `${wrote.file}:${wrote.line}` : writer && writer.file ? writer.file.file : null;
  // the element is the component's own markup (a Card's div): which of the Cards, by the line that renders it
  const used = writer ? await lineThatUses(writer).catch(() => null) : null;
  const usedAt = used && used.line && `${used.file}:${used.line}` !== file ? `${used.file}:${used.line}` : null;
  let instance: Repeat | null = null;
  try { instance = repeatOf(el); } catch (e) { console.debug('[prune] could not tell which item of a list this is', e); }
  return { selector: selectorOf(el), chain: names, file, usedAt, tag: el.tagName.toLowerCase(), label: labelOf(el), instance };
}

/** In words, for the agent and the composer: "button «Save» in Header › Nav". */
export function whereOf(t: ScreenTarget): string {
  const tag = t.label ? `${t.tag} «${t.label}»` : t.tag;
  return t.chain.length ? `${tag} in ${t.chain.join(' › ')}` : tag;
}

/** One of a list, in words: "item 3 of 9 · key "photos" · SidebarMenuButton.tooltip = "Photos" · in
 *  item 1 of 2 (key "main")". */
export function instanceText(i: Repeat | null | undefined): string | null {
  if (!i) return null;
  const parts = [`item ${i.index} of ${i.count}`];
  if (i.key) parts.push(`key ${JSON.stringify(i.key)}`);
  for (const p of i.props) parts.push(`${p.component ? `${p.component}.` : ''}${p.prop} = ${JSON.stringify(p.value)}`);
  for (const o of i.outer || []) parts.push(`in item ${o.index} of ${o.count}${o.key ? ` (key ${JSON.stringify(o.key)})` : ''}`);
  return parts.join(' · ');
}

/** Where a point falls in a box, as fractions (0–1), rounded: no pixel values of the app's layout. */
export function fractionIn(x: number, y: number, box: { x: number; y: number; width: number; height: number }): [number, number] {
  const f = (v: number, from: number, size: number) => (size > 0 ? Math.round(Math.min(1, Math.max(0, (v - from) / size)) * 1000) / 1000 : 0);
  return [f(x, box.x, box.width), f(y, box.y, box.height)];
}

/** The app's element under the point that scrolls by itself in the wheel's direction (not the page: the
 *  window scrolls anyway, under prune's layer). */
export function scrollerAt(x: number, y: number, dx: number, dy: number, doc: Document = document): Element | null {
  const view = doc.defaultView;
  if (!view) return null;
  for (let e = appElementAt(x, y, doc); e && e !== doc.body && e !== doc.documentElement; e = e.parentElement) {
    const s = view.getComputedStyle(e);
    const can = (overflow: string, scroll: number, client: number, pos: number, d: number) => /(auto|scroll|overlay)/.test(overflow) && scroll > client
      && (d > 0 ? pos + client < scroll - 1 : d < 0 ? pos > 0 : false);
    if (can(s.overflowY, e.scrollHeight, e.clientHeight, e.scrollTop, dy) || can(s.overflowX, e.scrollWidth, e.clientWidth, e.scrollLeft, dx)) return e;
  }
  return null;
}

/** While one of prune's modes covers the app (its layer takes the pointer), the wheel still scrolls what is
 *  under it: a list or a panel of the app with its own scroll. Only the scroll position moves, as the wheel
 *  would move it; the window keeps scrolling by itself. */
export function useWheelToApp(layer: RefObject<HTMLElement | null>, on: boolean) {
  useEffect(() => {
    const el = layer.current;
    if (!on || !el) return;
    const onWheel = (e: WheelEvent) => {
      const k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1;
      const dx = e.deltaX * k, dy = e.deltaY * k;
      const target = scrollerAt(e.clientX, e.clientY, dx, dy);
      if (!target) return;
      e.preventDefault();
      target.scrollBy({ left: dx, top: dy });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [layer, on]);
}

const PROBE = 16;
const GAP = 8;

// what someone uses: told by its HTML and ARIA semantics, as the browser and a screen reader tell it, never by
// the app's names. An area that only takes the focus is not a control. A disabled one counts (a chat's send button is off until something is typed).
const USED = 'a[href], button, input, select, textarea, summary, label, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"], '
  + ['button', 'link', 'textbox', 'searchbox', 'combobox', 'listbox', 'option', 'checkbox', 'radio', 'switch', 'slider', 'spinbutton', 'tab', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'treeitem'].map((r) => `[role="${r}"]`).join(', ');

/** How far the designer can still scroll `el` up, and how far it can come back down, with the page and the lists it is in.
 *  A fixed or sticky element doesn't move with what is outside it. */
function scrollRoom(el: Element, doc: Document, view: Window): { up: number; down: number } {
  const html = doc.documentElement, body = doc.body;
  let up = 0, down = 0;
  const add = (e: Element, height: number, reversed: boolean) => {
    const all = Math.max(0, e.scrollHeight - height);
    // a list drawn from its end (column-reverse): 0 at the end, negative above
    const past = reversed ? all + e.scrollTop : e.scrollTop;
    up += Math.max(0, all - past); down += Math.max(0, past);
  };
  const own = view.getComputedStyle(html).overflowY;
  // with a scroll set on <html>, the one of <body> is its own; without it, the window takes it
  const bodyApart = !/^(visible|)$/.test(own);
  for (let e: Element | null = el; e && e !== html && (e !== body || bodyApart); e = e.parentElement) {
    const s = view.getComputedStyle(e);
    if (e !== el && /(auto|scroll|overlay)/.test(s.overflowY)) add(e, e.clientHeight, /flex/.test(s.display) && s.flexDirection === 'column-reverse');
    if (s.position === 'fixed' || s.position === 'sticky') return { up, down };
  }
  if (!/(hidden|clip)/.test(bodyApart ? own : view.getComputedStyle(body).overflowY)) add(doc.scrollingElement || html, view.innerHeight, false);
  return { up, down };
}

/** The top of what a control sits in: the box the app paints around it (a message field around its send
 *  button), when it starts no more than `reach` above it. A card or a panel that only holds the control doesn't count. */
function paintedTop(el: Element, top: number, reach: number, doc: Document, view: Window): number {
  let out = top;
  for (let e = el.parentElement; e && e !== doc.body && e !== doc.documentElement; e = e.parentElement) {
    const r = e.getBoundingClientRect();
    if (r.top < top - reach) break;
    const s = view.getComputedStyle(e);
    const painted = !/^(transparent|rgba\(0, 0, 0, 0\)|)$/.test(s.backgroundColor) || parseFloat(s.borderTopWidth) > 0 || (!!s.boxShadow && s.boxShadow !== 'none');
    if (painted && r.height && r.top < out) out = r.top;
  }
  return out;
}

/** How far up prune's toolbar goes so it doesn't cover what the app needs under it: 8 px from
 *   - the app's fixed or sticky elements that take the pointer (a floating button, a footer bar), and
 *   - what someone uses there (a field, a button, a link) when scrolling can't bring it out from under the toolbar:
 *     in a page that doesn't scroll, or at the end of one that does. What scrolls by is left alone, or the toolbar
 *     would jump along with it.
 *  Neither counts when taller than half the window. From there it looks again, up the right edge, to the first free
 *  place. With none: off the fixed ones if it can; then where it covers the fewest controls; then the fewest that
 *  scrolling back doesn't bring out either (a table's last row stays in reach); then nearest its corner. 0 when
 *  nothing is in the way. `box` is the toolbar where it goes by default. Read from the points under it: nothing of the
 *  app is touched. */
export function liftOver(box: { x: number; y: number; width: number; height: number }, doc: Document = document): number {
  const look = lookUp(box, doc);
  for (;;) { const s = look.next(); if (s.done) return s.value; }
}

/** liftOver, one place at a time: a page full of controls has many, and whoever looks can let the app work in between. */
function* lookUp(box: { x: number; y: number; width: number; height: number }, doc: Document): Generator<void, number> {
  const view = doc.defaultView;
  if (!view || typeof doc.elementsFromPoint !== 'function') return 0;
  const half = view.innerHeight / 2;
  const x0 = box.x - GAP, w = box.width + GAP * 2, h = box.height + GAP * 2;
  // what an element under a point is, once per look (a page full of controls is looked at all the way up)
  type Found = { held: boolean; el: Element; r: DOMRect };
  const known = new Map<Element, Found | null>();
  const under = (x: number, y: number): Element | null => {
    const px = Math.max(0, Math.min(x, view.innerWidth - 1)), py = Math.max(0, Math.min(y, view.innerHeight - 1));
    // the one on top is enough, and half the time, unless it is prune's
    const top = doc.elementFromPoint?.(px, py);
    return top && (known.has(top) || !isPruneNode(top)) ? top : doc.elementsFromPoint(px, py).find((e) => !isPruneNode(e)) || null;
  };
  const whatIs = (el: Element): Found | null => {
    let is = known.get(el);
    if (is !== undefined) return is;
    is = null;
    for (let e: Element | null = el; e && e !== doc.body && e !== doc.documentElement; e = e.parentElement) {
      const pos = view.getComputedStyle(e).position;
      if (pos !== 'fixed' && pos !== 'sticky') continue;
      const r = e.getBoundingClientRect();
      if (r.height <= half) is = { held: true, el: e, r };
      break;
    }
    const control = is ? null : el.closest(USED);
    if (control) {
      const r = control.getBoundingClientRect();
      if (r.height && r.height <= half) is = { held: false, el: control, r };
    }
    known.set(el, is);
    return is;
  };
  // a control that is off often lets the pointer through (`pointer-events: none`): no point finds it, its box does, when
  // what is under its middle holds it (nothing else of the app is over it)
  const off: Found[] = [];
  for (const el of doc.querySelectorAll(USED)) {
    if (!el.matches(':disabled, [aria-disabled="true"]') || isPruneNode(el)) continue;
    const r = el.getBoundingClientRect();
    if (!r.height || r.height > half || r.right <= x0 || r.left >= x0 + w || r.bottom <= 0 || r.top >= view.innerHeight) continue;
    const s = view.getComputedStyle(el);
    if (s.pointerEvents !== 'none' || s.visibility === 'hidden') continue;
    const at = under(r.left + r.width / 2, r.top + r.height / 2);
    if (at && at.contains(el)) off.push(whatIs(at)?.held ? whatIs(at)! : { held: false, el, r });
  }
  const rooms = new Map<Element, { up: number; down: number }>();
  const roomOf = (el: Element) => { let v = rooms.get(el); if (!v) rooms.set(el, (v = scrollRoom(el, doc, view))); return v; };
  // what is in the way with the toolbar at `lift`. Where it sits by default (`home`), not what the scroll left brings
  // out. Past that, only a scroll that would bring anything out counts: at the end of a page, a place far up whose
  // buttons move a few pixels is not a free one
  const at = (lift: number, home: boolean) => {
    const y = box.y - lift - GAP;
    let top = Infinity;
    const seen = new Set<Element>(), fixed = new Set<Element>(), controls = new Map<Element, DOMRect>();
    const take = (is: Found | null) => {
      // half a pixel: a place 8 px above something, rounded, is free of it
      if (!is || is.r.top >= y + h - 0.5) return;
      if (is.held) { fixed.add(is.el); top = Math.min(top, is.r.top); return; }
      if (controls.has(is.el) || roomOf(is.el).up >= (home ? Math.max(1, is.r.bottom - (y + GAP)) : h)) return;
      controls.set(is.el, is.r);
      top = Math.min(top, paintedTop(is.el, is.r.top, box.height, doc, view));
    };
    // a point every 16 px or less, across and down: a 40 px button of the app falls on at least two
    // (five points across a 380 px toolbar left 95 px between them). With 8 px of air all around.
    const across = Math.max(1, Math.ceil(w / PROBE)), down = Math.max(1, Math.ceil(h / PROBE));
    for (let i = 0; i <= across; i++) for (let j = 0; j <= down; j++) {
      const el = under(x0 + (w * i) / across, y + (h * j) / down);
      if (!el || seen.has(el)) continue;
      seen.add(el);
      take(whatIs(el));
    }
    for (const is of off) if (is.r.bottom > y) take(is);
    return { lift, fixed: fixed.size, controls, next: top === Infinity ? lift : Math.max(0, Math.round(box.y + box.height - top + GAP)) };
  };
  type Place = ReturnType<typeof at>;
  const places: Place[] = [at(0, true)];
  // up to the window's top, 8 px from it
  for (let p = places[0]; ; places.push(p)) {
    if (!p.fixed && !p.controls.size) return p.lift;
    if (p.next <= p.lift || box.y - p.next < GAP) break;
    yield;
    p = at(p.next, places.every((q) => q.fixed));
  }
  // none is free. Where it sits while the page is not at its end: what is above that comes out by scrolling back
  const home = box.y - (places.find((p) => !p.fixed) || places[0]).lift - GAP;
  const stuck = (p: Place) => [...p.controls].filter(([el, r]) => !(r.bottom <= home && roomOf(el).down > 0)).length;
  const worse = (a: Place, b: Place) => (a.fixed ? 1 : 0) - (b.fixed ? 1 : 0) || a.controls.size - b.controls.size || stuck(a) - stuck(b) || a.lift - b.lift;
  return places.reduce((best, p) => (worse(p, best) < 0 ? p : best)).lift;
}

/** The toolbar's lift (liftOver), checked when the window changes size and every second (an app draws its
 *  floating buttons late). Measured on the toolbar alone (or its handle, `hidden`), never with the hint or a notice
 *  beside it: entering Select must not make it jump. It moves only when two checks in a row
 *  agree, and never while it is used or the app moves under it: a mode, a panel or a card on (`busy`), its menu open,
 *  the pointer or the keyboard's focus on it, a button of the mouse down, a scroll under it since the last check. The end
 *  of a scroll is one of the checks, so it is in place a second later at most. */
export function useLift(corner: RefObject<HTMLElement | null>, busy = false, hidden = false): number {
  const [lift, setLift] = useState(0);
  // the window's height: what opens beside the toolbar is placed again when only it changes
  const [, setHeight] = useState(0);
  const inUse = useRef(busy);
  inUse.current = busy;
  useEffect(() => {
    let last: number | null = null;
    let pressed = false, dragging = false;
    // when it appears or the window changes size it is placed at once, whatever is going on; kept until a look ends
    let must = true;
    let timer = 0, id = 0;
    let rows: [number, number][] = [], left = 0;
    const stop = () => { window.clearTimeout(timer); timer = 0; };
    const bar = () => { const box = corner.current; return box && (box.querySelector('[data-prune-toolbar], [data-prune-toolbar-handle]') || box); };
    // in use: a mode, a panel or a card; a button of the mouse down; the pointer on the toolbar or on a notice beside
    // it; the focus or a menu of its own
    const held = () => {
      const el = bar();
      if (!el) return true;
      const focused = (el.getRootNode() as Document | ShadowRoot).activeElement;
      return inUse.current || pressed || dragging || corner.current!.matches(':hover') || (!!focused && el.contains(focused)) || !!el.querySelector('[aria-expanded="true"]');
    };
    const check = () => {
      stop();
      const now = must, el = bar();
      if (!el) return;
      const r = el.getBoundingClientRect();
      // its column, and the two bands it can be in: its corner and where it is now
      left = innerWidth - 16 - r.width - GAP;
      rows = [[innerHeight - 16 - r.height - GAP, innerHeight], [r.top - GAP, r.bottom + GAP]];
      if (!now && held()) { last = null; return; }
      if (!r.width) return;
      // where it goes by default: 16 px from the window's bottom right
      const look = lookUp({ x: innerWidth - 16 - r.width, y: innerHeight - 16 - r.height, width: r.width, height: r.height }, document);
      // 16 ms at a time, a frame, so it never holds the app; what happens in between (a scroll, a button down) ends it
      const go = () => {
        timer = 0;
        const until = performance.now() + 16;
        do {
          const s = look.next();
          if (!s.done) continue;
          if (!now && held()) { last = null; return; }
          if (now || s.value === last) setLift(s.value);
          if (now) must = false;
          last = s.value;
          return;
        } while (performance.now() < until);
        timer = window.setTimeout(go, 0);
      };
      go();
    };
    const onResize = () => { setHeight(innerHeight); must = true; check(); };
    const onDown = () => { pressed = true; stop(); };
    // the window's own blur only: an element's goes by here too, with the button still down
    const onUp = (e: Event) => { if (e.type !== 'blur' || e.target === window) pressed = false; };
    // the browser's own drag cancels the pointer with the button still down, and says nothing more until it ends
    const onDrag = (e: Event) => { dragging = e.type === 'dragstart'; if (dragging) stop(); else pressed = false; };
    // the button went up where nobody said (the system's menu, an app that stops the event)
    const onMove = (e: Event) => { if ((pressed || dragging) && (e as PointerEvent).buttons === 0) pressed = dragging = false; };
    // a list that moves by itself elsewhere on the page doesn't hold it
    const under = (e: Event) => {
      if (!(e.target instanceof Element)) return true;
      const r = e.target.getBoundingClientRect();
      return r.right > left && rows.some(([top, bottom]) => r.top < bottom && r.bottom > top);
    };
    // the two looks that agree are after the last scroll, a second apart: never between two turns of the wheel. A look
    // that takes longer than that ends first
    const again = () => { window.clearInterval(id); id = window.setInterval(() => { if (!timer) check(); }, 1000); };
    const onScroll = (e: Event) => { if (under(e)) { last = null; stop(); again(); } };
    const onScrollEnd = (e: Event) => { if (under(e)) { last = null; again(); check(); } };
    check();
    again();
    window.addEventListener('resize', onResize);
    // only listened to: nothing of the app's events is changed
    const listened: [string, (e: Event) => void][] = [['pointerdown', onDown], ['pointerup', onUp], ['pointercancel', onUp], ['dragstart', onDrag], ['dragend', onDrag], ['blur', onUp], ['pointermove', onMove], ['scroll', onScroll], ['scrollend', onScrollEnd]];
    for (const [type, f] of listened) window.addEventListener(type, f, { capture: true, passive: true });
    return () => {
      window.clearInterval(id);
      stop();
      window.removeEventListener('resize', onResize);
      for (const [type, f] of listened) window.removeEventListener(type, f, true);
    };
  }, [corner, hidden]);
  return lift;
}

/** Where what hangs from the toolbar opens (the comments, Changes, a card with no pin), 8 px from it: above, or
 *  below when the toolbar is up and there is more room there. `--room` is how tall it can be. */
export function besideToolbar(lift: number, height: number = innerHeight): CSSProperties {
  const above = 16 + lift + 44 + 8;
  const room = height - above - 28, below = lift - 8;
  return below > room ? { top: height - lift - 8, ['--room' as string]: `${below}px` } : { bottom: above, ['--room' as string]: `calc(100vh - ${above + 28}px)` };
}
