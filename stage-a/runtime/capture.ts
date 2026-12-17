// Capture of a moment, in memory only: props, the hooks of every fiber below the component (indexed
// by path), the contexts above it, the React Query / tRPC cache it observes, focus, the parent's
// inherited style and layout, and the rectangles of every node. Nothing is written anywhere.
import {
  contextsAbove, currentOf, defaultContextsRead, elementOf, getBridge, hasHooks, hooksOf, hostsOf, errorBoundaryKind, nameOf, pathFrom, walk, TAG,
} from './react-internals';
import type { ContextRecord, Fiber, HookRecord } from './react-internals';
import { snapshotQueryCache } from './isolation';

export interface Rect { x: number; y: number; width: number; height: number }
export interface HookSnap extends HookRecord { data?: boolean }
export interface FocusPath { host: number; path: number[]; /** it matched :focus-visible (keyboard focus) */ visible: boolean }
/** The focused element as a path from one of the component's top nodes (child element indices). */
export function focusPathIn(hosts: Node[], active: Element | null): FocusPath | null {
  if (!active || active === document.body) return null;
  for (let i = 0; i < hosts.length; i++) {
    const h = hosts[i];
    if (h !== active && !(h.nodeType === 1 && (h as Element).contains(active))) continue;
    const path: number[] = [];
    for (let x: Element = active; x !== h; x = x.parentElement!) path.unshift(Array.prototype.indexOf.call(x.parentElement!.children, x));
    let visible = false;
    try { visible = active.matches(':focus-visible'); } catch { /* no :focus-visible support */ }
    return { host: i, path, visible };
  }
  return null;
}
/** The element at a focus path among a replica's top nodes, or null if the replica differs there. */
export function atFocusPath(hosts: Node[], f: FocusPath): HTMLElement | null {
  let x: Element | null = hosts[f.host] && hosts[f.host].nodeType === 1 ? hosts[f.host] as Element : null;
  for (const i of f.path) x = x ? x.children[i] || null : null;
  return x as HTMLElement | null;
}

/** what the app lacks for prune's server to read its code: TypeScript, a version of it with the API, a tsconfig.json */
export type WhyUnread = 'notypescript' | 'tsversion' | 'notsconfig';
export interface Moment {
  id: string;
  name: string;
  fiber: Fiber;
  elementType: any;
  key: any;
  props: any;
  fibers: Map<string, { name: string; hooks: HookSnap[] }>;
  contexts: ContextRecord[];
  /** contexts read with their default value: replicas get their own copy of mutable registries */
  defaultContexts: any[];
  queryHashes: string[];
  /** the queries the component itself observes (its own hooks, not its children's): what a data state forces */
  ownQueryHashes: string[];
  /** a class component that is an error boundary: its error state is drawn by making a child fail ('render'),
   *  or set only by code that runs after drawing ('effects') */
  errorBoundary?: 'render' | 'effects' | null;
  /** its data states, read from its render's branches by the checker (server/states.mjs): kinds and paths */
  dataStates?: DataState[];
  /** the server could not read all of the render's branches: said on the page */
  statesUnread?: boolean;
  /** a library's component or a class: its render is not read for branches (said on the page) */
  statesNotRead?: boolean;
  region: Rect | null;
  rootRegion: Rect | null;
  /** where the focus was, if inside the component: which of its top nodes and the child path below it */
  focus: FocusPath | null;
  parentStyle: Record<string, string>;
  /** the elements around the component, for the selectors that reach it from outside (see ancestryOf) */
  ancestry: Ancestry;
  layout: Record<string, string>;
  /** how much the boxes between <body> and the parent enlarge it (CSS `zoom`, as the browser composes it); 1 if none */
  zoom?: number;
  /** the height its place gave it, when the layout around set it rather than its content (see placeHeightOf) */
  placeHeight?: number | null;
  /** a root out of the flow: the size of its containing block in the app (see containerBoxOf) */
  containerBox?: { width: number; height: number } | null;
  background: string;
  containing: Rect;
  /** visible box of the original: ancestors with overflow other than visible clip it */
  clip: Rect | null;
  htmlAttrs: Record<string, string>;
  bodyAttrs: Record<string, string>;
  /** the font and text colour the app's <body> computes (see BODY_TEXT): what text with no font of its own inherits */
  bodyText?: Record<string, string>;
  viewport: { width: number; height: number };
  stats: { fibers: number; withHooks: number; hooks: number; stateData: number; stateInstance: number; portals: number; contexts: number; ms: number };
  capturedAt: number;
  /** the component's props and their values: from its type (the app's TypeScript), its source, and
   * other uses in the page (filled by discover) */
  options?: Record<string, PropInfo>;
  /** the branches of the props type: what each forbids and requires, so cases never mix props that
   * can't go together (empty when the type is not a union or wasn't read) */
  branches?: Branch[];
  /** whether the props came from the type checker */
  typed?: boolean;
  /** the checker was asked and could not read them: the cases come from the code alone */
  typesUnread?: boolean;
  /** why prune's server could not read them, when the app itself is the reason (server/props.mjs): the page says it */
  typesWhy?: WhyUnread;
  /** props the type declares that got no case, with why: named in the battery's note */
  omitted?: import('./variants').LeftOut[];
  /** a design prop whose values all look the same unless another prop is set (`loadingPosition` with
   *  `loading` on, a colour with a variant set): that prop and its value, found by what is seen
   *  (runtime.revealWith); its cases set it */
  needs?: Record<string, { prop: string; value: unknown }>;
  /** design props whose values all look the same, with nothing found that makes them differ
   *  (runtime.revealWith). Data for a measurement only: the page still shows them */
  silent?: string[];
  /** the main example's playground: a control per design prop the page varies */
  play?: import('./variants').PlayProp[];
  /** the page's Examples: the designs the app's code writes, anywhere (runtime.examples) */
  examples?: import('./variants').Variant[];
  /** the variants the designer asked for, from the component's .md */
  docCases?: import('./variants').Variant[];
  /** how many times its .md was asked for */
  docRead?: number;
  /** what the checker declared (names and kinds, no values), to say why a prop got no case */
  declared?: import('./variants').Declared;
  /** whether the component is a control as a whole (see discover) */
  interactive?: boolean;
}

/** a data state found in the render: what it is, what sets it, and where (a prop's path, or a path inside a query's data) */
export interface DataState { state: 'loading' | 'empty' | 'error'; source: 'prop' | 'query' | 'other' | 'parent'; lib?: string; path?: string[]; by?: 'suspense' | 'boundary' }

/** a branch of a union props type: what it forbids, requires, and narrows (`kind: 'a'`) */
export interface Branch { never: string[]; required: string[]; only?: Record<string, any[]> }

export interface PropInfo {
  /** the values the prop takes (strings, numbers, booleans), in the order to show them */
  values: any[];
  def?: any;
  /** where it was found: 'type' (checker), 'variants' (cva), 'union' (source text), 'bool', 'seen' (other uses) */
  from: string;
  /** how many values the type allows (an icon name: hundreds); values holds a sample */
  total?: number;
  /** a React node prop (an icon, a dot): shown with and without */
  node?: boolean;
  /** what other uses in the page pass to a node prop, to reuse as a sample */
  sample?: unknown;
  /** a node prop with no sample from the app: what its type accepts, for the page's own sample */
  accepts?: 'text' | 'element';
  /** a long list: every value the type reader read (values holds a sample of it) */
  every?: any[];
  optional?: boolean;
}

const moments = new Map<string, Moment>();
let seq = 0;

const isPlain = (v: any) => { const p = Object.getPrototypeOf(v); return p === Object.prototype || p === null; };

// "Data" can be seeded into another instance without sharing live objects with the original.
export function dataLike(v: any, budget = { n: 4000 }, d = 0): boolean {
  const React = getBridge()!.React;
  if (--budget.n < 0) return true;
  if (v == null) return true;
  const t = typeof v;
  if (t === 'function') return d === 0;
  if (t !== 'object') return t !== 'symbol';
  if (d > 8) return true;
  if (React.isValidElement(v)) return true;
  if (v instanceof Date || v instanceof RegExp) return true;
  if (v instanceof Map) { for (const [k, x] of v) if (!dataLike(k, budget, d + 1) || !dataLike(x, budget, d + 1)) return false; return true; }
  if (v instanceof Set) { for (const x of v) if (!dataLike(x, budget, d + 1)) return false; return true; }
  if (Array.isArray(v)) { for (const x of v) if (!dataLike(x, budget, d + 1)) return false; return true; }
  if (!isPlain(v) || v.nodeType) return false;
  for (const k of Object.keys(v)) if (!dataLike(v[k], budget, d + 1)) return false;
  return true;
}

const INHERITED = ['color', 'font-family', 'font-size', 'font-weight', 'font-style', 'font-variant', 'font-feature-settings',
  'font-variation-settings', 'line-height', 'letter-spacing', 'word-spacing', 'text-transform', 'text-align', 'text-indent',
  'white-space', 'direction', 'word-break', 'overflow-wrap', 'hyphens', 'tab-size', 'text-rendering', '-webkit-font-smoothing',
  'visibility', 'cursor', 'list-style-type', 'color-scheme'];

function inheritedStyle(el: Element | null): Record<string, string> {
  if (!el || el.nodeType !== 1) return {};
  const cs = getComputedStyle(el);
  const out: Record<string, string> = {};
  for (const p of INHERITED) out[p] = cs.getPropertyValue(p);
  for (let i = 0; i < cs.length; i++) { const p = cs[i]; if (p.startsWith('--')) out[p] = cs.getPropertyValue(p); }
  return out;
}

// What text inherits from the app's <body>, computed: the case's document starts from it, so text with no font of its
// own (a slot's sample, a bare string) reads like the app's and not in the browser's default (Times) when the app's
// font reaches its body by something the case's document does not copy (the body's inline style, a script)
export const BODY_TEXT = ['font-family', 'font-size', 'font-weight', 'font-style', 'line-height', 'letter-spacing', 'color', '-webkit-font-smoothing', 'text-rendering'];
export function bodyTextOf(el: Element | null): Record<string, string> {
  if (!el || el.nodeType !== 1) return {};
  const cs = getComputedStyle(el);
  const out: Record<string, string> = {};
  for (const p of BODY_TEXT) { const v = cs.getPropertyValue(p); if (v) out[p] = v; }
  return out;
}

function parentLayout(el: Element | null): Record<string, string> {
  if (!el || el.nodeType !== 1) return { display: 'flow-root' };
  const cs = getComputedStyle(el);
  if (/flex/.test(cs.display)) return { display: 'flex', 'flex-direction': cs.flexDirection, 'flex-wrap': cs.flexWrap, 'align-items': cs.alignItems, 'justify-content': cs.justifyContent };
  if (/grid/.test(cs.display)) return { display: 'grid', 'grid-template-columns': 'minmax(0, 1fr)', 'align-items': cs.alignItems, 'justify-items': cs.justifyItems };
  return { display: 'flow-root' };
}

// The color actually behind the component: the backgrounds of its ancestors composited from the
// root down (semi-transparent layers included), resolved by a canvas so any CSS color space works.
function backgroundOf(el: Element | null): string {
  const chain: string[] = [];
  for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
    const c = getComputedStyle(e).backgroundColor;
    if (c && c !== 'transparent' && !/rgba\(.*,\s*0\)$/.test(c)) chain.push(c);
  }
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  if (!g) return chain[0] || 'rgb(255, 255, 255)';
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 1, 1);
  for (let i = chain.length - 1; i >= 0; i--) { g.fillStyle = chain[i]; g.fillRect(0, 0, 1, 1); }
  const [r, gg, b] = g.getImageData(0, 0, 1, 1).data;
  return `rgb(${r}, ${gg}, ${b})`;
}

function clipOf(start: Element | null): Rect | null {
  let l = -1e9, t = -1e9, r = 1e9, b = 1e9, clipped = false;
  for (let a = start; a && a !== document.documentElement; a = a.parentElement) {
    const cs = getComputedStyle(a);
    if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
    const ar = a.getBoundingClientRect();
    if (cs.overflowX !== 'visible') { l = Math.max(l, ar.left); r = Math.min(r, ar.right); clipped = true; }
    if (cs.overflowY !== 'visible') { t = Math.max(t, ar.top); b = Math.min(b, ar.bottom); clipped = true; }
  }
  return clipped ? { x: l, y: t, width: r - l, height: b - t } : null;
}

// The box that absolutely positioned descendants of the component resolve against, when it lies
// outside the component (its offsetParent).
function containingBoxOf(el: Element | null): Rect {
  const op = el && (el as HTMLElement).offsetParent;
  if (!op || op === document.body || op === document.documentElement) return { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight };
  const r = op.getBoundingClientRect();
  return { x: r.left, y: r.top, width: r.width, height: r.height };
}

// What the page's selectors see around the component: a rule on the parent's class (`.space-y-4 > :not(:last-child)`),
// on an ancestor (`.dark .x`, `[data-collapsible=icon] .x`) or code that looks up (`closest('form')`). The parent's
// attributes, the tags of the siblings before and after the component, and every ancestor up to <body>, outermost first.
export interface Sibling { tag: string; display: string; width: number; height: number; margin: string }
export interface Ancestry {
  parent: { tag: string; attrs: Record<string, string> } | null;
  /** the parent's content box, and whether its layout lets siblings set where the component lands (block, flex without wrap) */
  /** height: only when it is definite in the app (a set length), so a height in percent resolves against it */
  box: { x: number; y: number; width: number; height?: number } | null;
  flow: boolean;
  before: Sibling[]; after: Sibling[];
  above: { tag: string; attrs: Record<string, string> }[];
  /** the query containers around the component (`container-type`), outermost first, with their content box:
   *  container queries (`@container`, Tailwind's `@md/content:`) measure these, not the window */
  containers?: { name: string; type: string; width: number; height: number }[];
}
const COPIED = (n: string) => n === 'class' || n === 'role' || n === 'dir' || n === 'lang' || n.startsWith('data-') || n.startsWith('aria-');
const shellOf = (el: Element) => { const a: Record<string, string> = {}; for (const x of Array.from(el.attributes)) if (COPIED(x.name)) a[x.name] = x.value; return { tag: el.tagName.toLowerCase(), attrs: a }; };
const HTML_NS = 'http://www.w3.org/1999/xhtml';
const siblingOf = (e: Element): Sibling => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return { tag: e.tagName.toLowerCase(), display: cs.display === 'inline' ? 'inline-block' : cs.display, width: r.width, height: r.height, margin: `${cs.marginTop} ${cs.marginRight} ${cs.marginBottom} ${cs.marginLeft}` }; };
export function ancestryOf(nodes: Node[]): Ancestry {
  const parent = nodes[0] && nodes[0].parentElement;
  if (!parent || parent === document.body || parent.namespaceURI !== HTML_NS) return { parent: null, box: null, flow: false, before: [], after: [], above: [], containers: [] };
  const containers: NonNullable<Ancestry['containers']> = [];
  for (let e: Element | null = parent; e && e !== document.documentElement; e = e.parentElement) {
    const c = getComputedStyle(e);
    const type = c.getPropertyValue('container-type');
    if (!type || type === 'normal') continue;
    const r = e.getBoundingClientRect(), px = (v: string) => parseFloat(v) || 0;
    containers.unshift({ name: c.getPropertyValue('container-name') || 'none', type,
      width: Math.max(0, r.width - px(c.borderLeftWidth) - px(c.borderRightWidth) - px(c.paddingLeft) - px(c.paddingRight)),
      height: Math.max(0, r.height - px(c.borderTopWidth) - px(c.borderBottomWidth) - px(c.paddingTop) - px(c.paddingBottom)) });
  }
  const sibs = Array.from(parent.children);
  const els = nodes.filter((n): n is Element => n.nodeType === 1 && n.parentElement === parent);
  const i0 = els.length ? sibs.indexOf(els[0]) : -1, i1 = els.length ? sibs.indexOf(els[els.length - 1]) : -1;
  const above: Ancestry['above'] = [];
  for (let e = parent.parentElement; e && e !== document.body && e !== document.documentElement && above.length < 40; e = e.parentElement) if (e.namespaceURI === HTML_NS) above.unshift(shellOf(e));
  const cs = getComputedStyle(parent);
  const r = parent.getBoundingClientRect();
  const px = (v: string) => parseFloat(v) || 0;
  // a height in percent resolves only against a parent of definite height (a length, or a percent of a
  // definite one); a parent that grows with its content gives the child its own height (CSS 2, 10.5)
  const definite = (e: Element | null, depth = 0): boolean => {
    if (!e || depth > 8 || typeof e.computedStyleMap !== 'function') return false;
    const h = e.computedStyleMap().get('height');
    if (!h || String(h) === 'auto') return false;
    // a percent, alone or inside a calc(), resolves against the next box up: it must be definite too
    if ((typeof CSSUnitValue !== 'undefined' && h instanceof CSSUnitValue && h.unit === 'percent') || String(h).includes('%')) return definite(e.parentElement, depth + 1);
    return true;
  };
  const box = { x: r.left + px(cs.borderLeftWidth) + px(cs.paddingLeft), y: r.top + px(cs.borderTopWidth) + px(cs.paddingTop), width: Math.max(0, r.width - px(cs.borderLeftWidth) - px(cs.borderRightWidth) - px(cs.paddingLeft) - px(cs.paddingRight)), ...(definite(parent) ? { height: Math.max(0, r.height - px(cs.borderTopWidth) - px(cs.borderBottomWidth) - px(cs.paddingTop) - px(cs.paddingBottom)) } : {}) };
  const flow = /^(block|flow-root|flex)$/.test(cs.display) && (cs.display !== 'flex' || cs.flexWrap === 'nowrap');
  // only element siblings that take room in the layout matter for where the component lands
  const keep = (e: Element) => getComputedStyle(e).position !== 'absolute' && getComputedStyle(e).position !== 'fixed';
  return {
    parent: shellOf(parent), box, flow,
    before: i0 > 0 ? sibs.slice(0, i0).filter(keep).map(siblingOf) : [],
    after: i1 >= 0 ? sibs.slice(i1 + 1).filter(keep).map(siblingOf) : [],
    above, containers,
  };
}

// An app can draw a whole region larger with CSS `zoom` on a box (a window drawn at ×3 to stay crisp): it
// enlarges everything inside. What <html> and <body> give comes with the stylesheets; this is the rest.
export function zoomBelowBody(el: Element | null): number {
  const z = (e: Element | null) => { const v = e && (e as any).currentCSSZoom; return typeof v === 'number' && v > 0 ? v : 1; };
  if (!el) return 1;
  const r = z(el) / z(document.body);
  return Math.abs(r - 1) < 1e-6 ? 1 : r;
}

// A page laid out as a grid gives each zone its height (a header row of 56 px, a column as tall as the window),
// and a column that grows fills what is left: then the height comes from the place, not from the content, as
// the width of a box that fills its column does. Only when its own height is auto and the layout stretches
// it: a grid item aligned `stretch` (the default), or a flex column item that grows. A row of controls
// centred, or anything with a height of its own, keeps its own.
/** A root out of the flow (`position: absolute`) measures its percentages and its position against its containing
 *  block, the nearest positioned box above it, not its parent: that box's size, to give the case one like it.
 *  Null for anything in the flow, or when the containing block is the page itself */
export function containerBoxOf(el: Element): { width: number; height: number } | null {
  if (getComputedStyle(el).position !== 'absolute') return null;
  for (let p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
    const c = getComputedStyle(p);
    // what makes a containing block for an absolute box: a position, or a transform, filter, containment
    const contains = c.position !== 'static' || (c.transform && c.transform !== 'none') || (c.filter && c.filter !== 'none')
      || /layout|paint|strict|content/.test(c.contain || '') || /transform|filter/.test(c.willChange || '');
    if (!contains) continue;
    // its padding box (inside its borders), where percentages are measured
    const r = p.getBoundingClientRect();
    const w = r.width - (parseFloat(c.borderLeftWidth) || 0) - (parseFloat(c.borderRightWidth) || 0);
    const h = r.height - (parseFloat(c.borderTopWidth) || 0) - (parseFloat(c.borderBottomWidth) || 0);
    return w > 0 && h > 0 ? { width: w, height: h } : null;
  }
  return null;
}
export function placeHeightOf(el: Element): number | null {
  const parent = el.parentElement;
  if (!parent || typeof el.computedStyleMap !== 'function') return null;
  const own = el.computedStyleMap().get('height');
  if (!own || String(own) !== 'auto') return null;
  const c = getComputedStyle(el), pc = getComputedStyle(parent);
  if (c.position === 'absolute' || c.position === 'fixed') return null;
  const self = c.alignSelf || 'auto';
  const items = pc.alignItems || 'normal';
  const stretched = self === 'stretch' || ((self === 'auto' || self === 'normal') && (items === 'normal' || items === 'stretch'));
  const grid = /grid/.test(pc.display) && stretched;
  const grows = /flex/.test(pc.display) && /column/.test(pc.flexDirection || '') && (parseFloat(c.flexGrow) || 0) > 0;
  if (!grid && !grows) return null;
  const h = el.getBoundingClientRect().height;
  return h > 0 ? h : null;
}

function attrs(el: Element): Record<string, string> {
  const out: Record<string, string> = {};
  for (const a of Array.from(el.attributes)) out[a.name] = a.value;
  return out;
}

function rectOfNode(n: Node): DOMRect {
  if (n.nodeType === 3) { const r = document.createRange(); r.selectNodeContents(n); return r.getBoundingClientRect(); }
  return (n as Element).getBoundingClientRect();
}

export function unionRect(nodes: Node[]): Rect | null {
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
  for (const n of nodes) {
    const x = rectOfNode(n);
    if (!x.width && !x.height) continue;
    if (n.nodeType === 1) { const cs = getComputedStyle(n as Element); if (cs.display === 'none' || cs.visibility === 'hidden') continue; }
    l = Math.min(l, x.left); t = Math.min(t, x.top); r = Math.max(r, x.right); b = Math.max(b, x.bottom);
  }
  return l === Infinity ? null : { x: l, y: t, width: r - l, height: b - t };
}

export function capture(fiberIn: Fiber): Moment {
  const t0 = performance.now();
  const fiber = currentOf(fiberIn);
  const id = 'm' + ++seq;
  const fibers = new Map<string, { name: string; hooks: HookSnap[] }>();
  const stats = { fibers: 0, withHooks: 0, hooks: 0, stateData: 0, stateInstance: 0, portals: 0, contexts: 0, ms: 0 };
  const queryHashes = new Set<string>();
  const ownQueryHashes = new Set<string>();
  walk(fiber, (x) => {
    stats.fibers++;
    if (x.tag === TAG.Portal) stats.portals++;
    if (!hasHooks(x)) return;
    const hooks: HookSnap[] = hooksOf(x);
    for (const h of hooks) {
      if (h.kind === 'state' || h.kind === 'reducer') {
        h.data = dataLike(h.value);
        if (h.data) stats.stateData++; else stats.stateInstance++;
        const v = h.value;
        if (v && typeof v === 'object' && typeof v.getCurrentQuery === 'function') { try { const hash = v.getCurrentQuery().queryHash; queryHashes.add(hash); if (x === fiber) ownQueryHashes.add(hash); } catch { /* not a query observer */ } }
      }
    }
    stats.withHooks++;
    stats.hooks += hooks.length;
    fibers.set(pathFrom(fiber, x), { name: nameOf(x), hooks });
  });
  const contexts = contextsAbove(fiber);
  for (const c of contexts) snapshotQueryCache(c.value);
  stats.contexts = contexts.length;
  const hosts = hostsOf(fiber, true);
  const firstNode = hosts.find((h) => !h.portal);
  const parentEl = firstNode ? (firstNode.node.nodeType === 1 ? (firstNode.node as Element).parentElement : firstNode.node.parentElement) : document.body;
  const m: Moment = {
    id, name: nameOf(fiber), fiber, ...elementOf(fiber),
    fibers, contexts, defaultContexts: defaultContextsRead(fiber, new Set(contexts.map((c) => c.ctx))), queryHashes: [...queryHashes], ownQueryHashes: [...ownQueryHashes], errorBoundary: errorBoundaryKind(fiber),
    region: unionRect(hosts.map((h) => h.node)),
    rootRegion: unionRect(hosts.filter((h) => !h.portal).map((h) => h.node)),
    focus: focusPathIn(hosts.map((h) => h.node), document.activeElement),
    parentStyle: inheritedStyle(parentEl), layout: parentLayout(parentEl), zoom: zoomBelowBody(parentEl), placeHeight: firstNode && firstNode.node.nodeType === 1 ? placeHeightOf(firstNode.node as Element) : null,
    containerBox: firstNode && firstNode.node.nodeType === 1 ? containerBoxOf(firstNode.node as Element) : null,
    ancestry: ancestryOf(hosts.filter((h) => !h.portal).map((h) => h.node)), background: backgroundOf(parentEl),
    clip: clipOf(firstNode && firstNode.node.nodeType === 1 ? (firstNode.node as Element).parentElement : parentEl),
    containing: containingBoxOf(firstNode && firstNode.node.nodeType === 1 ? firstNode.node as Element : parentEl),
    htmlAttrs: attrs(document.documentElement), bodyAttrs: attrs(document.body), bodyText: bodyTextOf(document.body),
    viewport: { width: window.innerWidth, height: window.innerHeight },
    stats, capturedAt: Date.now(),
  };
  stats.ms = Math.round(performance.now() - t0);
  moments.set(id, m);
  return m;
}

export const getMoment = (id: string): Moment | undefined => moments.get(id);
export function dropMoment(id: string): void { moments.delete(id); }
export function clearMoments(): void { moments.clear(); }
export const momentCount = (): number => moments.size;
