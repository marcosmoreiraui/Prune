// Variations of a moment: transformations of its data sources (props, seeded state, observed cache)
// plus width and theme. Two sets:
// - stageA(): five axes (text ×3, quantity 0 and 50, optional without value, 375 px, dark);
// - spike(): a plain generator of cells, to validate the structural
//   comparison against the pixel comparison on the same cells.
import { saysDark } from './app-theme';
import { getBridge } from './react-internals';
import type { Branch, DataState, Moment } from './capture';
import { queryClientIn, snapshotOf } from './isolation';
import { t } from '../ui/i18n';

export interface Variant {
  id: string;
  family: 'reference' | 'text' | 'count' | 'optional' | 'width' | 'theme' | 'state' | 'style' | 'interaction' | 'other';
  label: string;
  /** i18n key and values for the UI */
  caseKey?: string;
  caseVars?: Record<string, string | number>;
  str?: (s: string) => string;
  i18n?: boolean;
  at?: { src: string; path: (string | number)[]; fn: (v: any) => any };
  width?: number;
  dark?: boolean;
  /** the opposite of dark: for apps captured in dark mode */
  light?: boolean;
  /** dark or light by the class only, color-scheme as captured (the theme check: color-scheme alone changes
   *  only the browser's default colours, not the app's styles) */
  classOnly?: boolean;
  focusFirst?: boolean;
  /** pointer over the component, or keyboard focus on its first control (CSS states emulated) */
  interact?: 'hover' | 'focus' | 'active';
  /** more changes on top of `at` (a style value plus disabled) */
  more?: { src: string; path: (string | number)[]; fn: (v: any) => any }[];
  /** reference for "identical" comparison: the base replica at the same width */
  ref?: boolean;
  /** a data state forced on the component's own queries, in the replica's copy of the cache only */
  query?: { hashes: string[]; state: 'loading' | 'error' };
  /** an error boundary drawn with a child that throws: its own error state */
  throwInside?: boolean;
  /** a data state's case (dataPlan): its replica never fetches */
  dataCase?: boolean;
}

export const UNDEF = { undef: true };
const isPlain = (v: any) => { const p = Object.getPrototypeOf(v); return p === Object.prototype || p === null; };
const isRefKey = (k: any) => /(^ref$|Ref$|^ref[A-Z])/.test(String(k));
const DENY_KEY = /(zone|Zone|locale|Locale)|^(id|uid|uuid|.*Id|.*Uid|slug|status|type|kind|variant|size|color|href|url|.*Url|src|className|class|style|timeZone|timezone|tz|locale|lang|language|format|method|role|key|mode|theme|icon|.*At|.*Date|date|startTime|endTime|currency|layout|position|align|direction|target|rel|as|queryHash|queryKey|pathname|path|route|hash|ns|.*Token|token|value)$/;

// Props that are never a look, by React's and the DOM's own conventions (not by what one app or library
// calls them): event handlers, refs, `data-*` and `aria-*`, React's `suppress…Warning`, and `as`/`asChild` (Radix's
// convention, now common) for drawing another element ("Behavior only"). Every other prop with a list of values is drawn like any design
// prop, and what it does is seen on the page: no list of names decides it. Functions
// are behaviour by their type.
export const BEHAVIOUR = /^ref$|^ref[A-Z]|Ref$|^(data|aria)-|^on[A-Z]|^suppress[A-Z]\w*Warning$|^(as|asChild)$/;
// Of those, the ones a case never sets: drawing another element (as/asChild), refs, React's warnings. A `data-*` or
// `aria-*` on/off prop the component styles by (`aria-invalid` on an input) gets its cases, as before: what it does is
// seen on the page. No other name keeps a prop out of the cases.
const NO_CASE = /^ref$|^ref[A-Z]|Ref$|^suppress[A-Z]\w*Warning$|^(as|asChild)$/;
/** React's uncontrolled form of a prop: `defaultChecked` for `checked`, `defaultValue` for `value` */
export const uncontrolledOf = (k: string) => 'default' + k.charAt(0).toUpperCase() + k.slice(1);

export function isDisplayString(k: any, s: any): boolean {
  if (typeof s !== 'string' || s.length < 2 || s.length > 400) return false;
  if (k != null && DENY_KEY.test(String(k))) return false;
  if (/^(https?:|\/|mailto:|data:|#)/.test(s)) return false;
  if (/^\d{4}-\d\d-\d\d/.test(s)) return false;
  if (/^[0-9a-f-]{20,}$/i.test(s)) return false;
  if (/^[A-Z][A-Z0-9_]+$/.test(s)) return false;
  if (/^[a-z_]+$/.test(s)) return false;
  if (/^[a-z0-9]+(-[a-z0-9]+)+$/.test(s)) return false;
  if (/^[a-z]+[A-Z][A-Za-z0-9]*$/.test(s)) return false;
  if (!/[A-Za-zÀ-ÿ]/.test(s)) return false;
  return true;
}

export function mapTree(v: any, fn: (v: any, path: (string | number)[]) => any, path: (string | number)[] = [], d = 0, budget = { n: 20000 }): any {
  const React = getBridge()!.React;
  if (--budget.n < 0 || d > 12) return v;
  const r = fn(v, path);
  if (r !== undefined && r !== v) return r === UNDEF ? undefined : r;
  if (!v || typeof v !== 'object') return v;
  if (React.isValidElement(v)) { const np = mapTree(v.props, fn, path.concat('props'), d + 1, budget); return np === v.props ? v : React.cloneElement(v, np); }
  if (Array.isArray(v)) {
    let ch = false;
    const out = v.map((x, i) => { const y = mapTree(x, fn, path.concat(i), d + 1, budget); if (y !== x) ch = true; return y; });
    return ch ? out : v;
  }
  if (!isPlain(v)) return v;
  let ch = false;
  const out: any = {};
  for (const k of Object.keys(v)) {
    const x = v[k];
    const y = mapTree(x, fn, path.concat(k), d + 1, budget);
    if (y !== x) ch = true;
    if (y !== undefined || x === undefined) out[k] = y; else ch = true;
  }
  return ch ? out : v;
}

export function sources(m: Moment): { src: string; value: any }[] {
  const out: { src: string; value: any }[] = [{ src: 'props', value: m.props }];
  for (const [p, f] of m.fibers) f.hooks.forEach((hk, k) => {
    if ((hk.kind === 'state' || hk.kind === 'reducer') && hk.data && hk.value != null && (typeof hk.value === 'object' || typeof hk.value === 'string')) out.push({ src: `state:${p}#${k}`, value: hk.value });
  });
  const qc = m.contexts.map((c) => c.value).find((v) => v && typeof v === 'object' && typeof v.getQueryCache === 'function');
  if (qc) for (const q of qc.getQueryCache().getAll()) if (m.queryHashes.includes(q.queryHash) && q.state.data != null) out.push({ src: 'cache:' + q.queryHash, value: q.state.data });
  return out;
}

interface Axes { strings: number; arrays: any[]; undefs: any[]; bools: any[]; totals: { arrays: number; undefs: number; bools: number } }

export function axes(m: Moment, limits = { arrays: 4, undef: 6, bools: 6 }): Axes {
  const React = getBridge()!.React;
  const arrays: any[] = [], undefs: any[] = [], bools: any[] = [];
  let strings = 0;
  for (const s of sources(m)) {
    mapTree(s.value, (v, path) => {
      const k = path[path.length - 1];
      if (typeof v === 'function') return v;
      if (k != null && isRefKey(k)) return v;
      if (path.includes('queryKey') || path.includes('pageParams')) return v;
      if (typeof v === 'string' && isDisplayString(k, v)) strings++;
      if (Array.isArray(v) && v.length >= 1 && path.length <= 6 && !React.isValidElement(v[0])) arrays.push({ src: s.src, path, len: v.length, objs: typeof v[0] === 'object' && v[0] !== null, depth: path.length });
      if (typeof v === 'boolean' && path.length <= 5) bools.push({ src: s.src, path, value: v });
      if (path.length >= 1 && path.length <= 3 && v != null && typeof v !== 'boolean' && typeof v !== 'function' && !React.isValidElement(v) && k !== 'children' && typeof k !== 'number' && !(typeof k === 'string' && (DENY_KEY.test(k) || BEHAVIOUR.test(k)))) undefs.push({ src: s.src, path });
      return undefined;
    });
  }
  arrays.sort((a, b) => (b.objs - a.objs) || (a.depth - b.depth) || (b.len - a.len));
  return { strings, arrays: arrays.slice(0, limits.arrays), undefs: undefs.slice(0, limits.undef), bools: bools.slice(0, limits.bools), totals: { arrays: arrays.length, undefs: undefs.length, bools: bools.length } };
}

const tripled = (s: string) => [s, s, s].join(' ');
const longWord = (s: string) => { const base = s.replace(/\s+/g, '') || 'Word'; let o = base; while (o.length < 48) o += base; return o; };
function cloneItem(x: any, i: number) {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return x;
  const o = { ...x };
  for (const k of ['id', 'uid', 'key', 'uuid', 'time']) if (k in o) o[k] = typeof o[k] === 'number' ? o[k] + 100000 + i : String(o[k]) + '-v' + i;
  return o;
}
export function resize(arr: any[], n: number): any[] {
  if (n === 0) return [];
  if (n <= arr.length) return arr.slice(0, n);
  const out = arr.slice();
  for (let i = arr.length; i < n; i++) out.push(cloneItem(arr[i % arr.length], i));
  return out;
}
const samePath = (a: any[], b: any[]) => a.length === b.length && a.every((x, i) => x === b[i]);

export function applyTo(v: any, src: string, variant: Variant): any {
  let out = v;
  if (variant.str) out = mapTree(out, (x, path) => {
    const k = path[path.length - 1];
    if (typeof x === 'function') return x;
    if (k != null && isRefKey(k)) return x;
    if (typeof x === 'string' && (path.length === 0 ? isDisplayString(null, x) : isDisplayString(k, x))) return variant.str!(x);
    return undefined;
  });
  for (const at of [variant.at, ...(variant.more || [])]) {
    if (!at || at.src !== src) continue;
    // a prop the component was rendered without (it took its default): set it
    if (at.path.length === 1 && out && typeof out === 'object' && !Array.isArray(out) && !(at.path[0] in out)) {
      const nv = at.fn(undefined);
      if (nv !== undefined) out = { ...out, [at.path[0]]: nv };
    }
    out = mapTree(out, (x, path) => (samePath(path, at.path) ? (at.fn(x) === undefined ? UNDEF : at.fn(x)) : undefined));
  }
  return out;
}

// "bookingLink" -> "booking link", "attendee_list" -> "attendee list"
export const humanize = (k: unknown) => String(k).replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').toLowerCase().trim();

/** where a case sits in the battery: a section per property, rows and columns inside it */
export interface Place {
  section: string;
  /** a code name (prop) shown as is, or an i18n key with its values (a list is joined the language's way) */
  title: { text?: string; key?: string; vars?: Record<string, string | string[]> };
  /** said small beside the title, not in it («Color (with focused)» read as code): what the section's cases
   *  all have on to show its values */
  aside?: { key: string; vars?: Record<string, string | string[]> };
  row?: string;
  /** a column: a code name, an i18n key, or a prop and its value (`withDot: on`) */
  col: { text?: string; key?: string; prop?: string };
  /** the value the component's code defaults to */
  isDefault?: boolean;
}
export type Placed = Variant & { place: Place };

const STATE_COLS: { id: 'hover' | 'active' | 'focus'; key: string; label: string }[] = [
  // rest → hover → pressed → focus (EightShapes / Figma convention); disabled last, apart
  { id: 'hover', key: 'hover', label: 'hover' }, { id: 'active', key: 'pressed', label: 'pressed' }, { id: 'focus', key: 'focus', label: 'keyboard focus' },
];
const SCALE = ['3xs', '2xs', 'xxs', 'xs', 'sm', 'small', 'default', 'md', 'medium', 'base', 'lg', 'large', 'xl', '2xl', 'xxl', '3xl'];
const sizeRank = (x: string) => SCALE.indexOf(x.replace(/^icon-?/, '') || 'default');
const sizeKey = (x: string, i: number) => (/^icon/.test(x) ? 1000 : 0) + (sizeRank(x) >= 0 ? sizeRank(x) * 10 : 500 + i);
const cap = (k: string) => humanize(k).replace(/^./, (c) => c.toUpperCase());
const isDarkMoment = (m: Moment) => saysDark(m.htmlAttrs);

/** the page's own content for a slot no use in the app fills: the
 * same for every slot, by what its type accepts (text, else one element), never by its name */
export const SAMPLE_ATTR = 'data-prune-sample';
export function genericSample(accepts: 'text' | 'element'): unknown {
  // «Sample», not the Examples' «Text»: next to a label it reads as prune's, not the app's
  if (accepts === 'text') return t('battery.sampleText');
  const b = getBridge();
  if (!b) return undefined;
  const R = b.React;
  return R.createElement('svg', { width: '1em', height: '1em', viewBox: '0 0 16 16', 'aria-hidden': true, focusable: 'false', [SAMPLE_ATTR]: '' },
    R.createElement('circle', { cx: 8, cy: 8, r: 6, fill: 'currentColor' }));
}
/** a slot's sample: what another use in the app passes, else the page's own for what its type accepts */
export function sampleOf(o: { sample?: unknown; accepts?: 'text' | 'element' } | undefined): { value: unknown; generic: boolean } | null {
  if (!o) return null;
  if (o.sample !== undefined) return { value: o.sample, generic: false };
  if (!o.accepts) return null;
  const value = genericSample(o.accepts);
  return value === undefined ? null : { value, generic: true };
}
// The page's text:
// a slot of the opened use that holds written text (`children`, or a node prop of its type) shows the page's word
// instead, in every case made from that use; the app's text never stays on the page. Text inside an element the
// use wrote (a <span>…</span>) is the element's, and is kept; numbers are kept.
const written = (x: unknown): x is string => typeof x === 'string' && x.trim() !== '';
// one level of nesting counts (a `.map` inside the children)
const flat = (v: unknown[]): unknown[] => v.flatMap((x) => (Array.isArray(x) ? x : [x]));
const holdsText = (v: unknown) => written(v) || (Array.isArray(v) && flat(v).some(written));
/** the slots of the opened use that hold written text, by what they hold (never by the name) */
export function textSlotsOf(m: Moment): string[] {
  const props: Record<string, unknown> = m.props && typeof m.props === 'object' ? m.props : {};
  const opts = m.options || {};
  // `children` is React's own slot; the others are node props of the type
  const keys = new Set(['children', ...Object.keys(opts).filter((k) => opts[k].node)]);
  return [...keys].filter((k) => holdsText(props[k]));
}
/** a slot's content with its written text as one word: the first piece of text becomes `text`, the rest goes */
export function withText(v: unknown, text: string): unknown {
  if (written(v)) return text;
  if (!Array.isArray(v)) return v;
  const out: unknown[] = [];
  let at = -1, trailing = false;
  for (const x of flat(v)) {
    if (typeof x !== 'string') {
      // the space the text kept before what follows it («Hello 3»): kept
      if (at >= 0 && at === out.length - 1 && trailing) out[at] = out[at] + ' ';
      out.push(x);
      continue;
    }
    if (at >= 0) { if (x !== '') trailing = /\s$/.test(x); continue; }
    if (!written(x)) continue;
    // and the one after what comes before it
    at = out.length;
    out.push((out.length && /^\s/.test(x) ? ' ' : '') + text);
    trailing = /\s$/.test(x);
  }
  return out.length === 1 ? out[0] : out;
}
/** a slot's text as the app wrote it, for the playground's text field to start with:
 * its pieces of text and numbers in order, spaces collapsed; elements beside them (an icon) are not text */
export function slotText(v: unknown): string {
  const parts = Array.isArray(v) ? flat(v) : [v];
  return parts.filter((x) => typeof x === 'string' || typeof x === 'number').join('').replace(/\s+/g, ' ').trim();
}
const pageTexts = new Map<string, string>();
/** the word the page puts in the opened use's text slots (null: the app's own text, as captured) */
export function setPageText(momentId: string, text: string | null): void { if (text) pageTexts.set(momentId, text); else pageTexts.delete(momentId); }
// What the designer put in a text slot in the playground (its text, an icon of the app's), in every case made from the
// opened use, not only the main example (a page of variants that all showed
// the opened use's icon could not be read). Slots by the playground's content controls, never by name
const pageContents = new Map<string, Record<string, unknown>>();
/** the playground's content for the page's text slots, already made (prop → what the slot holds); null: none */
export function setPageContent(momentId: string, values: Record<string, unknown> | null): void {
  if (values && Object.keys(values).length) pageContents.set(momentId, values); else pageContents.delete(momentId);
}
/** the opened use's props as the page draws them: its text slots with the page's word, or with the playground's content */
export function pagePropsOf(m: Moment): any {
  const text = pageTexts.get(m.id);
  const content = pageContents.get(m.id);
  const props = m.props;
  if ((!text && !content) || !props || typeof props !== 'object') return props;
  let out = props;
  if (text) {
    const keys = textSlotsOf(m);
    if (keys.length) { out = { ...props }; for (const k of keys) out[k] = withText(out[k], text); }
  }
  if (content) {
    // a slot: React's `children`, a node prop of the type, or what the playground offers as one (the plan is made again
    // on every build, so a slot holding an icon may be a 'slot' control now and a 'content' one in the playground)
    const opts = m.options || {};
    const slots = new Set(['children', ...Object.keys(opts).filter((k) => opts[k].node), ...(m.play || []).filter((p) => p.kind === 'content' || p.kind === 'slot').map((p) => p.prop)]);
    for (const [k, v] of Object.entries(content)) {
      if (!slots.has(k)) continue;
      if (out === props) out = { ...props };
      out[k] = v;
    }
  }
  return out;
}
/** a text slot in the playground: its text, and an icon of the app's before it or in its place */
export interface ContentPick { text: string; mode: 'text' | 'iconText' | 'icon'; icon: number }
/** what a text slot holds for a content pick; `icon` is the element of the icon picked (none: text only) */
export function contentValue(c: ContentPick, icon: unknown): unknown {
  if (c.mode === 'text' || !icon) return c.text;
  if (c.mode === 'icon') return icon;
  return c.text ? [icon, c.text] : icon;
}

/** whether a slot has a sample, without making one */
export const hasSample = (o: { sample?: unknown; accepts?: 'text' | 'element' } | undefined) => !!o && (o.sample !== undefined || !!o.accepts);

export const MAX_CASES = 90;
const MAX_MAIN_VALUES = 12;
const MAX_VALUES = 16;
const MAX_FLIPS_UNTYPED = 6;
const MAIN = /^(color|variant|intent|tone|appearance|kind|severity|theme)$/;
type More = NonNullable<Variant['more']>;

// A case sets some props: the branch of the props type it falls in may forbid others this use passes
// (an icon and a dot can't go together), or narrow them to some values. Of the branches that admit the
// case, the one that clears the fewest props wins; those are cleared. A case no branch admits is not
// made (null).
export function fitBranch(branches: Branch[], props: Record<string, any>, sets: Record<string, any>): More | null {
  if (!branches.length) return [];
  const value = (k: string) => (k in sets ? sets[k] : props[k]);
  let best: string[] | null = null;
  for (const b of branches) {
    const only = b.only || {};
    if (Object.keys(sets).some((k) => sets[k] !== undefined && (b.never.includes(k) || (only[k] && !only[k].includes(sets[k]))))) continue;
    // props this use passes that the branch forbids, or narrows to other values, are cleared
    const clear = Object.keys(props).filter((k) => !(k in sets) && props[k] !== undefined && (b.never.includes(k) || (only[k] && !only[k].includes(props[k]))));
    // a required prop this use doesn't pass (it renders anyway) blocks only a branch of its own; one
    // every branch requires is not checked, unless the case clears it
    const needs = (k: string) => (k in sets && sets[k] === undefined) || clear.includes(k) || (value(k) === undefined && branches.some((o) => !o.required.includes(k)));
    if (b.required.some(needs)) continue;
    if (!best || clear.length < best.length) best = clear;
  }
  return best && best.map((k) => ({ src: 'props', path: [k], fn: () => undefined }));
}

/** why a prop the type declares gets no case; named in the battery's note, never dropped silently */
export type LeftReason = 'crossed' | 'cross-full' | 'cross-none' | 'reader' | 'behaviour' | 'unvaried' | 'standard' | 'library' | 'limit' | 'sample' | 'one-value' | 'no-sample' | 'no-branch' | 'starting' | 'data';
/** why a data state the render has is not a case (reason 'data'): drawn by a parent, set by something prune can't
 * set, a data library prune does not force, no query of its own in the cache, no data to empty, or the
 * component is already in that state (the main example is it) */
export type DataWhy = 'suspense' | 'boundary' | 'derived' | 'library' | 'no-query' | 'no-data' | 'already' | 'limit' | 'unread' | 'effects' | 'code';
export interface LeftOut { /** for reason 'data': the state and why */ state?: DataState['state']; why?: DataWhy; prop: string; /** the other prop of a cross (`crossed`, `cross-full`) */ other?: string; reason: LeftReason; lib?: string; values?: number; /** a standard prop the battery knows by name (`disabled`) */ named?: boolean
  /** the values not shown, when the options know them (`limit`): each missing value named on the page */ missing?: string[]
  /** `crossed`: the design props declared before this one, none crossed with it (only the first two are) */ partners?: string[]
  /** `crossed`: the first pair was not crossed either, the page being full */ full?: boolean }
/** what the checker said about every prop the type declares: names and kinds, never values */
export interface Declared { props: Record<string, { own: boolean; node: boolean; fn: boolean; object: boolean; values: number }>; left: Record<string, string> }

// The battery, ordered like a spec: the component as it is in the app; its main style prop (variant,
// color...) crossed with the states (rest, hover, pressed, focus, disabled); every other style prop,
// one row of values each, the default first; then its on/off props and its slots, each frame the other
// value of one prop. A budget of MAX_CASES cases: what does not fit is named (omitted), never dropped
// silently. Stress tests are not cases: see tests().
/** a control of the main example's playground: a design prop the page varies, with every value
 * it knows. `values` are the props' own values; a slot's are its content (the app's, or the page's sample) and none */
export interface PlayProp { prop: string; kind: 'values' | 'flag' | 'slot' | 'content'; values: unknown[]; /** the opened use's value (index in values) */ current: number; def?: unknown; generic?: boolean }

export function stageAPlan(m: Moment): { cases: Placed[]; omitted: LeftOut[]; play: PlayProp[] } {
  const V: Placed[] = [{ id: 'base', family: 'reference', label: 'reference', place: { section: 'reference', title: { key: 'battery.reference' }, col: {} } }];
  const omitted: LeftOut[] = [];
  const limit = (k: string, values?: number): LeftOut => { const e: LeftOut = values ? { prop: k, reason: 'limit', values } : { prop: k, reason: 'limit' }; omitted.push(e); return e; };
  const props = m.props && typeof m.props === 'object' ? m.props : {};
  const opts = m.options || {};
  const branches = m.branches || [];
  const fit = (sets: Record<string, any>) => fitBranch(branches, props, sets);
  let left = MAX_CASES;
  // what a design prop needs set to show (m.needs, found by what is seen): the prop and its value, and how the
  // block title says it (`loadingPosition · loading`, `color · variant: solid`)
  const needOf = (k: string) => { const n = m.needs && m.needs[k]; return n && n.prop !== k ? n : undefined; };
  // a need said in words: the prop alone when it is on or holds an element (an icon), else prop and value
  const bare = (n: { prop: string; value: unknown }) => n.value === true || (n.value !== null && typeof n.value === 'object');
  const needWord = (n: { prop: string; value: unknown }) => (bare(n) ? n.prop : `${n.prop}: ${String(n.value)}`);
  const needTitle = (k: string): Place['title'] => ({ text: k });
  // what it needs on, beside the title: the prop alone when it is on or holds an element, else prop and value
  const needAside = (k: string): { aside?: Place['aside'] } => { const n = needOf(k); return n ? { aside: bare(n) ? { key: 'battery.withNeed', vars: { need: n.prop } } : { key: 'battery.withNeedValue', vars: { need: n.prop, value: String(n.value) } } } : {}; };
  const isBool = (k: string) => opts[k].values.length > 0 && opts[k].values.every((x: any) => typeof x === 'boolean');
  // props with a list of values (variant, size, an icon name...); on/off props; node props (an icon, a dot)
  let styleKeys = Object.keys(opts).filter((k) => !NO_CASE.test(k) && !opts[k].node && !isBool(k) && opts[k].values.length > 1
    && (m.typed || opts[k].from === 'variants' || opts[k].from === 'union' || opts[k].from === 'seen' || k in props));
  // the main axis: a colour-like prop, the one with the most values (Button: color, not variant);
  // then sizes; then the rest in the code's order
  const rank = (k: string) => (MAIN.test(k) ? 0 : /size/i.test(k) ? 1 : 2);
  styleKeys.sort((a, b) => rank(a) - rank(b) || (rank(a) === 0 ? opts[b].values.length - opts[a].values.length : 0));
  const nodeKeys = Object.keys(opts).filter((k) => opts[k].node && !NO_CASE.test(k));
  // sizes from small to large (icon sizes after); anything else: the code's default first, then the
  // order the code declares them in
  const values = (k: string): any[] => {
    const d = opts[k].def; const vs: any[] = opts[k].values;
    if (/size/i.test(k) && vs.some((x) => sizeRank(String(x)) >= 0)) return vs.map((x, i) => ({ x, i })).sort((a, b) => sizeKey(String(a.x), a.i) - sizeKey(String(b.x), b.i)).map((o) => o.x);
    return d !== undefined && vs.includes(d) ? [d, ...vs.filter((x) => x !== d)] : vs;
  };
  // a list cut short, by the type (an icon list shows a sample) or by the budget
  const cut = (k: string, shown: number) => {
    const total = Math.max(opts[k].total || 0, opts[k].values.length);
    if (shown >= total) return;
    // a long list the battery samples on purpose (the values the page uses, then the first few): the others named
    // when the type reader read them (each missing value on its line)
    if (shown >= opts[k].values.length) {
      const rest = (opts[k].every || []).filter((x: any) => !opts[k].values.includes(x)).map(String);
      omitted.push({ prop: k, reason: 'sample', values: total - shown, ...(rest.length ? { missing: rest } : {}) });
    }
    else limit(k, total - shown).missing = values(k).slice(shown).map(String);
  };
  // on/off props: with the type, the ones it declares; without it, the ones this use passes and the
  // ones its code declares, plus disabled on a control that has it
  let flips: string[];
  let flipsAll: string[] | undefined;
  // React's uncontrolled form of a prop the page varies (`defaultChecked` next to `checked`, of the same kind of
  // value): the same look, set once. No block of its own; it goes back to its default with its prop (below) and
  // the page's end names it with that prop
  const starting = new Map<string, string>();
  // the kinds of value a prop takes: the type's values, else what the use passes
  const kinds = (k: string): string[] => (opts[k] && opts[k].values.length ? opts[k].values.map((v: any) => typeof v) : props[k] !== undefined ? [typeof props[k]] : []);
  // the pair, only when the prop has a case the type admits (else the start is all there is to vary)
  const pairUp = () => {
    for (const x of [...styleKeys, ...flips]) {
      const u = uncontrolledOf(x);
      if (u === x || starting.has(u) || !(u in opts || props[u] !== undefined)) continue;
      if (!kinds(u).some((t) => kinds(x).includes(t))) continue;
      const vals: any[] = opts[x] && opts[x].values.length ? opts[x].values : [true, false];
      if (!vals.some((v) => fit({ [x]: v }))) continue;
      starting.set(u, x);
    }
    for (const [u, x] of starting) omitted.push({ prop: u, other: x, reason: 'starting' });
    styleKeys = styleKeys.filter((k) => !starting.has(k));
    flips = flips.filter((k) => !starting.has(k));
  };
  if (m.typed) {
    flips = Object.keys(opts).filter((k) => isBool(k) && !NO_CASE.test(k));
    pairUp();
  }
  else {
    flips = Object.keys(props).filter((k) => typeof props[k] === 'boolean' && !NO_CASE.test(k));
    for (const k of Object.keys(opts)) if (opts[k].from === 'bool' && !(k in props) && !NO_CASE.test(k) && !flips.includes(k)) flips.push(k);
    // disabled on a control, unless the checker answered and the component has no `disabled` (a `div`
    // that wraps a field): there the case could never change anything
    if (m.interactive && !('disabled' in props) && !flips.includes('disabled') && (!m.declared || 'disabled' in m.declared.props)) flips.push('disabled');
    pairUp();
    // past the limit, no case: the playground still has them
    flipsAll = flips.slice();
    for (const k of flips.splice(MAX_FLIPS_UNTYPED)) limit(k);
  }
  if (!flipsAll) flipsAll = flips.slice();
  const main = styleKeys.find((k) => rank(k) === 0);
  const canDisable = flips.includes('disabled') && !props.disabled;
  const states: { id: string; key: string; label: string; interact?: 'hover' | 'focus' | 'active'; disabled?: boolean }[] = [{ id: 'rest', key: 'state.rest', label: 'rest' }];
  if (m.interactive) for (const st of STATE_COLS) states.push({ id: st.key, key: 'state.' + st.key, label: st.label, interact: st.id });
  if (canDisable) states.push({ id: 'disabled', key: 'state.disabled', label: 'disabled', disabled: true });

  if (main) {
    // the main prop crossed with the states, keeping room for the other props (at most two thirds)
    const all = values(main);
    const rows = Math.max(1, Math.min(MAX_MAIN_VALUES, all.length, Math.floor((left * 2) / 3 / states.length)));
    let shown = 0;
    // a need that is a state column itself (disabled) would make the rest column and that one the same: not set
    const need = needOf(main) && !(needOf(main)!.prop === 'disabled' && canDisable) ? needOf(main) : undefined;
    for (const val of all.slice(0, rows)) {
      shown++;
      for (const st of states) {
        const sets: Record<string, any> = { [main]: val, ...(need ? { [need.prop]: need.value } : {}), ...(st.disabled ? { disabled: true } : {}) };
        const clear = fit(sets);
        if (!clear) continue;
        left--;
        const isDef = val === opts[main].def;
        const more = [...(need ? [{ src: 'props', path: [need.prop], fn: () => need.value }] : []), ...(st.disabled ? [{ src: 'props', path: ['disabled'], fn: () => true }] : []), ...clear];
        V.push({ id: st.id === 'rest' ? `opt-${main}-${val}` : `opt-${main}-${val}-${st.id}`, family: 'style', label: st.id === 'rest' ? `${main} → ${val}` : `${main} → ${val} + ${st.label}`,
          caseKey: st.id === 'rest' ? 'case.propValue' : 'case.propValue_' + (st.id === 'disabled' ? 'disabled' : st.id), caseVars: { field: cap(main), value: String(val) },
          interact: st.interact, at: { src: 'props', path: [main], fn: () => val }, more: more.length ? more : undefined,
          // with no states to cross (not a control), the values go in a row like any other prop
          place: states.length > 1 ? { section: 'prop:' + main, title: needTitle(main), ...needAside(main), row: String(val), col: { key: st.key }, isDefault: isDef }
            : { section: 'prop:' + main, title: needTitle(main), ...needAside(main), col: { text: String(val) }, isDefault: isDef } });
      }
    }
    cut(main, shown);
  }
  if (!main && states.length > 1) {
    // no style prop to cross: the states of the component as it is (its rest is the reference)
    for (const st of states.slice(1)) {
      left--;
      V.push({ id: st.id === 'disabled' ? 'prop-disabled' : st.id, family: st.interact ? 'interaction' : 'state', label: st.label,
        caseKey: st.id === 'disabled' ? 'case.propOn' : 'case.' + st.id, caseVars: { field: cap('disabled') },
        interact: st.interact, at: st.disabled ? { src: 'props', path: ['disabled'], fn: () => true } : undefined,
        place: { section: 'states', title: { key: 'battery.states' }, col: { key: st.key } } });
    }
  }
  for (const k of styleKeys) {
    if (k === main) continue;
    if (left <= 0) { limit(k); continue; }
    let shown = 0;
    // a prop that only shows with another one on (found by what is seen: m.needs): every value with it on
    const need = needOf(k);
    for (const val of values(k).slice(0, Math.min(MAX_VALUES, left))) {
      shown++;
      const clear = fit(need ? { [k]: val, [need.prop]: need.value } : { [k]: val });
      if (!clear) continue;
      left--;
      const on: More = need ? [{ src: 'props', path: [need.prop], fn: () => need.value }] : [];
      V.push({ id: `opt-${k}-${val}`, family: 'style', label: need ? `${k} → ${val} + ${bare(need) ? need.prop : `${need.prop} → ${String(need.value)}`}` : `${k} → ${val}`, caseKey: 'case.propValue', caseVars: { field: cap(k), value: String(val) },
        at: { src: 'props', path: [k], fn: () => val }, more: clear.length || on.length ? [...on, ...clear] : undefined,
        place: { section: 'prop:' + k, title: needTitle(k), ...needAside(k), col: { text: String(val) }, isDefault: val === opts[k].def } });
    }
    cut(k, shown);
  }
  // on/off props, all in one section: each frame is the other value of one prop (the value as rendered
  // is the reference). `withDot?: true` has no false: its other value is "not set".
  const inStates = canDisable && states.some((s) => s.disabled);
  for (const k of flips) {
    if (k === 'disabled' && inStates) continue;
    if (left <= 0) { limit(k); continue; }
    const allowed: any[] = opts[k] ? opts[k].values : [true, false];
    const cur = props[k];
    const def = opts[k] && opts[k].def !== undefined ? opts[k].def : allowed.includes(false) ? false : undefined;
    // React's uncontrolled form (`defaultChecked` for `checked`, `defaultOpen` for `open`): the use sets the
    // starting value there, so that is what is drawn; the case sets the prop itself and leaves it out
    const uncontrolled = uncontrolledOf(k);
    // (the other cases put that start back to its default with its prop: then the case is the other value of the
    // default, the one no other case shows)
    const started = cur === undefined && typeof props[uncontrolled] === 'boolean' && !starting.has(uncontrolled) ? props[uncontrolled] : undefined;
    const shown = cur === undefined ? (started !== undefined ? started : def) : cur;
    const other = shown === true ? (allowed.includes(false) ? false : undefined) : true;
    const clear = fit({ [k]: other });
    if (!clear) continue;
    left--;
    const dropStart: More = started !== undefined || (cur === undefined && props[uncontrolled] !== undefined) ? [{ src: 'props', path: [uncontrolled], fn: () => undefined }] : [];
    V.push({ id: `prop-${k}`, family: 'state', label: `${k} → ${other}`, caseKey: other ? 'case.propOn' : 'case.propOff', caseVars: { field: cap(k) },
      at: { src: 'props', path: [k], fn: () => other }, more: clear.length || dropStart.length ? [...clear, ...dropStart] : undefined,
      place: { section: 'flags', title: { key: 'battery.flags' }, col: { prop: k, key: other === undefined ? 'battery.notSet' : other ? 'battery.on' : 'battery.off' }, isDefault: !!opts[k] && opts[k].def !== undefined && other === opts[k].def } });
  }
  // slots (an icon, a dot, a custom element), all in one section: the one this use passes, without it;
  // the one it leaves out, with what another use in the page passes, else with the page's own sample for what its
  // type accepts, like a story, said so on the case. A slot whose type takes neither text nor
  // one element has no case
  for (const k of nodeKeys) {
    const passed = props[k] != null;
    const sample = sampleOf(opts[k]);
    if (!passed && !sample) continue;
    if (left <= 0) { limit(k); continue; }
    const other = passed ? undefined : sample!.value;
    const clear = fit({ [k]: other });
    if (!clear) continue;
    left--;
    V.push({ id: `node-${k}`, family: 'optional', label: `${k} → ${passed ? 'not set' : 'set'}`, caseKey: passed ? 'case.propOff' : 'case.propOn', caseVars: { field: cap(k) },
      at: { src: 'props', path: [k], fn: () => other }, more: clear.length ? clear : undefined,
      place: { section: 'slots', title: { key: 'battery.slots' }, col: { prop: k, key: passed ? 'battery.notSet' : sample!.generic ? 'battery.setSample' : 'battery.set' } } });
  }
  // Two design props crossed in one grid, like Propstar or Ant Design's "Color & Variant":
  // the first two style props in the order the code declares them (rows:
  // the first, columns: the second), each cell setting both. Only with what is left of the budget after
  // every other case, and whole: when it doesn't fit there is no cross (each value already has its block)
  const declared = Object.keys(opts).filter((k) => styleKeys.includes(k));
  const [xa, xb] = declared;
  if (xa && xb) {
    // every value of both axes: whether the cross fits is decided on all of it
    const rowsV = values(xa), colsV = values(xb);
    const cells: Placed[] = [];
    // what either axis needs on to show (m.needs) is on in every cell
    let needs = [needOf(xa), needOf(xb)].filter((x): x is { prop: string; value: unknown } => !!x && x.prop !== xa && x.prop !== xb);
    // both axes need the same prop at different values: no value shows both, so neither is set
    if (needs.length === 2 && needs[0].prop === needs[1].prop && needs[0].value !== needs[1].value) needs = [];
    else if (needs.length === 2 && needs[0].prop === needs[1].prop) needs = [needs[0]];
    const onX: More = needs.map((n) => ({ src: 'props' as const, path: [n.prop], fn: () => n.value }));
    const needText = needs.map(needWord);
    for (const va of rowsV) for (const vb of colsV) {
      const clear = fit({ [xa]: va, [xb]: vb, ...Object.fromEntries(needs.map((n) => [n.prop, n.value])) });
      if (!clear) continue;
      cells.push({ id: `x-${xa}-${va}-${xb}-${vb}`, family: 'style', label: `${xa} → ${va} + ${xb} → ${vb}`, caseKey: 'case.cross', caseVars: { fieldA: cap(xa), valueA: String(va), fieldB: cap(xb), valueB: String(vb) },
        at: { src: 'props', path: [xa], fn: () => va }, more: [{ src: 'props', path: [xb], fn: () => vb }, ...onX, ...clear],
        place: { section: `cross:${xa}:${xb}`, title: { key: 'battery.titleCross', vars: { rows: xa, cols: xb } }, ...(needs.length ? { aside: { key: 'battery.withNeeds', vars: { needs: needText } } } : {}), row: String(va), col: { text: String(vb) } } });
    }
    // the page says which pair it crossed when another pair could have been (more than two design props), and
    // which it could not cross because the page is full
    if (cells.length > 1 && cells.length <= left) { left -= cells.length; V.push(...cells); }
    else if (cells.length > 1) omitted.push({ prop: xa, other: xb, reason: 'cross-full' });
    // the type allows at most one cell: no grid, said so, and whether it was none or one
    else omitted.push({ prop: xa, other: xb, reason: 'cross-none', values: cells.length });
    // every other pair of design props is a cross the page doesn't make: one
    // line per design prop past the first two, so each pair is named once; with the first pair left
    // out because the page is full, the others say the same
    const full = cells.length > 1 && !V.includes(cells[0]);
    for (let i = 2; i < declared.length; i++) omitted.push({ prop: declared[i], reason: 'crossed', partners: declared.slice(0, i), ...(full ? { full: true } : {}) });
  }
  // Every case starts from the component's defaults, not from the use that was opened:
  // a design prop the case doesn't set goes back to its default, so a value the
  // opened use passes can't cover the one the case shows (a `type` that wins over `color`). What it holds
  // and its other props stay as captured. The main example is the opened use as it is
  for (const v of V) {
    if (v.id === 'base') continue;
    const sets = new Set([v.at, ...(v.more || [])].filter(Boolean).map((c) => String(c!.path[0])));
    // only the design props the page varies (style props with values, on/off props): behaviour props
    // (asChild, handlers, refs) and the rest stay as captured
    const design = [...styleKeys, ...flips];
    const reset: More = [];
    const back: Record<string, any> = {};
    for (const k of design) {
      // and its uncontrolled form (`defaultChecked` for `checked`): a Switch the app starts on with it is drawn
      // like one it passes `checked` to
      for (const x of [k, ...[...starting].filter(([, p]) => p === k).map(([u]) => u)]) {
        if (sets.has(k) || sets.has(x) || !(x in props) || props[x] === undefined || x in back) continue;
        reset.push({ src: 'props', path: [x], fn: () => undefined });
        back[x] = undefined;
      }
    }
    if (!reset.length) continue;
    // the case with those props back to default must still be one the type admits
    const caseSets: Record<string, any> = { ...back };
    for (const c of [v.at, ...(v.more || [])]) if (c) { try { caseSets[String(c.path[0])] = c.fn(props[c.path[0] as string]); } catch { /* keep */ } }
    const extra = fit(caseSets);
    if (!extra) continue;
    for (const c of extra) if (!sets.has(String(c.path[0])) && !(String(c.path[0]) in back)) reset.push(c);
    if (!v.at) { const [first, ...rest] = reset; v.at = first; v.more = [...(v.more || []), ...rest]; }
    else v.more = [...(v.more || []), ...reset];
  }
  // the data states its render has: each a case as the opened use is, with only the data
  // changed; what can't be shown is named with why. After the reset above: the use's design props stay
  const data = dataPlan(m);
  V.push(...data.cases);
  // the playground: a control for every design prop the page varies (its blocks, its cross, the ones the page
  // has no room for and the slots with a sample), with every value known, starting at the opened use
  const play: PlayProp[] = [];
  const at = (vals: unknown[], v: unknown) => { const i = vals.findIndex((x) => x === v); return i; };
  for (const k of styleKeys) {
    const vals: unknown[] = [...values(k)];
    for (const x of opts[k].every || []) if (!vals.includes(x)) vals.push(x);
    const cur = props[k] !== undefined ? props[k] : opts[k].def;
    // a use that leaves it out and a type with no default: «not set» is a value of its own
    if (cur === undefined || !vals.includes(cur)) vals.unshift(cur === undefined ? undefined : cur);
    play.push({ prop: k, kind: 'values', values: vals, current: at(vals, cur), def: opts[k].def });
  }
  for (const k of flipsAll) {
    const allowed: unknown[] = opts[k] && opts[k].values.length ? [...opts[k].values] : [true, false];
    const def = opts[k] && opts[k].def !== undefined ? opts[k].def : allowed.includes(false) ? false : undefined;
    const cur = props[k] !== undefined ? props[k] : def;
    const vals: unknown[] = [...allowed.filter((x) => x === true), ...allowed.filter((x) => x === false)];
    if (!vals.includes(false) || !vals.includes(cur)) vals.push(undefined);
    play.push({ prop: k, kind: 'flag', values: vals, current: Math.max(0, at(vals, vals.includes(cur) ? cur : undefined)), def });
  }
  // a slot with written text: its text and an icon of the app's, edited in the playground
  const texts = textSlotsOf(m);
  for (const k of texts) play.push({ prop: k, kind: 'content', values: [], current: 0 });
  for (const k of nodeKeys) {
    if (texts.includes(k)) continue;
    const passed = props[k] != null;
    const sample = sampleOf(opts[k]);
    if (!passed && !sample) continue;
    const vals = [passed ? props[k] : sample!.value, undefined];
    play.push({ prop: k, kind: 'slot', values: vals, current: passed ? 0 : 1, generic: !passed && sample!.generic });
  }
  return { cases: V, omitted: [...omitted, ...leftOut(m, V, omitted), ...data.left], play };
}

const MAX_DATA_CASES = 6;
const getPath = (v: any, path: (string | number)[]) => path.reduce((o, k) => (o != null && typeof o === 'object' ? o[k] : undefined), v);
/** the error a data state shows: the component draws its own error screen, with this message where it shows one */
export const PRUNE_ERROR = Symbol.for('prune.sampleError');
export const sampleError = (): Error => Object.assign(new Error(t('battery.data.sampleError')), { [PRUNE_ERROR]: true });

// A case per data state the render branches on (server/states.mjs, read by the checker), forced only in the
// replica: a prop's value, the replica's own copy of the query cache, or a child that throws inside an error
// boundary. Nothing is made up: a state with no branch in the render is not found, and one prune can't set is
// named (LeftOut, reason 'data'), never dropped.
export function dataPlan(m: Moment): { cases: Placed[]; left: LeftOut[] } {
  const cases: Placed[] = [];
  const left: LeftOut[] = [];
  const props = m.props && typeof m.props === 'object' ? m.props : {};
  const ids = new Set<string>();
  const place = (state: DataState['state']): Place => ({ section: 'data', title: { key: 'battery.data.title' }, col: { key: 'battery.data.' + state } });
  const add = (state: DataState['state'], v: Omit<Placed, 'id' | 'family' | 'label' | 'place' | 'caseKey'>) => {
    if (cases.length >= MAX_DATA_CASES) { named(state, 'limit'); return; }
    let id = 'data-' + state; for (let i = 2; ids.has(id); i++) id = `data-${state}-${i}`;
    ids.add(id);
    cases.push({ id, family: 'state', label: 'data → ' + state, caseKey: 'battery.data.' + state, dataCase: true, ...v, place: place(state) } as Placed);
  };
  const named = (state: DataState['state'], why: DataWhy) => { if (!left.some((x) => x.state === state && x.why === why)) left.push({ prop: state, state, why, reason: 'data' }); };
  // the server could not read all of the render (too long, or it failed): said once, not taken for "no states"
  if (m.statesUnread) left.push({ prop: '', why: 'unread', reason: 'data' });
  // a library's component (MUI's, Ant Design's: only its types are read) or a class: only its props' cases show its
  // states (a `loading` boolean, a `status: 'error'`), and the page says so
  // Only when this use hands it a list (an Autocomplete's options, a Steps' items): data it may draw empty, loading or
  // failed. A Button or a Tag gets no line (a warning about something nobody expects there is noise). An
  // error boundary's error is drawn: the line would say the opposite
  const takesList = Object.entries(props).some(([k, v]) => k !== 'children' && Array.isArray(v));
  if (m.statesNotRead && !m.errorBoundary && takesList) left.push({ prop: '', why: 'code', reason: 'data' });
  // an error boundary: a child that throws makes it draw what it draws then
  if (m.errorBoundary === 'render') add('error', { throwInside: true });
  else if (m.errorBoundary === 'effects') named('error', 'effects');
  const qc = queryClientIn((m.contexts || []).map((c) => c.value));
  const own = m.ownQueryHashes || [];
  for (const s of m.dataStates || []) {
    if (s.source === 'other') continue;
    if (s.source === 'parent') { named(s.state, s.by === 'suspense' ? 'suspense' : 'boundary'); continue; }
    if (s.source === 'query') {
      if (s.lib !== 'tanstack') { named(s.state, 'library'); continue; }
      if (!qc || !own.length) { named(s.state, 'no-query'); continue; }
      if (s.state === 'loading' || s.state === 'error') {
        if (!cases.some((c) => c.query && c.query.state === s.state)) add(s.state, { query: { hashes: own, state: s.state } });
        continue;
      }
      // empty: the list at that path, in each of its own queries that has one
      const snap = snapshotOf(qc).filter((q: any) => own.includes(q.queryHash));
      const lists = snap.filter((q: any) => Array.isArray(getPath(q.state.data, s.path || [])));
      if (!lists.length) { named('empty', 'no-data'); continue; }
      const full = lists.filter((q: any) => getPath(q.state.data, s.path || []).length > 0);
      if (!full.length) { named('empty', 'already'); continue; }
      const [first, ...rest] = full.map((q: any) => ({ src: 'cache:' + q.queryHash, path: (s.path || []) as (string | number)[], fn: () => [] }));
      add('empty', { at: first, more: rest.length ? rest : undefined });
      continue;
    }
    // a prop
    const path = (s.path || []) as (string | number)[];
    const v = getPath(props, path);
    if (s.state === 'empty') {
      if (!Array.isArray(v)) named('empty', 'no-data');
      else if (!v.length) named('empty', 'already');
      else add('empty', { at: { src: 'props', path, fn: () => [] } });
    } else if (s.state === 'error') {
      if (v) named('error', 'already');
      else add('error', { at: { src: 'props', path, fn: () => sampleError() } });
    }
  }
  // a list computed from something prune can't set is named only when no case of that state was made (a table's own
  // `data.length` and its selection's `selected.length` are both "empty": the first one already shows it)
  for (const s of m.dataStates || []) if (s.source === 'other' && !cases.some((c) => c.id === 'data-' + s.state || c.id.startsWith('data-' + s.state + '-'))) named(s.state, 'derived');
  // loading, empty, error: the order a screen goes through
  const ORDER = ['loading', 'empty', 'error'];
  const rank = (c: Placed) => ORDER.indexOf(String(c.id).replace(/^data-/, '').replace(/-\d+$/, ''));
  cases.sort((a, b) => rank(a) - rank(b));
  return { cases, left };
}
export function stageA(m: Moment): Placed[] {
  const { cases, omitted, play } = stageAPlan(m);
  m.omitted = omitted;
  m.play = play;
  return cases;
}

/** the main example with the playground's picks (prop → index of its value) on top of the opened use. The designer's
 * picks are never cleared: what the type's branch forbids with them is cleared from what the use passes (`cleared`,
 * shown on those controls). Null when no branch of the type admits the picks together */
export function playCase(m: Moment, picks: Record<string, number>, content: Record<string, ContentPick> = {}, icons: unknown[] = []): { variant: Variant; cleared: string[] } | null {
  const props = m.props && typeof m.props === 'object' ? m.props : {};
  const sets: Record<string, unknown> = {};
  for (const [k, i] of Object.entries(picks)) {
    const p = (m.play || []).find((x) => x.prop === k);
    if (p && p.kind !== 'content' && i >= 0 && i < p.values.length) sets[k] = p.values[i];
    // a node prop's options go on with the app's icons, where the playground offers them
    else if (p && p.kind === 'slot' && i >= p.values.length && icons[i - p.values.length] !== undefined) sets[k] = icons[i - p.values.length];
  }
  for (const [k, c] of Object.entries(content)) {
    const p = (m.play || []).find((x) => x.prop === k);
    if (p && p.kind === 'content') sets[k] = contentValue(c, icons[c.icon]);
  }
  const clear = fitBranch(m.branches || [], props, sets);
  if (!clear) return null;
  const changes: More = Object.entries(sets).map(([k, v]) => ({ src: 'props', path: [k], fn: () => v }));
  // React's uncontrolled form of a prop set here (`defaultChecked` for `checked`) would fight it: left out
  for (const k of Object.keys(sets)) { const u = uncontrolledOf(k); if (u !== k && props[u] !== undefined && !(u in sets)) changes.push({ src: 'props', path: [u], fn: () => undefined }); }
  changes.push(...clear);
  const [first, ...rest] = changes;
  return { variant: { id: 'play', family: 'reference', label: 'playground', at: first, more: rest.length ? rest : undefined }, cleared: clear.map((c) => String(c.path[0])) };
}

// Every prop the type declares that got no case, with why: what the checker set aside (inherited, the
// element's own attributes), what the battery doesn't vary (behaviour, functions, objects, free text),
// and what it couldn't (one value, a slot with no example in the page, no branch of the type admits it).
export function leftOut(m: Moment, cases: Placed[], already: LeftOut[]): LeftOut[] {
  const d = m.declared;
  if (!d) return [];
  const opts = m.options || {};
  const tried = new Set<string>();
  for (const v of cases) {
    if (v.at && v.at.src === 'props') tried.add(String(v.at.path[0]));
    for (const x of v.more || []) if (x.src === 'props' && x.fn && x.fn(undefined) !== undefined) tried.add(String(x.path[0]));
  }
  // a cross line is about a pair, not the prop: the prop still gets its own reason
  const named = new Set(already.filter((x) => !x.reason.startsWith('cross')).map((x) => x.prop));
  const out: LeftOut[] = [];
  const add = (prop: string, reason: LeftReason, lib?: string) => { if (!tried.has(prop) && !named.has(prop)) { named.add(prop); out.push(lib ? { prop, reason, lib } : { prop, reason }); } };
  for (const [k, p] of Object.entries(d.props)) {
    const o = opts[k];
    if (o) {
      if (NO_CASE.test(k)) add(k, 'behaviour');
      else if (o.node && !hasSample(o)) add(k, 'no-sample');
      else if (!o.node && o.values.length <= 1) add(k, 'one-value');
      // a branch of the type refused every value; without the type (set aside) there are no branches
      else if (m.typed && (m.branches || []).length) add(k, 'no-branch');
      else add(k, 'unvaried');
    } else if (!p.own) { add(k, 'standard'); const x = out.find((o) => o.prop === k); if (x) x.named = true; }
    // functions and React's own conventions (handlers, refs, data-/aria-, as/asChild): what the component does, not how it looks
    else if (p.fn || BEHAVIOUR.test(k)) add(k, 'behaviour');
    else if (p.node) add(k, 'no-sample');
    // free text, numbers and data: content, tried with the stress tests
    else add(k, 'unvaried');
  }
  for (const [k, r] of Object.entries(d.left)) {
    if (r.startsWith('library:')) add(k, 'library', r.slice(8));
    // left out by the type reader, past its cap of props (server/props.mjs), not by the page's budget
    else if (r === 'limit') add(k, 'reader');
    // declared by the component itself: children is content; ref, key, className and style are not looks
    else if (r === 'content') add(k, 'unvaried');
    else if (r === 'behaviour') add(k, 'behaviour');
    // className and style: the caller's own styling, not a look of the component
    else if (r === 'styling') add(k, 'unvaried');
    // React's and the DOM's own: the element's HTML attributes
    else add(k, 'standard');
  }
  return out;
}

/** Stress tests the designer applies to a case of their choice: long text, a long word, counts, an
 * empty optional field, a narrow width, the other theme. */
export function tests(m: Moment): Variant[] {
  const ax = axes(m, { arrays: 1, undef: 1, bools: 0 });
  const T: Variant[] = [];
  if (ax.strings) {
    T.push({ id: 'text-x3', family: 'text', label: 'text ×3', caseKey: 'test.longText', str: tripled, i18n: true });
    T.push({ id: 'long-word', family: 'text', label: 'long word', caseKey: 'test.longWord', str: longWord, i18n: true });
  }
  const a = ax.arrays[0];
  if (a) {
    // the prop's own name, as the sections show it ("bookings: 50")
    const field = String(a.path.filter((x: unknown) => typeof x === 'string').slice(-1)[0] || 'items');
    for (const n of [0, 50]) T.push({ id: `count-${n}`, family: 'count', label: `${a.path.join('.')} → ${n}`, caseKey: n === 0 ? 'case.count0' : 'case.count50', caseVars: { field }, at: { src: a.src, path: a.path, fn: (v) => resize(v, n) } });
  }
  const u = ax.undefs[0];
  if (u) T.push({ id: 'optional-empty', family: 'optional', label: `${u.path.join('.')} → undefined`, caseKey: 'case.optionalEmpty', caseVars: { field: String(u.path[u.path.length - 1]) }, at: { src: u.src, path: u.path, fn: () => UNDEF } });
  // a component already 400 px wide or less shows nothing new at 375
  if (!m.rootRegion || m.rootRegion.width > 400) T.push({ id: 'width-375', family: 'width', label: 'width 375', caseKey: 'case.width', caseVars: { width: 375 }, width: 375 });
  T.push(isDarkMoment(m) ? { id: 'light', family: 'theme', label: 'light theme', caseKey: 'case.light', light: true } : { id: 'dark', family: 'theme', label: 'dark theme', caseKey: 'case.dark', dark: true });
  return T;
}

/** a case with stress tests on top: their text changes, data changes, width and theme add up */
export function compose(v: Variant, extra: Variant[]): Variant {
  if (!extra.length) return v;
  const strs = [v.str, ...extra.map((x) => x.str)].filter(Boolean) as ((s: string) => string)[];
  const ats = [v.at, ...(v.more || []), ...extra.flatMap((x) => [x.at, ...(x.more || [])])].filter(Boolean) as NonNullable<Variant['at']>[];
  const w = extra.find((x) => x.width);
  return {
    ...v, id: [v.id, ...extra.map((x) => x.id)].join('+'), label: [v.label, ...extra.map((x) => x.label)].join(' + '),
    str: strs.length ? (s: string) => strs.reduce((acc, f) => f(acc), s) : undefined, i18n: v.i18n || extra.some((x) => x.i18n),
    at: ats[0], more: ats.slice(1), width: w ? w.width : v.width, dark: v.dark || extra.some((x) => x.dark), light: v.light || extra.some((x) => x.light),
  };
}

// The plain generator: every axis on its own.
export function spike(m: Moment): Variant[] {
  const ax = axes(m);
  const V: Variant[] = [{ id: 'base', family: 'reference', label: 'replica' }];
  V.push({ id: 'text-x3', family: 'text', label: 'text ×3', str: tripled, i18n: true });
  V.push({ id: 'long-word', family: 'text', label: 'long word, no spaces', str: longWord, i18n: false });
  ax.arrays.forEach((a, j) => { for (const n of [0, 1, 50]) V.push({ id: `array${j}-${n}`, family: 'count', label: `${a.src.split(':')[0]}.${a.path.join('.')} → ${n}`, at: { src: a.src, path: a.path, fn: (v) => resize(v, n) } }); });
  ax.undefs.forEach((u, j) => V.push({ id: `undef${j}`, family: 'optional', label: `${u.src.split(':')[0]}.${u.path.join('.')} → undefined`, at: { src: u.src, path: u.path, fn: () => UNDEF } }));
  ax.bools.forEach((b, j) => V.push({ id: `bool${j}`, family: 'other', label: `${b.src.split(':')[0]}.${b.path.join('.')} → ${!b.value}`, at: { src: b.src, path: b.path, fn: (v) => !v } }));
  V.push({ id: 'dark', family: 'theme', label: 'dark mode', dark: true });
  V.push({ id: 'width-320', family: 'width', label: 'width 320', width: 320 });
  V.push({ id: 'base-320', family: 'reference', label: 'replica 320 (reference)', width: 320, ref: true });
  V.push({ id: 'long-320', family: 'width', label: 'long word + 320', str: longWord, width: 320 });
  V.push({ id: 'focus', family: 'other', label: 'focus on the first control', focusFirst: true });
  return V;
}
