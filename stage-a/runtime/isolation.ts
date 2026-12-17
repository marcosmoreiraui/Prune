// Isolation of replicas from the app, in layers, all on by default:
// 1. captured functions (props, context values, state, stores) are transparent during render and
//    inert outside it (handlers and effects are recorded and do not run);
// 2. per replica: a cloned QueryClient (cache copied, staleTime Infinity, mutations blocked), a wrapped
//    tRPC client (queries held, mutations blocked), frozen zustand-like stores, SWR paused;
// 3. while a battery is open: a safety net on fetch/XHR (non-GET), sendBeacon, window.open, WebSocket and
//    BroadcastChannel sends, the clipboard, history, storage and cookies; each replica's iframe has it always,
//    plus a stop on native submits and followed links;
// 4. the app's global DOM (<html>, <body> attributes and children, <head>): what a replica changed there is
//    undone after it mounts or unmounts, so its scroll lock or focus guard never stays on the app; what the app
//    changed meanwhile stays;
// 5. a zone per replica: its effects, and the timers, listeners, observers and reads they leave pending, run
//    in it; a write from a zone is blocked even after the replica closes, and closing it cancels what it left.
// Every blocked write goes to the write log.
import { elementRefOutsideProps, getBridge, isElementOrList, noteReplicaError } from './react-internals';
import { keepPristineFetch } from './source';

export interface WriteRecord { kind: string; label: string; cell: string | null; t: number }
const writes: WriteRecord[] = [];
const reads: { kind: string; label: string; cell: string | null }[] = [];
let activeCell: string | null = null;
let netActive = false;

export const setActiveCell = (id: string | null): void => { activeCell = id; };
export function record(kind: string, label: unknown): void {
  writes.push({ kind, label: String(label).slice(0, 200), cell: activeCell, t: Math.round(performance.now()) });
}
export const writeLog = (): WriteRecord[] => writes.slice();
export const readLog = () => reads.slice();
export function resetLogs(): void { writes.length = 0; reads.length = 0; }

const isPlain = (v: any) => { const p = Object.getPrototypeOf(v); return p === Object.prototype || p === null; };
const isRefKey = (k: string) => /(^ref$|Ref$|^ref[A-Z])/.test(String(k));
// A ref of the app handed to the replica would end up pointing at the replica's node (and at null when
// it unmounts): the replica gets its own.
const freshRef = (x: any) => (x && typeof x === 'object' && 'current' in x ? { current: null } : typeof x === 'function' ? () => {} : x);

let inRender: () => boolean = () => false;
export function setRenderProbe(fn: () => boolean): void { inRender = fn; }

const guards = new WeakMap<Function, Function>();
const originals = new WeakSet<Function>();
export function guard<T>(fn: T, label: string): T {
  if (typeof fn !== 'function' || originals.has(fn as Function)) return fn;
  let g = guards.get(fn as Function);
  if (!g) {
    const f = fn as unknown as (...a: unknown[]) => unknown;
    g = function (this: unknown, ...args: unknown[]) {
      // a render function (render={() => <input ref={appRef}/>}): what it returns is isolated as the props are
      if (inRender()) { const r = f.apply(this, args); return isElementOrList(r) ? guardDeep(r, label || f.name || 'render') : r; }
      record('call', label || f.name || 'function');
      return undefined;
    };
    try { Object.defineProperty(g, 'name', { value: 'pruneGuarded_' + (f.name || 'fn') }); } catch { /* read-only */ }
    for (const k of Object.keys(f)) { try { (g as any)[k] = (f as any)[k]; } catch { /* ignore */ } }
    guards.set(fn as Function, g);
    originals.add(g);
  }
  return g as unknown as T;
}

export function guardDeep(v: any, label: string, d = 0, budget = { n: 6000 }): any {
  const React = getBridge()!.React;
  if (--budget.n < 0) return v;
  if (typeof v === 'function') return guard(v, label);
  if (!v || typeof v !== 'object' || d > 6) return v;
  if (React.isValidElement(v)) {
    const np: any = {};
    let changed = false;
    for (const k of Object.keys(v.props)) { const x = v.props[k]; const y = isRefKey(k) ? freshRef(x) : guardDeep(x, label + '.' + k, d + 1, budget); np[k] = y; if (y !== x) changed = true; }
    // React 18 keeps the element's ref outside its props: the replica gets its own there too
    const outside = elementRefOutsideProps(v);
    if (outside) { np.ref = freshRef(outside); changed = true; }
    return changed ? React.cloneElement(v, np) : v;
  }
  if (Array.isArray(v)) {
    let changed = false;
    const out = v.map((x) => { const y = guardDeep(x, label, d + 1, budget); if (y !== x) changed = true; return y; });
    return changed ? out : v;
  }
  if (!isPlain(v)) return v;
  let changed = false;
  const out: any = {};
  for (const k of Object.keys(v)) { const x = v[k]; const y = isRefKey(k) ? freshRef(x) : guardDeep(x, label + '.' + k, d + 1, budget); out[k] = y; if (y !== x) changed = true; }
  return changed ? out : v;
}

// SWR's config, by its shape: its cache (get/set), whether it is paused, and its timing options. Every
// request SWR makes asks `isPaused()` first; a replica's copy answers yes, so the replica shows what was
// captured and never fetches, and no answer of its lands in the app's live cache
const isSwrConfig = (v: any) => !!v && typeof v === 'object' && typeof v.isPaused === 'function' && typeof v.dedupingInterval === 'number'
  && !!v.cache && typeof v.cache.get === 'function' && typeof v.cache.set === 'function';
const pausedCopies = new WeakMap<object, object>();
// The pause stops requests, not writes: what a replica's effects write (the library's own `mutate`, SWR Infinite's page
// count) would land in the app's cache. While replicas are open, the cache refuses the writes made in a replica's zone;
// the app's go on as ever
const heldCaches = new Map<any, () => void>();
function holdCacheWrites(cache: any): void {
  if (heldCaches.has(cache)) return;
  const undo: (() => void)[] = [];
  for (const m of ['set', 'delete', 'clear'] as const) {
    const orig = cache[m];
    if (typeof orig !== 'function') continue;
    const own = Object.getOwnPropertyDescriptor(cache, m);
    try {
      Object.defineProperty(cache, m, { configurable: true, enumerable: own ? own.enumerable : false, writable: true, value(this: any, ...a: any[]) { if (zone !== null) { record('cache', m === 'clear' ? m : m + ' ' + String(a[0])); return m === 'set' ? this : m === 'delete' ? false : undefined; } return orig.apply(cache, a); } });
      undo.push(() => { if (own) Object.defineProperty(cache, m, own); else delete cache[m]; });
    } catch { /* a sealed cache stays as it is */ }
  }
  heldCaches.set(cache, () => { for (const u of undo) { try { u(); } catch { /* read-only */ } } });
}
function releaseCaches(): void { for (const u of heldCaches.values()) u(); heldCaches.clear(); }
/** what the data library hands a component to write its key (SWR's bound `mutate`), in a replica: nothing is written */
export const inertWrite = (): Promise<undefined> => { record('cache', 'mutate from a replica'); return Promise.resolve(undefined); };
export function pausedDataConfig(v: any): any {
  if (!isSwrConfig(v)) return v;
  holdCacheWrites(v.cache);
  if ((v as any).__prunePaused) return v;
  let c = pausedCopies.get(v);
  if (!c) { const copy = { ...v, isPaused: () => true, __prunePaused: true }; pausedCopies.set(v, copy); c = copy; }
  return c;
}

const isQueryClient = (v: any) => v && typeof v === 'object' && typeof v.getQueryCache === 'function' && typeof v.getDefaultOptions === 'function';
const isStoreApi = (v: any) => v && (typeof v === 'object' || typeof v === 'function') && typeof v.getState === 'function' && typeof v.setState === 'function' && typeof v.subscribe === 'function';
const isTrpcClient = (v: any) => v && typeof v === 'object' && typeof v.query === 'function' && typeof v.mutation === 'function';

export interface CellIsolation {
  id: string;
  replace: Map<any, any>;
  dataFn: ((hash: string, data: any) => any) | null;
  /** a data state forced on a query of the replica's copy of the cache (loading or error), or null */
  stateFor?: ((hash: string) => 'loading' | 'error' | null) | null;
  /** the error a forced error state carries */
  errorFn?: () => Error;
  /** a data state's replica: no query of its copy ever fetches, also one its changed data makes it ask for */
  holdFetches?: boolean;
  stats: { qcCloned: number; queries: number; trpcWrapped: number; storesFrozen: number };
}

// Query states taken when the moment was captured (the live cache keeps changing afterwards).
const cacheSnapshots = new WeakMap<object, any[]>();
export function snapshotQueryCache(qc: any): void {
  if (!qc || typeof qc.getQueryCache !== 'function') return;
  cacheSnapshots.set(qc, qc.getQueryCache().getAll().map((q: any) => ({ queryKey: q.queryKey, queryHash: q.queryHash, state: { ...q.state } })));
}

/** the query states taken at capture (or the live ones, when none were taken) */
export function snapshotOf(qc: any): { queryKey: any; queryHash: string; state: any }[] {
  if (!isQueryClient(qc)) return [];
  return cacheSnapshots.get(qc) || qc.getQueryCache().getAll().map((q: any) => ({ queryKey: q.queryKey, queryHash: q.queryHash, state: q.state }));
}
/** the query client among some values (the contexts above a component) */
export const queryClientIn = (values: any[]): any => values.find(isQueryClient) || null;

// The status a query has before its first answer: 'pending' in TanStack Query 5, 'loading' in 4. Read from the
// library itself (a query built with no state), never assumed.
function pendingStatus(c: any): string {
  try {
    const probe = c.getQueryCache().build(c, { queryKey: ['__prune_probe__'], queryHash: '__prune_probe__' });
    const st = probe.state.status;
    c.getQueryCache().remove(probe);
    // a default `initialData` would start it with data: then it says nothing
    return st === 'loading' ? 'loading' : 'pending';
  } catch { return 'pending'; }
}
// A data state on a query of the replica's copy: no data yet and a fetch in flight (loading), or a failed first
// fetch (error). Its fetch is replaced by one that never ends, so the state stays and nothing is asked.
function forcedState(state: any, kind: 'loading' | 'error', pending: string, err: () => Error): any {
  const base = { ...state, data: undefined, dataUpdatedAt: 0, isInvalidated: false };
  if (kind === 'loading') return { ...base, status: pending, fetchStatus: 'fetching', error: null, errorUpdatedAt: 0 };
  const e = err();
  return { ...base, status: 'error', fetchStatus: 'idle', error: e, errorUpdatedAt: Date.now(), fetchFailureCount: 1, fetchFailureReason: e };
}

function cloneQueryClient(orig: any, cell: CellIsolation): any {
  const QC = orig.constructor;
  const dq = (orig.getDefaultOptions() || {}).queries || {};
  // retryOnMount off: a query left in error (a forced error state) is not fetched again when the replica mounts
  const c = new QC({ defaultOptions: { queries: { ...dq, staleTime: Infinity, gcTime: Infinity, retry: false, retryOnMount: false, refetchOnMount: false, refetchOnWindowFocus: false, refetchOnReconnect: false, refetchInterval: false }, mutations: { retry: false } } });
  let n = 0;
  const pending = cell.stateFor ? pendingStatus(c) : 'pending';
  // a data state changes what the component sees: a query it builds from that (another key) must not ask the app's
  // server either. Every query of this copy gets a fetch that never ends
  const hold = (q: any) => { if (q && typeof q === 'object') q.fetch = () => new Promise(() => {}); return q; };
  if (cell.holdFetches) {
    const qcache = c.getQueryCache();
    const build = qcache.build.bind(qcache);
    qcache.build = (...a: any[]) => hold(build(...a));
  }
  for (const q of cacheSnapshots.get(orig) || orig.getQueryCache().getAll()) {
    const data = cell.dataFn ? cell.dataFn(q.queryHash, q.state.data) : q.state.data;
    const kind = cell.stateFor ? cell.stateFor(q.queryHash) : null;
    const state = kind ? forcedState(q.state, kind, pending, cell.errorFn || (() => new Error('Error'))) : { ...q.state, data, fetchStatus: 'idle' };
    const built = c.getQueryCache().build(c, { queryKey: q.queryKey, queryHash: q.queryHash }, state);
    if (kind) hold(built);
    n++;
  }
  // replicas must never run a mutation
  const mc = c.getMutationCache();
  const build = mc.build.bind(mc);
  mc.build = (client: any, options: any, state: any) => build(client, { ...options, mutationFn: () => { record('mutation', JSON.stringify(options.mutationKey || '?')); return new Promise(() => {}); } }, state);
  cell.stats.queries = n;
  return c;
}

function wrapTrpcClient(cl: any): any {
  return new Proxy(cl, {
    get(t, p) {
      if (p === 'query' || p === 'mutation' || p === 'subscription') {
        return (path: string) => {
          record(p === 'query' ? 'trpc-query-held' : 'trpc-' + String(p), path);
          if (p === 'subscription') return { unsubscribe() {} };
          return new Promise(() => {});
        };
      }
      const v = Reflect.get(t, p, t);
      return typeof v === 'function' ? v.bind(t) : v;
    },
  });
}

function frozenStore(api: any, label: string): any {
  const st = guardDeep(api.getState(), label);
  const api2 = { getState: () => st, getInitialState: () => st, setState: () => record('store-set', label), subscribe: () => () => {}, destroy() {} };
  if (typeof api === 'function') return Object.assign((sel?: (s: any) => any) => (sel ? sel(st) : st), api2);
  return api2;
}

export function isolateValue(v: any, cell: CellIsolation, label: string, d = 0): any {
  const React = getBridge()!.React;
  if (v == null) return v;
  if (cell.replace.has(v)) return cell.replace.get(v);
  if (typeof v === 'function' && isStoreApi(v)) { const c = frozenStore(v, label); cell.replace.set(v, c); cell.stats.storesFrozen++; return c; }
  if (typeof v === 'function') return guard(v, label);
  if (typeof v !== 'object') return v;
  if (isQueryClient(v)) { const c = cloneQueryClient(v, cell); cell.replace.set(v, c); cell.stats.qcCloned++; return c; }
  if (isTrpcClient(v)) { const c = wrapTrpcClient(v); cell.replace.set(v, c); cell.stats.trpcWrapped++; return c; }
  if (isStoreApi(v)) { const c = frozenStore(v, label); cell.replace.set(v, c); cell.stats.storesFrozen++; return c; }
  if (d >= 2 || !isPlain(v) || React.isValidElement(v)) return v;
  let changed = false;
  const out: any = {};
  for (const k of Object.keys(v)) { const x = v[k]; const y = isolateValue(x, cell, label + '.' + k, d + 1); out[k] = y; if (y !== x) changed = true; }
  if (!changed) return v;
  cell.replace.set(v, out);
  return out;
}

// ------------------------------------------------------------------ zones: what a replica runs, and what it leaves

// A replica's code is the app's code, run in the app's window: its effects can start a timer, add a listener or
// ask the network, and those run later, maybe after the replica closed. A zone says «a replica runs this»: its
// effects run in it (react-internals.ts), and what is started in it carries it on. A write from a zone is blocked
// whether the replica is still open or not; closing the zone cancels what it left pending.
interface ZoneState {
  timers: Set<number>; intervals: Set<number>; frames: Set<number>; idles: Set<number>;
  listeners: { target: EventTarget; type: string; fn: EventListener; opts: unknown; remove: (this: EventTarget, type: string, fn: EventListener, opts?: unknown) => void }[];
  observers: Set<{ disconnect(): void }>;
  xhrs: Set<XMLHttpRequest>;
}
let zone: string | null = null;
const zones = new Map<string, ZoneState>();
/** the replica whose code runs now, or null (the app's) */
export const currentZone = (): string | null => zone;
export const zoneOpen = (id: string): boolean => zones.has(id);
export function openZone(id: string): void {
  if (!zones.has(id)) zones.set(id, { timers: new Set(), intervals: new Set(), frames: new Set(), idles: new Set(), listeners: [], observers: new Set(), xhrs: new Set() });
}
function recordFor(z: string | null, kind: string, label: unknown): void { const prev = activeCell; activeCell = z ?? prev; record(kind, label); activeCell = prev; }
/** runs `fn` as replica `id`'s code: the changes to the app's document it makes are the replica's (see watchAppDom) */
export function inZone<T>(id: string, fn: () => T): T {
  if (zone === id) return fn();
  const prev = zone;
  sortWatched(prev !== null);
  zone = id;
  try { return fn(); } finally { sortWatched(true); zone = prev; }
}
/** a callback of zone `z`: runs in it, or not at all once the zone is closed (recorded) */
function zoned<F extends (...a: any[]) => any>(z: string, fn: F, kind: string): F {
  return function (this: unknown, ...a: unknown[]) {
    if (!zones.has(z)) { recordFor(z, 'after-close', kind); return undefined; }
    return inZone(z, () => fn.apply(this, a));
  } as F;
}
let cancelled = 0;
/** how many pending callbacks closing zones cancelled since the page loaded */
export const cancelledByZones = (): number => cancelled;
const natives = { clearTimeout: null as any, clearInterval: null as any, cancelAnimationFrame: null as any, cancelIdleCallback: null as any };
/** closes a replica's zone: what it left pending (timers, frames, listeners, observers, reads) is cancelled */
export function closeZone(id: string): number {
  const s = zones.get(id);
  if (!s) return 0;
  zones.delete(id);
  let n = 0;
  const each = <T,>(set: Set<T>, f: ((x: T) => void) | null) => { for (const x of set) { try { f && f(x); n++; } catch { /* gone */ } } set.clear(); };
  each(s.timers, natives.clearTimeout); each(s.intervals, natives.clearInterval);
  each(s.frames, natives.cancelAnimationFrame); each(s.idles, natives.cancelIdleCallback);
  for (const l of s.listeners) { try { l.remove.call(l.target, l.type, l.fn, l.opts); n++; } catch { /* gone */ } }
  s.listeners.length = 0;
  each(s.observers, (o) => o.disconnect());
  for (const x of s.xhrs) {
    try { for (const k of ['onload', 'onerror', 'onabort', 'onloadend', 'onloadstart', 'onprogress', 'ontimeout', 'onreadystatechange'] as const) (x as any)[k] = null; x.abort(); n++; } catch { /* done */ }
  }
  s.xhrs.clear();
  // not a write: what it cancels is counted (closedZones), the log keeps only what was blocked
  cancelled += n;
  return n;
}

// What starts later carries the zone it was started in. Outside a zone each of these calls the browser's own.
function zonesOn(w: Window & typeof globalThis): (() => void)[] {
  const undo: (() => void)[] = [];
  const patch = (obj: any, key: string, make: (orig: any) => any) => {
    const orig = obj && obj[key];
    if (typeof orig !== 'function') return null;
    obj[key] = make(orig);
    undo.push(() => { obj[key] = orig; });
    return orig;
  };
  natives.clearTimeout = w.clearTimeout.bind(w);
  natives.clearInterval = w.clearInterval.bind(w);
  natives.cancelAnimationFrame = typeof w.cancelAnimationFrame === 'function' ? w.cancelAnimationFrame.bind(w) : null;
  natives.cancelIdleCallback = typeof (w as any).cancelIdleCallback === 'function' ? (w as any).cancelIdleCallback.bind(w) : null;
  // a timer-like call: the callback runs in the zone, its handle is kept to cancel it when the zone closes
  const timed = (key: string, set: (s: ZoneState) => Set<number>, once: boolean) => patch(w, key, (orig) => function (this: unknown, cb: any, ...rest: any[]) {
    const z = zone;
    if (z === null || typeof cb !== 'function') return orig.call(w, cb, ...rest);
    const s = zones.get(z);
    if (!s) { recordFor(z, 'after-close', key); return 0; }
    const run = zoned(z, cb, key);
    let h = 0;
    h = orig.call(w, function (this: unknown, ...a: unknown[]) { if (once) set(s).delete(h); return run.apply(this, a); }, ...rest);
    set(s).add(h);
    return h;
  });
  timed('setTimeout', (s) => s.timers, true);
  timed('setInterval', (s) => s.intervals, false);
  timed('requestAnimationFrame', (s) => s.frames, true);
  timed('requestIdleCallback', (s) => s.idles, true);
  patch(w, 'queueMicrotask', (orig) => function (cb: any) { const z = zone; return orig.call(w, z !== null && typeof cb === 'function' ? zoned(z, cb, 'microtask') : cb); });
  // listeners on the app's window, document and nodes added in a zone: one wrapper per listener and zone, so
  // the app's removeEventListener with its own function still finds it
  // (on EventTarget's prototype, and on the window itself when it has its own: some environments bind them there)
  const wrappers = new WeakMap<object, Map<string, EventListener>>();
  const ET = w.EventTarget && w.EventTarget.prototype;
  const holders = [ET, Object.prototype.hasOwnProperty.call(w, 'addEventListener') ? w : null].filter(Boolean) as any[];
  for (const holder of holders) {
    const remove = holder.removeEventListener;
    patch(holder, 'addEventListener', (add) => function (this: EventTarget, type: string, l: any, opts?: unknown) {
      const z = zone;
      if (z === null || !l || (typeof l !== 'function' && typeof l.handleEvent !== 'function')) return add.call(this, type, l, opts);
      const s = zones.get(z);
      if (!s) { recordFor(z, 'after-close', 'addEventListener ' + type); return undefined; }
      let m = wrappers.get(l);
      if (!m) { m = new Map(); wrappers.set(l, m); }
      let fn = m.get(z);
      if (!fn) { fn = zoned(z, function (this: unknown, e: Event) { try { return typeof l === 'function' ? l.call(this, e) : l.handleEvent(e); } catch (err) { noteReplicaError(err); throw err; } }, 'listener ' + type); m.set(z, fn); }
      s.listeners.push({ target: this, type, fn, opts, remove });
      return add.call(this, type, fn, opts);
    });
    patch(holder, 'removeEventListener', (rm) => function (this: EventTarget, type: string, l: any, opts?: unknown) {
      const m = l && wrappers.get(l);
      if (m) for (const fn of m.values()) rm.call(this, type, fn, opts);
      return rm.call(this, type, l, opts);
    });
  }
  // observers made in a zone call back in it and are disconnected when it closes
  for (const name of ['ResizeObserver', 'MutationObserver', 'IntersectionObserver', 'PerformanceObserver'] as const) {
    patch(w, name, (O) => {
      const P = function (this: unknown, cb: any, ...rest: any[]) {
        const z = zone;
        const s = z !== null ? zones.get(z) : null;
        const inst = new O(s && typeof cb === 'function' ? zoned(z!, cb, name) : cb, ...rest);
        if (s) s.observers.add(inst);
        return inst;
      } as any;
      P.prototype = O.prototype;
      for (const k of Object.getOwnPropertyNames(O)) if (!(k in P)) { try { P[k] = O[k]; } catch { /* read-only */ } }
      return P;
    });
  }
  return undo;
}

// ------------------------------------------------------------------ safety net (while a battery is open)

let netInstalled = false;
// prune's own local server (comments) is not the app: its requests pass
let ownOrigin = '';
export function allowOwnOrigin(origin: string): void { ownOrigin = origin; }
/** what of prune's script URL is prune's own: its server's origin, or its path on the app's origin when the dev
 * server forwards to it (the installed Vite plugin), so the app's own writes to that origin stay blocked */
export function ownPrefixOf(scriptBase: string): string { return scriptBase.replace(/dist\/?$/, ''); }
const restorers: (() => void)[] = [];
// a Request made in another window (a replica's iframe) is not `instanceof` this window's Request:
// told apart by shape, or its method would read as GET
const isRequestLike = (x: any): x is Request => !!x && typeof x === 'object' && typeof x.url === 'string' && typeof x.method === 'string';

// The net on one window: writes are blocked and recorded while `active()` says so. The app's window
// gets it while a battery is open; each replica's iframe always (a replica is a picture). Returns what
// undoes it.
function netOn(w: Window & typeof globalThis, active: () => boolean, cell: () => string | null): (() => void)[] {
  const undo: (() => void)[] = [];
  const rec = (kind: string, label: unknown) => { const prev = activeCell; activeCell = cell() ?? prev; record(kind, label); activeCell = prev; };
  // prune's loader put its own fetch and sendBeacon in the page before the app's code ran (netHubOf): what the
  // app kept of them (`const f = window.fetch`) calls the hub's current one, which the net replaces
  const hub = netHubOf(w);
  const origFetch: typeof fetch = hub && typeof hub.fetch === 'function' ? hub.fetch : w.fetch;
  const netFetch = function (input: RequestInfo | URL, init?: RequestInit) {
    const method = ((init && init.method) || (isRequestLike(input) ? input.method : 'GET')).toUpperCase();
    const url = typeof input === 'string' ? input : isRequestLike(input) ? input.url : String(input);
    // compared resolved, so `/__prune-dev/../api/save` is the app's, not prune's
    let abs = url;
    try { abs = new URL(url, w.location.href).href; } catch { /* as written */ }
    const own = !!ownOrigin && abs.startsWith(ownOrigin);
    // Next's dev overlay posts to its own /__nextjs… routes on the page's origin: only those, by path, not a URL that names them
    let nextDev = false;
    // a replica's blank document takes the app's base: the routes are the app's
    try { const base = new URL(w.document.baseURI || w.location.href), u = new URL(url, base); nextDev = u.origin === base.origin && u.pathname.startsWith('/__nextjs'); } catch { /* not a URL */ }
    if (active() && !own && method !== 'GET' && method !== 'HEAD' && !nextDev) { rec('fetch', method + ' ' + url); return new Promise(() => {}); }
    if (active()) reads.push({ kind: 'fetch', label: url.slice(0, 200), cell: cell() ?? activeCell });
    const got = origFetch.call(w, input as RequestInfo, init);
    // a read asked in a zone answers only while the zone is open: `await fetch(…)` then a write does not go on
    // after the replica closed
    const z = zone;
    if (z === null || !got || typeof (got as any).then !== 'function') return got;
    return new w.Promise<Response>((ok, fail) => got.then(
      (v) => { if (zones.has(z)) ok(v); else recordFor(z, 'after-close', 'fetch ' + url); },
      (e) => { if (zones.has(z)) fail(e); },
    ));
  } as typeof fetch;
  if (hub && typeof hub.fetch === 'function') { hub.fetch = netFetch; undo.push(() => { hub.fetch = origFetch; }); }
  else { w.fetch = netFetch; undo.push(() => { w.fetch = origFetch; }); }
  const XP = w.XMLHttpRequest.prototype;
  const XO = XP.open, XS = XP.send;
  XP.open = function (this: XMLHttpRequest & { __pr?: { m: string; u: string } }, m: string, u: string | URL, ...r: any[]) {
    this.__pr = { m: String(m).toUpperCase(), u: String(u) };
    return (XO as any).call(this, m, u, ...r);
  } as typeof XO;
  XP.send = function (this: XMLHttpRequest & { __pr?: { m: string; u: string } }, body?: Document | XMLHttpRequestBodyInit | null) {
    const c = this.__pr || { m: 'GET', u: '' };
    if (active() && c.m !== 'GET' && c.m !== 'HEAD') { rec('xhr', c.m + ' ' + c.u); return; }
    const s = zone !== null ? zones.get(zone) : null;
    if (s) s.xhrs.add(this);
    return XS.call(this, body);
  };
  undo.push(() => { XP.open = XO; XP.send = XS; });
  const nav = w.navigator;
  if (hub && typeof hub.beacon === 'function') {
    const SB = hub.beacon;
    hub.beacon = function (u: string | URL, d?: BodyInit | null) { if (active()) { rec('beacon', u); return true; } return SB.call(nav, u, d); };
    undo.push(() => { hub.beacon = SB; });
  } else if (nav.sendBeacon) {
    const SB = nav.sendBeacon.bind(nav);
    nav.sendBeacon = (u: string | URL, d?: BodyInit | null) => { if (active()) { rec('beacon', u); return true; } return SB(u, d); };
    undo.push(() => { nav.sendBeacon = SB; });
  }
  const clip = nav.clipboard as any;
  if (clip) for (const m of ['writeText', 'write'] as const) {
    const o = clip[m];
    if (typeof o !== 'function') continue;
    const own = Object.prototype.hasOwnProperty.call(clip, m);
    try {
      clip[m] = function (this: unknown, ...a: any[]) { if (active() && !ownClipboard) { rec('clipboard', m); return Promise.resolve(); } return o.apply(clip, a); };
      undo.push(() => { try { if (own) clip[m] = o; else delete clip[m]; } catch { /* read-only */ } });
    } catch { /* read-only */ }
  }
  const origOpen = w.open;
  w.open = function (this: Window, ...a: any[]) { if (active()) { rec('open', a[0]); return null; } return (origOpen as any).apply(w, a); } as typeof w.open;
  undo.push(() => { w.open = origOpen; });
  // sending is the write; opening a socket or a channel is not (Vite's own reload socket lives here)
  if (w.WebSocket) {
    const WS = w.WebSocket.prototype.send;
    // the dev server's own reload socket keeps the page alive (Next pings it): not the app's write
    const devServer = (ws: WebSocket) => ws.protocol === 'vite-hmr' || /\/_next\/(webpack-hmr|hmr)\b|\/__turbopack/.test(ws.url) || (!!ownOrigin && ws.url.startsWith(ownOrigin.replace(/^http/, 'ws')));
    w.WebSocket.prototype.send = function (this: WebSocket, d: any) { if (active() && !devServer(this)) { rec('websocket', this.url); return; } return WS.call(this, d); };
    undo.push(() => { w.WebSocket.prototype.send = WS; });
  }
  if (w.BroadcastChannel) {
    const BP = w.BroadcastChannel.prototype.postMessage;
    w.BroadcastChannel.prototype.postMessage = function (this: BroadcastChannel, m: any) { if (active()) { rec('broadcast', this.name); return; } return BP.call(this, m); };
    undo.push(() => { w.BroadcastChannel.prototype.postMessage = BP; });
  }
  for (const m of ['pushState', 'replaceState'] as const) {
    const h = w.history, o = h[m];
    h[m] = function (this: History, ...a: any[]) { if (active()) { rec('history', m + ' ' + a[2]); return; } return (o as any).apply(this, a); } as any;
    undo.push(() => { h[m] = o; });
  }
  const SP = w.Storage.prototype;
  for (const m of ['setItem', 'removeItem', 'clear'] as const) {
    const o = SP[m];
    SP[m] = function (this: Storage, ...a: any[]) { if (active() && !(ownStorage !== null && a[0] === ownStorage)) { rec('storage', m + ' ' + (a[0] || '')); return; } return (o as any).apply(this, a); } as any;
    undo.push(() => { (SP as any)[m] = o; });
  }
  const doc = w.document;
  const cookieDesc = Object.getOwnPropertyDescriptor(w.Document.prototype, 'cookie')!;
  Object.defineProperty(doc, 'cookie', {
    configurable: true,
    get() { return cookieDesc.get!.call(doc); },
    set(v) { if (active()) { rec('cookie', String(v).split('=')[0]); return; } cookieDesc.set!.call(doc, v); },
  });
  undo.push(() => { delete (doc as any).cookie; });
  return undo;
}

// prune's own copy (the comments as Markdown) is not the app's write: it goes through while a battery is open
let ownClipboard = false;
export function writeOwnClipboard(text: string): Promise<void> {
  ownClipboard = true;
  try { return navigator.clipboard.writeText(text); } finally { ownClipboard = false; }
}

// what prune keeps for the tab (ui/own-storage.ts) is not the app's write either: that one key goes through, only during
// this call, and only under prune's own prefix
let ownStorage: string | null = null;
export function writeOwnStorage(store: Storage, key: string, value: string | null): void {
  if (!key.startsWith('prune:')) throw new Error('not a key of prune: ' + key);
  ownStorage = key;
  try { if (value === null) store.removeItem(key); else store.setItem(key, value); } finally { ownStorage = null; }
}

/** the hub prune's loader puts in the page before the app's code (package/loader-core.mjs, holdNetwork): the
 * page's fetch and sendBeacon call its current ones */
export function netHubOf(w: Window): { fetch?: typeof fetch; beacon?: (u: string | URL, d?: BodyInit | null) => boolean } | null {
  const h = (w as any).__pruneNet;
  return h && typeof h === 'object' ? h : null;
}

export function installSafetyNet(): void {
  if (netInstalled) return;
  netInstalled = true;
  const hub = netHubOf(window);
  keepPristineFetch((hub && hub.fetch ? hub.fetch : window.fetch).bind(window));
  // on while a replica is open, and for what a replica's zone runs, open or closed
  restorers.push(...zonesOn(window), ...netOn(window, () => netActive || zone !== null, () => zone));
}

// A replica's own document shares the app's origin: a native form submit or a followed link in it
// would load the app (and send the form) inside the iframe, and its storage and cookies are the app's.
// Its window gets the net for good, plus a stop on submits and link clicks.
export function installCellNet(win: Window, cellId: string): void {
  const w = win as Window & typeof globalThis;
  netOn(w, () => true, () => cellId);
  const stop = (kind: string, label: (e: Event) => string) => (e: Event) => {
    const l = label(e);
    if (l === '') return;
    e.preventDefault();
    const prev = activeCell; activeCell = cellId; record(kind, l); activeCell = prev;
  };
  const formLabel = (f: HTMLFormElement) => (f.method || 'get').toUpperCase() + ' ' + (f.getAttribute('action') || '');
  w.document.addEventListener('submit', stop('submit', (e) => formLabel(e.target as HTMLFormElement)), true);
  // form.submit() sends without a submit event
  w.HTMLFormElement.prototype.submit = function (this: HTMLFormElement) { const prev = activeCell; activeCell = cellId; record('submit', formLabel(this)); activeCell = prev; };
  w.document.addEventListener('click', stop('link', (e) => { const a = (e.target as Element | null)?.closest?.('a[href], area[href]'); return a ? a.getAttribute('href') || '' : ''; }), true);
  // a navigation no listener can stop (location.href = …) is at least recorded
  w.addEventListener('pagehide', () => { const prev = activeCell; activeCell = cellId; record('navigation', 'the replica document unloaded'); activeCell = prev; });
}
export function setSafetyNet(on: boolean): void { netActive = on; if (!on) releaseCaches(); }
/** runs `fn` with the safety net on (and back as it was after): app code prune calls outside a replica */
export function withSafetyNet<T>(fn: () => T): T {
  installSafetyNet();
  const was = netActive;
  netActive = true;
  try { return fn(); } finally { netActive = was; }
}
export function uninstallSafetyNet(): void { while (restorers.length) restorers.pop()!(); netInstalled = false; netActive = false; }

// ------------------------------------------------------------------ the app's global DOM

export interface DomSnapshot { html: Record<string, string>; body: Record<string, string>; bodyKids: Set<Node>; headKids: Set<Node>; bodyOrder: Node[] }

function attrMap(el: Element): Record<string, string> {
  const out: Record<string, string> = {};
  for (const a of Array.from(el.attributes)) out[a.name] = a.value;
  return out;
}
export function snapshotGlobalDom(): DomSnapshot {
  const kids = Array.from(document.body.childNodes);
  return { html: attrMap(document.documentElement), body: attrMap(document.body), bodyKids: new Set(kids), headKids: new Set(Array.from(document.head.childNodes)), bodyOrder: kids };
}
function restoreAttrs(el: Element, want: Record<string, string>): number {
  let n = 0;
  for (const a of Array.from(el.attributes)) if (!(a.name in want)) { el.removeAttribute(a.name); n++; }
  for (const [k, v] of Object.entries(want)) if (el.getAttribute(k) !== v) { el.setAttribute(k, v); n++; }
  return n;
}
// Undoes what replicas did to <html>, <body> and <head> since the snapshot (prune's own nodes excepted).
export function restoreGlobalDom(s: DomSnapshot): number {
  let n = restoreAttrs(document.documentElement, s.html) + restoreAttrs(document.body, s.body);
  for (const k of Array.from(document.body.childNodes)) if (!s.bodyKids.has(k) && !(k as Element).matches?.('prune-root')) { k.remove(); n++; }
  for (const k of Array.from(document.head.childNodes)) if (!s.headKids.has(k) && !(k as Element).matches?.('style[data-prune-fonts]')) { k.remove(); n++; }
  // nodes the replica moved (a focus guard re-appended at the end of <body>) go back to their place
  const now = Array.from(document.body.childNodes).filter((k) => s.bodyKids.has(k));
  const want = s.bodyOrder.filter((k) => k.parentNode === document.body);
  if (now.some((k, i) => k !== want[i])) {
    for (let i = want.length - 1; i >= 0; i--) {
      const next = want[i + 1] || null;
      if (want[i].nextSibling !== next && !(next === null && want[i] === document.body.lastChild)) { document.body.insertBefore(want[i], next); n++; }
    }
  }
  if (n) record('dom-restored', n + ' changes to the app document undone');
  return n;
}

// ------------------------------------------------------------------ any change to the app's DOM while a replica mounts

// Records every change to the app's document while a replica mounts or unmounts, each marked as the
// replica's or the app's. The replica's: made while a zone ran (taken out of the observers when a zone starts
// and ends), or a node a replica's root drew (a portal it sent to the app's <body> in a later render). Only those
// are undone, on <html>, <body> and <head> themselves (scroll locks, focus guards, injected styles of the
// replica's libraries); the app's own changes in the meantime (a toast it opens, a theme attribute) stay.
// The replica's changes deeper in the app's tree are not touched (React would lose track of them) but
// recorded as 'app-dom-changed', so a measurement sees them.
// Every live watcher: when one undoes its changes, the others must not record that undo as new changes
// (with many replicas mounting at once, each would undo the previous undo: a cascade).
interface Watched { r: MutationRecord; ours: boolean }
interface Watcher { mo: MutationObserver; muts: Watched[] }
const watchers = new Set<Watcher>();
const take = (w: Watcher, ours: boolean) => { for (const r of w.mo.takeRecords()) w.muts.push({ r, ours }); };
/** what the observers hold so far is a zone's (ours) or the app's */
function sortWatched(ours: boolean): void { for (const w of watchers) take(w, ours); }
/** whether a node is drawn by a replica's root (a seam: set by the replica module, which knows the roots) */
let drawnByReplica: (n: Node) => boolean = () => false;
export function setDrawnByReplica(fn: (n: Node) => boolean): void { drawnByReplica = fn; }
// The styles a replica's render adds to the app's <head> (a CSS-in-JS library writes the style of a
// variant the page never showed when it is first drawn). The app's <head> is put back as it was, but those
// styles are the replicas': prune keeps their text here, in memory, and copies it into every replica
// document. The library won't write them again (it remembers what it already inserted).
export const keptStyles = new Set<string>();
function styleText(el: Element): string {
  try { const rules = (el as HTMLStyleElement).sheet && (el as HTMLStyleElement).sheet!.cssRules; if (rules && rules.length) return Array.from(rules).map((r) => r.cssText).join('\n'); } catch { /* cross-origin */ }
  return el.textContent || '';
}

export function watchAppDom(): () => number {
  const w: Watcher = { muts: [], mo: null as unknown as MutationObserver };
  // what the observer hands over by itself was not taken when a zone ended: the app's
  w.mo = new MutationObserver((list) => { for (const r of list) w.muts.push({ r, ours: false }); });
  w.mo.observe(document.documentElement, { subtree: true, attributes: true, attributeOldValue: true, childList: true, characterData: true, characterDataOldValue: true });
  watchers.add(w);
  const top = (n: Node) => n === document.documentElement || n === document.body || n === document.head;
  const ours = (m: Watched) => m.ours || (m.r.type === 'childList' && Array.from(m.r.addedNodes).some((a) => { try { return drawnByReplica(a); } catch { return false; } }));
  return () => {
    take(w, zone !== null);
    w.mo.disconnect();
    watchers.delete(w);
    // the others keep what they saw so far; what this undo does next is not theirs
    for (const o of watchers) take(o, zone !== null);
    const muts = w.muts.filter(ours).map((m) => m.r);
    let n = 0;
    // the styles a replica's library added are kept in the order it added them: two rules of the same weight
    // (a library's `.x.Mui-disabled` and `.x.MuiButton-loading`) are settled by that order. The undo below
    // walks the changes backwards, so they are collected first (only those still there: one the library took
    // out again is not kept)
    const added: string[] = [];
    for (const m of muts) if (m.type === 'childList' && top(m.target)) for (const a of Array.from(m.addedNodes)) if (a.parentNode === m.target && (a as Element).tagName === 'STYLE' && !(a as Element).matches?.('style[data-prune-fonts]')) { const t = styleText(a as Element); if (t) added.push(t); }
    for (const t of added) keptStyles.add(t);
    for (let i = muts.length - 1; i >= 0; i--) {
      const m = muts[i];
      const target = m.target as Element;
      if (target.closest?.('prune-root') || target.matches?.('style[data-prune-fonts]')) continue;
      if (!top(target)) { record('app-dom-changed', `${m.type} ${target.nodeName}${m.attributeName ? ' ' + m.attributeName : ''}`); continue; }
      if (m.type === 'attributes' && m.attributeName) {
        if (m.oldValue === null) target.removeAttribute(m.attributeName); else target.setAttribute(m.attributeName, m.oldValue);
        n++;
      } else if (m.type === 'childList') {
        for (const a of Array.from(m.addedNodes)) if (a.parentNode === target && !(a as Element).matches?.('prune-root, style[data-prune-fonts]')) {
          target.removeChild(a); n++;
        }
        for (const r of Array.from(m.removedNodes)) if (!r.parentNode) { target.insertBefore(r, m.nextSibling && m.nextSibling.parentNode === target ? m.nextSibling : null); n++; }
      }
    }
    for (const o of watchers) o.mo.takeRecords();
    if (n) record('dom-restored', n + ' changes to <html>, <body> or <head> undone');
    return n;
  };
}
