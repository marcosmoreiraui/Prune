// The gate: from a point or an element on the real app to a component instance (fiber), its chain
// and its source file. No DOM of the app is changed; the pointer-events override used to see under a
// modal lock exists only during one synchronous hit test.
import {
  alternateOf, appRoots, walk, callerFramesOf, cameFrom, holdsSeveral, rendersAsRoot, componentChain, currentOf, definitionFramesOf, writesWithoutSource, fiberOfNode, findComponentsByName, framesWrittenBy, hostsOf, isComponent, nameOf, typeOf,
  drawsSomething, ownerOf, ownHostsOf, partOfDrawing, passedChildrenOf, returnedWithoutLine,
} from './react-internals';
import type { Fiber } from './react-internals';
import { originalNameAt, parseFrame, resolveFrame } from './source';
export { isMounted, repeatOf } from './react-internals';
export type { Repeat } from './react-internals';
import type { SourceLocation } from './source';

export interface Rect { x: number; y: number; width: number; height: number }
export interface ChainItem { id: string; name: string; fiber: Fiber; file?: SourceLocation | null; /** how far up the clicked element's owners it is (0: the component whose JSX wrote it) */ wrote?: number }
export interface Target { element: Element; chain: ChainItem[]; selected: number }

let seq = 0;
const ids = new WeakMap<object, string>();
// ids are stable per component instance across both fiber versions
function idOf(f: Fiber): string {
  const alt = alternateOf(f);
  const key = alt && ids.has(alt) ? alt : f;
  let id = ids.get(key);
  if (!id) { id = 'c' + ++seq; ids.set(key, id); }
  return id;
}

// The frame of the component's own function first ("at Button", "at Object.Button"), then the rest.
export const isOwnFrame = (fn: string, name: string) => !!name && (fn === name || fn.endsWith('.' + name) || fn.startsWith(name + '.'));
export function byOwnFrame(frames: string[], name: string): string[] {
  const own = (l: string) => { const p = parseFrame(l); return !!p && isOwnFrame(p.fn, name); };
  return [...frames.filter(own), ...frames.filter((l) => !own(l))];
}

const fileCache = new WeakMap<object, Promise<SourceLocation | null>>();
// React's own runtime, by package (not any path with `/react/` in it: Radix's and Emotion's sources
// live under `@radix-ui/react-popper/…/packages/react/…` and `@emotion/react`)
export const REACT_RUNTIME = /\/node_modules\/(react|react-dom|scheduler)\/|jsx-dev-runtime|\/next\/dist\/compiled\/(react|react-dom|react-server-dom[\w-]*|scheduler)\//;
const LIBRARY_URL = /node_modules/;
export function fileOf(f: Fiber): Promise<SourceLocation | null> {
  const type = typeOf(f);
  if (!type || (typeof type !== 'function' && typeof type !== 'object')) return Promise.resolve(null);
  let p = fileCache.get(type);
  if (!p) {
    p = (async () => {
      // the first frames after the JSX factory can still be React's own runtime: skip them
      const name = nameOf(f);
      const frames = byOwnFrame(definitionFramesOf(f), name);
      for (const frame of frames) {
        const parsed = parseFrame(frame);
        if (!parsed) continue;
        const loc = await resolveFrame(parsed);
        if (loc && !REACT_RUNTIME.test(loc.absFile)) {
          const own = isOwnFrame(parsed.fn, name);
          // a bundle that joins modules renames a function whose name clashes (`function Grid3`): the page and
          // prune's server go by the name the source writes, which the chunk's map keeps
          const original = own ? await originalNameAt(parsed.url, name).catch(() => null) : null;
          return { ...loc, own, ...(original ? { name: original } : {}) };
        }
      }
      // no source map answered: a frame served from node_modules is a library's all the same (bundlers
      // name their dependency chunks after it: Turbopack's `node_modules_…js`, Vite's
      // `/node_modules/.vite/deps/…`)
      const url = frames.map((fr) => parseFrame(fr)).find((x) => x && LIBRARY_URL.test(x.url));
      if (url) return { file: url.url, absFile: url.url, line: 0, column: 0, library: true };
      // no frame told a file (Safari keeps no URL for webpack's eval'd modules): code built without the app's JSX
      // transform is a library's, so the app's component of the same name is the one picked
      return writesWithoutSource(f) ? { file: '', absFile: '', line: 0, column: 0, library: true } : null;
    })();
    fileCache.set(type, p);
  }
  return p;
}

/** Where the app's code renders this instance of a component (`<Card …>`), when the page has more than one of
 *  its type: the line that tells which one a comment on the screen is about. */
export async function lineThatUses(c: ChainItem): Promise<SourceLocation | null> {
  const type = typeOf(c.fiber);
  if (findComponentsByName(nameOf(c.fiber)).filter((f) => typeOf(f) === type).length < 2) return null;
  for (const frame of callerFramesOf(c.fiber)) {
    const parsed = parseFrame(frame);
    const loc = parsed ? await resolveFrame(parsed).catch(() => null) : null;
    if (loc && !loc.library && !REACT_RUNTIME.test(loc.absFile)) return loc;
  }
  return null;
}

/** The line of the app's code that wrote an element, in the component `writer` (a comment on the
 * screen): not where the component starts, where its JSX writes what was clicked. */
export async function lineThatWrote(el: Element, writer: ChainItem): Promise<SourceLocation | null> {
  for (const frame of byOwnFrame(framesWrittenBy(el, writer.fiber), writer.name)) {
    const parsed = parseFrame(frame);
    const loc = parsed ? await resolveFrame(parsed) : null;
    if (loc && !REACT_RUNTIME.test(loc.absFile)) return loc;
  }
  // Safari keeps no line for the element a component returns: prune's server reads it in the component's code
  const tag = returnedWithoutLine(el, writer.fiber);
  const at = tag && returnedReader ? await fileOf(writer.fiber) : null;
  if (!at || !at.line || at.library || !tag) return null;
  const read = await returnedReader!({ file: at.absFile, line: at.line, column: at.column, name: writer.name, tag });
  return read ? { ...at, line: read.line, column: read.column } : null;
}
type ReturnedReader = (q: { file: string; line: number; column: number; name: string; tag: string }) => Promise<{ line: number; column: number } | null>;
let returnedReader: ReturnedReader | null = null;
/** who reads where a component's code writes the element it returns (prune's server; none without the app's root) */
export function setReturnedReader(r: ReturnedReader | null): void { returnedReader = r; }

export function isPruneNode(node: Node | null): boolean {
  for (let n: Node | null = node; n; n = n.parentNode || (n as ShadowRoot).host || null) {
    if ((n as Element).tagName === 'PRUNE-ROOT') return true;
  }
  return false;
}

let unlock: CSSStyleSheet | null = null;
// What is under the point, even when a modal of the app sets pointer-events: none on the page.
export function elementAt(x: number, y: number, doc: Document = document): Element | null {
  // a modal of the app (Radix, react-remove-scroll) sets pointer-events: none on <body>: elementFromPoint
  // then skips everything under it and lands on whatever still takes pointer events
  const locked = !!doc.body && getComputedStyle(doc.body).pointerEvents === 'none';
  let el = locked ? null : doc.elementFromPoint(x, y);
  if (el && isPruneNode(el)) el = null;
  if (!el || el === doc.documentElement || el === doc.body) {
    // only undo the lock on html/body: elements that opt out themselves (invisible overlays) stay
    // skipped. A constructed sheet: no DOM mutation the app's observers could see.
    unlock = unlock || new CSSStyleSheet();
    unlock.replaceSync('html,body{pointer-events:auto!important}');
    const before = doc.adoptedStyleSheets;
    doc.adoptedStyleSheets = [...before, unlock];
    try { el = doc.elementFromPoint(x, y); } finally { doc.adoptedStyleSheets = before; }
    if (el && isPruneNode(el)) el = null;
  }
  return el && el !== doc.documentElement && el !== doc.body ? el : null;
}

export function chainOf(el: Element): ChainItem[] {
  const f = fiberOfNode(el);
  if (!f) return [];
  // follow the current tree: the DOM node may point to the stale alternate
  const cur = currentOf(f);
  // the components whose JSX wrote the clicked element, nearest first: with `asChild`, a library wraps
  // an element the app wrote, and its writer is the app's component
  const writers = new Map<string, number>();
  let n = 0;
  for (let o = ownerOf(cur) || ownerOf(f); o && n < 50; o = ownerOf(o)) if (!writers.has(idOf(o))) writers.set(idOf(o), n++);
  return componentChain(cur).filter((x) => isComponent(x)).map((x) => ({ id: idOf(x), name: nameOf(x), fiber: x, wrote: writers.get(idOf(x)) }));
}

export function rectOfFiber(f: Fiber): Rect | null {
  const cur = currentOf(f);
  // a component that renders only portals (a dialog) is outlined by its portal content
  let hs = hostsOf(cur, false);
  if (!hs.length) hs = hostsOf(cur, true);
  const nodes = hs.map((h) => h.node).filter((n) => n.nodeType === 1 || n.nodeType === 3);
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
  for (const n of nodes) {
    let rect: DOMRect;
    if (n.nodeType === 3) { const range = document.createRange(); range.selectNodeContents(n); rect = range.getBoundingClientRect(); }
    else {
      const cs = getComputedStyle(n as Element);
      if (cs.display === 'none' || cs.display === 'contents') continue;
      rect = (n as Element).getBoundingClientRect();
    }
    if (!rect.width && !rect.height) continue;
    l = Math.min(l, rect.left); t = Math.min(t, rect.top); r = Math.max(r, rect.right); b = Math.max(b, rect.bottom);
  }
  if (l === Infinity) return null;
  return { x: l, y: t, width: r - l, height: b - t };
}

// Under 24 × 24 on both sides: in the apps measured, a library's icon and its inner pieces, inside the component the
// designer points at. A small component of the app's own (a Checkbox, a Badge) is
// still picked: it wrote what was clicked
const tooSmall = (r: Rect): boolean => r.width < 24 && r.height < 24;

// Default pick: the nearest component defined in the app (not in node_modules). Until source maps
// answer, the nearest component.
// Skips icons and other pieces smaller than a target you would point at (24 × 24), and pieces that draw
// nothing of their own (providers, slots, wrappers that pass their children on). Never by name: a
// component called `…Link` or `TableCell` that draws its own look is what the designer pointed at.
export async function defaultIndex(chain: ChainItem[]): Promise<number> {
  const p = await appIndex(chain);
  const lib = await libraryWrittenByApp(chain, p);
  return lib >= 0 ? lib : p;
}

// An app that uses a library's components as they are (`<Button>` from MUI or Ant Design, written in a
// page) has no component of its own around the click but the page: the component the designer pointed
// at is the library one the app's code wrote. Going out from the click, the library components the app
// wrote directly (React's owner is app code); the nearest of them to the click (a library card around a
// library button the app also wrote: the button was clicked, not the card). One that holds several
// elements is the page's layout (a row of fields): the walk stops there.
// When that one is the root the app component renders, the app component is a styled wrapper around it
// (the app's Checkbox around a library's) and stays the pick.
async function libraryWrittenByApp(chain: ChainItem[], p: number): Promise<number> {
  if (p <= 0) return -1;
  const fileAt = async (f: Fiber) => {
    const j = chain.findIndex((c) => c.fiber === f || idOf(c.fiber) === idOf(f));
    if (j >= 0) { if (chain[j].file === undefined) chain[j].file = await fileOf(chain[j].fiber); return chain[j].file; }
    return fileOf(f);
  };
  let pick = -1, writer: Fiber | null = null;
  for (let i = 0; i < p; i++) {
    const c = chain[i];
    if (c.file === undefined) c.file = await fileOf(c.fiber);
    if (!(c.file && c.file.library)) continue;
    let o: Fiber | null = null;
    try { o = ownerOf(c.fiber); } catch { o = null; }
    if (!o) continue;
    const loc = await fileAt(o);
    if (!loc || loc.library) continue;
    if (holdsSeveral(c.fiber)) break;
    if (drawsNothingOwn(c.fiber)) continue;
    // a piece of a drawing the app wrote (a chart's `<Bar>`): the drawing is what was pointed at, and the app's
    // component that draws it
    if (partOfDrawing(c.fiber)) continue;
    let r: Rect | null = null;
    try { r = rectOfFiber(c.fiber); } catch { r = null; }
    if (r && tooSmall(r)) continue;
    pick = i; writer = o;
    break;
  }
  if (pick < 0 || !writer) return -1;
  // an app component whose root is a library component holding the pick (the app's Checkbox around a
  // library's root and indicator) is a styled wrapper: it stays the pick. A page whose root is its own
  // layout, with a library card and button in it, is not: the button is
  // (a library layout that holds several elements, the page's row, ends the wrapper)
  for (let j = pick; j < p; j++) {
    if (chain[j].file === undefined) chain[j].file = await fileOf(chain[j].fiber);
    if (!(chain[j].file && chain[j].file!.library) || holdsSeveral(chain[j].fiber)) break;
    if (rendersAsRoot(writer, chain[j].fiber)) return -1;
  }
  return pick;
}
// A component whose file can't be told (null) is taken for the app's, unless library code wrote it (its
// owner's file is a library's) or it is a piece of a drawing. The app's components are written by the app (or passed to
// a library by the app, which wrote them); a library's inner pieces are written by the library
async function writtenByLibrary(chain: ChainItem[], c: ChainItem): Promise<boolean> {
  if (c.file !== null) return false;
  // a piece of a drawing (SVG shapes inside an <svg> it does not draw) is not taken for the app's either: whoever wrote
  // it, the drawing is what was pointed at (recharts' `XAxis`, a memo whose function runs without a hook, tells no file)
  if (partOfDrawing(c.fiber)) return true;
  let o: Fiber | null = null;
  try { o = ownerOf(c.fiber); } catch { o = null; }
  if (!o) return false;
  // the owner as the chain knows it (its file already read), else read
  const known = chain.find((x) => x.fiber === o || idOf(x.fiber) === idOf(o!));
  const loc = known && known.file !== undefined ? known.file : await fileOf(o).catch(() => null);
  return !!(loc && loc.library);
}
async function markLibraryPieces(chain: ChainItem[]): Promise<void> {
  for (const c of chain) if (c.file === undefined) c.file = await fileOf(c.fiber);
  const pieces = [];
  for (const c of chain) if (await writtenByLibrary(chain, c)) pieces.push(c);
  // as fileOf says of library code it can't place (writesWithoutSource)
  for (const c of pieces) c.file = { file: '', absFile: '', line: 0, column: 0, library: true };
}
async function appIndex(chain: ChainItem[]): Promise<number> {
  await markLibraryPieces(chain);
  // 1. a piece the default pick skips (draws nothing of its own, or smaller than a target) between the click and the
  //    first component that isn't library code, whose file resolves to the app: a clone of an element
  //    the app wrote (`asChild`) points at the line that wrote it, so the component defined in that file
  //    further up is the one. With no such component further up, the piece is just skipped
  // 2. the nearest component that wrote the clicked element (React's owners) and isn't library code:
  //    this is what finds the app's component past a clone of any name
  // 3. the first component around it that isn't library code. A file that can't be read is not taken for
  //    a library's: libraries resolve to node_modules
  const near = await pickIn(chain, (loc) => !(loc && loc.library));
  for (let i = 0; i < (near < 0 ? 0 : near); i++) {
    const loc = chain[i].file !== undefined ? chain[i].file! : await fileOf(chain[i].fiber);
    chain[i].file = loc;
    // a component whose file is its own definition (a `TableHead` in table.tsx) is not a clone pointing
    // at the line that wrote it: another component of that file further up is not its author
    if (!loc || loc.library || loc.own) continue;
    for (let j = i + 1; j < chain.length; j++) {
      const lj = chain[j].file !== undefined ? chain[j].file! : await fileOf(chain[j].fiber);
      chain[j].file = lj;
      if (lj && lj.absFile === loc.absFile && !drawsNothingOwn(chain[j].fiber)) return j;
    }
  }
  const writers = chain.map((c, i) => ({ c, i })).filter((x) => x.c.wrote !== undefined).sort((a, b) => a.c.wrote! - b.c.wrote!);
  for (const { c, i } of writers) {
    const loc = c.file !== undefined ? c.file! : await fileOf(c.fiber);
    c.file = loc;
    if (!(loc && loc.library) && !drawsNothingOwn(c.fiber) && !passesAlong(chain, i)) return i;
  }
  const app = await pickIn(chain, (loc) => !(loc && loc.library));
  if (app >= 0) return app;
  // only library code around the click: the nearest piece that draws something of its own (the library's
  // Button, not the wrapper inside it that adds a click effect to whatever it gets)
  return Math.max(0, await pickIn(chain, () => true));
}
// A component that draws nothing of its own: every element under it was written by a component outside it
// and only passed through (a wrapper that adds an effect to its children). Not what a designer points at.
export function drawsNothingOwn(f: Fiber): boolean {
  try {
    const cur = currentOf(f);
    return !!cur && drawsSomething(cur) && ownHostsOf(cur).length === 0;
  } catch { return false; }
}
// A component that received the clicked subtree as `children` and handed it on: a library that clones
// its children (Radix's Portal) makes it their owner, but it did not write them. The app's
// `DialogPortal` gets `<DialogPrimitive.Content>` from the app's `DialogContent`, which wrote it.
function passesAlong(chain: ChainItem[], i: number): boolean {
  let passed: ReturnType<typeof passedChildrenOf>;
  try { passed = passedChildrenOf(chain[i].fiber); } catch { return false; }
  if (!passed.stacks.size && !passed.types.size) return false;
  // the very element it received, not just one of the same type: a Card that gets a Button as children
  // and writes its own close Button is the author of the close one
  for (let k = 0; k < i; k++) if (cameFrom(chain[k].fiber, passed)) return true;
  return false;
}
async function pickIn(chain: ChainItem[], ok: (loc: SourceLocation | null) => boolean): Promise<number> {
  for (let i = 0; i < chain.length; i++) {
    const loc = chain[i].file !== undefined ? chain[i].file! : await fileOf(chain[i].fiber);
    chain[i].file = loc;
    if (!ok(loc)) continue;
    if (drawsNothingOwn(chain[i].fiber)) continue;
    let r: Rect | null = null;
    try { r = rectOfFiber(chain[i].fiber); } catch { /* unmounted: no box to measure */ }
    if (r && tooSmall(r)) continue;
    return i;
  }
  return -1;
}

// The component of a chain with this name: the app's own when a library one has the same name (an app
// `Select` wrapping react-select's `Select`), else the first
export async function indexByName(chain: ChainItem[], name: string): Promise<number> {
  let at = chain.map((c, i) => (c.name === name ? i : -1)).filter((i) => i >= 0);
  // none by the function's name: by the name the source writes, which a bundle may have changed (`Grid3`)
  if (!at.length) {
    for (const c of chain) if (c.file === undefined) c.file = await fileOf(c.fiber);
    at = chain.map((c, i) => (c.file && c.file.name === name ? i : -1)).filter((i) => i >= 0);
  }
  for (const i of at) {
    const loc = chain[i].file !== undefined ? chain[i].file! : await fileOf(chain[i].fiber);
    chain[i].file = loc;
    if (loc && !loc.library) return i;
  }
  // no file tells them apart (React keeps no stacks past its limit on a busy page): one that rendered
  // another of the same name wraps it (the app's ToggleGroup around a library's), so the outer one
  let pick = at.length ? at[0] : -1;
  for (const j of at) if (j > pick && isOwnerOf(chain[j].fiber, chain[pick].fiber)) pick = j;
  return pick;
}
// `outer` rendered `inner`, directly or through pieces in between (a library's Switch renders its inner
// Switch through a Wave that clones it: the clone's owner is the Wave, whose owner is the Switch)
const isOwnerOf = (outer: Fiber, inner: Fiber): boolean => {
  // the owner chain ends at the root (owners are components above in the tree): no bound needed
  for (let o = ownerOf(inner); o; o = ownerOf(o)) if (o === outer || o === alternateOf(outer)) return true;
  return false;
};

export const findByName = (name: string): Fiber[] => findComponentsByName(name);

// The review of a change: for each component the agent named, an instance of it on the open screen,
// by the name its source writes. A bundle that joins modules renames a clashing function (`Grid3`): instances
// whose function has the name plus digits count when their source gives the name. When the agent said the
// file, only an instance defined there: another component of the same name (an app `Select` and a library's,
// two `Card`s in two folders) is not that one. Only when no instance's file can be read, the first shown. One
// walk of the tree for the whole list. The instance comes with an element of its own the page shows (its
// portal's, for a dialog), to pin it with the gate.
export interface OnScreen { fiber: Fiber; element: Element }
export async function mountedOnScreen(items: { name: string; file?: string | null }[], locate: (f: Fiber) => Promise<SourceLocation | null> = fileOf): Promise<(OnScreen | null)[]> {
  const names = new Set(items.map((i) => i.name));
  const byName = new Map<string, Fiber[]>();
  const renamedOf = (n: string) => { const m = n.match(/^(.*?)\d+$/); return m && names.has(m[1]) ? m[1] : null; };
  for (const r of appRoots(document)) walk(r.current, (x) => {
    if (!isComponent(x)) return;
    const n = nameOf(x);
    const key = names.has(n) ? n : renamedOf(n);
    if (key) (byName.get(key) || byName.set(key, []).get(key)!).push(x);
  });
  const out: (OnScreen | null)[] = [];
  for (const it of items) {
    const shown: { fiber: Fiber; element: Element; loc: SourceLocation | null }[] = [];
    // at most 50 shown, counted after the checks (not 50 tried: the one of the named file may come later)
    for (const f of byName.get(it.name) || []) {
      if (shown.length >= 50) break;
      const renamed = nameOf(f) !== it.name;
      const loc = renamed || it.file ? await locate(f).catch(() => null) : null;
      if (renamed && !(loc && loc.name === it.name)) continue;
      const element = shownElementOf(f);
      if (element) shown.push({ fiber: f, element, loc });
    }
    let pick: (typeof shown)[number] | null = shown[0] || null;
    if (it.file && shown.length) {
      // the same path written the same way first; a path that only ends like it (a monorepo's other
      // package) after
      const exact = shown.find((s) => s.loc && normFile(s.loc.file) === normFile(it.file!));
      const own = exact || shown.find((s) => s.loc && sameFile(s.loc.file, it.file!));
      pick = own || (shown.some((s) => s.loc) ? null : shown[0]);
    }
    out.push(pick && { fiber: pick.fiber, element: pick.element });
  }
  return out;
}
// an element of the component's own with a box on the page; a component that renders only portals, its portal's
function shownElementOf(f: Fiber): Element | null {
  const cur = currentOf(f);
  const has = (n: Node): n is Element => n.nodeType === 1 && (() => { const r = (n as Element).getBoundingClientRect(); return r.width > 0 && r.height > 0; })();
  return hostsOf(cur, false).map((h) => h.node).find(has) || hostsOf(cur, true).map((h) => h.node).find(has) || null;
}
/** the same instance: a fiber or its alternate */
export const sameInstance = (a: Fiber, b: Fiber): boolean => a === b || alternateOf(a) === b || a === alternateOf(b);
// the same file written two ways: from the app root, absolute, or as a bundler's URL
const normFile = (f: string) => f.replace(/^[a-z]+:\/\/[^/]*/i, '').replace(/[?#].*$/, '').replace(/^\.?\/+/, '');
export function sameFile(a: string, b: string): boolean {
  const x = normFile(a), y = normFile(b);
  return !!x && !!y && (x === y || x.endsWith('/' + y) || y.endsWith('/' + x));
}
