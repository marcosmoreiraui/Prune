// prune's runtime API (window.__prune.runtime): capture a moment, mount replicas in iframes,
// compare them structurally, and read the write log. The UI and the measurement scripts use it.
import { elementAt } from './hit';
import { capture, getMoment, clearMoments } from './capture';
import type { Moment, WhyUnread } from './capture';
import type { Fiber } from './react-internals';
import { appState, colorsOfNodes, compareSignatures, sameAppState, sameColors, seenChange, signatureOfFiber, signatureOfNodes } from './compare';
import type { Signature } from './compare';
import { callerFramesOf, componentChain, currentOf, getBridge, ownHostsOf, definitionFramesOf, fiberOfNode, hostsOf, isElement, isWithin, nameOf, ownerOf, pathFrom, propsOf, resolvePath, sameInstance, sameType, setCallGuard, typeOf } from './react-internals';
import { windowPart, clearCells, closeDetached, copyStyles, getCell, mount, replicaFiber, replicaRegions, seenRects, settleAnimations, textOutsideShape, unmount, liveCellIds, setPageTheme, getPageTheme, rethemeAll, capturedDark, caseTheme, setNoTheme, hasNoTheme } from './replica';
import type { Cell, Placement } from './replica';
import { readLog, resetLogs, withSafetyNet, writeLog } from './isolation';
import { BEHAVIOUR, compose, contentValue, playCase, sampleOf, setPageContent, setPageText, slotText, spike, stageA, tests as testsOf, type ContentPick, type Declared } from './variants';
import type { Variant } from './variants';
import { byOwnFrame, chainOf, defaultIndex, fileOf, findByName, isPruneNode, setReturnedReader } from './gate';
import { iconsOnPage } from './react-internals';
import { contentStart, iconIndexIn, iconSignals } from './icon-slots';
import type { PageIcon } from './react-internals';
import { examplesOf, sameSource } from './examples';
import type { CodeUse } from './examples';
import { docCases, parseDoc } from './doc';
import type { JsxElement } from './doc';
import { chunkSourcesFor, parseFrame, resolveFrame, sourceTextFor } from './source';
import type { Branch, PropInfo } from './capture';
import { aliasOptions, optionsFromSource, ownPart, unionAliases } from './prop-options';

// React 18: prune calls a component's function to find where it is defined; no write of the app leaves meanwhile
setCallGuard(withSafetyNet);

const INTERACTIVE = 'button,a[href],input,select,textarea,summary,[role=button],[role=tab],[role=menuitem],[role=checkbox],[role=switch],[tabindex]:not([tabindex="-1"])';
const MAX_OTHER_USES = 30;
// other uses of a component shown in its battery ("On this page"): each one is mounted, so a page with
// many different ones shows the first ones and counts the rest
// Examples on the page: the rest are counted
export const MAX_EXAMPLES = 24;
const EXAMPLES_TIMEOUT_MS = 15000;
// the search for the value that shows most draws its trials a few at a time: at most this many cases at once (the
// page's own build draws 6 at a time; a trial draws one case per value of the block).
const TRIAL_MOUNTS = 12;
// the uses of the app's code read for a moment (its Examples), kept while the moment lives
const usesRead = new WeakMap<Moment, { uses?: CodeUse[]; total?: number; unread?: ExamplesUnread }>();
/** what the server did not read for examples (server/props.mjs, usages) */
/** why the component's .md is not on the page (runtime.doc) */
export type DocFailed = 'timeout' | 'noserver' | 'large' | 'error';
export interface ExamplesUnread { tests: number; bigFiles: number; failed: number; truncated: boolean; pastCap: number; cap: number }
// Stacks of the component, from this use or, past React's owner-stack limit (a busy page keeps
// placeholders), from other uses of the same component.
function framesOfUses(fiber: any, of: (f: any) => string[], max = MAX_OTHER_USES): string[] {
  const own = of(fiber);
  if (own.length) return own;
  let n = 0;
  for (const f of findByName(nameOf(fiber))) {
    if (!sameType(f, fiber) || f === fiber) continue;
    if (++n > max) break;
    const fr = of(f);
    if (fr.length) return fr;
  }
  return [];
}
const definitionFrames = (fiber: any) => byOwnFrame(framesOfUses(fiber, definitionFramesOf), nameOf(fiber));
const isComponentType = (type: any) => !!type && (typeof type === 'function' || typeof type === 'object');

// the component's own source file, read through the source maps (sourcesContent)
const optionsCache = new WeakMap<object, Promise<Record<string, any>>>();
function optionsOfType(fiber: any): Promise<Record<string, any>> {
  const type = fiber && typeOf(fiber);
  if (!isComponentType(type)) return Promise.resolve({});
  let p = optionsCache.get(type);
  if (!p) {
    p = (async () => {
      for (const line of definitionFrames(fiber)) {
        const fr = parseFrame(line);
        if (!fr) continue;
        const src = await sourceTextFor(fr);
        if (!src || /\/react(-dom)?\/|jsx-dev-runtime|next\/dist\/compiled|node_modules/.test(src.absFile)) continue;
        // only this component's part of the file: another component declared next to it keeps its props
        // by the name the source writes (a bundle may have renamed the function)
        const part = ownPart(src.text, ((await fileOf(fiber).catch(() => null)) || {}).name || nameOf(fiber), src.line || undefined);
        if (part === null) continue;
        const own = optionsFromSource(part);
        // named prop types defined elsewhere: this file first, then the sibling sources of its chunk
        const aliases = { ...Object.assign({}, ...(await chunkSourcesFor(fr)).map(unionAliases)), ...unionAliases(src.text) };
        return { ...aliasOptions(part, aliases), ...own };
      }
      return {};
    })().catch(() => ({}));
    optionsCache.set(type, p);
  }
  return p;
}

const SEEN_DENY = /^(children|className|class|id|key|name|type|role|value|defaultValue|placeholder|title|alt|src|href|style|htmlFor|form|target|rel|lang|dir|testId)$|^(data|aria)-|^on[A-Z]|Id$|Class(Name)?$/;
const MAX_SEEN_USES = 400;
const MAX_SEEN_VALUES = 12;
function seenValues(m: Moment): { strings: Record<string, string[]>; nodes: Record<string, unknown> } {
  const me = currentOf(m.fiber);
  const own = propsOf(me);
  const out: Record<string, Set<string>> = {};
  const nodes: Record<string, unknown> = {};
  let uses = 0;
  for (const f of findByName(m.name)) {
    if (!sameType(f, me)) continue;
    if (++uses > MAX_SEEN_USES) break;
    for (const [k, v] of Object.entries(propsOf(f))) {
      // a React element another use passes (an icon, a dot): a sample for that node prop
      if (isElement(v) && !(k in nodes) && k !== 'children') { nodes[k] = v; continue; }
      if (typeof v !== 'string' || SEEN_DENY.test(k) || !/^[\w-]{1,32}$/.test(v)) continue;
      (out[k] ||= new Set()).add(v);
    }
  }
  const res: Record<string, string[]> = {};
  // only props that vary between uses, or that this use leaves out (the other uses show a value)
  for (const [k, vs] of Object.entries(out)) if (vs.size > 1 || !(k in own)) res[k] = [...vs];
  return { strings: res, nodes };
}

// The props from the app's own TypeScript, asked to prune's server with where the component is (never
// captured values): where it is defined, else the line that renders it, else its name next to the
// file that renders it. Null when none of those finds it.
let propsServer = '';
export function setPropsServer(base: string): void {
  propsServer = base.replace(/\/dist\/?$/, '').replace(/\/$/, '');
  setReturnedReader(propsServer ? async (q) => {
    try {
      const r = await fetch(propsServer + '/returned?' + new URLSearchParams({ ...q, line: String(q.line), column: String(q.column) }), { signal: AbortSignal.timeout(5000) });
      const j = r.ok ? await r.json() : null;
      return j && j.line > 0 ? { line: j.line, column: j.column } : null;
    } catch { return null; }
  } : null);
}
export interface TypedProps {
  props: Record<string, { own: boolean; lib?: string; optional: boolean; values: any[]; free: string[]; node: boolean; fn: boolean; object: boolean; total: number; def?: any; /** a node prop: text or a single element */ accepts?: 'text' | 'element' }>;
  branches: Branch[];
  names: string[];
  omitted?: number;
  /** props the checker set aside, and why (`library:<package>`, `html`, `behaviour`…) */
  left?: Record<string, string>;
  /** the data states its render branches on (server/states.mjs) */
  states?: import('./capture').DataState[];
  /** the server could not read the render's branches */
  statesUnread?: boolean;
  /** false for a library's component or a class: its render is not read for branches */
  statesRead?: boolean;
}
const MAX_ASKS = 6;
// only answers are kept: a failure (the server starting, a slow first answer) is asked again next time
const typedCache = new WeakMap<object, TypedProps>();
const typedInFlight = new WeakMap<object, Promise<TypedProps | null>>();
async function located(lines: string[]) {
  const out: { absFile: string; line: number; column: number }[] = [];
  const seen = new Set<string>();
  for (const line of lines) {
    const fr = parseFrame(line);
    const loc = fr && await resolveFrame(fr).catch(() => null);
    if (!loc || loc.library) continue;
    const key = loc.absFile + ':' + loc.line;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(loc);
    if (out.length >= MAX_ASKS) break;
  }
  return out;
}
const asWhy = (x: unknown): WhyUnread | undefined => (x === 'notypescript' || x === 'tsversion' || x === 'notsconfig' ? x : undefined);
/** why the props of a component type could not be read (the app's own reason), told by the questions of its last read */
const whyOf = new WeakMap<object, WhyUnread>();
async function askProps(q: Record<string, string>, type: object): Promise<TypedProps | null> {
  try {
    const r = await fetch(propsServer + '/props?' + new URLSearchParams(q));
    if (!r.ok) { const why = asWhy(((await r.json().catch(() => null)) || {}).why); if (why) whyOf.set(type, why); return null; }
    const j = await r.json();
    return j && j.props && Array.isArray(j.names) ? j as TypedProps : null;
  } catch { return null; }
}
function typedPropsOf(fiber: any): Promise<TypedProps | null> {
  const type = fiber && typeOf(fiber);
  if (!propsServer || !isComponentType(type)) return Promise.resolve(null);
  const done = typedCache.get(type);
  if (done) return Promise.resolve(done);
  let p = typedInFlight.get(type);
  if (!p) {
    whyOf.delete(type);
    p = (async () => {
      // the name the source writes (a bundle may have renamed the function: `Typography2`)
      const name = ((await fileOf(fiber).catch(() => null)) || {}).name || nameOf(fiber);
      if (!/^[A-Z][\w$]*(\.[A-Z][\w$]*)?$/.test(name)) return null;
      // 1. where it is defined: the frames point inside it (or, for some, at its callers), so the
      //    answer counts only when the checker finds a component by that name there
      const defs = await located(definitionFrames(fiber));
      for (const loc of defs) {
        // a location with no line (a webpack module known by its path) says nothing of where in the file
        if (!loc.line) continue;
        const j = await askProps({ file: loc.absFile, line: String(loc.line), column: String(loc.column) }, type);
        if (j && j.names.includes(name)) return j;
      }
      // 2. the line that renders it: `<Badge …>`, followed through its import by the checker
      const callers = await located(framesOfUses(fiber, callerFramesOf, 8));
      for (const loc of callers.slice(0, 3)) {
        if (!loc.line) continue;
        const j = await askProps({ file: loc.absFile, line: String(loc.line), column: String(loc.column), name }, type);
        if (j) return j;
      }
      // 3. by name: declared in the file its frames resolve to (the gate's file), else the `<Badge` its
      //    owner writes (the owner found by its own frames or by its name), else the only declaration
      const owner = ownerOf(fiber);
      const near = callers[0] || (owner ? (await located(definitionFramesOf(owner)))[0] : undefined);
      const ownerName = owner ? nameOf(owner) : '';
      // each file its frames resolve to first (the first one may be a caller's), then owner and near
      for (const f of [...new Set(defs.map((d) => d.absFile))].slice(0, 3)) {
        const j = await askProps({ name, file: f }, type);
        if (j && j.names.includes(name)) return j;
      }
      const j = await askProps({ name, ...(near ? { near: near.absFile } : {}), ...(/^[A-Z]/.test(ownerName) ? { owner: ownerName } : {}) }, type);
      return j && j.names.includes(name) ? j : null;
    })().catch(() => null).then((j) => { typedInFlight.delete(type); if (j) typedCache.set(type, j); return j; });
    typedInFlight.set(type, p);
  }
  return p;
}

// a type with props of its own or of a library (not only an element's attributes): worth using. A wrapper
// around a plain element says nothing the code doesn't
const hasOwnProps = (t: TypedProps | null): t is TypedProps => !!t && Object.values(t.props).some((p) => p.own || !!p.lib);

// Everything known about the props, by trust: the type (what exists and its values), the source text
// (cva defaults, values the type spells as a named alias), other uses in the page (samples for long
// lists and node props), and what this use passes.
export function mergeOptions(typed: TypedProps | null, source: Record<string, any>, seen: Record<string, string[]>, nodes: Record<string, unknown>): Record<string, PropInfo> {
  const out: Record<string, PropInfo> = {};
  if (hasOwnProps(typed)) {
    for (const [k, t] of Object.entries(typed.props)) {
      if (BEHAVIOUR.test(k) || t.fn || (t.object && !t.node && !t.values.length)) continue;
      const src = source[k];
      if (t.node) { out[k] = { values: [], from: 'type', node: true, optional: t.optional, sample: nodes[k], ...(t.accepts ? { accepts: t.accepts } : {}) }; continue; }
      if (!t.values.length) continue; // free text or numbers: content, tried with the tests
      let values = t.values;
      // a long list (icon names): the ones the app uses, then the first few. The whole list the type reader read stays
      // apart, for the playground's control and the page's last lines
      let every: any[] | undefined;
      if (t.total > 16) { values = [...new Set([...(seen[k] || []).filter((v) => t.values.includes(v)), ...t.values])].slice(0, 6); every = t.values; }
      // the source's order is the designer's order (cva declares them in it); the checker's isn't
      if (src && src.values.length) values = [...src.values.filter((v: any) => values.includes(v)), ...values.filter((v: any) => !src.values.includes(v))];
      out[k] = { values, from: 'type', total: t.total, optional: t.optional, def: src && src.def !== undefined ? src.def : t.def, ...(every ? { every } : {}) };
    }
    return out;
  }
  for (const [k, v] of Object.entries(source)) if (!BEHAVIOUR.test(k)) out[k] = { ...v };
  // what other uses pass: a sample of a long list, with its length so the note can say what is left out
  for (const k of Object.keys(seen)) if (!out[k] && !BEHAVIOUR.test(k)) out[k] = { values: seen[k].slice(0, MAX_SEEN_VALUES), from: 'seen', ...(seen[k].length > MAX_SEEN_VALUES ? { total: seen[k].length } : {}) };
  return out;
}

// names and kinds only: what the note needs to say why a prop got no case
const declaredOf = (t: TypedProps): Declared => ({
  props: Object.fromEntries(Object.entries(t.props).map(([k, p]) => [k, { own: p.own || !!p.lib, node: p.node, fn: p.fn, object: p.object, values: p.values.length }])),
  left: { ...(t.left || {}) },
});
const late = <T,>(p: Promise<T>, ms: number, none: T) => Promise.race([p, new Promise<T>((r) => setTimeout(() => r(none), ms))]);
function applyOptions(m: Moment, typed: TypedProps | null, source: Record<string, any>, seen: { strings: Record<string, string[]>; nodes: Record<string, unknown> }) {
  m.options = mergeOptions(typed, source, seen.strings, seen.nodes);
  m.typed = hasOwnProps(typed);
  m.branches = m.typed ? typed!.branches : [];
  m.declared = typed ? declaredOf(typed) : undefined;
  // data states come with the type's answer, also for a component with no props of its own
  m.dataStates = typed && Array.isArray(typed.states) ? typed.states : undefined;
  m.statesUnread = !!typed && !!typed.statesUnread;
  m.statesNotRead = !!typed && typed.statesRead === false;
}
// "No types": the checker did not answer, or answered with nothing at all (an `any`). Types read with
// nothing of the component's own are still types: a Card on a div has only standard HTML props, and
// the note names those
export function typesUnread(m: Pick<Moment, 'typed' | 'typesUnread' | 'declared'>): boolean {
  const empty = !!m.declared && !Object.keys(m.declared.props).length && !Object.keys(m.declared.left).length;
  return !!m.typesUnread || (!m.typed && empty);
}
const PENDING = Symbol('pending');
const later = new WeakMap<Moment, { typed: Promise<TypedProps | null>; source: Record<string, any>; seen: ReturnType<typeof seenValues> }>();

let overlay: HTMLDivElement | null = null;
let shadowRoot: ShadowRoot | null = null;
export function setShadowRoot(r: ShadowRoot): void { shadowRoot = r; }

// A full-viewport layer in prune's shadow root for replicas placed where the original is.
function inplaceLayer(): HTMLDivElement {
  if (!overlay || !overlay.isConnected) {
    overlay = document.createElement('div');
    overlay.setAttribute('data-prune-inplace', '');
    overlay.style.cssText = 'position:fixed;inset:0;z-index:5;pointer-events:none;overflow:hidden;';
    (shadowRoot || document.body).appendChild(overlay);
  }
  return overlay;
}

export function variantsOf(m: Moment, set: 'stageA' | 'spike' = 'stageA'): Variant[] {
  return set === 'spike' ? spike(m) : stageA(m);
}

const nodeRects = (m: Moment) => hostsOf(m.fiber, true).map((h) => { const n = h.node; const r = n.nodeType === 3 ? (() => { const g = document.createRange(); g.selectNodeContents(n); return g.getBoundingClientRect(); })() : (n as Element).getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; }).filter((r) => r.width && r.height);
// The boxes where the component paints something of its own:
// an opaque background, a visible border, replaced content or text. A box covered only by a translucent
// background shows what is behind it, which is not the component (the backdrop of a modal).
const PAINTS_ITSELF = new Set(['IMG', 'SVG', 'CANVAS', 'VIDEO', 'INPUT', 'SELECT', 'TEXTAREA']);
const alpha = (c: string) => { if (!c || c === 'transparent') return 0; const m = /\/\s*([\d.]+%?)\s*\)$|rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)$/.exec(c); if (!m) return 1; const v = m[1] || m[2]; return v.endsWith('%') ? parseFloat(v) / 100 : parseFloat(v); };
// How far a box paints outside itself: its shadows (offset, blur, spread) and its outline.
export function paintsOutside(cs: CSSStyleDeclaration) {
  let e = 0;
  if (cs.boxShadow && cs.boxShadow !== 'none') {
    for (const sh of cs.boxShadow.split(/,(?![^(]*\))/)) {
      if (/\binset\b/.test(sh)) continue;
      const n = (sh.replace(/(rgba?|oklch|oklab|hsla?|lab|lch|color)\([^)]*\)/g, '').match(/-?[\d.]+px/g) || []).map(parseFloat);
      const [x = 0, y = 0, blur = 0, spread = 0] = n;
      e = Math.max(e, Math.max(Math.abs(x), Math.abs(y)) + blur + Math.max(0, spread));
    }
  }
  if (cs.outlineStyle && cs.outlineStyle !== 'none') e = Math.max(e, (parseFloat(cs.outlineWidth) || 0) + Math.max(0, parseFloat(cs.outlineOffset) || 0));
  return e;
}
/** translucent: count boxes painted only with a translucent background too (comparing two replicas over the
 * same backdrop: a half-transparent hover fill); left out when comparing a replica with the page */
// an element as tag and its first two classes
const described = (e: Element) => `${e.tagName.toLowerCase()}${typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : ''}`;
/** the first text of a component (its top nodes) out of the painted shape holding it (textOutsideShape), described
 *  as the text's element and where, against the shape's element and size; null if none */
export function shapeOutside(nodes: Node[]): string | null {
  const hit = textOutsideShape(nodes);
  if (!hit) return null;
  const { rect: r, boxRect: b } = hit;
  return `text in ${described(hit.node.parentElement!)} ${Math.round(r.left - b.left)},${Math.round(r.top - b.top)} ${Math.round(r.width)}x${Math.round(r.height)} outside the painted shape of ${described(hit.box)} ${Math.round(b.width)}x${Math.round(b.height)}`;
}
// the first of these rects outside a box (1 px of slack), described as tag, class and where; null if none
export function firstOutside(rects: { node: Node; rect: DOMRect }[], reg: { x: number; y: number; width: number; height: number } | null): string | null {
  if (!reg) return null;
  for (const { node, rect: r } of rects) {
    if (r.left < reg.x - 1 || r.top < reg.y - 1 || r.right > reg.x + reg.width + 1 || r.bottom > reg.y + reg.height + 1) {
      const e = (node.nodeType === 1 ? node : node.parentElement) as Element;
      const cls = typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
      return `${node.nodeType === 3 ? 'text in ' : ''}${e.tagName.toLowerCase()}${cls} ${Math.round(r.left - reg.x)},${Math.round(r.top - reg.y)} ${Math.round(r.width)}x${Math.round(r.height)} in ${Math.round(reg.width)}x${Math.round(reg.height)}`;
    }
  }
  return null;
}
export function paintedRects(roots: Node[], opts: { translucent?: boolean } = {}) {
  const out: { x: number; y: number; width: number; height: number }[] = [];
  const add = (r: DOMRect, grow = 0) => { if (r.width && r.height) out.push({ x: r.left - grow, y: r.top - grow, width: r.width + 2 * grow, height: r.height + 2 * grow }); };
  const visit = (n: Node) => {
    // the node's own document and window: a replica's nodes live in its frame
    const d = n.ownerDocument || document;
    if (n.nodeType === 3) { if (n.textContent && n.textContent.trim()) { const g = d.createRange(); g.selectNodeContents(n); for (const r of Array.from(g.getClientRects ? g.getClientRects() : [])) add(r); } return; }
    if (n.nodeType !== 1) return;
    const el = n as Element;
    const cs = (d.defaultView || window).getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') { for (const c of Array.from(el.childNodes)) if (c.nodeType === 1) visit(c); return; }
    const border = ['Top', 'Right', 'Bottom', 'Left'].some((s) => parseFloat((cs as any)[`border${s}Width`]) > 0 && alpha((cs as any)[`border${s}Color`]) > 0);
    const bg = alpha(cs.backgroundColor);
    const outside = paintsOutside(cs);
    if (bg >= 1 || (opts.translucent && bg > 0) || cs.backgroundImage !== 'none' || border || outside > 0 || PAINTS_ITSELF.has(el.tagName.toUpperCase())) add(el.getBoundingClientRect(), outside);
    for (const c of Array.from(el.childNodes)) visit(c);
  };
  for (const r of roots) visit(r);
  return out;
}
// Boxes of the page that sit on top of the component where it paints: an element that is neither inside
// the component nor one of its ancestors is drawn over it (a floating button of the app, a fixed toolbar).
// The original shows that element and the replica's iframe does not, so the measurement leaves those boxes
// out and counts them. Sampled on a grid; prune's own elements are skipped.
export function coveringBoxes(roots: Node[], rects: { x: number; y: number; width: number; height: number }[], step = 8) {
  const out = new Map<Element, { tag: string; x: number; y: number; width: number; height: number }>();
  const inside = (el: Element) => roots.some((r) => r === el || r.contains(el) || el.contains(r));
  for (const r of rects) for (let y = r.y + step / 2; y < r.y + r.height; y += step) for (let x = r.x + step / 2; x < r.x + r.width; x += step) {
    const el = document.elementFromPoint(x, y);
    if (!el || inside(el) || el.closest('prune-root') || [...out.keys()].some((k) => k.contains(el))) continue;
    for (const k of [...out.keys()]) if (el.contains(k)) out.delete(k);
    // the element hit, not its wrappers: a fixed wrapper of a floating button can have no size at all
    const b = el.getBoundingClientRect();
    out.set(el, { tag: el.tagName.toLowerCase(), x: b.left, y: b.top, width: b.width, height: b.height });
  }
  return [...out.values()];
}
/** The control's choice and change (see runtime.seedControl): the first element inside the crop that can show
 * the change. A radius needs a painted box (in a pill, 1 px less, since more draws the same pill); a
 * background, a box of at least 4 × 4; padding, an element with content. */
/** a CSS color that shows white, in any color syntax (read through a canvas) */
export function isWhite(c: string, win: Window): boolean {
  // sRGB colors come back from getComputedStyle as rgb(): no canvas needed for those
  if (/^rgba?\(255, 255, 255(, 1)?\)$/.test(c)) return true;
  if (/^rgba?\(/.test(c)) return false;
  try {
    const cv = win.document.createElement('canvas'); cv.width = cv.height = 1;
    const g = cv.getContext('2d'); if (!g) return false;
    g.fillStyle = '#000'; g.fillStyle = c; g.fillRect(0, 0, 1, 1);
    const [r, gg, b, a] = g.getImageData(0, 0, 1, 1).data;
    return r === 255 && gg === 255 && b === 255 && a === 255;
  } catch { return false; }
}
export function seedOn(roots: Node[], kind: 'radius' | 'background' | 'padding' | 'ring', win: Window, crop?: { x: number; y: number; width: number; height: number }, offset: { left: number; top: number } = { left: 0, top: 0 }) {
  const els = roots.filter((n): n is HTMLElement => n.nodeType === 1);
  const all = els.flatMap((e) => [e, ...Array.from(e.querySelectorAll<HTMLElement>('*'))]);
  const box = (e: HTMLElement) => { const r = e.getBoundingClientRect(); return { x: r.left + offset.left, y: r.top + offset.top, width: r.width, height: r.height }; };
  const inside = (e: HTMLElement) => { const b = box(e); if (!b.width || !b.height) return false; if (!crop) return true; return b.x >= crop.x - 0.5 && b.y >= crop.y - 0.5 && b.x + b.width <= crop.x + crop.width + 0.5 && b.y + b.height <= crop.y + crop.height + 0.5; };
  // on top where it is: an element under a backdrop or another box changes and nobody sees it. Hit testing
  // does not run inside the replica's layer, so it is read from the boxes: covered if an element later in
  // the document (painted after it), not around it nor inside it, has a background over its center
  const onTop = (e: HTMLElement) => {
    const d = e.ownerDocument; if (!d || !d.body) return true;
    const r = e.getBoundingClientRect(); const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    for (const o of Array.from(d.body.querySelectorAll<HTMLElement>('*'))) {
      if (o === e || o.contains(e) || e.contains(o) || !(e.compareDocumentPosition(o) & 4)) continue;
      const cs = win.getComputedStyle(o);
      if (cs.display === 'none' || cs.visibility === 'hidden' || alpha(cs.backgroundColor) === 0) continue;
      const b = o.getBoundingClientRect();
      if (cx >= b.left && cx <= b.right && cy >= b.top && cy <= b.bottom) return false;
    }
    return true;
  };
  const shown = (e: HTMLElement) => { const cs = win.getComputedStyle(e); return cs.display !== 'none' && cs.visibility !== 'hidden' && inside(e) && onTop(e); };
  const showsWhite = (e: HTMLElement) => {
    for (let x: Element | null = e; x; x = x.parentElement) { const c = win.getComputedStyle(x).backgroundColor; if (alpha(c) === 0) continue; return alpha(c) >= 1 && isWhite(c, win); }
    return true; // nothing painted up to the root: the frame's white
  };
  const painted = (e: HTMLElement) => { const cs = win.getComputedStyle(e); return alpha(cs.backgroundColor) > 0 || parseFloat(cs.borderTopWidth) > 0; };
  const el = kind === 'radius' || kind === 'ring' ? all.find((e) => shown(e) && painted(e))
    // gray against white: a box whose background shows white (white, or transparent over white)
    : kind === 'background' ? all.find((e) => shown(e) && box(e).width >= 4 && box(e).height >= 4 && showsWhite(e))
    : all.find((e) => shown(e) && e.childNodes.length > 0);
  if (!el) return null;
  const cs = win.getComputedStyle(el);
  let property: string, before: string, after: string;
  if (kind === 'radius') {
    const b = box(el); const max = Math.min(b.width, b.height) / 2; const cur = parseFloat(cs.borderTopLeftRadius) || 0;
    property = 'border-radius'; before = cs.borderTopLeftRadius; after = `${cur >= max ? Math.max(0, max - 1) : cur + 1}px`;
  } else if (kind === 'background') {
    property = 'background-color'; before = cs.backgroundColor; after = 'rgb(241, 245, 249)';
  } else if (kind === 'ring') {
    // 1 px painted outside the box: proves the region sees what a box paints beyond itself
    property = 'box-shadow'; before = cs.boxShadow; after = `${before && before !== 'none' ? before + ', ' : ''}0 0 0 1px rgb(0, 0, 0)`;
  } else { property = 'padding-left'; before = cs.paddingLeft; after = `${(parseFloat(before) || 0) + 1}px`; }
  el.style.setProperty(property, after, 'important');
  return { element: el.tagName.toLowerCase(), property, before, after };
}
/** The clip-path that shows only the part of a replica the original shows (a component inside a scroll box),
 * measured against the frame it is drawn in: its viewport, not the one the page had when it was captured. */
export function clipInset(c: { x: number; y: number; width: number; height: number }, viewport: { width: number; height: number }) {
  return `inset(${Math.max(0, c.y)}px ${Math.max(0, viewport.width - (c.x + c.width))}px ${Math.max(0, viewport.height - (c.y + c.height))}px ${Math.max(0, c.x)}px)`;
}
const summary = (m: Moment) => ({ id: m.id, name: m.name, stats: m.stats, region: m.region, rootRegion: m.rootRegion, clip: m.clip, parentBox: m.ancestry && m.ancestry.box, placeHeight: m.placeHeight || null, rects: nodeRects(m), contexts: m.contexts.length, defaultContexts: m.defaultContexts.length, queryHashes: m.queryHashes.length });

// A slot that holds an icon of the app's and no text (an icon-only button's children) gets the content controls too,
// starting at its icon alone; a node prop's set / not set gives way to them. Again after
// every plan (variantsOf makes the playground's list anew), before the playground's picks are read
function iconContent(m: Moment): void {
  const types = pageIcons.map((i) => i.type);
  const props: Record<string, unknown> = m.props && typeof m.props === 'object' ? m.props : {};
  if (!m.play || !types.length) return;
  for (const k of new Set(['children', ...m.play.filter((p) => p.kind === 'slot').map((p) => p.prop)])) {
    if (iconIndexIn(props[k], types) < 0) continue;
    const at = m.play.findIndex((p) => p.prop === k);
    if (at >= 0 && m.play[at].kind === 'content') continue;
    const c = { prop: k, kind: 'content' as const, values: [], current: 0 };
    if (at >= 0) m.play[at] = c; else m.play.unshift(c);
  }
}

// the app's icons found by appIcons(), and an element of each for a slot's content (one key: a slot holds one icon)
let pageIcons: PageIcon[] = [];
const iconElements = (): unknown[] => { const b = getBridge(); return b ? pageIcons.map((i) => b.React.createElement(i.type, { ...i.props, key: 'prune-icon' })) : []; };

// The theme check. The page draws its main example hidden in light and in dark (mount with
// `theme`) and compares them (compareCells, `seen`). A component that does not draw the same twice (an animation run
// by script, an id made at random each time: Material Kit's charts) looked changed
// by the theme. So the light one is drawn a second time (its twin) and the two lights compared first: when they agree,
// light and dark are compared as before; when they don't, by the colours of every element alone (text, background,
// border, fill, stroke), if those agree between the two lights; else it can't be told and nothing is said. A theme case
// whose replica has no component yet when it is mounted is waited for, briefly (seen at 250 ms to 1 s): not drawn is
// not «different»
interface ThemeTwin { stable: boolean; colorsStable: boolean; first?: string }
const themeTwins = new Map<string, ThemeTwin>();
/** for a measurement: how the last pair of theme cases was compared */
let lastThemeCompare: { how: 'seen' | 'colors' | 'unknown'; equal: boolean; unstable?: string } | null = null;
const THEME_WAITS = [100, 250, 500, 800];
async function drawnLater(cell: Cell): Promise<boolean> {
  for (const wait of THEME_WAITS) { if (replicaFiber(cell) || !getCell(cell.id)) break; await new Promise((r) => setTimeout(r, wait)); }
  return !!replicaFiber(cell);
}
const colorsOfCell = (c: Cell): string[] => { const f = replicaFiber(c); return f ? colorsOfNodes(hostsOf(f, true).map((h) => h.node)) : []; };
async function twinOf(m: Moment, v: Variant, place: Placement, settle: number, cell: Cell): Promise<void> {
  if (!(await drawnLater(cell))) return;
  let twin: Cell | null = null;
  try {
    twin = await mount(m, v, place, settle, false);
    if (!(await drawnLater(twin)) || !getCell(cell.id)) return;
    const fa = replicaFiber(cell)!, fb = replicaFiber(twin)!;
    const cmp = compareSignatures(signatureOfFiber(fa, replicaRegions(cell).rootRegion || { x: 0, y: 0 }), signatureOfFiber(fb, replicaRegions(twin).rootRegion || { x: 0, y: 0 }), 1, true);
    themeTwins.set(cell.id, { stable: cmp.equal, colorsStable: sameColors(colorsOfCell(cell), colorsOfCell(twin)), first: cmp.first[0] ? String(cmp.first[0]).slice(0, 160) : undefined });
  } catch { /* no twin: compared as before */ } finally { if (twin) unmount(twin.id); }
}
/** two theme cases of the same moment (the theme check's pair) */
const themePair = (a: Cell, b: Cell) => !!a.variant.classOnly && !!b.variant.classOnly && a.moment === b.moment;

export const runtime = {
  capture(fiber: any) { return summary(capture(fiber)); },
  /** the boxes where a captured component paints something of its own, for the replica measurement */
  painted(momentId: string) { const m = getMoment(momentId); return m ? paintedRects(hostsOf(m.fiber, true).map((h) => h.node)) : []; },
  /** boxes of the page drawn over the component where it paints (see coveringBoxes) */
  covering(momentId: string, rects: { x: number; y: number; width: number; height: number }[]) { const m = getMoment(momentId); return m ? coveringBoxes(hostsOf(m.fiber, true).map((h) => h.node), rects) : []; },
  captureByName(name: string, index = 0) {
    const all = findByName(name);
    if (!all[index]) throw new Error(`no mounted ${name}`);
    return summary(capture(all[index]));
  },
  /**
   * What the battery needs beyond the capture: the props and their values, and whether it is a control.
   * The checker's first answer for a project takes seconds: if it is not there after a short wait, the
   * battery starts with what the code says and `typedLater` brings the types when they arrive.
   */
  async discover(momentId: string, timeoutMs = 800, typedWaitMs = 400) {
    const m = getMoment(momentId);
    if (!m) throw new Error('unknown moment ' + momentId);
    const fiber = currentOf(m.fiber);
    const els = hostsOf(fiber, false).map((h) => h.node).filter((n) => n.nodeType === 1) as Element[];
    // clickable as a whole: its root is a control, or it wraps exactly one control that is a form field
    // (a label around an input) or fills it. A dialog or card with buttons inside is not: its buttons
    // have their own battery
    const area = (e: Element) => { const r = e.getBoundingClientRect(); return r.width * r.height; };
    m.interactive = els.some((e) => {
      if (e.matches(INTERACTIVE)) return true;
      const inner = e.querySelectorAll(INTERACTIVE);
      return inner.length === 1 && (inner[0].matches('input,select,textarea') || (area(e) > 0 && area(inner[0]) >= 0.8 * area(e)));
    });
    const typedP = typedPropsOf(fiber);
    const [source, typed] = await Promise.all([late(optionsOfType(fiber), timeoutMs, {}), late<TypedProps | null | typeof PENDING>(typedP, typedWaitMs, PENDING)]);
    const seen = seenValues(m);
    const pending = typed === PENDING;
    applyOptions(m, pending ? null : typed, source, seen);
    if (pending) later.set(m, { typed: typedP, source, seen }); else later.delete(m);
    m.typesUnread = !pending && !!propsServer && !typed;
    m.typesWhy = m.typesUnread ? whyOf.get(typeOf(fiber)) : undefined;
    return { interactive: m.interactive, typed: m.typed, pending, options: Object.fromEntries(Object.entries(m.options!).map(([k, v]) => [k, v.node ? ['(node)'] : v.values])) };
  },
  /** after a discover that left the types pending: wait for them. 'cases' when the cases changed,
   * 'notes' when only the note did (a type with no props of its own: named, not used), false otherwise */
  async typedLater(momentId: string, timeoutMs = 20000) {
    const m = getMoment(momentId);
    const l = m && later.get(m);
    if (!m || !l) return false;
    later.delete(m);
    const typed = await late(l.typed, timeoutMs, null);
    m.typesUnread = !typed;
    m.typesWhy = typed ? undefined : whyOf.get(typeOf(m.fiber));
    if (!typed) return false;
    if (!hasOwnProps(typed)) {
      // the type only names props for the note, unless it takes a case away (disabled on a control
      // that has none): then the cases are rebuilt
      const before = variantsOf(m, 'stageA').map((v) => v.id).join();
      m.declared = declaredOf(typed);
      const states = (typed as TypedProps).states;
      m.dataStates = Array.isArray(states) ? states : undefined;
      m.statesUnread = !!(typed as TypedProps).statesUnread;
      m.statesNotRead = (typed as TypedProps).statesRead === false;
      return variantsOf(m, 'stageA').map((v) => v.id).join() === before ? 'notes' as const : 'cases' as const;
    }
    applyOptions(m, typed, l.source, l.seen);
    return 'cases' as const;
  },
  /** The page's Examples: every design of the component the app's code writes, anywhere in the app, read
   * from the code by prune's server (`file` is where the component is defined, an app file or a library
   * file). Null when the server could not read them. */
  async examples(momentId: string, file: string | null, max = MAX_EXAMPLES, sampleText?: string, onOff?: (prop: string, on: boolean) => string) {
    const m = getMoment(momentId);
    if (!m) throw new Error('unknown moment ' + momentId);
    // when the uses can't be read, the page says why (never an empty section in silence)
    const failed = (why: 'nofile' | 'noserver' | 'timeout' | 'error' | WhyUnread) => ({ examples: [], more: 0, notDrawn: 0, sameAsMain: 0, total: 0, unread: null, failed: why });
    if (!propsServer) return failed('noserver');
    if (!file) return failed('nofile');
    // the uses are read once per moment: when the types arrive later, the examples are grouped again from them
    // (a design prop known only then separates uses) without reading the app's code again
    let r: { uses?: CodeUse[]; total?: number; unread?: ExamplesUnread } | null = usesRead.get(m) || null;
    let why: WhyUnread | undefined;
    if (!r) try {
      // a big app takes a while to read: never longer than this (the page shows its cases meanwhile)
      // by the name the source writes (a bundle may have renamed the function: `Typography2`)
      const name = ((await fileOf(m.fiber).catch(() => null)) || {}).name || m.name;
      const res = await fetch(propsServer + '/usages?' + new URLSearchParams({ file, name }), { signal: AbortSignal.timeout(EXAMPLES_TIMEOUT_MS) });
      if (res.ok) r = await res.json(); else why = asWhy(((await res.json().catch(() => null)) || {}).why);
    } catch (e) { return failed((e as { name?: string })?.name === 'TimeoutError' ? 'timeout' : 'error'); }
    if (!r || !Array.isArray(r.uses)) return failed(why || 'error');
    usesRead.set(m, r);
    const React = getBridge()!.React;
    // what a use holds, drawn with the same component as the page renders it (the icon it names): by the name
    // the code writes and, when the server says where the file imports it from, only a component of the page
    // from that same file or package (another `Menu` with the same name is not that icon). One the page
    // doesn't show is counted as not drawn
    const picked = new Map<string, Fiber | null>();
    for (const u of r.uses) for (const x of u.children.parts) {
      if (!('element' in x) || /^[a-z]/.test(x.element)) continue;
      const key = x.element + '|' + (x.fromFile || '');
      if (picked.has(key)) continue;
      const found = findByName(x.element.split('.').pop()!);
      // with no file to match (an import TypeScript could not resolve), no component is taken by its name alone
      let pick: Fiber | null = x.fromFile || x.from ? null : found[0] || null;
      if (x.fromFile) for (const f of found) {
        const loc = await fileOf(f).catch(() => null);
        if (loc && sameSource(loc.absFile, x.fromFile, x.fromRel)) { pick = f; break; }
      }
      picked.set(key, pick);
    }
    const sample = (tag: string, fromFile?: string) => {
      const f = picked.get(tag + '|' + (fromFile || ''));
      return f ? React.createElement(typeOf(f), propsOf(f)) : null;
    };
    const made = examplesOf(m, r.uses, sample, (tag) => React.createElement(tag), max, sampleText || null, onOff);
    m.examples = made.cases;
    return { examples: made.cases.map((v) => ({ id: v.id, family: v.family, label: v.label, width: null, ref: false, place: v.place, where: v.where })), more: made.more, notDrawn: made.notDrawn, sameAsMain: made.sameAsMain, total: r.total || r.uses.length, unread: r.unread || null, failed: null };
  },
  /** The component's .md, read by prune's server from where the component is defined (`file`):
   * its description, its sections and their variants as cases (a variant prune can't draw keeps its reason).
   * `exists: false` when there is no .md yet; `failed` when the server did not answer or could not read it. Null when
   * there is nowhere to ask (no file known, or no server). */
  async doc(momentId: string, file: string | null) {
    const m = getMoment(momentId);
    if (!m) throw new Error('unknown moment ' + momentId);
    if (!file || !propsServer) return null;
    // the page may be built again while a read hangs: only the last one says what the moment's .md holds
    const read = (m.docRead = (m.docRead || 0) + 1);
    const failed = (why: DocFailed) => { if (m.docRead === read) m.docCases = []; return { path: null, exists: false, description: '', sections: [], cases: [], failed: why }; };
    let r: { path?: string | null; exists?: boolean; text?: string; error?: string } | null = null;
    try {
      const res = await fetch(propsServer + '/doc?' + new URLSearchParams({ file, name: m.name }), { signal: AbortSignal.timeout(5000) });
      // a server with no app to read (no PRUNE_APP_ROOT) has no such route: there is no .md to miss
      if (res.status === 404) return null;
      r = res.ok ? await res.json() : null;
    } catch (e: any) { return failed(e && e.name === 'TimeoutError' ? 'timeout' : 'noserver'); }
    if (!r || r.error) return failed(r && r.error === 'the .md is too large' ? 'large' : 'error');
    const React = getBridge()!.React;
    // a child element: a lowercase tag as written, a component with the same one found on the page
    const build = (el: JsxElement): unknown => {
      const kids: unknown[] = [];
      for (const c of el.children) { if (typeof c === 'string') kids.push(c); else { const k = build(c); if (k == null) return null; kids.push(k); } }
      if (/^[a-z]/.test(el.tag)) return React.createElement(el.tag, el.props, ...kids);
      const f = findByName(el.tag.split('.').pop()!)[0];
      return f ? React.createElement(typeOf(f), { ...propsOf(f), ...el.props }, ...(el.children.length ? kids : [])) : null;
    };
    const known = m.declared ? new Set([...Object.keys(m.declared.props), ...Object.keys(m.declared.left)]) : null;
    const doc = r.text ? parseDoc(r.text) : { description: '', sections: [] };
    const made = docCases(doc, m.name, known && known.size ? known : null, Object.keys(m.options || {}), m.props || {}, build);
    if (m.docRead === read) m.docCases = made.cases.filter((c) => !c.notDrawn);
    return { path: r.path || null, exists: !!r.exists, failed: null as DocFailed | null, description: doc.description, sections: made.sections,
      cases: made.cases.map((v) => ({ id: v.id, family: v.family, label: v.label, width: null, ref: false, place: v.place, background: v.background, notDrawn: v.notDrawn })) };
  },
  /** whether the props of a moment came from its type, and why not */
  propsInfo(momentId: string) {
    const m = getMoment(momentId);
    return m ? { typed: !!m.typed, unread: typesUnread(m), why: m.typesWhy || null, omitted: m.omitted || [] } : null;
  },
  variants(momentId: string, set: 'stageA' | 'spike' = 'stageA') {
    const m = getMoment(momentId);
    if (!m) throw new Error('unknown moment ' + momentId);
    return variantsOf(m, set).map((v) => ({ id: v.id, family: v.family, label: v.label, width: v.width || null, ref: !!v.ref, caseKey: v.caseKey, caseVars: v.caseVars, place: (v as any).place || null }));
  },
  /** the main example's playground: a control per design prop the page varies, its values as text (null:
   *  «not set»), the one the opened use has, and the default. Read after variants() */
  playProps(momentId: string) {
    const m = getMoment(momentId);
    if (!m) throw new Error('unknown moment ' + momentId);
    if (!m.play) variantsOf(m, 'stageA');
    // where an icon of the app's is offered (icon-slots.ts): a text slot or a node prop with a signal for it
    iconContent(m);
    const types = pageIcons.map((i) => i.type);
    const props: Record<string, unknown> = m.props && typeof m.props === 'object' ? m.props : {};
    const slots = (m.play || []).filter((p) => p.kind === 'content' || p.kind === 'slot').map((p) => p.prop);
    let signals: Record<string, string[]> = {};
    // a failure here costs the icon, never the playground
    try { if (pageIcons.length) signals = iconSignals(m, slots, new Set(pageIcons.map((i) => i.type))); } catch (e) { console.warn('[prune] where an icon goes was not read', e); }
    return (m.play || []).map((p) => ({ prop: p.prop, kind: p.kind, current: p.current, generic: !!p.generic,
      values: p.values.map((v) => (p.kind === 'slot' ? (v === undefined ? null : '') : v === undefined ? null : v !== null && typeof v === 'object' ? '(node)' : String(v))),
      def: p.def === undefined ? null : String(p.def), icon: (signals[p.prop] || []).length > 0, iconSignals: signals[p.prop] || [],
      ...(p.kind === 'content' ? { start: { ...contentStart(props[p.prop], types), text: slotText(props[p.prop]) } } : {}) }));
  },
  /** the word the page puts in the opened use's text slots, in every case made from it (null: the app's text) */
  setPageText(momentId: string, text: string | null) { setPageText(momentId, text); },
  /** the playground's text slots in every case made from the opened use (null: the page's word, as before) */
  setPageContent(momentId: string, content: Record<string, ContentPick> | null) {
    const m = getMoment(momentId);
    if (!m || !content || !Object.keys(content).length) { setPageContent(momentId, null); return; }
    iconContent(m);
    const icons = iconElements();
    setPageContent(momentId, Object.fromEntries(Object.entries(content).map(([k, c]) => [k, contentValue(c, icons[c.icon])])));
  },
  /** the icons the app draws on the page, for the playground's content (their names, in page order) */
  appIcons() { pageIcons = []; pageIcons = iconsOnPage(document, isPruneNode); return pageIcons.map((i) => i.name); },
  /** whether the type admits the playground's picks together, and what of the opened use they clear */
  play(momentId: string, picks: Record<string, number>, content: Record<string, ContentPick> = {}) {
    const m = getMoment(momentId);
    if (!m) throw new Error('unknown moment ' + momentId);
    iconContent(m);
    const c = playCase(m, picks, content, iconElements());
    return c ? { ok: true as const, cleared: c.cleared } : { ok: false as const, reason: 'no-branch' as const };
  },
  /** the stress tests the designer can put on any case (mount with opts.tests) */
  tests(momentId: string) {
    const m = getMoment(momentId);
    if (!m) throw new Error('unknown moment ' + momentId);
    return testsOf(m).map((v) => ({ id: v.id, label: v.label, caseKey: v.caseKey, caseVars: v.caseVars, width: v.width || null }));
  },
  async mount(momentId: string, variantId: string, opts: { set?: 'stageA' | 'spike'; place?: 'inplace' | Placement; settle?: number; visible?: boolean; noSeed?: boolean; viewportHeight?: number; tests?: string[]; isolated?: boolean; noAppStyles?: boolean; /** a trial of revealWith: the cases as if the moment needed this (the moment is not changed) */ needs?: Moment['needs'];
    /** variant 'play': the playground's picks on the main example (prop → index of its value) */ play?: Record<string, number>;
    /** variant 'play': the playground's text slots (prop → text, and the app's icon by its index in appIcons()) */ content?: Record<string, ContentPick>;
    /** the case in this theme, the way prune turns one on (both themes drawn the same way) */ theme?: 'light' | 'dark' } = {}) {
    const saved = getMoment(momentId);
    if (!saved) throw new Error('unknown moment ' + momentId);
    const m: Moment = opts.needs ? { ...saved, needs: opts.needs } : saved;
    if (variantId === 'play') iconContent(saved);
    const played = variantId === 'play' ? playCase(m, opts.play || {}, opts.content || {}, iconElements()) : null;
    if (variantId === 'play' && !played) throw new Error('the props type admits no branch with these props');
    const all = [...variantsOf(m, opts.set || 'stageA'), ...(m.examples || []), ...(m.docCases || []), ...(played ? [played.variant] : [])];
    const T = opts.set === 'spike' ? [] : testsOf(m);
    // a test id alone is the reference with that test
    let v = all.find((x) => x.id === variantId) || (T.some((x) => x.id === variantId) ? compose(all[0], T.filter((x) => x.id === variantId)) : undefined);
    if (!v) throw new Error('unknown variant ' + variantId);
    if (opts.tests && opts.tests.length) v = compose(v, T.filter((x) => opts.tests!.includes(x.id)));
    if (opts.theme) v = { ...v, id: v.id + '+' + opts.theme, dark: opts.theme === 'dark', light: opts.theme === 'light', classOnly: true };
    const place: Placement = opts.place && opts.place !== 'inplace' ? opts.place : {
      container: inplaceLayer(),
      viewport: { width: v.width || m.viewport.width, height: opts.viewportHeight || m.viewport.height },
      offset: v.width ? { x: 0, y: m.rootRegion ? m.rootRegion.y : 0 } : { x: m.rootRegion ? m.rootRegion.x : 0, y: m.rootRegion ? m.rootRegion.y : 0 },
      align: true,
    };
    const cell = await mount(m, v, { ...place, ...(opts.isolated ? { isolated: true } : {}), ...(opts.noAppStyles ? { noAppStyles: true } : {}) }, opts.settle ?? 400, !!opts.noSeed);
    // read once mounted: if the page closed meanwhile and this fails, the replica goes with it (nobody got its id)
    try {
      if (place.container === overlay) {
        cell.iframe.style.position = 'absolute'; cell.iframe.style.left = '0'; cell.iframe.style.top = '0';
        // in place, the replica is clipped like the original (a scrolled list shows part of it)
        if (m.clip && !v.width) cell.iframe.style.clipPath = clipInset(m.clip, place.viewport);
        if (opts.visible === false) cell.iframe.style.visibility = 'hidden';
      }
      // a theme case of the theme check: drawn (waited for briefly) and, the light one, drawn twice
      if (opts.theme === 'light') await twinOf(m, v, { ...place, ...(opts.isolated ? { isolated: true } : {}) }, opts.settle ?? 400, cell);
      else if (opts.theme) await drawnLater(cell);
      const regions = replicaRegions(cell);
      // prune could not find the replica's own component: a failure of prune, not a case that draws nothing
      const errors = !replicaFiber(cell) && !cell.errors.length ? [...cell.errors, { kind: 'noFiber', msg: 'the replica has no component to measure' }] : cell.errors;
      return { cell: cell.id, phases: cell.phases, errors, stats: cell.stats, isolation: cell.isolation.stats, /** the component's width in the app: what `maxWidth` is compared with */ had: m.rootRegion ? m.rootRegion.width : null, ...regions };
    } catch (e) { runtime.unmount(cell.id); throw e; }
  },
  /** The theme the cases are looked at in (the page's «Dark theme»): turned on in every case the way prune does
   *  (runtime/app-theme.ts), in the ones already drawn too. Null: the app's, as it was captured. Only the cases: prune's own
   *  panels, bar and menus follow the system */
  lookIn(theme: 'light' | 'dark' | null): void {
    if (getPageTheme() === theme) return;
    setPageTheme(theme);
    rethemeAll();
  },
  lookingIn: (): 'light' | 'dark' | null => getPageTheme(),
  /** whether the app was in its dark theme when this moment was captured */
  appDark(momentId: string): boolean { const m = getMoment(momentId); return !!m && capturedDark(m); },
  /** What the cases are drawn on when the page's «Dark theme» turned a theme on that the app was not captured in: the
   *  background that theme gives a case's document (its body's, else its root's), for the page's frames and boxes
   *  around the cases. Null when the cases are in the app's theme as captured (the page uses the app's own background),
   *  or before any case is drawn */
  caseBackground(): string | null {
    if (!getPageTheme()) return null;
    for (const id of liveCellIds()) {
      const c = getCell(id);
      if (c && !hasNoTheme(c.moment.id) && !c.variant.dark && !c.variant.light && caseTheme(c.moment, c.variant)) return c.doc.body.style.background || null;
    }
    return null;
  },
  /** The page saw that the app of this moment has no other theme (its check drew it in both and they were the same):
   *  «Dark theme» leaves its cases as captured, on their captured background, and caseBackground does not give a
   *  theme's for them. The cases already drawn are put back now. A case with a theme of its own keeps it */
  noTheme(momentId: string, on: boolean): void {
    if (hasNoTheme(momentId) === on) return;
    setNoTheme(momentId, on);
    rethemeAll();
  },
  /** the colours a case's document takes from the app's styles: the root's
   *  background. Not the body's background (prune sets it on every case, replica.ts) nor the text colours, which
   *  `color-scheme: dark` alone changes through the browser's defaults when the app sets none */
  docColors(cellId: string): string[] | null {
    const c = getCell(cellId);
    if (!c) return null;
    return [c.win.getComputedStyle(c.doc.documentElement).backgroundColor];
  },
  /** structural comparison of a replica with the original component on the page */
  compareToOriginal(cellId: string) {
    const c = getCell(cellId);
    if (!c) throw new Error('unknown cell ' + cellId);
    const f = replicaFiber(c);
    if (!f) return { equal: false, first: ['replica did not render'] };
    const m = c.moment;
    const oRoot = m.rootRegion || m.region || { x: 0, y: 0 };
    const rr = replicaRegions(c).rootRegion || { x: 0, y: 0 };
    const original = signatureOfFiber(currentOf(m.fiber), { x: oRoot.x, y: oRoot.y });
    const replica = signatureOfFiber(f, { x: rr.x, y: rr.y });
    return compareSignatures(original, replica);
  },
  /** structural comparison of two replicas (a frame against its reference) */
  /**
   * A design prop whose values all look the same (`loadingPosition` without `loading`): by what is seen,
   * its value cases are drawn again (all of them: a difference only the third value
   * shows is not lost) with each slot the use leaves out filled (with what another use in the page passes,
   * else the page's sample for that kind of slot), then with each on/off prop of the
   * component turned on, then with each other value of the component's other design props, in rounds (a colour
   * that only shows with a variant set). The first trial that makes the values differ is the one it needs (m.needs):
   * the first prop that separates them (the playground shows the rest). Never by
   * name. The cases are drawn in `container` (the page's, hidden) and taken down after. Returns that prop and its
   * value, or null.
   */
  async revealWith(momentId: string, prop: string, valueIds: string[], place: Placement, stop?: () => boolean): Promise<{ prop: string; value: unknown } | null> {
    const m = getMoment(momentId);
    if (!m || !m.options || valueIds.length < 2) return null;
    const isFlip = (o: PropInfo) => o.values.length === 2 && o.values.includes(true) && o.values.includes(false);
    // a start drawn through its prop (`defaultChecked` through `checked`, the battery's pair) is tried as that prop
    const startOf = new Set((m.omitted || []).filter((o) => o.reason === 'starting').map((o) => o.prop));
    const others = Object.entries(m.options).filter(([b, o]) => b !== prop && !o.node && !startOf.has(b));
    // the other props' values in rounds: the first other value of each prop, then the second of each...
    const lists = others.filter(([, o]) => !isFlip(o) && o.values.length > 1 && o.values.every((x) => typeof x === 'string' || typeof x === 'number'))
      .map(([b, o]) => o.values.filter((x) => x !== o.def).map((x) => ({ prop: b, value: x as unknown })));
    const rounds: { prop: string; value: unknown }[] = [];
    for (let n = 0; lists.some((l) => l.length > n); n++) for (const l of lists) if (l[n]) rounds.push(l[n]);
    // a slot this use leaves out, filled with what another use in the page passes (its sample: an icon an
    // iconPosition needs), else with the page's own sample for what its type accepts
    const given: Record<string, unknown> = m.props && typeof m.props === 'object' ? (m.props as Record<string, unknown>) : {};
    const slots = Object.entries(m.options).filter(([b, o]) => b !== prop && o.node && given[b] == null).map(([b, o]) => ({ prop: b, s: sampleOf(o) }))
      .filter((x) => x.s).map((x) => ({ prop: x.prop, value: x.s!.value }));
    // the three kinds in their order: the app's own content first (an icon for iconPosition, not
    // a spinner), then on/off, then another prop's value. A kind is tried only when no trial of the ones before it
    // makes the values differ
    const kinds: { kind: 'slots' | 'flips' | 'values'; trials: { prop: string; value: unknown }[] }[] = [
      { kind: 'slots', trials: slots },
      { kind: 'flips', trials: others.filter(([, o]) => isFlip(o)).map(([b]) => ({ prop: b, value: true as unknown })) },
      { kind: 'values', trials: rounds },
    ];
    // each trial draws the cases from a copy of the moment with the trial on (mount's `needs`): the moment itself
    // changes only when a prop is found, so a page built meanwhile never reads a trial
    const before = m.needs ? { ...m.needs } : undefined;
    // for a measurement: how many trials of each kind and how long they took (window.__prune.revealTrials), and the
    // trial that made a difference with how it scored (window.__prune.revealScores)
    const w = typeof window !== 'undefined' ? (window as any).__prune : null;
    const shown = (v: unknown) => (v !== null && typeof v === 'object' ? '(node)' : v);
    type Found = { score: { prop: string; value: unknown; apart: number; change: number }; best: { prop: string; value: unknown; apart: number; change: number; needs: NonNullable<Moment['needs']> } };
    // one trial: the cases drawn with it on, out of sight; what it found, or null when the values still look the same
    const tryOne = async (kind: string, b: { prop: string; value: unknown }): Promise<Found | null> => {
      const t = w ? (w.revealTrials ||= { flips: 0, values: 0, valuesMs: 0 }) : null;
      if (t) t[kind] = (t[kind] || 0) + 1;
      const t0 = performance.now();
      const needs = { ...(before || {}), [prop]: { prop: b.prop, value: b.value } };
      const cells: string[] = [];
      try {
        // all the cases at once (each in its own frame): one wait per trial
        const rs = await Promise.allSettled(valueIds.map((id) => this.mount(momentId, id, { settle: 100, isolated: true, place, needs })));
        for (const r of rs) if (r.status === 'fulfilled') cells.push(r.value.cell);
        // a case that could not be drawn with it on (an error) is not a difference: not this one. Not even with
        // the other values apart: set, it would break that case on the page
        if (cells.length < valueIds.length || rs.some((r) => r.status === 'fulfilled' && r.value.errors.some((e: any) => e.kind === 'render' || e.kind === 'build' || e.kind === 'uncaught'))) return null;
        const sigs = cells.map((c) => this.cellSignature(c));
        if (sigs.some((x) => !x)) return null;
        const drawn = sigs as Signature[];
        // how many of the values it tells apart (each against one of every look seen before it)
        const looks: Signature[] = [];
        for (const x of drawn) if (!looks.some((y) => compareSignatures(y, x, 1, true).equal)) looks.push(x);
        if (looks.length < 2) return null;
        // how much of what is drawn changes from each value to the next, as the block shows them side by side
        let change = 0;
        for (let k = 1; k < drawn.length; k++) change += seenChange(drawn[k - 1], drawn[k]);
        change /= drawn.length - 1;
        return { score: { prop: b.prop, value: shown(b.value), apart: looks.length, change: Math.round(change * 1000) / 1000 }, best: { prop: b.prop, value: b.value, apart: looks.length, change, needs } };
      } catch { return null; /* a case that cannot be drawn with it on: not this one */ } finally {
        for (const c of cells) unmount(c);
        // the time of the trials of each kind (valuesMs: the ones that set a value); trials run a few at a
        // time, so these overlap: their sum is more than the time the search took
        if (t) t[kind + 'Ms'] = (t[kind + 'Ms'] || 0) + Math.round(performance.now() - t0);
      }
    };
    // a few trials at a time, as many as keep the cases drawn at once under TRIAL_MOUNTS: the
    // first one in order that makes the values differ is the one, as when they ran one by one (each trial is drawn
    // from its own copy of the moment, so running them together changes nothing of what they find)
    const together = Math.max(1, Math.floor(TRIAL_MOUNTS / valueIds.length));
    for (const { kind, trials } of kinds) {
      let best: Found['best'] | null = null;
      const scored: Found['score'][] = [];
      for (let i = 0; i < trials.length && !best; i += together) {
        // the page closed: nothing was learned, so the prop is not marked silent either
        if (stop && stop()) return null;
        // the first trial that makes the values differ is the one (no search for the one with which they
        // show most; the playground shows the others)
        const found = await Promise.all(trials.slice(i, i + together).map((b) => tryOne(kind, b)));
        const first = found.find((f) => f);
        if (first) { scored.push(first.score); best = first.best; }
      }
      // the page closed during the last trial: nothing is set
      if (stop && stop()) return null;
      if (best) {
        // only when a measurement asks for it (page-cases.mjs sets the list)
        if (w && Array.isArray(w.revealScores)) w.revealScores.push({ prop, kind, values: valueIds.length, chose: { prop: best.prop, value: shown(best.value) }, scored });
        m.needs = best.needs;
        return { prop: best.prop, value: best.value };
      }
    }
    if (!(m.silent || []).includes(prop)) m.silent = [...(m.silent || []), prop];
    return null;
  },
  /** what a case draws, for comparing it by what is seen (null when its replica did not render) */
  cellSignature(id: string): Signature | null {
    const c = getCell(id);
    if (!c) throw new Error('unknown cell');
    const f = replicaFiber(c);
    if (!f) return null;
    return signatureOfFiber(f, replicaRegions(c).rootRegion || { x: 0, y: 0 });
  },
  /** `seen`: whether they look different, not whether they are built the same (compareSignatures) */
  compareCells(a: string, b: string, seen = false) {
    const ca = getCell(a), cb = getCell(b);
    if (!ca || !cb) throw new Error('unknown cell');
    const fa = replicaFiber(ca), fb = replicaFiber(cb);
    if (!fa || !fb) return { equal: false, first: ['a replica did not render'] };
    const ra = replicaRegions(ca).rootRegion || { x: 0, y: 0 };
    const rb = replicaRegions(cb).rootRegion || { x: 0, y: 0 };
    const plain = compareSignatures(signatureOfFiber(fa, ra), signatureOfFiber(fb, rb), 1, seen);
    if (!seen || !themePair(ca, cb)) return plain;
    // the theme check's pair: as the component draws twice in the same theme (see themeTwins)
    const twin = themeTwins.get(a) || themeTwins.get(b);
    if (!twin || twin.stable) { lastThemeCompare = { how: 'seen', equal: plain.equal }; return plain; }
    if (!twin.colorsStable) { lastThemeCompare = { how: 'unknown', equal: false, unstable: twin.first }; return { ...plain, equal: false, first: ['it does not draw the same twice in one theme: ' + (twin.first || '')] }; }
    const same = sameColors(colorsOfCell(ca), colorsOfCell(cb));
    lastThemeCompare = { how: 'colors', equal: same, unstable: twin.first };
    return { ...plain, equal: same, first: same ? [] : ['the colours differ'] };
  },
  /** for a measurement: how the theme check compared its last pair ('seen', 'colors' or 'unknown') */
  themeCompare() { return lastThemeCompare; },
  /** the text a component shows (its own top nodes, portals left out, whitespace collapsed), for a measurement:
   *  the original's (a moment id: the app's live tree, which may have changed since the capture) or a replica's
   *  (a cell id). Something drawn twice shows as more text */
  visibleText(id: string, of: 'moment' | 'cell'): string | null {
    const m = of === 'moment' ? getMoment(id) : null;
    const c = of === 'cell' ? getCell(id) : null;
    const f = m ? currentOf(m.fiber) : c ? replicaFiber(c) : null;
    if (!f) return null;
    return hostsOf(f, false).map((h) => (h.node.nodeType === 1 ? ((h.node as HTMLElement).innerText ?? h.node.textContent) : h.node.textContent) || '').join(' ').replace(/\s+/g, ' ').trim();
  },
  /** for a measurement: the first thing seen of a case (seenRects) outside the box the page lays it out by (its
   *  region), and the first text out of the painted shape holding it (shapeOutside), as tag, class and
   *  where, both when both, joined by «; »; null when all of it is inside. The check's positive controls, added
   *  and removed after: `push` true adds a wide painted box first; 'shape' adds two painted boxes of its own and
   *  answers only when both are found by the shape rule: a small circle with a long text (past its box) and a
   *  round-ended box exactly as wide as its text (inside its box, out of its rounded corners) */
  async seenOutside(cellId: string, push: boolean | 'shape' = false): Promise<string | null> {
    const c = getCell(cellId);
    if (!c) return null;
    const box = (style: string, text = '') => c.content.appendChild(Object.assign(c.doc.createElement('div'), { style, textContent: text }));
    const extras = !push ? [] : push === 'shape'
      ? [box('width:20px;height:20px;border-radius:50%;background:#000;color:#fff;white-space:nowrap;font:12px/1 sans-serif', 'x'.repeat(30)),
        box('display:inline-block;padding:0;height:32px;line-height:32px;border-radius:50%;background:#000;color:#fff;white-space:nowrap;font-size:14px;font-family:sans-serif', 'x'.repeat(12))]
      : [box('width:4000px;min-width:4000px;flex:none;height:10px;background:#000')];
    if (extras.length) await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    // the case is framed on what is seen of it (seenBox): what can still be lost is what falls outside the
    // case's own window, where its document ends. The shape: what the component itself paints (its fill or
    // border, rounded corners included), never its name
    try {
      if (push === 'shape') {
        const found = extras.map((e) => shapeOutside([e]));
        return found.every(Boolean) ? found.join('; ') : null;
      }
      const both = [firstOutside(seenRects(c.content), windowPart(replicaRegions(c).region, c.win.innerWidth, c.win.innerHeight)), shapeOutside(Array.from(c.content.childNodes))].filter(Boolean);
      return both.length ? both.join('; ') : null;
    } finally { for (const e of extras) e.remove(); }
  },
  /** for a measurement: the ids of the cases drawn now */
  cellIds(): string[] { return liveCellIds(); },
  /** the same, for the original in the app (its top nodes, against the box they make; its texts against the
   *  painted shape holding them): what it draws outside its own box in the app too (a floating label above its
   *  field, a label out of its round button) is not something the case lost */
  seenOutsideOriginal(momentId: string): string | null {
    const m = getMoment(momentId);
    const f = m && currentOf(m.fiber);
    if (!f) return null;
    const nodes = hostsOf(f, true).map((h) => h.node);
    let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
    for (const n of nodes) {
      const x = n.nodeType === 1 ? (n as Element).getBoundingClientRect() : (() => { const g = document.createRange(); g.selectNodeContents(n); return g.getBoundingClientRect(); })();
      if (!x.width && !x.height) continue;
      l = Math.min(l, x.left); t = Math.min(t, x.top); r = Math.max(r, x.right); b = Math.max(b, x.bottom);
    }
    if (l === Infinity) return null;
    // the top nodes themselves are the box: what is seen is inside them
    const inner: Node[] = [];
    for (const n of nodes) inner.push(...Array.from(n.childNodes));
    const both = [firstOutside(seenRects(inner), { x: l, y: t, width: r - l, height: b - t }), shapeOutside(nodes)].filter(Boolean);
    return both.length ? both.join('; ') : null;
  },
  /** a replica's structural signature, kept to compare later cells against it */
  /** the boxes a replica paints, in the page's coordinates (its frame's offset added); translucent fills too
   * when two replicas are compared (equality, controls) */
  paintedOfCell(cellId: string, translucent = false) {
    const c = getCell(cellId);
    const f = c && replicaFiber(c);
    if (!c || !f) return [];
    const o = c.iframe.getBoundingClientRect();
    return paintedRects(hostsOf(f, true).map((h) => h.node), { translucent }).map((r) => ({ ...r, x: r.x + o.left, y: r.y + o.top }));
  },
  /** measurement control, no prune rendering: the original's own HTML, cloned as it is now, in a blank
   *  iframe of the in-place layer (where replicas are drawn) with the page's stylesheets copied the way the
   *  cases get them, the classes and inline style of <html> and <body>, and its ancestors as boxless shells
   *  (inherited style and descendant selectors reach it), each root box at the original's exact (fractional)
   *  place. What a replica shares with this clone against the original comes from the separate document */
  async blankClone(momentId: string): Promise<boolean> {
    const m = getMoment(momentId);
    if (!m) return false;
    const els = hostsOf(m.fiber, true).filter((h) => !h.portal).map((h) => h.node).filter((n): n is Element => n.nodeType === 1);
    if (!els.length) return false;
    const layer = inplaceLayer();
    const f = document.createElement('iframe');
    f.setAttribute('data-prune-blank-clone', '');
    f.style.cssText = `display:block;border:0;width:${innerWidth}px;height:${innerHeight}px;background:transparent;color-scheme:normal;pointer-events:none;`;
    layer.appendChild(f);
    const d = f.contentDocument!;
    d.open(); d.write('<!doctype html><html><head></head><body></body></html>'); d.close();
    const copyAttrs = (from: Element, to: Element) => { for (const a of Array.from(from.attributes)) if (a.name === 'class' || a.name === 'style' || a.name.startsWith('data-')) to.setAttribute(a.name, a.value); };
    copyAttrs(document.documentElement, d.documentElement);
    copyAttrs(document.body, d.body);
    // the background the cases have (the one behind the original): the original must not show through
    d.body.style.margin = '0'; d.body.style.background = m.background || 'transparent';
    await copyStyles(d);
    let into: HTMLElement = d.body;
    const chain: Element[] = [];
    for (let e = els[0].parentElement; e && e !== document.body && e !== document.documentElement; e = e.parentElement) chain.unshift(e);
    for (const a of chain) {
      const sh = d.createElement(a.tagName.toLowerCase());
      for (const x of Array.from(a.attributes)) if (x.name !== 'id') sh.setAttribute(x.name, x.value);
      sh.style.setProperty('display', 'contents', 'important');
      into.appendChild(sh); into = sh;
    }
    for (const el of els) {
      const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
      const c = d.importNode(el, true) as HTMLElement;
      c.style.setProperty('position', 'absolute');
      // its border box exactly where the original's is: margins that came from its siblings in the app
      // (`* + *` spacing) do not apply to the clone, so none is kept
      c.style.setProperty('margin', '0', 'important');
      c.style.setProperty('left', `${r.left}px`);
      c.style.setProperty('top', `${r.top}px`);
      c.style.setProperty('width', cs.width); c.style.setProperty('height', cs.height);
      c.style.setProperty('box-sizing', cs.boxSizing);
      into.appendChild(c);
    }
    return true;
  },
  blankCloneRemove() { for (const f of Array.from(inplaceLayer().querySelectorAll('[data-prune-blank-clone]'))) f.remove(); },
  /** where a replica's frame sits on the page: regions from mount are in the frame's coordinates */
  frameOffset(cellId: string) { const c = getCell(cellId); if (!c) return { x: 0, y: 0 }; const o = c.iframe.getBoundingClientRect(); return { x: o.left, y: o.top }; },
  /** measurement controls: change one thing a designer would see on a replica, on its first element that
   * lies inside the compared crop (page coordinates). Reports what it touched, before and after. */
  seedControl(cellId: string, kind: 'radius' | 'background' | 'padding' | 'ring', crop?: { x: number; y: number; width: number; height: number }) {
    const c = getCell(cellId);
    const f = c && replicaFiber(c);
    if (!c || !f) return null;
    const out = seedOn(hostsOf(f, true).map((h) => h.node), kind, c.win, crop, c.iframe.getBoundingClientRect());
    // the change starts the element's own CSS transition: the control is read at its end
    settleAnimations(c.doc);
    return out;
  },
  signature(cellId: string) {
    const c = getCell(cellId);
    const f = c && replicaFiber(c);
    if (!c || !f) return null;
    const r = replicaRegions(c).rootRegion || { x: 0, y: 0 };
    return signatureOfFiber(f, r);
  },
  compareToSignature(cellId: string, sig: any) {
    const c = getCell(cellId);
    const f = c && replicaFiber(c);
    if (!c || !f || !sig) return { equal: false, first: ['no replica'] };
    const r = replicaRegions(c).rootRegion || { x: 0, y: 0 };
    return compareSignatures(sig, signatureOfFiber(f, r));
  },
  /**
   * The component under a point of a replica (iframe coordinates), skipping plumbing, with its box and
   * its path from the replica's root component. Used to go into a child component from the battery.
   */
  componentAt(cellId: string, x: number, y: number, skip?: RegExp) {
    const c = getCell(cellId);
    const root = c && replicaFiber(c);
    if (!c || !root) return null;
    const el = elementAt(c.doc, x, y);
    const f = el && fiberOfNode(el);
    if (!f) return null;
    const rootNode = root;
    for (const comp of componentChain(f)) {
      const name = nameOf(comp);
      if (skip && skip.test(name)) continue;
      // stop at the replica's own root: anything above is prune's wrapping
      if (!isWithin(comp, rootNode)) return null;
      const hs = hostsOf(comp, false).map((h) => h.node).filter((n) => n.nodeType === 1) as Element[];
      if (!hs.length) continue;
      let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
      for (const n of hs) { const rr = n.getBoundingClientRect(); l = Math.min(l, rr.left); t = Math.min(t, rr.top); r = Math.max(r, rr.right); b = Math.max(b, rr.bottom); }
      return { name, isRoot: sameInstance(comp, rootNode), path: pathFrom(rootNode, comp), rect: { x: l, y: t, width: r - l, height: b - t } };
    }
    return null;
  },
  /** The component the gate on the app would pick at a point of a frame (inside RecentSales's
   *  page, AvatarFallback opened Radix's, named the same, not the app's wrapper around it): the app's own
   *  before a library's, with the same rules (`defaultIndex`). Async: it reads the components' files. */
  async componentPick(cellId: string, x: number, y: number, skip?: RegExp) {
    const c = getCell(cellId);
    const root = c && replicaFiber(c);
    if (!c || !root) return null;
    const el = elementAt(c.doc, x, y);
    if (!el) return null;
    const chain = chainOf(el).filter((it) => !(skip && skip.test(it.name)));
    const end = chain.findIndex((it) => !isWithin(it.fiber, root));
    const inside = end < 0 ? chain : chain.slice(0, end);
    if (!inside.length) return null;
    const comp = inside[Math.min(await defaultIndex(inside), inside.length - 1)].fiber;
    const hs = hostsOf(comp, false).map((h) => h.node).filter((n) => n.nodeType === 1) as Element[];
    if (!hs.length) return null;
    let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
    for (const n of hs) { const rr = n.getBoundingClientRect(); l = Math.min(l, rr.left); t = Math.min(t, rr.top); r = Math.max(r, rr.right); b = Math.max(b, rr.bottom); }
    return { name: nameOf(comp), isRoot: sameInstance(comp, root), path: pathFrom(root, comp), rect: { x: l, y: t, width: r - l, height: b - t } };
  },
  /** the original component (in the app) at a path found with componentAt */
  originalAt(momentId: string, path: string) {
    const m = getMoment(momentId);
    return m ? resolvePath(currentOf(m.fiber), path) : null;
  },
  regions(cellId: string) { const c = getCell(cellId); return c ? replicaRegions(c) : null; },
  cell(cellId: string): Cell | undefined { return getCell(cellId); },
  unmount(id: string) { themeTwins.delete(id); unmount(id); },
  /** a page closed: the replicas it was still mounting go now, not when their mount ends */
  closeDetached() { closeDetached(); for (const id of [...themeTwins.keys()]) if (!getCell(id)) themeTwins.delete(id); },
  clear() { themeTwins.clear(); clearCells(); clearMoments(); },
  writes: writeLog, reads: readLog, resetLogs,
  appState, sameAppState,
  signatureOfNodes,
};
export type Runtime = typeof runtime;
