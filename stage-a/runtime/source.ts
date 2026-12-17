// Maps a bundled stack frame (chunk URL:line:col) to the original source file with the chunk's
// source map. Maps are fetched once per chunk, from the dev server, and kept in memory.
import { SourceMapConsumer } from 'source-map-js';

export interface SourceLocation { file: string; absFile: string; line: number; column: number; library: boolean; /** the location is the component's own function, not a line that wrote it (a clone's) */ own?: boolean; /** the name the source gives the component, when the bundle renamed its function (`Typography2`) */ name?: string }

const consumers = new Map<string, Promise<SourceMapConsumer | null>>();
// A frame that already names a file on disk (React 18's `_debugSource`, written by the JSX transform:
// react-internals.ts, sourceFrame) is its own location: there is no chunk and no map to ask.
const onDisk = (url: string) => /^file:\/\//.test(url);

// prune's own requests (maps, chunks) use the fetch from before the safety net (kept when the net goes
// in), so they never count as the app's reads
let pristineFetch: typeof fetch | null = null;
export function keepPristineFetch(f: typeof fetch): void { if (!pristineFetch) pristineFetch = f; }
const ownFetch = (u: string, init?: RequestInit) => (pristineFetch || fetch)(u, init);
const json = (u: string) => ownFetch(u, { cache: 'force-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
// `chunk.js?v=1` → `chunk.js.map?v=1`
const nextTo = (url: string) => { const i = url.search(/[?#]/); return i < 0 ? url + '.map' : url.slice(0, i) + '.map' + url.slice(i); };
// The map next to the chunk (`chunk.js.map`); else the one the chunk names in its last
// `sourceMappingURL` comment, resolved against the chunk's URL. Vite serves its pre-bundled
// dependencies with a version query (`deps/x.js?v=1a2b`), where `url + '.map'` names no file.
async function mapOf(url: string): Promise<{ raw: any; at: string } | null> {
  const next = await json(nextTo(url));
  // a map with no sources answers nothing: Vite answers `chunk.js.map?v=…` for a chunk shared by several
  // pre-bundled entries with an empty map, and the real one is the one the chunk names
  if (next && Array.isArray(next.sources) && next.sources.length) return { raw: next, at: nextTo(url) };
  try {
    const r = await ownFetch(url, { cache: 'force-cache' });
    if (!r.ok) return null;
    const text = await r.text();
    // the comment at the end of the chunk (an inline `data:` map can be long: the end is matched, not a
    // fixed tail; a `sourceMappingURL=` inside the code does not count)
    const m = text.match(/\/[/*][#@]\s*sourceMappingURL=(\S+?)\s*(?:\*\/)?\s*$/);
    const ref = m ? m[1] : '';
    if (!ref) return null;
    const at = new URL(ref, url).href;
    const raw = await json(at);
    // an inline map's relative sources are relative to the chunk itself
    return raw ? { raw, at: /^data:/.test(at) ? url : at } : null;
  } catch { return null; }
}

// Sources a map names relative to itself (Vite's deps: `../../@mui/material/esm/Button/Button.js`)
// become the path they have on the dev server (`/node_modules/@mui/material/…`), so a library's file
// still reads as a library's. Absolute paths and other schemes stay as they are.
export function absoluteSources(raw: any, at: string): any {
  if (!raw || !Array.isArray(raw.sources)) return raw;
  const root: string = raw.sourceRoot || '';
  // a root with its own scheme (`webpack://app/`) is where the bundler names the sources: left to the map
  if (/^[a-z][\w+.-]*:/i.test(root)) return raw;
  const join = (r: string, s: string) => (r && !r.endsWith('/') ? r + '/' : r) + s;
  const sources = raw.sources.map((s: string) => {
    if (typeof s !== 'string' || /^[a-z][\w+.-]*:/i.test(s)) return s;
    const full = join(root, s);
    if (full.startsWith('/')) return full;
    try { return decodeURIComponent(new URL(full, at).pathname); } catch { return s; }
  });
  return { ...raw, sources, sourceRoot: undefined };
}

function consumerFor(url: string): Promise<SourceMapConsumer | null> {
  // only a chunk served over http has a map next to it or named in it
  if (!/^https?:/.test(url)) return Promise.resolve(null);
  let p = consumers.get(url);
  if (!p) {
    p = mapOf(url).then((m) => (m ? new SourceMapConsumer(absoluteSources(m.raw, m.at)) : null)).catch(() => null);
    consumers.set(url, p);
  }
  return p;
}

const texts = new Map<string, Promise<string | null>>();
const textOf = (url: string) => {
  if (!/^https?:/.test(url)) return Promise.resolve(null);
  let p = texts.get(url);
  if (!p) { p = ownFetch(url, { cache: 'force-cache' }).then((r) => (r.ok ? r.text() : null)).catch(() => null); texts.set(url, p); }
  return p;
};
/** The name the source gives a function the bundle renamed (esbuild's `function Typography2` when two
 * pre-bundled modules declare the same name): the name the map records at the function's own declaration
 * in the chunk. Null when the bundle kept the name, or the chunk or its map does not say. */
export async function originalNameAt(url: string, fn: string): Promise<string | null> {
  if (!/^[A-Za-z_$][\w$]*$/.test(fn) || onDisk(url)) return null;
  const [text, c] = await Promise.all([textOf(url), consumerFor(url)]);
  if (!text || !c) return null;
  const decl = new RegExp('\\b(?:function\\s*\\*?\\s*|class\\s+|(?:var|let|const)\\s+)(' + fn.replace(/\$/g, '\\$') + ')\\s*[(={]', 'g');
  const m = decl.exec(text);
  if (!m) return null;
  const at = m.index + m[0].lastIndexOf(fn, m[0].length - 1);
  const before = text.slice(0, at);
  const line = before.split('\n').length;
  const column = at - (before.lastIndexOf('\n') + 1);
  const pos = c.originalPositionFor({ line, column });
  const name = pos && pos.name;
  return name && name !== fn && /^[A-Za-z_$][\w$]*$/.test(name) ? name : null;
}

export function parseFrame(line: string): { url: string; line: number; column: number; fn: string } | null {
  // webpack's eval'd modules (`webpack-internal:///./components/Badge.tsx`, Next with webpack in development)
  // have no map to fetch, but their path says whose code they are (node_modules or not)
  // (a webpack layer in the path has parentheses of its own: `webpack-internal:///(pages-dir-browser)/./x.tsx`)
  const m = line.match(/at (?:(.+?) \()?((?:https?|file|webpack-internal):\/\/\S+?):(\d+):(\d+)\)?\s*$/);
  if (m) return { fn: m[1] || '', url: m[2], line: +m[3], column: +m[4] };
  // Safari and Firefox write a frame as `fn@url:line:column` (Firefox may mark it `async*fn`)
  const j = line.match(/^\s*(?:async\*)?(?:([^@]*)@)?((?:https?|file|webpack-internal):\/\/\S+?):(\d+):(\d+)\s*$/);
  if (!j) return null;
  return { fn: j[1] || '', url: j[2], line: +j[3], column: +j[4] };
}

export function displayPath(abs: string): string {
  const p = abs.replace(/^file:\/\//, '').replace(/^turbopack:\/\/\/\[project\]\//, '');
  const i = p.search(/\/(apps|packages|src|app|components|modules|lib)\//);
  return i >= 0 ? p.slice(i + 1) : p.split('/').slice(-3).join('/');
}

const locationOnDisk = (frame: { url: string; line: number; column: number }): SourceLocation => {
  const raw = frame.url.replace(/^file:\/\//, '');
  let abs = raw;
  try { abs = decodeURIComponent(raw); } catch { /* a `%` that is not an escape: the path as it is */ }
  return { file: displayPath(abs), absFile: abs, line: frame.line, column: frame.column, library: /node_modules|\/next\/dist\//.test(abs) };
};

// A module webpack eval'd in development (`webpack-internal:///(layer)/./components/Probe.tsx`, Next with
// webpack) is named by its path from the project: that says whose file it is, not where in it (its lines are
// the compiled module's, and its map is inside the eval'd code). Line 0: the place is unknown.
export function webpackModulePath(url: string): string | null {
  const m = /^webpack-internal:\/\/\/(?:\([^)]*\)\/)?(.+?)(?:[?#].*)?$/.exec(url);
  if (!m) return null;
  const p = m[1].replace(/^(\.\/)+/, '');
  return p && !/^\.\.\//.test(p) ? p : null;
}

// The original place of a frame. Safari's can be one the map says nothing of: before the first place kept for its line
// (`function X({ children })` at its `{`, the map at the name after it), or on a line the build added at the start of
// the function (React Refresh's `_s();`). The next place kept is the same function's then
function positionIn(c: SourceMapConsumer, frame: { line: number; column: number }) {
  const pos = c.originalPositionFor({ line: frame.line, column: Math.max(0, frame.column - 1) });
  for (let n = 0, next = pos; n < 3; n++) {
    if (next && next.source) return next;
    next = c.originalPositionFor({ line: frame.line + n, column: n ? 0 : Math.max(0, frame.column - 1), bias: SourceMapConsumer.LEAST_UPPER_BOUND });
    if (next && next.source) return next;
  }
  return pos;
}

export async function resolveFrame(frame: { url: string; line: number; column: number }): Promise<SourceLocation | null> {
  if (onDisk(frame.url)) return locationOnDisk(frame);
  const wp = webpackModulePath(frame.url);
  if (wp) return { file: displayPath(wp), absFile: wp, line: 0, column: 0, library: /node_modules|\/next\/dist\//.test(wp) };
  const c = await consumerFor(frame.url);
  if (!c) return null;
  const pos = positionIn(c, frame);
  if (!pos || !pos.source) return null;
  const abs = pos.source.replace(/^file:\/\//, '');
  return { file: displayPath(abs), absFile: abs, line: pos.line || 0, column: (pos.column || 0) + 1, library: /node_modules|\/next\/dist\//.test(abs) };
}

/** The original source text around a bundled frame (from the map's sourcesContent), when the map has it. */
export async function sourceTextFor(frame: { url: string; line: number; column: number }): Promise<{ absFile: string; text: string; line: number } | null> {
  if (onDisk(frame.url)) return null;
  const c = await consumerFor(frame.url);
  if (!c) return null;
  const pos = positionIn(c, frame);
  if (!pos || !pos.source) return null;
  const text = c.sourceContentFor(pos.source, true);
  return text ? { absFile: pos.source.replace(/^file:\/\//, ''), text, line: pos.line || 0 } : null;
}

/** Every original source text in the same chunk's map (for types the component imports from a sibling file). */
export async function chunkSourcesFor(frame: { url: string }): Promise<string[]> {
  if (onDisk(frame.url)) return [];
  const c = await consumerFor(frame.url);
  if (!c) return [];
  const out: string[] = [];
  for (const src of (c as any).sources as string[]) {
    if (/node_modules\/(react|react-dom|next)\//.test(src)) continue;
    const t = c.sourceContentFor(src, true);
    if (t) out.push(t);
  }
  return out;
}
