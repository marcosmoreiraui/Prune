// A replica of a captured moment inside a blank iframe driven from the page: the app's React renders
// it from a root in prune's shadow root through createPortal into the iframe's document. The iframe
// gets the app's stylesheets (followed on HMR), the <html> attributes, the parent's inherited style,
// and the portals of the replica. Focus calls inside the iframe are inert, so a replica never takes
// focus away from the app.
import { saysDark, turnTheme } from './app-theme';
import { contextDefault, drawnByPrune, getBridge, hostsOf, installInterceptor, markPruneRoot, markerChildIn, nameOf, withoutOwnRegistrations, currentOf, resolvePath } from './react-internals';
import { absoluteUrls } from './css-urls';
import type { Fiber, Interceptor } from './react-internals';
import type { Moment, Rect, Sibling } from './capture';
import { BODY_TEXT, atFocusPath, unionRect } from './capture';
import {
  guard, guardDeep, installCellNet, installSafetyNet, inertWrite, isolateValue, keptStyles, pausedDataConfig, record, setActiveCell, setRenderProbe, setSafetyNet, watchAppDom,
  closeZone, inZone, openZone, setDrawnByReplica,
} from './isolation';
import type { CellIsolation } from './isolation';
import { applyTo, pagePropsOf, PRUNE_ERROR, sampleError } from './variants';
import type { Variant } from './variants';

export interface Placement {
  /** where the iframe goes (inside prune's shadow root) */
  container: HTMLElement;
  /** iframe viewport; media queries see this size */
  viewport: { width: number; height: number };
  /** position of the component's root box inside the iframe */
  offset: { x: number; y: number };
  /** Mounted on its own, like a Storybook story: the component with the case's props and the app's providers,
   * styles and theme, no captured state, and of where it sat only what styles it there: empty copies of its
   * boxes (tag and class; a class can carry a state such as `is-open`), hidden stand-ins for its siblings, the
   * zoom and the width (and the height its place gave it) it had */
  isolated?: boolean;
  /** isolated: the most room the page has for the case. A component wider than it in the app gets this much: one
   *  whose width came from its container (a list, a table, a card that filled its column) adapts to it, one with a
   *  width of its own keeps it */
  maxWidth?: number;
  /** measuring only: none of the app's stylesheets (the control that the app's styles reach a case) */
  noAppStyles?: boolean;
  /** measuring only (a case mounted where the original is, to compare with it): the root box is moved to
   *  land exactly on the original's, as a copy is (a transform or a margin would otherwise count twice) */
  align?: boolean;
}

export interface Cell {
  id: string;
  moment: Moment;
  variant: Variant;
  iframe: HTMLIFrameElement;
  doc: Document;
  win: Window;
  content: HTMLDivElement;
  portalHost: HTMLDivElement;
  rootContainer: HTMLDivElement;
  root: any;
  /** it is in the count of replicas open (`alive`), which keeps the safety net on */
  counted?: boolean;
  errors: { kind: string; msg: string }[];
  /** an error boundary's error case: whether the child that throws was drawn (if not, the case shows nothing of it) */
  threw?: boolean;
  isolation: CellIsolation;
  seeds: Map<string, ({ kind: string; data: boolean; value?: any } | null)[]>;
  phases?: Record<string, number>;
  stats: { seeded: number; skippedInstance: number; unmatched: number; mismatch: number; sesFrozen: number; sesLive: number; portals: number; focusBlocked: number; domRestored: number; mountMs: number; animationsSettled?: number; portalsNeverShownInApp?: number };
  ready: Promise<void>;
  /** what the interceptor asks while the replica renders */
  source: any;
  /** strategy: start every fiber from its initial state (no captured state) */
  noSeed: boolean;
  /** on its own: its box carries the font and colour of where it sat in the app (placeText) */
  isolatedText?: boolean;
}

let interceptor: Interceptor | null = null;
const guardedSnapshots = new WeakMap<object, any>();
const cells = new Map<string, Cell>();
let seq = 0;
let alive = 0;

function ensureInterceptor(): Interceptor {
  if (!interceptor) {
    interceptor = installInterceptor(getBridge()!);
    setRenderProbe(() => interceptor!.inRender());
    setDrawnByReplica(drawnByPrune);
  }
  return interceptor;
}

// ------------------------------------------------------------------ styles, followed on HMR

const docs = new Set<Document>();
let observer: MutationObserver | null = null;
let syncTimer = 0;

// parents whose element draws or hides what it holds its own way (a closed <details>, a <select>, a replaced
// element): the case's box is not one of them
const OWN_WAY = /^(select|option|optgroup|textarea|template|iframe|canvas|video|audio|picture|object|embed|button|details|dialog|fieldset|img|input|progress|meter|frameset|noscript)$/;
// elements a browser does not draw as `display: contents` (it computes to none and hides what they hold):
// no boxless shell of them
const NO_CONTENTS = /^(select|textarea|input|iframe|canvas|video|audio|img|object|embed|meter|progress)$/;

/** A short print of a text: its length and two 32-bit FNV-1a hashes (one over the text, one over it backwards
 *  from a different seed), for keys that must not hold the text itself */
export function textPrint(text: string): string {
  let a = 0x811c9dc5, b = 0x01000193 ^ text.length;
  for (let i = 0, j = text.length - 1; i < text.length; i++, j--) {
    a = Math.imul(a ^ text.charCodeAt(i), 0x01000193);
    b = Math.imul(b ^ text.charCodeAt(j), 0x01000193);
  }
  return text.length.toString(36) + '.' + (a >>> 0).toString(36) + '.' + (b >>> 0).toString(36);
}

// how many top-level rules a browser parses from a text (-1 when it cannot tell). Parsing is the costly part of
// copying the app's styles into every case: the
// count of a text is always the same, so it is kept by the text's print (not the text: a big app's CSS would stay
// in memory once more), at most 4000 of them
const ruleCounts = new Map<string, number>();
export function ruleCount(text: string, print?: string): number {
  const key = print || textPrint(text);
  const had = ruleCounts.get(key);
  if (had !== undefined) return had;
  let n = -1;
  try { const s = new (globalThis as any).CSSStyleSheet(); s.replaceSync(text); n = s.cssRules.length; } catch { n = -1; }
  if (ruleCounts.size >= 4000) ruleCounts.clear();
  ruleCounts.set(key, n);
  return n;
}
// A style element's text print, worked out again only when its text changed: the text it was made from is kept with
// it (a reference, released with the element; not for a text over 2 MB) and compared by the engine, far cheaper than
// hashing it again on every copy of the styles
const printed = new WeakMap<Element, { text: string; print: string }>();
function stylePrint(el: Element, text: string): string {
  const had = printed.get(el);
  if (had && had.text === text) return had.print;
  const print = textPrint(text);
  if (text.length <= 2 * 1024 * 1024) printed.set(el, { text, print }); else printed.delete(el);
  return print;
}
/** the FontFaceSet of a replica's document (a seam: tests give one, since jsdom has none) */
export const fontsOf = { get: (doc: Document): any => (doc as any).fonts };
/** a case's layout read in its own document (a seam: tests give it, since jsdom has no layout) */
export const layoutOf = {
  scrollHeight: (el: HTMLElement): number => el.scrollHeight,
  clientWidth: (el: HTMLElement): number => el.clientWidth,
  /** how much of what an element shows falls outside it across, both sides together (screen px): see seenRects */
  spillX: (el: HTMLElement): number => {
    const box = el.getBoundingClientRect();
    let l = box.left, r = box.right;
    for (const x of seenRects(el)) { l = Math.min(l, x.rect.left); r = Math.max(r, x.rect.right); }
    return (box.left - l) + (r - box.right);
  },
};

const solidColor = (v: string) => { const m = /rgba?\(([^)]+)\)/.exec(v || ''); if (!m) return false; const p = m[1].split(/[ ,/]+/).filter(Boolean); return p.length < 4 || parseFloat(p[3]) > 0; };
const SEEN_ITSELF = /^(IMG|SVG|CANVAS|VIDEO|INPUT|TEXTAREA|SELECT|IFRAME|OBJECT|EMBED)$/i;
/** What is seen of what an element holds, in screen px: its texts and the boxes that paint (a fill, a border,
 *  an image, a replaced element). Not what is invisible (opacity 0, visibility hidden, display none, a fixed
 *  layer), not shadows (meant to fall outside), not a fieldset's box (it starts above its border, at the top of
 *  its legend). An element that clips (overflow) counts as its own box, and what it holds stays inside it.
 *  Prune's sibling stand-ins are skipped. Bounded to the first 3000 nodes. Shared by the width a case grows to
 *  and the measurement of what is cut, so both see the same */
export function seenRects(root: Element | Node[]): { node: Node; rect: DOMRect }[] {
  const out: { node: Node; rect: DOMRect }[] = [];
  const nodes = Array.isArray(root) ? root : Array.from(root.childNodes);
  if (!nodes.length) return out;
  const doc = nodes[0].ownerDocument!, win = doc.defaultView!;
  let n = 0;
  const visit = (node: Node) => {
    if (++n > 3000) return;
    if (node.nodeType === 3) {
      // a text is seen when its element is (visibility is inherited, and a child may set it back)
      const pe = node.parentElement;
      if (node.textContent && node.textContent.trim() && !(pe && win.getComputedStyle(pe).visibility === 'hidden')) { const g = doc.createRange(); g.selectNodeContents(node); for (const r of Array.from(g.getClientRects ? g.getClientRects() : [])) if (r.width && r.height) out.push({ node, rect: r }); }
      return;
    }
    if (node.nodeType !== 1) return;
    const e = node as Element;
    if (e.hasAttribute('data-prune-sibling')) return;
    const cs = win.getComputedStyle(e);
    if (cs.display === 'none' || cs.opacity === '0' || cs.position === 'fixed') return;
    const hidden = cs.visibility === 'hidden';
    const rect = e.getBoundingClientRect();
    const clips = e.tagName !== 'FIELDSET' && [cs.overflow, cs.overflowX, cs.overflowY].some((v) => v && v !== 'visible');
    const paints = paintsItself(e, cs);
    if ((paints || (clips && !hidden)) && rect.width && rect.height) out.push({ node: e, rect });
    if (clips || SEEN_ITSELF.test(e.tagName)) return;
    for (const c of Array.from(e.childNodes)) visit(c);
  };
  for (const c of nodes) visit(c);
  return out;
}

/** whether an element paints itself, the way seenRects counts it: a solid fill, a background image, a replaced
 *  element, or a border with a colour (not a fieldset, not when hidden) */
function paintsItself(e: Element, cs: CSSStyleDeclaration): boolean {
  return cs.visibility !== 'hidden' && e.tagName !== 'FIELDSET' && (solidColor(cs.backgroundColor) || cs.backgroundImage !== 'none' || SEEN_ITSELF.test(e.tagName)
    || ['Top', 'Right', 'Bottom', 'Left'].some((k) => parseFloat((cs as any)['border' + k + 'Width']) > 0 && solidColor((cs as any)['border' + k + 'Color'])));
}
type Radii = [number, number][];
/** a computed length-percentage in px, a percentage against `of`: `12px`, `50%`, `calc(50% - 2px)` (sums and
 *  differences of px and %, what a browser leaves of a radius); NaN when it cannot be read */
export function lengthOf(v: string, of: number): number {
  const s = (v || '').trim();
  if (/^calc\(/.test(s)) {
    const body = s.slice(5, -1);
    if (/[*/]/.test(body)) return NaN;
    let total = 0, any = false, m: RegExpExecArray | null;
    const re = /([+-])?\s*(-?[\d.]+)(px|%)/g;
    while ((m = re.exec(body))) { const n = parseFloat(m[2]) * (m[3] === '%' ? of / 100 : 1); total += m[1] === '-' ? -n : n; any = true; }
    return any ? total : NaN;
  }
  if (s.endsWith('%')) return (parseFloat(s) / 100) * of;
  return parseFloat(s);
}
// a value's parts split at the spaces outside parentheses (`calc(50% - 2px) 8px` is two)
function partsOf(v: string): string[] {
  const out: string[] = [];
  let depth = 0, cur = '';
  for (const ch of (v || '').trim()) {
    if (ch === '(') depth++; else if (ch === ')') depth--;
    if (/\s/.test(ch) && !depth) { if (cur) out.push(cur); cur = ''; } else cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}
/** a box's rounded corners in px (top-left, top-right, bottom-right, bottom-left; each across and down), a
 *  percentage against its own size, scaled down together when two on a side add up to more than it (CSS). A
 *  value that cannot be read counts as a square corner */
export function radiiOf(cs: CSSStyleDeclaration, width: number, height: number): Radii {
  const one = (v: string | undefined): [number, number] => {
    const p = partsOf(v || '0');
    const ok = (n: number) => (Number.isFinite(n) && n > 0 ? n : 0);
    return [ok(lengthOf(p[0] || '0', width)), ok(lengthOf(p[1] ?? p[0] ?? '0', height))];
  };
  const r: Radii = [one(cs.borderTopLeftRadius), one(cs.borderTopRightRadius), one(cs.borderBottomRightRadius), one(cs.borderBottomLeftRadius)];
  // a side with no rounded corner does not shrink the others
  const ratio = (size: number, sum: number) => (sum > 0 ? size / sum : Infinity);
  const f = Math.min(1, ratio(width, r[0][0] + r[1][0]), ratio(width, r[3][0] + r[2][0]), ratio(height, r[0][1] + r[3][1]), ratio(height, r[1][1] + r[2][1]));
  return f < 1 ? r.map(([h, v]) => [h * f, v * f] as [number, number]) : r;
}
/** whether a text's line falls outside a box with those rounded corners. `slackY`: how much of the line's
 *  height above and below is the font's room, not its letters (at least 1 px; 1 px across) */
export function outsideShape(t: Rect, box: Rect, radii: Radii, slackY = 1): boolean {
  const l = t.x + 1, r = t.x + t.width - 1, top = t.y + slackY, bottom = t.y + t.height - slackY;
  if (r <= l || bottom <= top) return false;
  const L = box.x, R = box.x + box.width, T = box.y, B = box.y + box.height;
  if (l < L || r > R || top < T || bottom > B) return true;
  // each corner of the line against the ellipse of the box corner it sits in
  const corners: [number, number, number][] = [[l, top, 0], [r, top, 1], [r, bottom, 2], [l, bottom, 3]];
  for (const [x, y, i] of corners) {
    const [rx, ry] = radii[i];
    if (!rx || !ry) continue;
    const cx = i === 0 || i === 3 ? L + rx : R - rx, cy = i < 2 ? T + ry : B - ry;
    const inCorner = (i === 0 || i === 3 ? x < cx : x > cx) && (i < 2 ? y < cy : y > cy);
    if (inCorner && ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 > 1) return true;
  }
  return false;
}
// a transform that turns, slants or mirrors (not only moves or scales up or down): its boxes are envelopes, or
// its corners sit on the other side; also the `rotate` property and a mirroring `scale`, apart from `transform`
const turns = (cs: CSSStyleDeclaration) => {
  const own = cs as any;
  if (own.rotate && own.rotate !== 'none' && !/^0(deg|rad|turn|grad)?$/.test(own.rotate.trim())) return true;
  if (own.scale && own.scale !== 'none' && own.scale.split(/\s+/).some((v: string) => parseFloat(v) < 0)) return true;
  const m = /^matrix\(([^)]+)\)$/.exec(cs.transform || '');
  if (m) { const [a, b, c, d] = m[1].split(',').map(parseFloat); return Math.abs(b) > 1e-6 || Math.abs(c) > 1e-6 || a < 0 || d < 0; }
  return /^matrix3d\(/.test(cs.transform || '');
};
type Painter = { box: Element; cs: CSSStyleDeclaration; rect: DOMRect; inline: boolean; scale: [number, number] } | null;
/** the first text seen of a component (its top nodes and what they hold) that passes the edge of the painted
 *  shape of the element holding it: the nearest one up that paints (seenRects' rule), with its rounded corners
 *  (radii read in the element's own px, scaled to the screen like its box). Not looked at: a text with nothing
 *  painting around it inside the component (a floating label); one under an element placed out of the flow
 *  (`position: absolute` or `fixed`) with no paint of its own, whose parent is not its shape; one under a
 *  zero-size painted element; one under a transform that turns, slants or mirrors. A painted inline element
 *  is its own line boxes (with corners when it is one, or when each is drawn whole). A text a box clips is never
 *  seen (seenRects stops at it). The case around the
 *  component is not its shape */
export function textOutsideShape(nodes: Node[]): { node: Node; rect: DOMRect; box: Element; boxRect: DOMRect } | null {
  if (!nodes.length) return null;
  const doc = nodes[0].ownerDocument!, win = doc.defaultView!;
  const inside = (e: Element) => nodes.some((n) => n === e || n.contains(e));
  const painterOf = new Map<Node, Painter>();
  const find = (node: Node): Painter => {
    for (let a: Element | null = node.parentElement; a; a = a.parentElement) if (turns(win.getComputedStyle(a))) return null;
    for (let e = node.parentElement; e && inside(e); e = e.parentElement) {
      const cs = win.getComputedStyle(e);
      if (paintsItself(e, cs)) {
        const rect = e.getBoundingClientRect();
        if (!rect.width || !rect.height) return null;
        const he = e as HTMLElement;
        const w = he.offsetWidth || rect.width, h = he.offsetHeight || rect.height;
        return { box: e, cs, rect, inline: cs.display === 'inline', scale: [rect.width / w, rect.height / h] };
      }
      if (cs.position === 'absolute' || cs.position === 'fixed') return null;
    }
    return null;
  };
  for (const { node, rect } of seenRects(nodes)) {
    if (node.nodeType !== 3) continue;
    if (!painterOf.has(node)) painterOf.set(node, find(node));
    const p = painterOf.get(node);
    if (!p) continue;
    const line = { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
    // the letters, not the font's room above and below them
    // the font size on screen: the text's own element's scale (a scaled child of an unscaled painter)
    const pe = node.parentElement as HTMLElement, pr = pe.getBoundingClientRect();
    const fontScale = pe.offsetHeight && pr.height ? pr.height / pe.offsetHeight : p.scale[1];
    const font = parseFloat(win.getComputedStyle(pe).fontSize) * fontScale;
    const slackY = Math.max(1, Number.isFinite(font) ? (rect.height - font) / 2 : 1);
    const none: Radii = [[0, 0], [0, 0], [0, 0], [0, 0]];
    let out: boolean;
    if (p.inline) {
      // one line box, or each one drawn whole (box-decoration-break: clone), keeps its rounded corners; a sliced
      // line box (the default) has them only at its ends, so none is taken
      const frags = Array.from(p.box.getClientRects()).filter((f) => f.width && f.height);
      const clone = ((p.cs as any).boxDecorationBreak || (p.cs as any).webkitBoxDecorationBreak) === 'clone';
      const radii = (f: DOMRect) => (frags.length === 1 || clone ? radiiOf(p.cs, f.width, f.height) : none);
      out = !frags.some((f) => !outsideShape(line, { x: f.left, y: f.top, width: f.width, height: f.height }, radii(f), slackY));
    } else {
      const he = p.box as HTMLElement;
      const radii = radiiOf(p.cs, he.offsetWidth || p.rect.width, he.offsetHeight || p.rect.height).map(([x, y]) => [x * p.scale[0], y * p.scale[1]] as [number, number]);
      out = outsideShape(line, { x: p.rect.left, y: p.rect.top, width: p.rect.width, height: p.rect.height }, radii, slackY);
    }
    if (out) return { node, rect, box: p.box, boxRect: p.rect };
  }
  return null;
}

export function sheetText(el: HTMLStyleElement): string {
  const text = el.textContent || '';
  let rules: CSSRuleList | null = null;
  try { rules = el.sheet && el.sheet.cssRules; } catch { /* cross-origin */ }
  if (!rules || !rules.length) return text;
  // The text as written when it has every rule of the sheet: the browser serialises a shorthand holding a
  // var() (`font: 500 9.5px/1 var(--font-mono)`) as empty longhands, which the copy would drop. CSS-in-JS
  // libraries insert rules with insertRule, which the text does not have: then the rules of the sheet.
  // A constructed sheet ignores `@import` (the count runs on one): the sheet's own imports are left out of it.
  const imports = Array.from(rules).filter((r) => r.type === 3 /* CSSRule.IMPORT_RULE */).length;
  if (text.trim() && ruleCount(text, stylePrint(el, text)) === rules.length - imports) return text;
  return Array.from(rules).map((r) => r.cssText).join('\n');
}

// Interaction cases: the copied CSS turns :hover / :focus into attribute selectors that prune sets on
// the replica's elements, since a replica cannot be hovered or focused for real (it is inert).
const cssTransforms = new WeakMap<Document, (css: string) => string>();
export function emulateStates(css: string, which: 'hover' | 'focus' | 'active'): string {
  // pressed is also hovered
  if (which === 'active') return emulateStates(css, 'hover').replace(/(?<!\\):active\b/g, '[data-pr-active]');
  // "\:hover" is part of an escaped class name ("[:hover]:bg-x"), not a pseudo-class
  if (which === 'hover') return css.replace(/(?<!\\|\(\s*(any-)?hover\s*):hover\b/g, '[data-pr-hover]');
  // :focus-visible apart: a field focused by a click or by code has :focus without :focus-visible
  return css.replace(/(?<!\\):focus-visible\b/g, '[data-pr-focus-visible]').replace(/(?<!\\):focus-within\b/g, '[data-pr-focus-within]').replace(/(?<!\\):focus(?![\w-])/g, '[data-pr-focus]');
}

export function copyStyles(target: Document): Promise<void> {
  copiedFrom.set(target, stylesPrint());
  const tf = cssTransforms.get(target) || ((s: string) => s);
  const head = target.head;
  for (const n of Array.from(head.querySelectorAll('[data-prune-copied]'))) n.remove();
  const loads: Promise<void>[] = [];
  for (const el of Array.from(document.querySelectorAll('link[rel~="stylesheet"], style'))) {
    if (el.closest('prune-root')) continue;
    let copy: HTMLElement;
    // a stylesheet the page already loaded: copy its rules, no second download to wait for
    const loadedRules = el.tagName === 'LINK' ? (() => { try { const sh = (el as HTMLLinkElement).sheet; return sh && sh.cssRules.length ? absoluteUrls(Array.from(sh.cssRules).map((r) => r.cssText).join('\n'), sh.href || location.href) : null; } catch { return null; } })() : null;
    if (loadedRules !== null) {
      copy = target.createElement('style');
      copy.textContent = tf(loadedRules);
      if ((el as HTMLLinkElement).media) copy.setAttribute('media', (el as HTMLLinkElement).media);
    } else if (el.tagName === 'LINK') {
      copy = el.cloneNode(true) as HTMLLinkElement;
      loads.push(new Promise((resolve) => { copy.addEventListener('load', () => resolve(), { once: true }); copy.addEventListener('error', () => resolve(), { once: true }); }));
    } else {
      copy = target.createElement('style');
      copy.textContent = tf(sheetText(el as HTMLStyleElement));
      for (const a of Array.from(el.attributes)) copy.setAttribute(a.name, a.value);
    }
    copy.setAttribute('data-prune-copied', '');
    head.appendChild(copy);
  }
  // the styles replicas' renders added to the app's <head>, kept by prune when it put the <head> back
  for (const text of keptStyles) {
    const copy = target.createElement('style');
    copy.textContent = tf(text);
    copy.setAttribute('data-prune-copied', '');
    copy.setAttribute('data-prune-kept', '');
    head.appendChild(copy);
  }
  const adopted = (document as any).adoptedStyleSheets as CSSStyleSheet[] | undefined;
  if (adopted && adopted.length) {
    const W = target.defaultView as any;
    (target as any).adoptedStyleSheets = adopted.map((s) => { const c = new W.CSSStyleSheet(); try { c.replaceSync(Array.from(s.cssRules).map((r) => r.cssText).join('\n')); } catch { /* ignore */ } return c; });
  }
  return Promise.race([Promise.all(loads).then(() => {}), new Promise<void>((r) => setTimeout(r, 3000))]);
}

// What the app's styles are now, as a short print that changes when any of them does: per element, its id, how many
// rules its sheet has, and a print (textPrint) of its attributes and of its text; for a sheet whose text does not
// hold its rules (a CSS-in-JS library's, filled with insertRule), a print of its rules as the copy reads them, so a
// change through the CSSOM that keeps the count (a rule replaced) is seen too. A text-written sheet changed through
// the CSSOM to the same count of rules is not seen (counting is cheap, reading every rule of every sheet on each
// change of the <head> is not); nor is any change through the CSSOM alone, which no MutationObserver reports.
// A case whose copy was made from the same print needs no new copy: a replica's library adding a style to the app's
// <head> and prune taking it out again leaves it the same, and copying every style into every case again each time
// was most of a big page's time. A few dozen characters per style, never the CSS itself
const styleIds = new WeakMap<Element, number>();
let styleSeq = 0;
const copiedFrom = new WeakMap<Document, string>();
export function stylesPrint(): string {
  const parts: string[] = [];
  for (const el of Array.from(document.querySelectorAll('link[rel~="stylesheet"], style'))) {
    if (el.closest('prune-root')) continue;
    let id = styleIds.get(el);
    if (id === undefined) { id = ++styleSeq; styleIds.set(el, id); }
    let rules = -1;
    let list: CSSRuleList | null = null;
    try { const sh = (el as HTMLStyleElement).sheet; list = sh ? sh.cssRules : null; rules = list ? list.length : -1; } catch { /* cross-origin */ }
    const text = el.tagName === 'LINK' ? (el as HTMLLinkElement).href + '|' + ((el as HTMLLinkElement).media || '') : el.textContent || '';
    let attrs = '';
    for (const a of Array.from(el.attributes)) attrs += a.name + '=' + a.value + ';';
    // the rules themselves when the text is not where they are (sheetText reads them the same way)
    const tp = stylePrint(el, text);
    const own = el.tagName === 'STYLE' && list && rules > 0 && !(text.trim() && ruleCount(text, tp) === rules - Array.from(list).filter((r) => r.type === 3).length);
    const body = own ? 'r' + textPrint(Array.from(list!).map((r) => r.cssText).join('\n')) : tp;
    parts.push(id + ':' + rules + ':' + textPrint(attrs) + ':' + body);
  }
  // the kept ones only grow: printed again only when there are more
  if (keptPrint.size !== keptStyles.size) {
    let all = '';
    for (const k of keptStyles) all += textPrint(k) + ',';
    keptPrint.size = keptStyles.size; keptPrint.print = textPrint(all);
  }
  parts.push('kept:' + keptPrint.size + ':' + keptPrint.print);
  return parts.join('|');
}
const keptPrint = { size: -1, print: '' };

function followStyles(doc: Document): void {
  docs.add(doc);
  if (observer) return;
  observer = new MutationObserver((muts) => {
    if (muts.every((m) => [...m.addedNodes, ...m.removedNodes].every((n) => (n as Element).matches?.('style[data-prune-fonts]')) && m.type === 'childList')) return;
    clearTimeout(syncTimer);
    syncTimer = window.setTimeout(() => {
      const now = stylesPrint();
      for (const d of docs) if (d.defaultView && copiedFrom.get(d) !== now) void copyStyles(d);
    }, 50);
  });
  observer.observe(document.head, { childList: true, subtree: true, characterData: true, attributes: true });
}

function unfollow(doc: Document): void {
  docs.delete(doc);
  if (!docs.size && observer) { observer.disconnect(); observer = null; }
}

// ------------------------------------------------------------------ the iframe

function blankDocument(iframe: HTMLIFrameElement): Document {
  const doc = iframe.contentDocument!;
  doc.open();
  doc.write('<!doctype html><html><head><meta charset="utf-8"></head><body></body></html>');
  doc.close();
  return doc;
}

// The theme the page asks every case for (its «Dark theme»; a designer picked Dark on
// shadcn-admin and only prune's frame went dark). Null: each case in the app's theme as it was captured. A theme case
// (variant.dark / variant.light) keeps its own. Drawn the way prune turns a theme on (the .dark class, below): an app
// that builds its dark in code does not change, and the page's theme note says so
let pageTheme: 'light' | 'dark' | null = null;
export function setPageTheme(theme: 'light' | 'dark' | null): void { pageTheme = theme; }
export const getPageTheme = () => pageTheme;
// the moments whose app has no other theme (the page drew it in both and saw no difference): the page's «Dark theme»
// leaves their cases as captured, on the background they were captured on, not on a theme's fallback (an almost black
// one under components that stay light)
const noThemeMoments = new Set<string>();
export function setNoTheme(momentId: string, on: boolean): void { if (on) noThemeMoments.add(momentId); else noThemeMoments.delete(momentId); }
export const hasNoTheme = (momentId: string) => noThemeMoments.has(momentId);
/** whether the app was in its dark theme when the moment was captured */
export const capturedDark = (m: Moment) => saysDark(m.htmlAttrs);
/** the theme a case is drawn in, when prune turns one on: its own, else the page's when the app was captured in the
 *  other one; null when the case is the app's theme as captured */
export function caseTheme(moment: Moment, variant: Variant): 'light' | 'dark' | null {
  if (variant.dark) return 'dark';
  if (variant.light) return 'light';
  if (!pageTheme || noThemeMoments.has(moment.id)) return null;
  return (pageTheme === 'dark') === capturedDark(moment) ? null : pageTheme;
}

// The font and text colour of the app's <body>, computed when the moment was captured, on the case's <body>: text
// with no font of its own (a slot's sample) reads as the app's. The colour only when the case is in the
// app's theme as captured: a theme case takes its colours from the theme
function bodyText(cell: Cell): void {
  const t = cell.moment.bodyText;
  if (!t) return;
  const themed = caseTheme(cell.moment, cell.variant) !== null;
  for (const [k, v] of Object.entries(t)) if (v && !(themed && k === 'color')) cell.doc.body.style.setProperty(k, v);
}

// A case on its own also gets the font and text colour of the box it sat in, computed (its parent in the app): what
// the component inherits there, which can differ from the <body>'s (a card or a layout that sets the font). On the
// case's own box, so the frames around it are not touched; the colour only in the app's theme as captured, as above
function placeText(cell: Cell): void {
  const p = cell.moment.parentStyle;
  if (!p) return;
  const themed = caseTheme(cell.moment, cell.variant) !== null;
  for (const k of BODY_TEXT) {
    const v = p[k];
    if (!v) continue;
    if (k === 'color' && themed) cell.content.style.removeProperty(k); else cell.content.style.setProperty(k, v);
  }
}

// the classes of the boxes around a case on its own, which a case in a theme prune turned on leaves out (see mount)
const themeClasses = new WeakMap<Document, [Element, string][]>();
const themeBox = (doc: Document, el: Element, cls: string) => { const l = themeClasses.get(doc) || []; l.push([el, cls]); themeClasses.set(doc, l); };
/** A case already drawn, in the page's theme as it is now («Dark theme» was pressed): the theme classes and
 *  colour scheme on its document, its body's text colour, its background and the classes of the boxes around it, as a
 *  case mounted now would have them. Its component is not drawn again: an app that builds its theme in code (a
 *  provider) does not change, as it would not on a new mount either. Not for a case with a theme of its own */
export function rethemeCell(cell: Cell): void {
  if (cell.variant.dark || cell.variant.light) return;
  const { doc, moment } = cell;
  const theme = caseTheme(moment, cell.variant);
  const html = doc.documentElement;
  // a background the page pinned on the case's document wins over any theme: kept
  const pinned = doc.body.style.getPropertyPriority('background-color') === 'important' ? doc.body.style.getPropertyValue('background-color') : '';
  for (const k of ['class', 'style', 'data-theme']) { const v = moment.htmlAttrs[k]; if (v == null) html.removeAttribute(k); else html.setAttribute(k, v); }
  if (theme) turnTheme(html, theme === 'dark');
  doc.body.style.removeProperty('color');
  bodyText(cell);
  if (cell.isolatedText) placeText(cell);
  for (const [el, c] of themeClasses.get(doc) || []) { if (theme) el.removeAttribute('class'); else el.setAttribute('class', c); }
  // read without the background it was given at mount
  doc.body.style.background = '';
  doc.body.style.background = background(cell);
  if (pinned) for (const el of [html, doc.body]) el.style.setProperty('background', pinned, 'important');
}
/** every case drawn now, in the page's theme (rethemeCell) */
export function rethemeAll(): void { for (const c of cells.values()) { try { rethemeCell(c); } catch { /* a case being taken down */ } } }

function prepareDocument(cell: Cell): void {
  const { doc, moment } = cell;
  const theme = caseTheme(moment, cell.variant);
  const variant = { ...cell.variant, light: theme === 'light', dark: theme === 'dark' };
  for (const [k, v] of Object.entries(moment.htmlAttrs)) doc.documentElement.setAttribute(k, v);
  // body: classes and data attributes, not the inline style (a scroll or pointer lock of the app)
  for (const [k, v] of Object.entries(moment.bodyAttrs)) if (k !== 'style') doc.body.setAttribute(k, v);
  bodyText(cell);
  if (theme) turnTheme(doc.documentElement, theme === 'dark', !cell.variant.classOnly);
  // SVG sprites the app keeps in its document (<use href="#icon">) must exist in the iframe too
  for (const svg of Array.from(document.querySelectorAll('svg'))) {
    if (svg.closest('prune-root') || !svg.querySelector('symbol, defs')) continue;
    if (svg.parentElement && svg.parentElement.closest('svg')) continue;
    const copy = svg.cloneNode(true) as SVGSVGElement;
    copy.setAttribute('data-prune-copied', '');
    copy.setAttribute('aria-hidden', 'true');
    copy.style.position = 'absolute'; copy.style.width = '0'; copy.style.height = '0'; copy.style.overflow = 'hidden';
    doc.body.appendChild(copy);
  }
  doc.body.inert = true;
  doc.body.style.margin = '0';
  doc.body.style.minHeight = '100vh';
  doc.body.style.position = 'relative';
  doc.body.style.overflow = 'hidden';
  // Focus inside the iframe would move the top-level focus away from the app (and close its menus).
  const W = cell.win as any;
  const noFocus = function () { cell.stats.focusBlocked++; };
  for (const C of [W.HTMLElement, W.SVGElement]) if (C) C.prototype.focus = noFocus;
}

function background(cell: Cell): string {
  const theme = caseTheme(cell.moment, cell.variant);
  if (!theme) return cell.moment.background;
  for (const el of [cell.doc.body, cell.doc.documentElement]) {
    const c = cell.win.getComputedStyle(el).backgroundColor;
    if (c && c !== 'transparent' && !/rgba\(.*,\s*0\)$/.test(c)) return c;
  }
  return theme === 'light' ? 'rgb(255, 255, 255)' : 'rgb(17, 17, 17)';
}

// ------------------------------------------------------------------ tree

// a sibling of the original, by tag: invisible, and either with its size and margins or taking no room
function standIn(doc: Document, s: Sibling, sized: boolean) {
  const el = doc.createElement(s.tag);
  el.setAttribute('data-prune-sibling', '');
  if (sized) el.style.cssText = `display:${s.display};visibility:hidden !important;box-sizing:border-box;width:${s.width}px;height:${s.height}px;margin:${s.margin};padding:0;border:0 none;flex:none;min-width:0;min-height:0;`;
  else el.style.setProperty('display', 'none', 'important');
  return el;
}

const quiet = new WeakMap<any, any>();
function quietBoundary(C: any): any {
  let Q = quiet.get(C);
  if (!Q) {
    Q = class extends C { componentDidCatch() { /* not run in a replica */ } };
    try { Object.defineProperty(Q, 'name', { value: C.name }); if (C.displayName) Q.displayName = C.displayName; } catch { /* read-only */ }
    quiet.set(C, Q);
  }
  return Q;
}
// React 18 in development also reports an error a boundary catches as an `error` event on the window: prune's own
// sample error never reaches the app's handlers (or a dev overlay)
// React 18 reports the sample error on the app's window: prune stops it there while a cell can throw one, and
// takes the listener off when the last cell goes (a listener of the app registered before, in capture, still sees it)
let swallowing: ((e: ErrorEvent) => void) | null = null;
function swallowOwnErrors(): void {
  if (swallowing) return;
  swallowing = (e) => { if (e.error && (e.error as any)[PRUNE_ERROR]) { e.preventDefault(); e.stopImmediatePropagation(); } };
  window.addEventListener('error', swallowing, true);
}
function stopSwallowing(): void { if (swallowing) { window.removeEventListener('error', swallowing, true); swallowing = null; } }

function buildTree(cell: Cell): any {
  const { React } = getBridge()!;
  const h = React.createElement;
  const { moment: m, variant } = cell;
  const it = ensureInterceptor();
  cell.isolation.dataFn = (hash, data) => (m.queryHashes.includes(hash) || variant.str ? applyTo(data, 'cache:' + hash, variant) : data);
  // a data state (variants.ts, dataPlan): the component's own queries, in this replica's copy of the cache only
  const forced = variant.query;
  cell.isolation.stateFor = forced ? (hash) => (forced.hashes.includes(hash) ? forced.state : null) : null;
  cell.isolation.errorFn = sampleError;
  cell.isolation.holdFetches = !!variant.dataCase;
  const seeds = new Map<string, ({ kind: string; data: boolean; value?: any } | null)[]>();
  const current = currentOf(m.fiber);
  for (const [p, f] of m.fibers) {
    // the fiber that holds these hooks: registrations are the elements its descendants made
    const holder = (current && resolvePath(current, p)) || m.fiber;
    seeds.set(p, f.hooks.map((hk, k) => {
      if (hk.kind === 'state' || hk.kind === 'reducer') {
        const v = hk.data ? guardDeep(applyTo(withoutOwnRegistrations(hk.value, holder), `state:${p}#${k}`, variant), 'state') : hk.value;
        return { kind: hk.kind, data: !!hk.data, value: v };
      }
      if (hk.kind === 'sES') return { kind: 'sES', data: true, value: hk.value && typeof hk.value === 'object' ? guardDeep(hk.value, 'store') : typeof hk.value === 'function' ? guard(hk.value, 'store') : hk.value };
      return { kind: hk.kind, data: false };
    }));
  }
  cell.seeds = seeds;
  // the opened use's text slots with the page's word (variants.ts, pagePropsOf); a case's own changes go on top
  let props = guardDeep(applyTo(pagePropsOf(m), 'props', variant), 'props');
  // an error boundary's error state: what it draws is its own code, reached by a child that throws while rendering
  if (variant.throwInside) {
    cell.threw = false;
    props = { ...props, children: h(function PruneThrows(): never { cell.threw = true; throw sampleError(); }) };
    swallowOwnErrors();
  }
  // `kind`: 'render', around the component; 'uncaught', around the providers too. React 19 reports what
  // escapes every boundary to the root's onUncaughtError; React 18 has no such option and throws it out of
  // its scheduler, where no cell sees it, so the outer boundary keeps it in the cell in both
  class Boundary extends React.Component<any, { err: any }> {
    constructor(p: any) { super(p); this.state = { err: null }; }
    static getDerivedStateFromError(e: any) { return { err: e }; }
    componentDidCatch(e: any) { cell.errors.push({ kind: this.props.kind, msg: String((e && e.message) || e).slice(0, 300) }); }
    render() { return this.state.err ? h('div', { 'data-prune-render-error': '' }) : this.props.children; }
  }
  // an error boundary's error case: its own class with componentDidCatch skipped (logging, a report, a reload: code
  // that runs after drawing, never in a replica); getDerivedStateFromError and render are its own
  const type = variant.throwInside ? quietBoundary(m.elementType) : m.elementType;
  let tree = h(it.Marker, { source: cell.source }, h(type, m.key != null ? { ...props, key: m.key } : props));
  tree = h(Boundary, { kind: 'render' }, tree);
  // A default context value holding Sets or Maps is a module-wide registry (Radix layers): the replica
  // gets empty copies, so its layers do not change the original's (pointer-events, focus order).
  for (const ctx of m.defaultContexts) {
    const v = contextDefault(ctx);
    if (!v || typeof v !== 'object' || Object.getPrototypeOf(v) !== Object.prototype) continue;
    const keys = Object.keys(v).filter((k) => v[k] instanceof Set || v[k] instanceof Map);
    if (!keys.length) continue;
    const fresh: any = { ...v };
    for (const k of keys) fresh[k] = v[k] instanceof Set ? new Set() : new Map();
    tree = h(ctx.Provider || ctx, { value: fresh }, tree);
  }
  for (let i = m.contexts.length - 1; i >= 0; i--) {
    const c = m.contexts[i];
    let val = isolateValue(c.value, cell.isolation, 'context:' + c.name);
    // apps whose useLocale caches i18next instances per `${locale}-${ns}` in a module Map:
    // a new ns gives a new instance with the transformed translations.
    if (variant.i18n && variant.str && val && typeof val === 'object' && val.translations && Object.getPrototypeOf(val.translations) === Object.prototype) {
      const tr: any = {};
      for (const k of Object.keys(val.translations)) tr[k] = typeof val.translations[k] === 'string' ? variant.str(val.translations[k]) : val.translations[k];
      val = { ...val, translations: tr, ns: (val.ns || 'common') + '-prune-' + variant.id };
    }
    tree = h(c.ctx.Provider || c.ctx, { value: val }, tree);
  }
  return h(Boundary, { kind: 'uncaught' }, tree);
}

const raf = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Mounts a replica. One that fails halfway (its page closed and took its iframe away) is closed here: nobody else has
 * its id, and left open it would keep the safety net on, so the app's own writes would be stopped until a reload */
export async function mount(moment: Moment, variant: Variant, place: Placement, settle = 400, noSeed = false): Promise<Cell> {
  const id = 'cell' + ++seq;
  try { return await mountAs(id, moment, variant, place, settle, noSeed); } catch (e) { unmount(id); throw e; }
}

async function mountAs(id: string, moment: Moment, variant: Variant, place: Placement, settle: number, noSeed: boolean): Promise<Cell> {
  if (place.isolated) noSeed = true;
  const bridge = getBridge();
  if (!bridge) throw new Error('prune: no bridge to the app React');
  installSafetyNet();
  const t0 = performance.now();
  const it = ensureInterceptor();
  const iframe = document.createElement('iframe');
  iframe.setAttribute('data-prune-cell', id);
  iframe.setAttribute('tabindex', '-1');
  iframe.setAttribute('aria-hidden', 'true');
  // A replica is a picture of the component: not interactive. A click in it would run the component's
  // own handlers (a Next <Link> navigates the app through the router singleton).
  iframe.style.cssText = `display:block;border:0;width:${place.viewport.width}px;height:${place.viewport.height}px;background:transparent;color-scheme:normal;pointer-events:none;`;
  place.container.appendChild(iframe);
  const doc = blankDocument(iframe);
  const win = iframe.contentWindow!;
  // its document shares the app's origin: no write and no navigation may leave it
  installCellNet(win, id);
  // On its own, the case's box is the parent's own element (tag and class, its box styles undone below), so
  // a rule that runs through the parent (`.a > .b .c`, `ul > li`) still reaches the component. Elements that
  // draw or hide what they hold their own way stay a div, inside a boxless shell of the parent's tag.
  const loneTag = place.isolated && moment.ancestry && moment.ancestry.parent ? moment.ancestry.parent.tag : null;
  const content = doc.createElement(loneTag && !OWN_WAY.test(loneTag) ? loneTag : 'div');
  content.setAttribute('data-prune-content', '');
  const portalHost = doc.createElement('div');
  portalHost.setAttribute('data-prune-portals', '');
  const rootContainer = document.createElement('div');
  rootContainer.style.display = 'none';
  place.container.appendChild(rootContainer);
  const cell = {
    id, moment, variant, iframe, doc, win, content, portalHost, rootContainer, root: null, errors: [], seeds: new Map(),
    isolation: { id, replace: new Map(), dataFn: null, stats: { qcCloned: 0, queries: 0, trpcWrapped: 0, storesFrozen: 0 } },
    stats: { seeded: 0, skippedInstance: 0, unmatched: 0, mismatch: 0, sesFrozen: 0, sesLive: 0, portals: 0, focusBlocked: 0, domRestored: 0, mountMs: 0 },
    ready: Promise.resolve(), noSeed,
  } as unknown as Cell;
  const detached: Node[] = [];
  cell.source = {
    seedFor(path: string, k: number, kind: string) {
      if (cell.noSeed) return null;
      const f = cell.seeds.get(path);
      const rec = f && f[k];
      if (!rec) { cell.stats.unmatched++; return null; }
      if (rec.kind !== kind) { cell.stats.mismatch++; return null; }
      if (kind === 'sES') { cell.stats.sesFrozen++; return rec; }
      if (!rec.data) { cell.stats.skippedInstance++; return null; }
      cell.stats.seeded++;
      return rec;
    },
    portalHost(container?: Node) {
      // a portal into a node of the replica itself (a chart drawing into layers of its own svg) stays
      // there: moving it to the portal host would put svg children in an html div, drawn as loose text
      if (container && (container as Node).ownerDocument === doc) return null;
      cell.stats.portals++;
      // a detached container may join the app's document later (then the replica shows it too) or never
      // (then the replica shows what the app does not): kept to count the second kind once mounted
      if (container && !(container as Node).isConnected) detached.push(container as Node);
      return portalHost;
    },
    // a data library's config held in a ref (SWR): paused in the replica, so it never fetches into the app's cache
    refValue: (v: any) => pausedDataConfig(v),
    inertWrite,
    // its effects run in its zone: a write they or what they leave pending make is blocked, also after it closes
    runIn: <T,>(fn: () => T): T => inZone(id, fn),
    liveStore(getSnap: () => any) {
      cell.stats.sesLive++;
      // the same snapshot must give the same object, or useSyncExternalStore loops forever
      return () => {
        const s = getSnap();
        if (s && typeof s === 'object') { let g = guardedSnapshots.get(s); if (!g) { g = guardDeep(s, 'store'); guardedSnapshots.set(s, g); } return g; }
        return typeof s === 'function' ? guard(s, 'store') : s;
      };
    },
  };
  cells.set(id, cell);
  openZone(id);
  const ph: Record<string, number> = {};
  const mark = (k: string) => { ph[k] = Math.round(performance.now() - t0); };
  cell.phases = ph;
  prepareDocument(cell);
  mark('prepared');
  // the cases show the moment as captured, focus included: with the focus look, not the focus
  const showFocus = !variant.interact && variant.id === 'base' && !!moment.focus;
  if (variant.interact || showFocus) { const which = variant.interact || 'focus'; cssTransforms.set(doc, (css) => emulateStates(css, which)); }
  cell.ready = place.noAppStyles ? Promise.resolve() : copyStyles(doc);
  if (!place.noAppStyles) followStyles(doc);
  await cell.ready;
  mark('styles');
  if (!cells.has(id)) { iframe.remove(); rootContainer.remove(); unfollow(doc); throw new Error('prune: replica closed while mounting'); }
  // The component's root box goes where it was. An outer box mirrors the original's containing block
  // (absolutely positioned children resolve against it); the inner one carries the parent's inherited
  // style and layout. In a width variant both start at the left edge.
  const box = moment.rootRegion || { x: 0, y: 0, width: place.viewport.width, height: 0 };
  const width = variant.width || box.width;
  const cb = variant.width ? { x: 0, y: place.offset.y, width: variant.width, height: moment.containing.height } : { ...moment.containing };
  const dx = place.offset.x - box.x, dy = place.offset.y - box.y;
  const outer = doc.createElement('div');
  outer.setAttribute('data-prune-containing', '');
  if (place.isolated) {
    // on its own, with the room it had: as wide as it was (a chart or a card that fills its column keeps
    // that width; a button keeps its own size, see below), nothing else of where it sat
    const had = moment.rootRegion && moment.rootRegion.width ? moment.rootRegion.width : null;
    const room = had && place.maxWidth && place.maxWidth > 0 ? Math.min(had, place.maxWidth) : had;
    outer.style.cssText = `position:absolute;left:${place.offset.x}px;top:${place.offset.y}px;${room ? `width:${room}px;` : ''}`;
    content.style.cssText = room ? 'display:block;margin:0;' : 'display:inline-block;margin:0;';
    // and as tall as the box it sat in: a height in percent (`h-full`, `calc(100% - 1px)`) resolves against
    // it as in the app. The box itself draws nothing and does not count for the case's size
    const parentH = moment.ancestry && moment.ancestry.box && moment.ancestry.box.height;
    if (room && parentH) content.style.height = `${parentH}px`;
  }
  if (!place.isolated) {
  outer.style.cssText = `position:absolute;left:${variant.width ? 0 : cb.x + dx}px;top:${variant.width ? place.offset.y : cb.y + dy}px;width:${cb.width}px;height:${cb.height}px;`;
  content.style.cssText = `position:static;margin:0;margin-left:${variant.width ? 0 : box.x - cb.x}px;margin-top:${variant.width ? 0 : box.y - cb.y}px;width:${width}px;`;
  }
  // on its own: the font and colour of the box it sat in (placeText)
  if (place.isolated) { cell.isolatedText = true; placeText(cell); }
  // theme cases take their colors from the iframe's theme, not from the captured parent
  if (!place.isolated) for (const [k, v] of Object.entries(moment.parentStyle)) if (!(caseTheme(moment, variant) && (k === 'color' || k.startsWith('--') || k === 'color-scheme'))) content.style.setProperty(k, v);
  if (!place.isolated) for (const [k, v] of Object.entries(moment.layout)) content.style.setProperty(k, v);
  // the elements around the component, so the page's selectors and lookups reach it as in the app: the
  // ancestors as boxless shells (`display: contents`), the parent's attributes on the content box with its
  // own box styles undone, and hidden stand-ins for the siblings (`:last-child`, `~`). Theme cases leave
  // the ancestors' attributes out: their colors come from the iframe's theme.
  const anc = place.isolated ? null : moment.ancestry;
  let into: HTMLElement = outer;
  // on its own, a component still measures the query containers it sat in (container queries): each is
  // rebuilt around it with its name, type and size, so the same layout applies. Nothing else of them
  const queried = place.isolated && moment.ancestry && moment.ancestry.containers ? moment.ancestry.containers : [];
  if (queried.length) {
    const had = moment.rootRegion && moment.rootRegion.width ? moment.rootRegion.width : null;
    const room = had && place.maxWidth && place.maxWidth > 0 ? Math.min(had, place.maxWidth) : had;
    outer.style.width = '';
    for (const c of queried) {
      const sh = doc.createElement('div');
      sh.setAttribute('data-prune-container', '');
      sh.style.cssText = `container-type:${c.type};${c.name !== 'none' ? `container-name:${c.name};` : ''}width:${c.width}px;${/size/.test(c.type) && !/inline/.test(c.type) ? `height:${c.height}px;` : ''}margin:0;padding:0;border:0;`;
      into.appendChild(sh); into = sh;
    }
    if (room) content.style.width = `${room}px`;
  }
  // On its own, a component still sits in empty copies of the boxes that wrapped it: tag and class only
  // (no data attributes, no inline style; a class may still name a state, such as `is-open`), boxless (`display: contents`), so a stylesheet that styles it by
  // place (`.todo-list li`, `.dark .x`) and what it inherits (a table's font size) still reach it. The
  // parent's class goes on the content box, with its box styles undone: a `>` rule matches, and the
  // case keeps its own size. Theme cases keep the boxes and stand-ins but leave the classes out (their colors come
  // from the iframe's theme).
  const lone = place.isolated && moment.ancestry && moment.ancestry.parent ? moment.ancestry : null;
  const loneClasses = !caseTheme(moment, variant);
  if (lone && lone.parent) {
    const parentShell = content.tagName.toLowerCase() === lone.parent.tag ? [] : [{ tag: lone.parent.tag, attrs: {} as Record<string, string> }];
    for (const a of [...lone.above, ...parentShell]) {
      if (NO_CONTENTS.test(a.tag)) continue;
      const sh = doc.createElement(a.tag);
      if (a.attrs.class) themeBox(doc, sh, a.attrs.class);
      if (loneClasses && a.attrs.class) sh.setAttribute('class', a.attrs.class);
      sh.setAttribute('data-prune-shell', '');
      sh.style.setProperty('display', 'contents', 'important');
      // the zoom they gave goes once, on the case's box (below)
      sh.style.setProperty('zoom', '1', 'important');
      // a class that makes it a query container (Tailwind's `@container/content`) would make a boxless
      // shell the nearest container: a container query then reads no size and fails. The containers are
      // rebuilt above, with their size
      sh.style.setProperty('container-type', 'normal', 'important');
      into.appendChild(sh); into = sh;
    }
    if (lone.parent.attrs.class) themeBox(doc, content, lone.parent.attrs.class);
    if (loneClasses && lone.parent.attrs.class) content.setAttribute('class', lone.parent.attrs.class);
    // the case's box is never a query container either, whatever makes it one (its class, a rule on its tag)
    content.style.setProperty('container-type', 'normal', 'important');
    const keep = { display: content.style.display, height: content.style.height, width: content.style.width };
    content.style.cssText += 'position:static;padding:0;border:0 none;background:none;box-shadow:none;width:auto;height:auto;min-height:0;max-height:none;min-width:0;max-width:none;overflow:visible;transform:none;translate:none;scale:none;rotate:none;aspect-ratio:auto;clip-path:none;mask:none;backdrop-filter:none;outline:0 none;animation:none;contain:none;content-visibility:visible;opacity:1;filter:none;';
    content.style.display = keep.display;
    if (keep.height) content.style.height = keep.height;
    if (keep.width) content.style.width = keep.width;
    // the siblings as hidden stand-ins that take no room: `:last-child`, `+` and `~` rules match as in the app
    for (const t of lone.before) content.appendChild(standIn(doc, t, false));
  }
  // On its own, a case keeps the zoom its boxes gave it in the app (an app that draws its window at ×3).
  // Sizes measured in the app are already zoomed: the case's box sets them in its own, unzoomed units.
  const zoom = place.isolated && moment.zoom && moment.zoom !== 1 ? moment.zoom : 1;
  if (zoom !== 1) {
    content.style.zoom = String(zoom);
    for (const k of ['width', 'height'] as const) { const v = parseFloat(content.style[k]); if (/px$/.test(content.style[k]) && v) content.style[k] = `${v / zoom}px`; }
  }
  // and the height its place gave it, when the layout set it (a grid's zone, a column that grows): the case's
  // box is a one-row grid of that height, so the component stretches to it as in the app
  if (place.isolated && moment.placeHeight && !variant.width) {
    content.style.display = 'grid';
    // a fixed row: a zone that scrolls in it stays that tall (a taller row would grow to its whole content).
    // A case whose content does not fit and does not scroll gets a taller row after it is drawn (below)
    content.style.gridTemplateRows = `${moment.placeHeight / zoom}px`;
    content.style.gridTemplateColumns = 'minmax(0, 1fr)';
    content.style.height = '';
  }
  let sized = false;
  if (anc && anc.parent) {
    const theme = !!caseTheme(moment, variant);
    for (const a of [...anc.above, { tag: anc.parent.tag, attrs: {} }]) {
      const sh = doc.createElement(a.tag);
      if (!theme) for (const [k, v] of Object.entries(a.attrs)) sh.setAttribute(k, v);
      sh.setAttribute('data-prune-shell', '');
      sh.style.setProperty('display', 'contents', 'important');
      into.appendChild(sh); into = sh;
    }
    for (const [k, v] of Object.entries(anc.parent.attrs)) content.setAttribute(k, v);
    content.style.cssText += 'padding:0;border:0 none;background:none;box-shadow:none;height:auto;min-height:0;max-height:none;min-width:0;max-width:none;overflow:visible;transform:none;';
    // in a block or a one-line flex parent the siblings take their room, and the content box is the
    // parent's: a control pushed to the end of a `justify-between` row lands where it was
    sized = !variant.width && anc.flow && !!anc.box;
    if (sized) { content.style.marginLeft = `${anc.box!.x - cb.x}px`; content.style.marginTop = `${anc.box!.y - cb.y}px`; content.style.width = `${anc.box!.width}px`; }
    for (const t of anc.before) content.appendChild(standIn(doc, t, sized));
  }
  into.appendChild(content);
  doc.body.appendChild(outer);
  doc.body.appendChild(portalHost);
  doc.body.style.background = background(cell);

  const undo = watchAppDom();
  alive++;
  cell.counted = true;
  it.setActive(alive);
  setSafetyNet(true);
  setActiveCell(id);
  const root = bridge.ReactDOMClient.createRoot(rootContainer, {
    onUncaughtError: (e: any) => cell.errors.push({ kind: 'uncaught', msg: String((e && e.message) || e).slice(0, 300) }),
    onCaughtError: () => {},
    onRecoverableError: (e: any) => cell.errors.push({ kind: 'recoverable', msg: String((e && e.message) || e).slice(0, 300) }),
  });
  markPruneRoot(root);
  cell.root = root;
  try {
    // drawn now, inside the zone: createRoot's render alone only schedules the work, which would run later outside
    // it, and what the first draw changes in the app's document (a ref that writes on <body>, a class component's
    // componentDidMount, the <style> a CSS-in-JS library inserts while rendering) would be taken for the app's
    const draw = () => root.render(bridge.ReactDOM.createPortal(buildTree(cell), content));
    inZone(id, () => (typeof bridge.ReactDOM.flushSync === 'function' ? bridge.ReactDOM.flushSync(draw) : draw()));
  } catch (e: any) { cell.errors.push({ kind: 'build', msg: String((e && e.message) || e).slice(0, 300) }); }
  mark('rendered');
  await raf(); await raf();
  mark('painted');
  await sleep(settle);
  mark('settled');
  // the boundary never drew its children (it draws something else): no error state reached, the case is not drawn
  if (variant.throwInside && !cell.threw) cell.errors.push({ kind: 'render', msg: 'the error boundary did not draw its children' });
  // only what the replica changed in the app's document is undone: what the app did meanwhile is the app's
  cell.stats.domRestored = undo();
  // The app's web fonts load in the replica's document on first use, after its first layout: a case read
  // before they arrive shows the fallback font (seen as bigger, other letters). Wait for them, bounded,
  // after the app has its document back: the wait can take seconds and the app must not stay touched.
  const fonts = fontsOf.get(doc);
  if (fonts && fonts.ready && fonts.status !== 'loaded') {
    await Promise.race([fonts.ready, sleep(3000)]);
    if (!cells.has(id)) throw new Error('prune: replica closed while mounting');
    // the case reacts to the new letters (what measures its text, a size observer): watched as before
    const undo2 = watchAppDom();
    await raf(); await raf(); await sleep(Math.min(settle, 150));
    cell.stats.domRestored += undo2();
  }
  mark('fonts');
  // a root out of the flow (`position: absolute`) measures its percentages and position against its containing
  // block: the case's box takes the size that block had in the app, so it is drawn at its size, not squeezed
  // to a sliver. The case is framed on the root, not on that box
  let outOfFlow = false;
  if (place.isolated && !variant.width && moment.containerBox) {
    const top = Array.from(content.children).find((c) => !c.hasAttribute('data-prune-sibling')) as HTMLElement | undefined;
    if (top && cell.win.getComputedStyle(top).position === 'absolute') {
      outOfFlow = true;
      content.style.position = 'relative';
      content.style.display = 'block';
      content.style.gridTemplateRows = '';
      content.style.width = `${moment.containerBox.width / zoom}px`;
      content.style.height = `${moment.containerBox.height / zoom}px`;
      outer.style.width = '';
      await raf();
    }
  }
  // the height of its place is a minimum for what does not scroll: a variant with a longer text grows
  if (!outOfFlow && place.isolated && moment.placeHeight && !variant.width && content.style.gridTemplateRows) {
    const top = Array.from(content.children).find((c) => !c.hasAttribute('data-prune-sibling')) as HTMLElement | undefined;
    const h = moment.placeHeight / zoom;
    if (top && cell.win.getComputedStyle(top).overflowY === 'visible' && layoutOf.scrollHeight(top) > h + 1) { content.style.gridTemplateRows = `minmax(${h}px, auto)`; await raf(); }
  }
  // and the width it had is a minimum too: a variant wider than the original (more pages, a larger size, its
  // items aligned to the end) that does not scroll grows by what it draws outside its box, on either side,
  // instead of spilling out (a text keeps wrapping; the containers it measures keep their width)
  if (!outOfFlow && place.isolated && !variant.width) {
    const top = Array.from(content.children).find((c) => !c.hasAttribute('data-prune-sibling')) as HTMLElement | undefined;
    if (top && cell.win.getComputedStyle(top).overflowX === 'visible') {
      // what spills on the left of a box aligned to the start does not shrink when it widens: stop then
      let last = Infinity;
      for (let round = 0; round < 3; round++) {
        const spill = layoutOf.spillX(top);
        if (spill <= 1 || spill >= last - 1) break;
        last = spill;
        if (round === 0) outer.style.width = '';
        content.style.width = `${layoutOf.clientWidth(content) + spill / zoom}px`;
        await raf();
      }
    }
  }
  mark('grown');
  if (anc && anc.parent) for (const t of anc.after) content.appendChild(standIn(doc, t, sized));
  if (lone) for (const t of lone.after) content.appendChild(standIn(doc, t, false));
  // on its own, a component drawn inline (a button, a badge) sits on a text line of the content box: the
  // line's height moves it down. In a flex box it keeps its own size and no line around it
  if (place.isolated && !outOfFlow) {
    const first = Array.from(content.children).find((c) => (c as HTMLElement).tagName !== 'SCRIPT' && !c.hasAttribute('data-prune-sibling')) as HTMLElement | undefined;
    if (first && /^inline/.test(cell.win.getComputedStyle(first).display)) {
      content.style.display = 'flex'; content.style.alignItems = 'flex-start';
      // and its width is its own: the room it had is a minimum, not a box that squeezes it (a button with a
      // spinner added wraps its label). A width in percent (`fullWidth`) still fills that room
      if (!variant.width) { const had = layoutOf.clientWidth(content); if (had) content.style.minWidth = `${had}px`; content.style.width = 'max-content'; outer.style.width = ''; }
      await raf();
    }
  }
  // margins that collapse with the parent in the app do not in the replica: move the replica so its
  // root box lands exactly where the original's is
  if (!variant.width && moment.rootRegion && (!place.isolated || place.align)) {
    const got = replicaRegions(cell).rootRegion;
    if (got && (Math.abs(got.x - (moment.rootRegion.x + dx)) > 0.01 || Math.abs(got.y - (moment.rootRegion.y + dy)) > 0.01)) {
      outer.style.left = parseFloat(outer.style.left) + (moment.rootRegion.x + dx - got.x) + 'px';
      outer.style.top = parseFloat(outer.style.top) + (moment.rootRegion.y + dy - got.y) + 'px';
      await raf();
    }
  }
  setActiveCell(null);
  if (variant.interact) {
    const roots = (Array.from(content.children) as HTMLElement[]).filter((r) => !r.hasAttribute('data-prune-sibling'));
    // a control first (a native one, then anything focusable), else the component's first element
    const NATIVE = 'button,a[href],input,select,textarea,[role=button],[role=checkbox],[role=switch],[role=radio],[role=tab],[role=combobox]';
    const FOCUSABLE = NATIVE + ',[tabindex]:not([tabindex="-1"])';
    const first = (sel: string) => roots.find((r) => r.matches(sel)) || roots.map((r) => r.querySelector<HTMLElement>(sel)).find(Boolean) || null;
    const control = first(NATIVE) || first(FOCUSABLE) || roots[0];
    // hover and press as a pointer does: the element under the pointer, at the control's center, and
    // every element around it up to the component (`:hover` applies to all of them, `group-hover` too)
    const pointed = (): HTMLElement | null => {
      if (!control) return null;
      const b = control.getBoundingClientRect();
      const hit = content.ownerDocument.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2) as HTMLElement | null;
      return hit && content.contains(hit) ? hit : control;
    };
    const upTo = (el: HTMLElement | null) => { const out: HTMLElement[] = []; for (let x = el; x && x !== content; x = x.parentElement) out.push(x); return out; };
    if (variant.interact === 'hover') for (const r of upTo(pointed())) r.setAttribute('data-pr-hover', '');
    // pressed: :active, plus the data-pressed / data-state attributes headless libraries style with
    else if (variant.interact === 'active') for (const r of upTo(pointed())) { r.setAttribute('data-pr-active', ''); r.setAttribute('data-pr-hover', ''); if (r.matches('button,[role=button]')) r.setAttribute('data-pressed', ''); }
    else {
      const el = first(NATIVE) || first(FOCUSABLE) || roots[0];
      // the focus case is keyboard focus: :focus-visible too
      if (el) { el.setAttribute('data-pr-focus', ''); el.setAttribute('data-pr-focus-visible', ''); for (let x: HTMLElement | null = el; x && x !== content; x = x.parentElement) x.setAttribute('data-pr-focus-within', ''); }
    }
    await raf();
  }
  if (showFocus) {
    const f = replicaFiber(cell);
    const el = f && atFocusPath(hostsOf(f, true).map((h) => h.node), moment.focus!);
    if (el) { el.setAttribute('data-pr-focus', ''); if (moment.focus!.visible) el.setAttribute('data-pr-focus-visible', ''); for (let x: HTMLElement | null = el; x && x !== cell.doc.body; x = x.parentElement) x.setAttribute('data-pr-focus-within', ''); record('focus-emulated', el.tagName); await raf(); }
  }
  if (variant.focusFirst) {
    const el = Array.from(content.querySelectorAll<HTMLElement>('button,a[href],input,select,textarea,[tabindex]:not([tabindex="-1"])')).find((e) => !(e as HTMLButtonElement).disabled);
    if (el) { el.setAttribute('data-prune-focus', ''); record('focus-emulated', el.tagName); }
  }
  // a case is read at rest: transitions the state emulation started (hover, focus) and entry animations
  // are run to their end, so the signature and the screenshot do not catch them halfway
  cell.stats.animationsSettled = settleAnimations(doc);
  // what is seen of the case above or left of its document's edge (a message centred over a short bar) would be
  // lost: the case moves in by that much
  if (place.isolated) {
    const f = replicaFiber(cell);
    const b = f && seenBox(hostsOf(f, true).map((h) => h.node), cell.win);
    const by = fitWindow(b, cell.win.innerWidth, cell.win.innerHeight);
    if (by.x || by.y || by.height !== cell.win.innerHeight) {
      outer.style.left = `${(parseFloat(outer.style.left) || 0) + by.x}px`;
      outer.style.top = `${(parseFloat(outer.style.top) || 0) + by.y}px`;
      if (by.height !== cell.win.innerHeight) iframe.style.height = `${by.height}px`;
      await raf();
      settleAnimations(doc);
    }
  }
  // portals into a node the app never attached: on screen in the replica, not in the app
  cell.stats.portalsNeverShownInApp = new Set(detached.filter((n) => !n.isConnected)).size;
  cell.stats.mountMs = Math.round(performance.now() - t0);
  return cell;
}

/** Runs every CSS transition and animation of a document to its end state; one that never ends (infinite
 * iterations: a spinner) is held at its start. Returns how many it touched. */
export function settleAnimations(doc: Document): number {
  const all = typeof (doc as any).getAnimations === 'function' ? (doc as any).getAnimations() as Animation[] : [];
  for (const a of all) {
    // one that never ends (a spinner, a pulse) cannot finish: it stops halfway through its first round, where a
    // loader shows (at its start an indeterminate spinner is a 1 px dash: nothing to see)
    try { a.finish(); } catch {
      try {
        a.pause();
        const t = a.effect && typeof a.effect.getComputedTiming === 'function' ? a.effect.getComputedTiming() : null;
        const d = t && typeof t.duration === 'number' ? t.duration : 0;
        a.currentTime = ((t && t.delay) || 0) + d / 2;
      } catch { /* a detached animation */ }
    }
  }
  return all.length;
}

export function unmount(id: string): void {
  const c = cells.get(id);
  if (!c) return;
  const undo = watchAppDom();
  setActiveCell(id);
  // what fails while the replica's root goes is the replica's; anything else (an app effect React flushed
  // first) is the app's and is thrown again for it, out of prune's call. Its cleanups run in its zone
  try { if (c.root) inZone(id, () => ensureInterceptor().tearingDown(() => c.root.unmount())); } catch (e) { if (!ensureInterceptor().fromAReplica(e)) queueMicrotask(() => { throw e; }); }
  // whatever fails here, it stops counting: one counted for ever would keep the net on
  try {
    undo();
    // what it left pending (timers, listeners, reads) is cancelled: nothing of it runs after it closed
    closeZone(id);
    unfollow(c.doc);
    c.iframe.remove();
    c.rootContainer.remove();
  } finally {
    setActiveCell(null);
    cells.delete(id);
    if (c.counted) {
      c.counted = false;
      alive--;
      ensureInterceptor().setActive(alive);
      if (!alive) { setSafetyNet(false); stopSwallowing(); }
    }
  }
}

/** closes the replicas whose iframe is no longer in the page: the ones still mounting when their page closed, which
 * nobody has the id of yet. Waiting for their mount to end (its fonts, up to 3 s) would keep the app's writes stopped */
export function closeDetached(): void { for (const [id, c] of [...cells]) if (!c.iframe.isConnected) unmount(id); }

export function clearCells(): void { for (const id of [...cells.keys()]) unmount(id); stopSwallowing(); }
export const getCell = (id: string): Cell | undefined => cells.get(id);
export const liveCells = (): number => cells.size;
export const liveCellIds = (): string[] => [...cells.keys()];

// The component's fiber inside the replica (first child of the marker).
export function replicaFiber(cell: Cell): Fiber | null {
  return markerChildIn(cell.rootContainer, ensureInterceptor().Marker);
}

/** The box of a component's top nodes, in screen px. With `seen`, also everything seen inside them (seenRects):
 *  what falls outside its root, above or to the left too (a message centred over a short bar), is framed with it */
export function seenBox(nodes: Node[], win: Window, seen = true): Rect | null {
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
  const add = (x: { left: number; top: number; right: number; bottom: number; width: number; height: number }) => {
    if (!x.width && !x.height) return;
    l = Math.min(l, x.left); t = Math.min(t, x.top); r = Math.max(r, x.right); b = Math.max(b, x.bottom);
  };
  for (const n of nodes) {
    let x: DOMRect;
    if (n.nodeType === 3) { const range = n.ownerDocument!.createRange(); range.selectNodeContents(n); x = range.getBoundingClientRect(); }
    else {
      const cs = win.getComputedStyle(n as Element); if (cs.display === 'none' || cs.visibility === 'hidden') continue; x = (n as Element).getBoundingClientRect();
      // a fixed box over the whole window is a backdrop (a modal's overlay): it says where the window is,
      // not where the component is. The case is framed on the rest (the dialog itself), backdrop behind
      if (cs.position === 'fixed' && x.left <= 0 && x.top <= 0 && x.right >= win.innerWidth - 1 && x.bottom >= win.innerHeight - 1) continue;
      // a root that clips (overflow) shows nothing of what it holds outside itself
      if (seen && ![cs.overflow, cs.overflowX, cs.overflowY].some((o) => o && o !== 'visible')) for (const s of seenRects(n as Element)) add(s.rect);
    }
    add(x);
  }
  return l === Infinity ? null : { x: l, y: t, width: r - l, height: b - t };
}

/** A case and its window, the app's: how far it moves and how tall the
 *  window ends. As tall (or wide) as the window or taller: to its top (left) edge, with no margin, since a margin
 *  would always push it past; taller: the window grows to it exactly, once. Otherwise only what falls above or left
 *  of the document moves in (shiftIn) */
export function fitWindow(b: Rect | null, width: number, height: number): { x: number; y: number; height: number } {
  if (!b) return { x: 0, y: 0, height };
  const s = shiftIn(b);
  // nearly as tall as the window (`calc(100vh - 10px)`): moved up just enough for its end to fit, never past its top
  const fit = (start: number, size: number, room: number, shifted: number) => (size >= room - 1 ? -start : start + shifted + size > room ? Math.max(-start, room - size - start) : shifted);
  const x = fit(b.x, b.width, width, s.x);
  const y = fit(b.y, b.height, height, s.y);
  return { x: x || 0, y: y || 0, height: b.height > height ? Math.ceil(b.height) : height };
}
/** how far a case moves in so that nothing seen of it falls above or left of its document's edge */
export function shiftIn(b: Rect | null): { x: number; y: number } {
  return { x: b && b.x < 0 ? -b.x : 0, y: b && b.y < 0 ? -b.y : 0 };
}
/** the part of a case's frame inside its own window: what falls past the window's edges (above it, say) is lost */
export function windowPart(r: Rect | null, width: number, height: number): Rect | null {
  if (!r) return null;
  const x = Math.max(r.x, 0), y = Math.max(r.y, 0);
  return { x, y, width: Math.max(0, Math.min(r.x + r.width, width) - x), height: Math.max(0, Math.min(r.y + r.height, height) - y) };
}

export function replicaRegions(cell: Cell): { region: Rect | null; rootRegion: Rect | null; name: string | null } {
  const f = replicaFiber(cell);
  if (!f) return { region: null, rootRegion: null, name: null };
  const hs = hostsOf(f, true);
  // the case is framed on what is seen of it; its root box (to align it with the original) on its own boxes
  return { region: seenBox(hs.map((x) => x.node), cell.win), rootRegion: seenBox(hs.filter((x) => !x.portal).map((x) => x.node), cell.win, false), name: nameOf(f) };
}

export { unionRect };
