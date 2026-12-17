// The only module that touches React internals: fibers, the hooks dispatcher, the owner, roots and
// ReactDOM.createPortal. Everything else in prune goes through this API. Development builds of React 18
// (18.2, 18.3) and 19: where the two differ (the internals' names, where an element's source is kept),
// the difference is handled here and nowhere else.
/* eslint-disable @typescript-eslint/no-explicit-any */

export type Fiber = any;
export type FiberRoot = any;

export interface Bridge {
  React: any;
  ReactDOM: any;
  ReactDOMClient: any;
  version: string;
}

export const TAG = {
  Fn: 0, Class: 1, HostRoot: 3, Portal: 4, Host: 5, Text: 6, Ctx: 10, Fwd: 11, Memo: 14, SMemo: 15,
  Hoistable: 26, Singleton: 27,
} as const;
const HOOK_TAGS = new Set<number>([TAG.Fn, TAG.Fwd, TAG.SMemo]);
const COMPONENT_TAGS = new Set<number>([TAG.Fn, TAG.Class, TAG.Fwd, TAG.Memo, TAG.SMemo]);

export function getBridge(win: Window = window): Bridge | null {
  const b = (win as any).__pruneBridge;
  if (!b || !b.React || !b.ReactDOM || !b.ReactDOMClient) return null;
  return b as Bridge;
}

// The React versions prune was measured on: stable releases by minor, and a canary
// only by its exact build. Each Next release pins its own canary for the App Router; the one measured is
// Next 14.2.x's, and the one Next 16.4 pins for its App Router.
// Another canary or experimental build is another React until it is measured.
export const VERIFIED = ['18.2', '18.3', '19.0', '19.1', '19.2', '19.3'];
export const VERIFIED_CANARIES = ['18.3.0-canary-178c267a4e-20241218', '19.3.0-canary-278794d7-20261002'];
export function supportedVersion(version: string): boolean {
  if (VERIFIED_CANARIES.includes(version)) return true;
  const m = /^(\d+\.\d+)\.\d+$/.exec(version);
  return !!m && VERIFIED.includes(m[1]);
}

// The two slots prune needs, wherever this React keeps them: the hooks dispatcher (a holder object and
// the key it is under) and the component being rendered (its owner, in development).
// React 19: `__CLIENT_INTERNALS…`, `H` and `A.getOwner()`. React 18: `__SECRET_INTERNALS…`,
// `ReactCurrentDispatcher.current` and `ReactCurrentOwner.current`.
interface Slots { holder: any; key: string; /** React 19: where the JSX factory asks who is rendering (`A`) */ ownerKey?: string; owner(): Fiber | null; /** React 18: the component stack of the fiber React is working on (rendering or committing) */ currentStack(): string }
function slotsOf(b: Bridge): Slots | null {
  const r19 = b.React && b.React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
  if (r19 && typeof r19 === 'object' && 'H' in r19) {
    return { holder: r19, key: 'H', ownerKey: 'A', owner: () => (r19.A && typeof r19.A.getOwner === 'function' ? r19.A.getOwner() : null), currentStack: () => '' };
  }
  const r18 = b.React && b.React.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED;
  // (ReactDebugCurrentFrame too: it says which fiber an error of a replica's effect came from)
  if (r18 && r18.ReactCurrentDispatcher && 'current' in r18.ReactCurrentDispatcher && r18.ReactCurrentOwner && r18.ReactDebugCurrentFrame) {
    const frame = r18.ReactDebugCurrentFrame;
    return {
      holder: r18.ReactCurrentDispatcher, key: 'current', owner: () => r18.ReactCurrentOwner.current || null,
      currentStack: () => { try { return frame && typeof frame.getCurrentStack === 'function' ? String(frame.getCurrentStack() || '') : ''; } catch { return ''; } },
    };
  }
  return null;
}

/** What prune needs of the app's React and is missing (empty: it can run). By what the React has, not
 * only by its number: a verified version whose internals are not where prune looks does not run. */
export function missingFor(b: Bridge | null): string[] {
  if (!b) return ['bridge'];
  const out: string[] = [];
  if (!supportedVersion(String(b.version || ''))) out.push('version');
  if (!slotsOf(b)) out.push('internals');
  if (!b.ReactDOMClient || typeof b.ReactDOMClient.createRoot !== 'function') out.push('createRoot');
  if (!b.ReactDOM || typeof b.ReactDOM.createPortal !== 'function') out.push('createPortal');
  return out;
}

// ------------------------------------------------------------------ fibers and roots

export function fiberOfNode(node: Node | null): Fiber | null {
  for (let el: any = node; el; el = el.parentNode || (el as any).host) {
    const k = Object.keys(el).find((key) => key.startsWith('__reactFiber$'));
    if (k) return el[k];
  }
  return null;
}

export function isPruneRoot(r: FiberRoot): boolean {
  return !!(r && r.__pruneRoot);
}

/** whether a node was drawn by a root prune marked (a replica's), not by the app: its own fiber's root says */
export function drawnByPrune(node: Node): boolean {
  if (!node || typeof node !== 'object') return false;
  const k = Object.keys(node).find((key) => key.startsWith('__reactFiber$'));
  const f = k ? (node as any)[k] : null;
  const r = f ? rootOfFiber(f) : null;
  return !!r && isPruneRoot(r);
}

export function markPruneRoot(root: any): void {
  // createRoot returns a ReactDOMRoot whose _internalRoot is the FiberRoot
  if (root && root._internalRoot) root._internalRoot.__pruneRoot = true;
}

function rootOfFiber(f: Fiber): FiberRoot | null {
  let top = f;
  while (top.return) top = top.return;
  return top.tag === TAG.HostRoot ? top.stateNode : null;
}

export function appRoots(doc: Document = document): FiberRoot[] {
  const roots = new Set<FiberRoot>();
  const candidates = [doc.documentElement, doc.body, ...Array.from(doc.body ? doc.body.children : []), doc.getElementById('__next')];
  for (const el of candidates) {
    if (!el) continue;
    const k = Object.keys(el).find((key) => key.startsWith('__reactContainer$') || key.startsWith('__reactFiber$'));
    if (!k) continue;
    const f = (el as any)[k];
    const r = f && (f.stateNode && f.stateNode.current ? f.stateNode : rootOfFiber(f));
    if (r && !isPruneRoot(r)) roots.add(r);
  }
  return [...roots];
}

export function walk(f: Fiber, fn: (x: Fiber) => boolean | void): void {
  const stack = [f];
  while (stack.length) {
    const x = stack.pop();
    if (fn(x) === false) continue;
    const kids: Fiber[] = [];
    for (let c = x.child; c; c = c.sibling) kids.push(c);
    for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i]);
  }
}

// The current version of a fiber is the one reachable from root.current. Walking .return is not
// enough: the stale alternate's .return can point into the current tree.
export function currentOf(f: Fiber, doc: Document = document): Fiber {
  const root = rootOfFiber(f) || rootOfFiber(f.alternate || f);
  const roots = root ? [root] : appRoots(doc);
  const set = new Set<Fiber>();
  for (const r of roots) walk(r.current, (x) => { set.add(x); });
  if (set.has(f)) return f;
  if (f.alternate && set.has(f.alternate)) return f.alternate;
  return f;
}

export function nameOfType(t: any): string {
  if (!t) return '';
  if (typeof t === 'string') return t;
  if (typeof t === 'function') return t.displayName || t.name || 'Anonymous';
  if (typeof t === 'object') {
    return t.displayName || (t.render && (t.render.displayName || t.render.name)) || (t.type && nameOfType(t.type))
      || (t._payload && t._payload.value && nameOfType(t._payload.value)) || '';
  }
  return '';
}

export function nameOf(f: Fiber): string {
  if (f.tag === TAG.Ctx) return 'Context:' + ((f.type && (f.type.displayName || (f.type._context && f.type._context.displayName))) || '?');
  // a lazy wrapper in elementType has no name until resolved: fall back to the resolved type
  return nameOfType(f.elementType) || nameOfType(f.type);
}

export const isComponent = (f: Fiber): boolean => COMPONENT_TAGS.has(f.tag);
/** a class component React treats as an error boundary: it draws something of its own when a child throws */
/** 'render' when it draws its fallback from getDerivedStateFromError (during render); 'effects' when only
 *  componentDidCatch sets it (code that runs after drawing, which a replica does not run); null otherwise */
export const errorBoundaryKind = (f: Fiber): 'render' | 'effects' | null => {
  if (f.tag !== TAG.Class || !f.type) return null;
  if (typeof f.type.getDerivedStateFromError === 'function') return 'render';
  return f.type.prototype && typeof f.type.prototype.componentDidCatch === 'function' ? 'effects' : null;
};
export const isHost = (f: Fiber): boolean => f.tag === TAG.Host || f.tag === TAG.Text || f.tag === TAG.Hoistable || f.tag === TAG.Singleton;

// A line of a stack that is a frame: Chrome's `    at fn (url:1:2)`, Safari's and Firefox's `fn@url:1:2`
// (the message line on top, and native frames with no place, are not)
export const isFrameLine = (l: string): boolean => /^\s*at /.test(l) || /@\S+:\d+:\d+\s*$/.test(l);

// The stack frame of a component's own render: React 19 (dev) records on every element the stack
// where it was created (_debugStack). An element whose owner is the component was created inside its
// render, so the frame right after the JSX factory points into the component's definition.
export function definitionFramesOf(component: Fiber): string[] {
  const owners = new Set([component, component.alternate].filter(Boolean));
  let found: string[] | null = null;
  // an element it got through its props and cloned (`render={<a/>}`, `asChild`) keeps the stack of the JSX that
  // wrote it, elsewhere: it says nothing of where this component is defined
  // (React 19: only the other props; a clone of `children` (asChild) still points at the line that wrote it, which
  // the gate's first step reads)
  const given = passedChildrenOf(component, { children: false, others: true });
  let onlyGiven = false, dropped = false;
  // the component's own lines in the stack of an element it wrote; null when there is none, or when the engine
  // dropped the component's frame: Safari runs `return <div …/>` as a proper tail call in a module, so nothing is left
  // between the JSX factory and React's bottom frame
  const framesIn = (st: any): string[] | null => {
    if (!st || !st.stack || /UnknownOwner/.test(String(st.stack))) return null;
    const lines = String(st.stack).split('\n').filter(isFrameLine);
    // up to React's own bottom frame: a component that renders through a library hook (Base UI's
    // useRender) is a few frames down
    const end = lines.findIndex((l) => /react_stack_bottom_frame|renderWithHooks/.test(l));
    if (end === 1) { dropped = true; return null; }
    return lines.length > 1 ? lines.slice(1, end > 1 ? end : 8) : null;
  };
  walk(component, (x) => {
    if (found) return false;
    if (x !== component && owners.has(x._debugOwner) && x._debugStack && x._debugStack.stack && cameFrom(x, given)) { onlyGiven = true; return x === component || !isComponent(x); }
    if (x !== component && owners.has(x._debugOwner)) {
      // past React's owner-stack limit the stack is a placeholder ("at UnknownOwner"): keep looking
      found = framesIn(x._debugStack);
      // only the element the component returns loses its frame: one it wrote inside it (its content, an icon in a
      // prop) was made before the return, and keeps it
      if (!found && dropped) for (const e of elementsIn(x.memoizedProps)) if (owners.has(e._owner) && !given.stacks.has(e._debugStack) && (found = framesIn(e._debugStack))) break;
      if (found) return false;
    }
    // do not look inside other components' renders
    return x === component || !isComponent(x);
  });
  if (found) return found;
  // nothing else it wrote says it: its own function, called as for React 18, gives the frame
  if (dropped) { const own = frameOfCall(component); return own ? [own] : []; }
  // all it wrote was what it got (a Base UI Button with `render`): its own function, called, says where it is
  if (onlyGiven && !keepsNoStacks(component)) { const own = frameOfCall(component); return own ? [own] : []; }
  // React 18 keeps no stacks: the component's own function, called the way React 18 builds its component
  // stacks, and else where an element it wrote was written (its `_debugSource`)
  // (both when there are: the second names the file on disk and the line, the first tells a library's code,
  // which has no `_debugSource`, even from a bundle with no map to fetch: webpack's eval'd modules)
  if (keepsNoStacks(component)) {
    const out: string[] = [];
    // an element it got as children and cloned (Radix's Slot with `asChild`) keeps the `_source` of the JSX
    // that wrote it, elsewhere: it says nothing of where this component is defined
    const passed = passedChildrenOf(component, { others: true });
    let src: string | null = null;
    walk(component, (x) => {
      if (src) return false;
      if (x !== component && owners.has(x._debugOwner) && !cameFrom(x, passed)) src = sourceFrame(x._debugSource, nameOf(component));
      return x === component || !isComponent(x);
    });
    if (src) out.push(src);
    // the call only when the component wrote nothing with a source (a library's code): it runs app code
    const own = src ? null : frameOfCall(component);
    if (own) out.push(own);
    return out;
  }
  // React 19 with nothing to read: every element it wrote carries React's placeholder (a busy page, past React's
  // owner-stack limit), or it wrote none of its own (a `memo` renders the component it wraps, written by the memo's
  // owner). Its own function, called as for React 18, says where it is: a library's code or the app's (a bar of
  // a chart opened recharts' `Rectangle` and `Bar`, taken for the app's because no file was found)
  const own = frameOfCall(component);
  return own ? [own] : [];
}

// Where a component is rendered: the stack recorded on its own element points at the line of its
// owner's code that wrote `<Badge …>`. Empty past React's owner-stack limit. React 18: the element's
// `_debugSource`, the same line.
export function callerFramesOf(f: Fiber): string[] {
  const st = f._debugStack && f._debugStack.stack ? String(f._debugStack.stack) : '';
  if (!st) { const src = keepsNoStacks(f) ? sourceFrame(f._debugSource, f._debugOwner ? nameOf(f._debugOwner) : '') : null; return src ? [src] : []; }
  if (/UnknownOwner/.test(st)) return [];
  const lines = st.split('\n').filter(isFrameLine);
  const end = lines.findIndex((l) => /react_stack_bottom_frame|renderWithHooks/.test(l));
  return lines.slice(1, end > 1 ? end : 6);
}
// The line of `owner`'s code that wrote what a DOM node belongs to: from the node up, the first fiber
// `owner` created (the `<h1>` itself, or the library `<Typography>` that draws it), and the stack recorded
// on its element. Empty when none is found or past React's owner-stack limit.
export function framesWrittenBy(node: Node, owner: Fiber): string[] {
  const owners = new Set([owner, owner.alternate].filter(Boolean));
  let f: Fiber | null = fiberOfNode(node);
  for (let n = 0; f && n < 200; n++, f = f.return) if (owners.has(f._debugOwner)) return callerFramesOf(f);
  return [];
}

/** The element `owner` returned, when the engine dropped the line that wrote it (Safari's tail calls, see
 *  definitionFramesOf) and the node belongs to it: its tag as JSX writes it. Null when its line is known, or when
 *  nothing tells it is the returned one. */
export function returnedWithoutLine(node: Node, owner: Fiber): string | null {
  const owners = new Set([owner, owner.alternate].filter(Boolean));
  let f: Fiber | null = fiberOfNode(node);
  for (let n = 0; f && n < 200; n++, f = f.return) if (owners.has(f._debugOwner)) {
    const lines = String((f._debugStack && f._debugStack.stack) || '').split('\n').filter(isFrameLine);
    return lines.findIndex((l) => /react_stack_bottom_frame|renderWithHooks/.test(l)) === 1 ? (typeof f.type === 'string' ? f.type : nameOf(f)) : null;
  }
  return null;
}

/** React 18 in development: the component wrote elements and none of them carries a `_debugSource`, in an app whose
 *  JSX does record it (an element above has one). Its code was built without the app's JSX transform: a library's,
 *  even when the engine's stacks say no file (Safari: webpack's eval'd modules have no URL in `Error.stack`). */
export function writesWithoutSource(component: Fiber): boolean {
  if (!keepsNoStacks(component)) return false;
  let recorded = false;
  for (let x: Fiber | null = component; x && !recorded; x = x.return) if (x._debugSource) recorded = true;
  if (!recorded) return false;
  const owners = new Set([component, component.alternate].filter(Boolean));
  let wrote = false, sourced = false;
  walk(component, (x) => {
    if (sourced) return false;
    if (x !== component && owners.has(x._debugOwner)) { wrote = true; if (x._debugSource) sourced = true; }
    return x === component || !isComponent(x);
  });
  return wrote && !sourced;
}
// React 18's fibers keep no `_debugStack` (they have `_debugSource`, null when the element was made
// without it); React 19's have one
const keepsNoStacks = (f: Fiber): boolean => !!f && typeof f === 'object' && !('_debugStack' in f);

/** A `_debugSource` (where JSX was written, as the JSX transform recorded it: a file on disk) as a stack
 * frame: `at Name (file:///abs/path.tsx:12:5)`. The source module reads it without a source map. */
export function sourceFrame(src: any, name: string): string | null {
  if (!src || typeof src.fileName !== 'string' || !src.fileName || !src.lineNumber) return null;
  // a URL (a space or a `%` in the path would end it or be read as an escape)
  const file = src.fileName.startsWith('file://') ? src.fileName : 'file://' + encodeURI((src.fileName.startsWith('/') ? '' : '/') + src.fileName);
  return `    at ${name || 'Anonymous'} (${file}:${src.lineNumber}:${src.columnNumber || 1})`;
}

// The function React calls to render a component (a class has no such function: null)
function renderFunctionOf(type: any): ((...a: any[]) => any) | null {
  if (typeof type === 'function') return type.prototype && type.prototype.isReactComponent ? null : type;
  if (type && typeof type === 'object') {
    if (typeof type.render === 'function') return type.render; // forwardRef
    if (type.type) return renderFunctionOf(type.type); // memo
  }
  return null;
}
const callFrames = new WeakMap<object, string | null>();
// what wraps prune's call of an app function (the runtime puts the safety net on: no write leaves)
let callGuard: <T>(run: () => T) => T = (run) => run();
export function setCallGuard(g: <T>(run: () => T) => T): void { callGuard = g; }
const CONSOLE = ['log', 'info', 'warn', 'error', 'debug', 'trace', 'group', 'groupCollapsed', 'groupEnd', 'table'] as const;
class NoHooks extends Error {}
const noHooks: any = new Proxy({}, { get: () => () => { throw new NoHooks('prune: reading where a component is defined'); } });
/**
 * Where a component's function is defined, in a React that keeps no stacks on its elements (18): its
 * function is called with no props and a dispatcher whose every hook throws, the way React 18 itself builds
 * the component stacks of its warnings in development, and the frame of that call is kept. It points into
 * the function's own code, in the bundle: the source map tells the file, the app's or a library's. A
 * function that runs to the end without a hook, reading its props or (React 19) writing JSX gives nothing. Never during a render.
 */
function frameOfCall(f: Fiber): string | null {
  const fn = renderFunctionOf(f.type);
  if (!fn) return null;
  if (callFrames.has(fn)) return callFrames.get(fn)!;
  let b: Bridge | null = null;
  try { b = getBridge(); } catch { return null; }
  const slots = b && slotsOf(b);
  if (!slots || slots.owner()) return null;
  const { holder, key } = slots;
  const ok = slots.ownerKey, prevOwner = ok ? holder[ok] : null;
  const prevDispatcher = holder[key], prevLimit = Error.stackTraceLimit, prevPrepare = (Error as any).prepareStackTrace;
  let sample = '', control = '';
  // the console silenced during the call, as React's own `disableLogs` does
  const quiet = CONSOLE.map((k) => [k, (console as any)[k]] as const);
  try {
    Error.stackTraceLimit = 80; (Error as any).prepareStackTrace = undefined;
    holder[key] = noHooks;
    // and the first JSX it writes stops it too, so a function with no props and no hooks says where it is
    if (ok) holder[ok] = noHooks;
    for (const [k] of quiet) (console as any)[k] = () => {};
    // both stacks taken in the same function (the guarded one), so they share everything below it
    callGuard(() => {
      control = String(new Error().stack);
      try { fn(undefined, null); } catch (e: any) { sample = e && typeof e.stack === 'string' ? e.stack : ''; }
      // what failed was something it returned (`return <svg …/>`, the JSX factory): Safari dropped its frame, and the
      // one above the call is the factory's. Called as a constructor it keeps its frame (those calls are never tail
      // calls); an arrow function has no such call, and nothing is told
      const top = frameBelow(sample, control);
      if (top && !sameFunction(top, fn)) {
        sample = '';
        if (fn.prototype) try { new (fn as any)(undefined, null); } catch (e: any) { sample = e && typeof e.stack === 'string' ? e.stack : ''; }
        const again = frameBelow(sample, control);
        if (!again || !sameFunction(again, fn)) sample = '';
      }
    });
  } finally {
    for (const [k, v] of quiet) (console as any)[k] = v;
    holder[key] = prevDispatcher; if (ok) holder[ok] = prevOwner; Error.stackTraceLimit = prevLimit; (Error as any).prepareStackTrace = prevPrepare;
  }
  const out = frameBelow(sample, control);
  callFrames.set(fn, out);
  return out;
}
// Whether a Safari frame (`fn@url:1:2`) is this function's, by its name; Chrome keeps every frame, so there it is
function sameFunction(frame: string, fn: any): boolean {
  if (/^\s*at /.test(frame)) return true;
  const at = frame.trim().split('@')[0].replace(/^async\*/, '');
  return at === (fn.name || '') || (typeof fn.displayName === 'string' && at === fn.displayName);
}
// the elements in some props, as written (content and slots, lists and fragments), a few levels down
function elementsIn(props: any, depth = 0, out: any[] = []): any[] {
  if (!props || typeof props !== 'object' || depth > 6 || out.length > 200) return out;
  const visit = (v: any, d: number) => {
    if (Array.isArray(v)) { if (d < 4) for (const x of v) visit(x, d + 1); return; }
    if (isReactElement(v)) { out.push(v); elementsIn(v.props, depth + 1, out); }
  };
  for (const k of Object.keys(props)) visit(props[k], 0);
  return out;
}
/** The frame right above the caller's own in `sample`: the stacks of `sample` and `control` were taken in the
 * same function, so past their common end the next frame of `sample` is that function's call and the one
 * above it the function it called. */
export function frameBelow(sample: string, control: string): string | null {
  const at = (s: string) => s.split('\n').filter(isFrameLine);
  const s = at(sample), c = at(control);
  let i = s.length - 1, j = c.length - 1;
  while (i >= 0 && j >= 0 && s[i] === c[j]) { i--; j--; }
  // no frame in common (a stack cut at its limit): nothing can be told
  if (i === s.length - 1) return null;
  // s[i] is the caller (another line of it than in control); the called function is right above
  return i >= 1 && j >= 0 ? s[i - 1] : null;
}
/** the component whose render created this one (dev builds) */
export const ownerOf = (f: Fiber): Fiber | null => (f && f._debugOwner) || null;
/** whether two fibers are uses of the same component */
export const sameType = (a: Fiber, b: Fiber): boolean => !!a && !!b && a.type === b.type;
/** a React element (an icon passed as a prop) */
export const isElement = (v: unknown): boolean => !!v && typeof v === 'object' && !!(v as any).$$typeof;
const ELEMENT_TAGS = new Set([Symbol.for('react.element'), Symbol.for('react.transitional.element')]);
/** an element made by JSX or createElement (not a memo, forwardRef, lazy or context, which have $$typeof too) */
const isReactElement = (v: unknown): boolean => !!v && typeof v === 'object' && ELEMENT_TAGS.has((v as any).$$typeof);

// A key that is the same for both versions of a fiber (current and alternate).
export const alternateOf = (f: Fiber): Fiber | null => f.alternate || null;
export const typeOf = (f: Fiber): any => f.type;
// What a component received as `children` (nested arrays and fragments included, a few levels): the
// elements it passes along rather than writes. Each element is known by its debug stack, which React 19
// keeps on the fiber made from it and on any clone of it (cloneElement copies it), so a fiber can be
// matched to the element it came from; without stacks (React 18), by type.
/** The elements a component got from outside and may clone. `children` by default; with `others`, the elements
 *  it got through any other prop too (Base UI's `render={<a/>}`), and with `children: false` only those. */
export function passedChildrenOf(f: Fiber, { children = true, others = false }: { children?: boolean; others?: boolean } = {}): { stacks: Set<unknown>; types: Set<unknown> } {
  const stacks = new Set<unknown>(), types = new Set<unknown>();
  const visit = (c: any, depth: number) => {
    if (!c || depth > 4) return;
    if (Array.isArray(c)) { for (const x of c) visit(x, depth + 1); return; }
    if (isReactElement(c)) {
      // past React's owner-stack limit every element shares one placeholder stack: it tells nothing.
      // React 18 keeps instead the `_source` object of the JSX that wrote it, one per element made, which
      // a clone and the fiber made from it share (`_debugSource`)
      if (c._debugStack) { if (!isPlaceholderStack(c._debugStack)) stacks.add(c._debugStack); }
      else if (c._source && typeof c._source === 'object') stacks.add(c._source);
      else types.add(c.type);
      if (typeof c.type === 'symbol' && c.props) visit(c.props.children, depth + 1); // a fragment
    }
  };
  const props = (f.memoizedProps || {}) as Record<string, unknown>;
  if (children) visit(props.children, 0);
  // the elements it got through other props (`render={<a/>}`, an icon): an element itself, or a list of them
  if (others) for (const k of Object.keys(props)) {
    if (k === 'children') continue;
    const v = props[k] as any;
    if (isReactElement(v) || (Array.isArray(v) && v.length > 0 && (isReactElement(v[0]) || Array.isArray(v[0])))) visit(v, 0);
  }
  return { stacks, types };
}
// whether a fiber was made from one of those elements
const placeholders = new WeakMap<object, boolean>();
function isPlaceholderStack(st: any): boolean {
  if (!st || typeof st !== 'object') return false;
  let p = placeholders.get(st);
  if (p === undefined) { p = /UnknownOwner/.test(String(st.stack || '')); placeholders.set(st, p); }
  return p;
}
export function cameFrom(f: Fiber, passed: { stacks: Set<unknown>; types: Set<unknown> }): boolean {
  const st = (f as any)._debugStack || (f as any)._debugSource;
  if (st && isPlaceholderStack(st)) return false;
  if (st && passed.stacks.has(st)) return true;
  return !st && (passed.types.has(f.type) || passed.types.has((f as any).elementType));
}

export function findComponentsByName(name: string, doc: Document = document): Fiber[] {
  const out: Fiber[] = [];
  for (const r of appRoots(doc)) walk(r.current, (x) => { if (isComponent(x) && nameOf(x) === name) out.push(x); });
  return out;
}

// Whether a fiber (or its alternate) is still part of a mounted tree. React detaches deleted fibers
// (return = null), so a chain that reaches a HostRoot belongs to a live root, in either version.
export function isMounted(f: Fiber): boolean {
  for (const x of [f, f.alternate]) {
    if (!x) continue;
    let top = x;
    while (top.return) top = top.return;
    if (top.tag === TAG.HostRoot && top.stateNode && top.stateNode.current) return true;
  }
  return false;
}

// Component chain from a fiber up to the root: nearest first.
export function componentChain(f: Fiber): Fiber[] {
  const out: Fiber[] = [];
  for (let x = f; x; x = x.return) if (isComponent(x) && nameOf(x)) out.push(x);
  return out;
}

// Top-level host nodes of a fiber (optionally following portals below hosts).
export function hostsOf(f: Fiber, withPortals: boolean): { node: Node; portal: boolean }[] {
  const out: { node: Node; portal: boolean }[] = [];
  const rec = (x: Fiber, inPortal: boolean, underHost: boolean) => {
    for (let c = x.child; c; c = c.sibling) {
      if (isHost(c)) { if (!underHost) out.push({ node: c.stateNode, portal: inPortal }); if (withPortals) rec(c, inPortal, true); }
      else if (c.tag === TAG.Portal) { if (withPortals) rec(c, true, false); }
      else rec(c, inPortal, underHost);
    }
  };
  if (isHost(f)) { out.push({ node: f.stateNode, portal: false }); if (withPortals) rec(f, false, true); }
  else rec(f, false, false);
  return out;
}

// ------------------------------------------------------------------ hooks

export type HookKind = 'state' | 'reducer' | 'sES' | 'effect' | 'memo' | 'ref' | 'queue' | 'other';
export interface HookRecord { kind: HookKind; value: any }

export function hookKind(hk: any): HookKind {
  const q = hk.queue;
  if (q && typeof q === 'object') {
    if ('getSnapshot' in q) return 'sES';
    if ('lastRenderedReducer' in q) return q.lastRenderedReducer && q.lastRenderedReducer.name === 'basicStateReducer' ? 'state' : 'reducer';
    return 'queue';
  }
  const ms = hk.memoizedState;
  if (ms && typeof ms === 'object') {
    if ('create' in ms && 'tag' in ms) return 'effect';
    if (Array.isArray(ms) && ms.length === 2) return 'memo';
    const ks = Object.keys(ms);
    if (ks.length === 1 && ks[0] === 'current') return 'ref';
  }
  return 'other';
}

export const hasHooks = (f: Fiber): boolean => HOOK_TAGS.has(f.tag) && !!f.memoizedState;

export function hooksOf(f: Fiber): HookRecord[] {
  const out: HookRecord[] = [];
  if (!HOOK_TAGS.has(f.tag)) return out;
  for (let hk = f.memoizedState; hk; hk = hk.next) out.push({ kind: hookKind(hk), value: hk.memoizedState });
  return out;
}

const segment = (x: Fiber): string => `${x.index}|${x.key == null ? '' : x.key}|${x.tag}:${nameOf(x)}`;

export function pathFrom(target: Fiber, f: Fiber): string {
  const segs: string[] = [];
  for (let x = f; x && x !== target && x !== target.alternate; x = x.return) segs.push(segment(x));
  return segs.reverse().join('/');
}

export interface ContextRecord { ctx: any; value: any; name: string }

// The value a context gives when no Provider is above.
export const contextDefault = (ctx: any): any => ctx._currentValue;

// Contexts read below a fiber without a Provider above (they use their default value). Libraries keep
// module-wide registries there (Radix: the stack of dismissable layers).
export function defaultContextsRead(fiber: Fiber, provided: Set<any>): any[] {
  const out = new Set<any>();
  walk(fiber, (x) => {
    for (let d = x.dependencies && x.dependencies.firstContext; d; d = d.next) if (d.context && !provided.has(d.context)) out.add(d.context);
  });
  return [...out];
}

export function contextsAbove(fiber: Fiber): ContextRecord[] {
  const out: ContextRecord[] = [];
  for (let f = fiber.return; f; f = f.return) {
    if (f.tag !== TAG.Ctx) continue;
    const ctx = f.type && f.type._context ? f.type._context : f.type;
    out.push({ ctx, value: f.memoizedProps && f.memoizedProps.value, name: (ctx && ctx.displayName) || '(unnamed)' });
  }
  return out.reverse();
}

// ------------------------------------------------------------------ rendering hooks for replicas

export interface SeedSource {
  seedFor(path: string, index: number, kind: 'state' | 'reducer' | 'sES'): { value: any } | null;
  /** where a portal of the replica goes; it is told the container the component asked for */
  portalHost(container?: Node): Element | null;
  liveStore(getSnapshot: () => any): () => any;
  /** what a ref of the replica holds instead of `v` (the same `v` when nothing changes); asked again on
   * every write to that ref. A swapped ref is a data library's: the hook it belongs to is followed from there, and
   * its own effects do not run in the replica (DataHook, below) */
  refValue?(v: any): any;
  /** what the data library's hook gives the component to write its data with, in a replica */
  inertWrite?: () => unknown;
  /** runs the replica's own code (its effects, their cleanups, its store subscriptions) in its zone
   * (isolation.ts, inZone) */
  runIn?<T>(fn: () => T): T;
}

// errors thrown by a listener a replica added (isolation.ts), told from one of the app's
const replicaErrors = new WeakSet<object>();
export const noteReplicaError = (err: unknown): void => { if (err && typeof err === 'object') replicaErrors.add(err); };

export interface Interceptor {
  // Marker component: everything rendered below it belongs to a replica.
  Marker: any;
  inRender(): boolean;
  setActive(n: number): void;
  /** runs `fn` (a replica's root being unmounted): what it reports to the window is the replica's */
  tearingDown<T>(fn: () => T): T;
  /** whether an error thrown out of a replica's root is one the filter took for the replica's */
  fromAReplica(err: unknown): boolean;
  dispose(): void;
}

// Intercepts the hooks dispatcher and ReactDOM.createPortal so that fibers below a Marker:
// - start useState/useReducer with the captured value at the same path and position,
// - read the captured snapshot from useSyncExternalStore without subscribing,
// - send portals to the replica's own host instead of document.body (portals into a node that is in
//   no document stay there: they are off screen in the app too).
export function installInterceptor(b: Bridge): Interceptor {
  const slots = slotsOf(b);
  if (!slots) throw new Error('prune: this React keeps its internals where prune does not look');
  const { holder: I, key: H } = slots;
  function Marker(p: any) { return p.children; }
  Marker.displayName = 'PruneReplica';
  const info = new WeakMap<Fiber, { source: SeedSource; path: string } | null>();
  const owner = slots.owner;
  function replicaInfo(f: Fiber) {
    if (!f) return null;
    if (info.has(f)) return info.get(f) || null;
    const segs: string[] = [];
    let x = f; let res: { source: SeedSource; path: string } | null = null;
    while (x) {
      if (x.type === Marker) break;
      const r = x.return;
      if (r && r.type === Marker) { const p = r.pendingProps || r.memoizedProps; res = { source: p.source, path: segs.reverse().join('/') }; break; }
      segs.push(segment(x));
      x = r;
    }
    info.set(f, res);
    return res;
  }
  const listLen = (o: Fiber) => { let n = 0; for (let x = o.memoizedState; x; x = x.next) n++; return n; };
  const noopSub = () => () => {};
  // one wrapper per subscribe function and source: a new one on every render would subscribe again each time
  const subs = new WeakMap<object, WeakMap<object, any>>();
  const zonedSub = (source: SeedSource, sub: any) => {
    const run = source.runIn;
    if (!run || typeof sub !== 'function') return sub;
    let m = subs.get(source);
    if (!m) { m = new WeakMap(); subs.set(source, m); }
    let z = m.get(sub);
    if (!z) { z = (cb: any) => run(() => { const u = sub(cb); return typeof u === 'function' ? () => run(u) : u; }); m.set(sub, z); }
    return z;
  };
  let active = 0;
  const wrappers = new WeakMap<any, any>();
  const swappedRefs = new WeakSet<object>();
  const unwrap = new WeakMap<any, any>();
  // A data library's hook (SWR's useSWR) being called in a replica. Its effects make the component a reader of the key
  // in the app's own registry (its `mutate(key)` asks through the first reader only: a paused replica there left the
  // app without its data), poll, and ask again on focus. A replica needs none of it, so they do not run.
  // The hook is known by its whole sequence, in one render: the ref that holds its config (swapped, refValue), its
  // store, its writer and effects, and useDebugValue last. Nothing is decided before the last one (`whole`, read when the
  // effect or the writer runs, after the render): a ref with the same config that is not that hook (useSWRMutation's,
  // one of the app's own) never gets there, and the component's own effects and callbacks stay as they are
  interface DataHook { of: Fiber; at: number; store: boolean; writer: boolean; whole: boolean }
  let dataHook: DataHook | null = null;
  // the hook being called by `o` now; one left open by a render that threw starts over with the list of hooks
  const hookOf = (o: Fiber | null): DataHook | null => {
    if (dataHook && (dataHook.of !== o || listLen(o!) < dataHook.at)) dataHook = null;
    return dataHook;
  };
  const opens = (o: Fiber) => { dataHook = { of: o, at: listLen(o), store: false, writer: false, whole: false }; };
  function wrap(d: any) {
    let w = wrappers.get(d);
    if (w) return w;
    w = Object.assign({}, d);
    if (typeof d.useDebugValue === 'function') w.useDebugValue = function (...a: any[]) {
      const h = dataHook && hookOf(owner());
      if (h) { h.whole = h.store; dataHook = null; }
      return d.useDebugValue(...a);
    };
    if (typeof d.useCallback === 'function') w.useCallback = function (fn: any, deps: any) {
      const o = owner();
      const h = dataHook && hookOf(o);
      // the writer it gives out is its first callback with no dependencies, after its store
      const inert = h && h.store && !h.writer && Array.isArray(deps) && deps.length === 0 ? replicaInfo(o!)?.source.inertWrite : undefined;
      if (!inert || typeof fn !== 'function') return d.useCallback(fn, deps);
      h!.writer = true;
      return d.useCallback(function (this: any, ...a: any[]) { return h!.whole ? inert() : fn.apply(this, a); }, deps);
    };
    const seeded = (name: 'useState' | 'useReducer') => function (a: any, bb?: any, c?: any) {
      const o = owner();
      const inf = o && replicaInfo(o);
      // that hook keeps no state of React's: what came before was something else
      if (dataHook && hookOf(o)) dataHook = null;
      // only on mount (no alternate): updates keep their own state
      if (!inf || o.alternate) return name === 'useState' ? d.useState(a) : d.useReducer(a, bb, c);
      const rec = inf.source.seedFor(inf.path, listLen(o), name === 'useState' ? 'state' : 'reducer');
      if (name === 'useState') return rec ? d.useState(() => rec.value) : d.useState(a);
      return rec ? d.useReducer(a, rec.value) : d.useReducer(a, bb, c);
    };
    w.useState = seeded('useState');
    w.useReducer = seeded('useReducer');
    w.useSyncExternalStore = function (sub: any, getSnap: any, getServer: any) {
      const o = owner();
      const inf = o && replicaInfo(o);
      if (!inf) return d.useSyncExternalStore(sub, getSnap, getServer);
      const h = dataHook && hookOf(o);
      if (h) h.store = true;
      const rec = inf.source.seedFor(inf.path, listLen(o), 'sES');
      if (rec) { const v = rec.value; return d.useSyncExternalStore(noopSub, () => v, () => v); }
      return d.useSyncExternalStore(zonedSub(inf.source, sub), inf.source.liveStore(getSnap), getServer);
    };
    // a replica's effects (and their cleanups) run in its zone: what they start later carries it
    for (const name of ['useEffect', 'useLayoutEffect', 'useInsertionEffect'] as const) {
      if (typeof d[name] !== 'function') continue;
      w[name] = function (create: any, ...rest: any[]) {
        const o = owner();
        const inf = o && replicaInfo(o);
        const run = inf && inf.source.runIn;
        let h = inf ? dataHook && hookOf(o) : null;
        if (h && !h.store) h = dataHook = null; // an effect before any store: not that hook
        if (typeof create !== 'function' || (!run && !h)) return d[name](create, ...rest);
        return d[name](() => {
          if (h && h.whole) return undefined;
          return run ? run(() => { const c = create(); return typeof c === 'function' ? () => run(c) : c; }) : create();
        }, ...rest);
      };
    }
    // a ref whose value the source swaps (a data library's config that must not fetch in a replica) keeps
    // the swap when the component writes it again: its `current` becomes an accessor, on this ref only
    w.useRef = function (init: any) {
      const ref = d.useRef(init);
      const o = owner();
      const inf = o && replicaInfo(o);
      const swap = inf && inf.source.refValue;
      if (!swap || !ref || typeof ref !== 'object') return ref;
      if (swappedRefs.has(ref)) { swap(ref.current); opens(o); return ref; }
      let v = swap(ref.current);
      if (v === ref.current) return ref;
      try {
        Object.defineProperty(ref, 'current', { configurable: true, enumerable: true, get: () => v, set: (x) => { v = swap(x); } });
        swappedRefs.add(ref);
        opens(o);
      } catch { /* a sealed ref keeps what React gave it */ }
      return ref;
    };
    wrappers.set(d, w);
    unwrap.set(w, d);
    return w;
  }
  const desc = Object.getOwnPropertyDescriptor(I, H);
  let realH = I[H];
  Object.defineProperty(I, H, {
    configurable: true, enumerable: true,
    get() {
      const d = realH;
      if (!active || !d) return d;
      const o = owner();
      return o && replicaInfo(o) ? wrap(d) : d;
    },
    set(v) { realH = (v && unwrap.get(v)) || v; },
  });
  // React 18 in development throws an error again inside a dispatched event (a render that failed is
  // replayed; an error in an effect is reported), so the browser hands it to the window's 'error' listeners
  // even when a boundary catches it: the app's own listeners (Next's error overlay, an error tracker) would
  // take a replica's error for the app's. When the error comes from a replica, the report stops here. The
  // boundary gets the first error either way, so the case keeps it (test/replica-errors.test.tsx).
  // From a replica: rendered by a component below the marker, or (an effect) while React works on a fiber
  // whose component stack goes through the marker, known by the marker's own frame.
  let markerFrame: string | null | undefined;
  const frameOfMarker = () => {
    if (markerFrame !== undefined) return markerFrame;
    // as React 18 takes it: raw positions (`prepareStackTrace` off, as it does)
    const prev = Error.stackTraceLimit, prevPrepare = (Error as any).prepareStackTrace;
    let control = '', sample = '';
    try {
      Error.stackTraceLimit = 80; (Error as any).prepareStackTrace = undefined;
      control = String(new Error().stack);
      try { (Marker as any)(undefined); } catch (e: any) { sample = e && typeof e.stack === 'string' ? e.stack : ''; }
    } finally { Error.stackTraceLimit = prev; (Error as any).prepareStackTrace = prevPrepare; }
    markerFrame = frameBelow(sample, control);
    return markerFrame;
  };
  let tearing = 0;
  const fromReplica = () => {
    // a replica's root being unmounted: React 18 reports what fails there (a node its portal put in the
    // app's body, taken back by prune) with no owner and no current fiber
    if (tearing) {
      // React may flush another root's pending effects (the app's) before the replica's unmount: those carry
      // their component stack, which does not go through the marker
      const st = slots.currentStack();
      if (!st) return true;
      const mf = frameOfMarker();
      return !!mf && st.includes(mf.trim());
    }
    const o = owner();
    if (o) return !!replicaInfo(o);
    const stack = slots.currentStack();
    const mf = stack ? frameOfMarker() : null;
    return !!mf && stack.includes(mf.trim());
  };
  const win: any = typeof window !== 'undefined' ? window : null;
  const stopped = new WeakSet<object>();
  // An event a replica's effect sends to the app runs the app's listeners while React still works on the replica: what
  // one of them throws is the app's, and the app's error tracker must see it. React 18's own event (sent to a
  // <react> element of its own, to run its code inside it) is React at work, not a message to the app
  let toApp = false;
  // (on EventTarget's prototype, and on the window itself when it has its own: some environments bind it there)
  const senders: any[] = win ? [win.EventTarget && win.EventTarget.prototype, Object.prototype.hasOwnProperty.call(win, 'dispatchEvent') ? win : null].filter((x) => x && typeof x.dispatchEvent === 'function') : [];
  const sends = senders.map((on) => {
    const orig = on.dispatchEvent;
    const told = function (this: any, ev: Event) {
      if (!active && !tearing) return orig.call(this, ev);
      const prev = toApp;
      const at = this || win;
      toApp = at === win || at === win.document || (at.ownerDocument === win.document && at.nodeName !== 'REACT');
      try { return orig.call(this, ev); } finally { toApp = prev; }
    };
    return { on, orig, told };
  });
  const holdDispatch = (hold: boolean) => { for (const s of sends) { if (hold && s.on.dispatchEvent === s.orig) s.on.dispatchEvent = s.told; else if (!hold && s.on.dispatchEvent === s.told) s.on.dispatchEvent = s.orig; } };
  const onError = (e: Event) => {
    const err = (e as ErrorEvent).error;
    const mine = !!err && typeof err === 'object' && replicaErrors.has(err);
    if (toApp && !mine) return;
    if (mine || ((active || tearing) && fromReplica())) {
      if (err && typeof err === 'object') stopped.add(err);
      e.stopImmediatePropagation(); e.preventDefault();
    }
  };
  if (win) win.addEventListener('error', onError, true);
  const origCP = b.ReactDOM.createPortal;
  b.ReactDOM.createPortal = function (children: any, container: any, key: any) {
    const o = active ? owner() : null;
    const inf = o ? replicaInfo(o) : null;
    // a container in no document (a DocumentFragment, a detached node) is off screen in the app too
    // a fragment never joins a document (Radix builds a closed Select's items in one): it stays where the
    // component put it. A detached element can be appended later, so it goes to the replica like any other
    const host = inf && container && container.nodeType !== 11 && inf.source.portalHost(container);
    return origCP(children, host || container, key);
  };
  return {
    Marker,
    inRender: () => !!owner(),
    setActive(n: number) { active = n; holdDispatch(n > 0); },
    tearingDown<T>(fn: () => T): T { tearing++; try { return fn(); } finally { tearing--; } },
    fromAReplica: (err: unknown) => !!err && typeof err === 'object' && stopped.has(err as object),
    dispose() {
      holdDispatch(false);
      if (desc) Object.defineProperty(I, H, { ...desc, value: realH });
      else { delete I[H]; I[H] = realH; }
      b.ReactDOM.createPortal = origCP;
      if (win) win.removeEventListener('error', onError, true);
    },
  };
}

// What a capture keeps of the component's own fiber.
/** the props a mounted component got */
export function propsOf(f: Fiber): Record<string, unknown> { return (f && f.memoizedProps) || {}; }

export function elementOf(f: Fiber): { elementType: any; key: any; props: any } {
  return { elementType: f.elementType, key: f.key, props: f.memoizedProps };
}

// The first child of the marker inside a root created by prune (the replica's component).
export function markerChildIn(container: Element, Marker: any): Fiber | null {
  const k = Object.keys(container).find((key) => key.startsWith('__reactContainer$'));
  const rootFiber = k && (container as any)[k];
  if (!rootFiber) return null;
  let found: Fiber | null = null;
  walk(rootFiber.stateNode ? rootFiber.stateNode.current : rootFiber, (x) => { if (found) return false; if (x.type === Marker) { found = x.child; return false; } });
  return found;
}

// Walks a path made by pathFrom (index|key|tag:name segments) down from a root fiber.
export function resolvePath(root: Fiber, path: string): Fiber | null {
  if (!path) return root;
  let cur: Fiber | null = root;
  for (const seg of path.split('/')) {
    let next: Fiber | null = null;
    for (let c = cur && cur.child; c; c = c.sibling) if (segment(c) === seg) { next = c; break; }
    if (!next) return null;
    cur = next;
  }
  return cur;
}

/** whether a component rendered anything at all */
export const drawsSomething = (f: Fiber): boolean => !!f.child;

// Whether a fiber is the root fiber or below it (either version of the root).
export function isWithin(f: Fiber, root: Fiber): boolean {
  for (let x = f; x; x = x.return) if (x === root || x === root.alternate) return true;
  return false;
}
// A state that collects elements its descendants register from an effect (Radix keeps the native
// <option>s of a Select this way) already holds the original's registrations. In a replica the same
// descendants mount again and register their own: seeding the old ones too doubles them. An element
// created while rendering a fiber strictly below the one that holds the state (React keeps that fiber as
// the element's owner in development) is one of those registrations and is left out of the seed. JSX the
// holder makes itself (steps, tabs kept in state) and elements from outside the component stay.
export function withoutOwnRegistrations(value: any, holder: Fiber): any {
  const own = (x: any) => !!(x && typeof x === 'object' && x.$$typeof && x._owner && typeof x._owner === 'object' && 'return' in x._owner
    && !sameInstance(x._owner, holder) && isWithin(x._owner, holder));
  if (value instanceof Set) { if (![...value].some(own)) return value; return new Set([...value].filter((x) => !own(x))); }
  if (value instanceof Map) { if (![...value.values()].some(own)) return value; return new Map([...value].filter(([, x]) => !own(x))); }
  if (Array.isArray(value)) { if (!value.some(own)) return value; return value.filter((x) => !own(x)); }
  return value;
}
// The elements a component draws itself: host elements in its subtree whose chain of owners reaches the
// component while staying inside it. Created by the component, or by a component it rendered (a Radix
// primitive, a styled() wrapper, a library button): its own. Received to place (children, slots): their
// owner is whoever wrote them, outside the component, so the chain leaves it. A card's own box is its; the
// chart passed inside it is not.
export function ownHostsOf(f: Fiber): Element[] {
  const out: Element[] = [];
  const own = (h: Fiber) => {
    for (let o = h._debugOwner, n = 0; o && n < 50; o = o._debugOwner, n++) {
      if (sameInstance(o, f)) return true;
      if (!isWithin(o, f)) return false;
    }
    return false;
  };
  const walk = (x: Fiber) => {
    for (let c = x.child; c; c = c.sibling) {
      if (c.stateNode && c.stateNode.nodeType === 1 && own(c)) out.push(c.stateNode as Element);
      walk(c);
    }
  };
  walk(f);
  return out;
}
export const sameInstance = (a: Fiber, b: Fiber): boolean => a === b || a === b.alternate;

const isElementLike = (x: any) => !!x && typeof x === 'object' && '$$typeof' in x;
/** a component given more than one element as children (a row of fields), not a single thing */
export function holdsSeveral(f: Fiber): boolean {
  const kids = f && f.memoizedProps ? f.memoizedProps.children : null;
  const flat: any[] = Array.isArray(kids) ? kids.flat(4) : [kids];
  return flat.filter(isElementLike).length > 1;
}
/** A piece of a drawing: everything the component puts on the page is SVG inside an <svg> that is not its own (a bar,
 *  an axis or a line of a chart). It is part of what the component that draws the <svg> draws, not a thing of its own a
 *  designer points at; an icon draws its own <svg> and is not one */
export function partOfDrawing(f: Fiber): boolean {
  let nodes: Node[] = [];
  try { nodes = hostsOf(currentOf(f), true).map((h) => h.node); } catch { return false; }
  const els = nodes.filter((n) => n.nodeType === 1) as Element[];
  if (!els.length || els.length !== nodes.filter((n) => n.nodeType === 1 || (n.nodeType === 3 && (n.textContent || '').trim())).length) return false;
  return els.every((e) => e.namespaceURI === 'http://www.w3.org/2000/svg' && e.tagName.toLowerCase() !== 'svg' && !!(e as SVGElement).ownerSVGElement);
}
/** whether `owner` renders `target` first, through components and fragments only (no element of its own around it) */
export function rendersAsRoot(owner: Fiber, target: Fiber): boolean {
  let x: Fiber | null = null;
  try { x = currentOf(owner).child; } catch { return false; }
  for (let n = 0; x && n < 30; n++) {
    if (sameInstance(x, target)) return true;
    if (isHost(x) || x.sibling) return false;
    x = x.child;
  }
  return false;
}

// ------------------------------------------------------------------ the app's icons

export interface PageIcon { name: string; type: any; props: Record<string, unknown> }
const ICON_MAX_PX = 64;
/** The icons the app draws on the page (an icon of the app's in the playground), whatever library
 * they come from: a component whose whole output is one small <svg>, or one element that holds only that <svg>.
 * The outermost such component (lucide's `Download`, not its inner `Icon`), one per component type, with the props
 * the app passed it, in page order. `skip` leaves out prune's own nodes. */
// `owner` wrote `child` in its render (dev builds keep the owner); a memo's inner component is the memo's own
const made = (child: Fiber, owner: Fiber): boolean => {
  if ((owner.tag === TAG.Memo || owner.tag === TAG.SMemo) && (child.return === owner || child.return === owner.alternate)) return true;
  return !!child._debugOwner && (child._debugOwner === owner || child._debugOwner === owner.alternate);
};
const INTERACTIVE = /^(a|button|input|select|textarea|label|summary|details|option)$/i;
// an element that only holds the icon: one element inside, no text, nothing to click or type into (by HTML's own
// meaning: its tag, a role other than an image's, a tab stop, a click handler); Ant's <span class="anticon">
function wrapsOnly(f: Fiber, inner: Element): boolean {
  const el = f.stateNode as Element;
  if (!el || el.children.length !== 1 || el.firstElementChild !== inner || (el.textContent || '').trim()) return false;
  if (INTERACTIVE.test(el.tagName) || el.hasAttribute('tabindex') || el.hasAttribute('contenteditable')) return false;
  const role = el.getAttribute('role');
  if (role && !/^(img|presentation|none)$/.test(role)) return false;
  const p = f.memoizedProps || {};
  return !Object.keys(p).some((k) => /^on[A-Z]/.test(k) && typeof p[k] === 'function');
}
export function iconsOnPage(doc: Document, skip: (n: Node) => boolean, max = 24): PageIcon[] {
  const out: PageIcon[] = [];
  const seen = new Set<any>();
  for (const svg of Array.from(doc.querySelectorAll('svg'))) {
    if (out.length >= max) break;
    if (skip(svg) || (svg.parentElement && svg.parentElement.closest('svg'))) continue;
    const r = svg.getBoundingClientRect();
    if (!r.width || !r.height || r.width > ICON_MAX_PX || r.height > ICON_MAX_PX) continue;
    const stuck = fiberOfNode(svg);
    // the fiber left on the node may be the old version: its props would be a previous render's
    const own = stuck && currentOf(stuck);
    if (!own || own.stateNode !== svg) continue;
    // up from the svg, through elements that only hold it, while each component above wrote what is below it and
    // draws nothing else: the outermost is the icon (lucide's `Download`, not its inner `Icon`; Ant's
    // `DownloadOutlined` over `AntdIcon`, its <span> and `IconBase`; MUI's `DeleteIcon` over `SvgIcon`). A wrapper
    // that gets it as children (a tooltip, a slot) did not write it: the climb stops there
    let comp: Fiber | null = null;
    let top: Element = svg;
    // what is below the next component up: it must have written all of it (the svg and the elements that hold it)
    let below: Fiber[] = [own];
    for (let y: Fiber | null = own.return; y; y = y.return) {
      if (isHost(y)) {
        if (!wrapsOnly(y, top)) break;
        top = y.stateNode as Element;
        below.push(y);
        continue;
      }
      if (!isComponent(y)) continue;
      if (!below.every((b) => made(b, y))) break;
      const hosts = hostsOf(y, false);
      if (hosts.length !== 1 || hosts[0].node !== top) break;
      comp = y;
      below = [y];
    }
    if (!comp) continue;
    const type = comp.elementType;
    if (!type || seen.has(type)) continue;
    seen.add(type);
    const props: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(comp.memoizedProps || {})) if (k !== 'ref' && k !== 'key' && k !== 'children') props[k] = v;
    // no name: '' (the page says it has none)
    out.push({ name: nameOf(comp), type, props });
  }
  return out;
}

/** every mounted use of a component type in the app (current fibers), prune's own roots left out */
export function usesOfType(type: any, doc: Document = document): Fiber[] {
  const out: Fiber[] = [];
  if (!type) return out;
  for (const r of appRoots(doc)) walk(r.current, (x) => { if (x.elementType === type) out.push(x); });
  return out;
}
/** the props a fiber was drawn with */
export const propsOfFiber = (f: Fiber): Record<string, unknown> => (f && f.memoizedProps) || {};

/** One of several drawn from the same list (a `.map` with keys): which one, among how many, and the props
 *  that tell it from the others, on the way from the list item down to the element (a screen
  * comment). Only what the item already shows goes: a prop value or a key is kept when its text is on
 *  screen inside the item (its text, an aria-label, a title, a placeholder; never a field's value), a URL
 *  without its query or hash, a true/false; anything else stays out. */
export interface RepeatLevel { index: number; count: number; key: string | null }
export interface Repeat extends RepeatLevel {
  /** primitive props whose value differs between the items, for this one: `{ component, prop, value }` */
  props: { component: string; prop: string; value: string }[];
  /** the lists this one sits in (a menu's group, a table's row), nearest first */
  outer: RepeatLevel[];
}
const childrenOf = (f: Fiber): Fiber[] => { const out: Fiber[] = []; for (let c = f && f.child; c; c = c.sibling) out.push(c); return out; };
// the shapes useId gives, with or without an identifierPrefix: :r3: (React 18), «r3» (19.0, 19.1),
// _r_3_ (19.2 on); R on the server
const USE_ID = /:[\w-]*r[0-9a-z]+:|«[\w-]*r[0-9a-z]+»|_[\w-]*r_[0-9a-z]+_/i;
const NOT_DISTINCT = new Set(['children', 'className', 'class', 'style', 'key', 'ref']);
const FLAG = /^(true|false)$/;
const URLISH = /^(\/|[a-z][a-z0-9+.-]*:\/\/)/i;
const fold = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
const shown = (v: unknown): string | null => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 60) : typeof v === 'number' || typeof v === 'boolean' ? String(v) : null);

/** The top host elements a fiber draws. */
function topHostsOf(f: Fiber): Element[] {
  const out: Element[] = [];
  const down = (x: Fiber) => { for (let c = x.child; c; c = c.sibling) { if (c.stateNode && c.stateNode.nodeType === 1) out.push(c.stateNode as Element); else down(c); } };
  if (f && f.stateNode && f.stateNode.nodeType === 1) out.push(f.stateNode as Element); else if (f) down(f);
  return out;
}
const textNodesOf = (el: Element): string => { const out: string[] = []; const w = el.ownerDocument.createTreeWalker(el, 4); for (let n = w.nextNode(); n; n = w.nextNode()) out.push(n.nodeValue || ''); return out.join(' '); };
/** What an item shows on screen: its rendered text (not the values in its fields, nor a select's options)
 *  and its named attributes. */
const TYPED_OR_HIDDEN = 'select,textarea,[contenteditable]:not([contenteditable="false"]),[role="textbox"],[hidden],[aria-hidden="true"]';
const hiddenEl = (e: Element): boolean => {
  if (e.closest('[hidden],[aria-hidden="true"]')) return true;
  const v = (e as any).checkVisibility;
  return typeof v === 'function' ? !v.call(e) : false;
};
const typedOrHidden = (e: Element): boolean => hiddenEl(e) || (e as HTMLElement).isContentEditable || e.matches('textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"]');
function onScreenIn(item: Fiber): string {
  const parts: string[] = [];
  for (const el of topHostsOf(item)) {
    const raw = (el as HTMLElement).innerText;
    // without layout (no innerText), text nodes one by one: «main» and «Home» stay two words
    let text = typeof raw === 'string' ? raw : textNodesOf(el);
    // what someone typed (an editable box, a select's options) and what is hidden is not on screen
    if (typedOrHidden(el)) continue;
    for (const sel of Array.from(el.querySelectorAll(TYPED_OR_HIDDEN))) { const t = (sel as HTMLElement).innerText ?? sel.textContent ?? ''; if (t) text = text.split(t).join(' '); }
    parts.push(text);
    for (const e of [el, ...Array.from(el.querySelectorAll('[aria-label],[title],[placeholder]'))]) {
      // a label the code gave (an editable box's own aria-label) goes; one inside what someone typed or a hidden part does not
      if (hiddenEl(e) || e.parentElement?.closest('select,[contenteditable]:not([contenteditable="false"]),[role="textbox"]')) continue;
      for (const a of ['aria-label', 'title', 'placeholder']) parts.push(e.getAttribute(a) || '');
    }
  }
  return fold(parts.join(' \u0000 '));
}
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Whether a text is on screen as whole words (not a piece of another: 14 in 14:30). */
const onScreen = (value: string, seen: string) => new RegExp(`(^|[^\\p{L}\\p{N}])${escape(fold(value))}($|[^\\p{L}\\p{N}])`, 'u').test(seen);
const WORD = /^[a-z][a-z-]{0,29}$/i;
/** A URL as it may go: on this origin its path, each part a plain word or on screen in the item, else :id;
 *  on another origin its host only. Never a user, password, query or hash. */
function urlGoes(value: string, seen: string): string | null {
  let u: URL;
  try { u = new URL(value, typeof location !== 'undefined' ? location.origin : 'http://localhost'); } catch { return null; }
  if (typeof location !== 'undefined' && u.origin !== location.origin) return `${u.protocol}//${u.host}`;
  const path = u.pathname.split('/').map((seg) => { const d = (() => { try { return decodeURIComponent(seg); } catch { return seg; } })(); return !d || WORD.test(d) || onScreen(d, seen) ? seg : ':id'; }).join('/');
  return path || '/';
}
/** A value as it may go: a flag, a URL as urlGoes gives it, or a text the item shows as whole words; else
 *  null. */
function goes(value: string, seen: string): string | null {
  if (FLAG.test(value)) return value;
  if (URLISH.test(value)) return urlGoes(value, seen);
  return value.length >= 3 && !/^\d+$/.test(value) && onScreen(value, seen) ? value : null;
}

function levelOf(f: Fiber): (RepeatLevel & { kin: Fiber[] }) | null {
  if (!f || !f.return || f.key == null) return null;
  const kin = childrenOf(f.return).filter((s) => s.type === f.type && s.key != null);
  const index = kin.indexOf(f);
  if (kin.length < 2 || index < 0) return null;
  const key = typeof f.key === 'string' ? goes(f.key.slice(0, 60), onScreenIn(f)) : null;
  return { index: index + 1, count: kin.length, key, kin };
}

/** The nearest list item above `node` (a fiber with a key among keyed siblings of its type), with the lists
 *  it sits in, or null. */
export function repeatOf(node: Node | null, max = 3): Repeat | null {
  let host = fiberOfNode(node);
  if (!host) return null;
  host = currentOf(host, (node && node.ownerDocument) || document);
  const path: number[] = [];
  for (let f: Fiber = host; f && f.return; f = f.return) {
    const level = levelOf(f);
    if (level) {
      const { kin } = level;
      const seen = onScreenIn(f);
      const found: Repeat['props'] = [];
      // the same place under each item, depth by depth from the item down to the element
      let rows: (Fiber | null)[] = kin;
      for (let depth = 0; depth <= path.length; depth++) {
        const mine = rows[level.index - 1];
        if (!mine) break;
        const same = rows.filter((r) => r && r.type === mine.type) as Fiber[];
        const own = (mine.memoizedProps || {}) as Record<string, unknown>;
        for (const prop of Object.keys(own)) {
          if (NOT_DISTINCT.has(prop)) continue;
          const raw = shown(own[prop]);
          // an id React made up says nothing, nor the same value again further down
          if (raw == null || raw === '' || USE_ID.test(raw)) continue;
          if (!same.some((r) => r !== mine && shown((r.memoizedProps || {})[prop]) !== raw)) continue;
          const value = goes(raw, seen);
          if (value && !found.some((p) => p.value === value)) found.push({ component: nameOf(mine), prop, value });
        }
        if (depth < path.length) rows = rows.map((r) => (r ? childrenOf(r)[path[depth]] || null : null));
      }
      // words first (a title, a path), then flags
      const props = [...found.filter((p) => !FLAG.test(p.value)), ...found.filter((p) => FLAG.test(p.value))].slice(0, max);
      const outer: RepeatLevel[] = [];
      for (let g: Fiber = f.return; g && g.return && outer.length < 2; g = g.return) {
        const up = levelOf(g);
        if (up) outer.push({ index: up.index, count: up.count, key: up.key });
      }
      return { index: level.index, count: level.count, key: level.key, props, outer };
    }
    const at = childrenOf(f.return).indexOf(f);
    if (at < 0) return null;
    path.unshift(at);
  }
  return null;
}

/** An element's ref where React 18 keeps it, outside its props (React 19 keeps it in `props.ref`): null when none
 *  or on React 19. Read without React 19's warning getter. */
export function elementRefOutsideProps(el: unknown): unknown {
  if (!isReactElement(el)) return null;
  const e = el as any;
  // React 18 in development puts a warning getter for `ref` on the props: a value there is React 19's
  const inProps = e.props ? Object.getOwnPropertyDescriptor(e.props, 'ref') : undefined;
  if (inProps && 'value' in inProps) return null;
  const d = Object.getOwnPropertyDescriptor(e, 'ref');
  return d && 'value' in d ? d.value ?? null : null;
}
/** Whether a value is a React element, or a list of them. */
export const isElementOrList = (v: unknown): boolean => isReactElement(v) || (Array.isArray(v) && v.some(isReactElement));
