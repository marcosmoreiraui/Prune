import { afterEach, describe, expect, it, vi } from 'vitest';
import { SourceMapGenerator } from 'source-map-js';
import { absoluteSources, originalNameAt, resolveFrame } from '../runtime/source';

// a chunk of one line whose column 1 maps to a library's file, the way Vite pre-bundles a dependency
function map(source: string) {
  const g = new SourceMapGenerator({ file: 'dep.js' });
  g.addMapping({ generated: { line: 1, column: 0 }, original: { line: 7, column: 2 }, source });
  return g.toJSON();
}
const serve = (files: Record<string, string | object>) => vi.stubGlobal('fetch', vi.fn(async (u: string) => {
  const body = files[u];
  if (body === undefined) return { ok: false, json: async () => null, text: async () => '' };
  return { ok: true, json: async () => (typeof body === 'string' ? JSON.parse(body) : body), text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) };
}));
afterEach(() => vi.unstubAllGlobals());

describe('source maps of a chunk', () => {
  const lib = '../../.pnpm/x/node_modules/@radix-ui/react-checkbox/dist/index.mjs';
  it('finds the map a chunk with a version query names (Vite\'s pre-bundled dependencies)', async () => {
    const url = 'http://localhost:1/node_modules/.vite/deps/checkbox-a.js?v=1a2b';
    serve({ [url]: 'export {};\n//# sourceMappingURL=checkbox-a.js.map', 'http://localhost:1/node_modules/.vite/deps/checkbox-a.js.map': map(lib) });
    const loc = await resolveFrame({ url, line: 1, column: 1 });
    expect(loc && loc.library).toBe(true);
    expect(loc && loc.absFile).toContain('@radix-ui/react-checkbox');
  });
  it('reads an inline map', async () => {
    const url = 'http://localhost:1/src/thing-b.tsx';
    const inline = 'data:application/json;base64,' + Buffer.from(JSON.stringify(map('/app/src/thing.tsx'))).toString('base64');
    serve({ [url]: 'x;\n//# sourceMappingURL=' + inline, [inline]: map('/app/src/thing.tsx') });
    const loc = await resolveFrame({ url, line: 1, column: 1 });
    expect(loc && loc.absFile).toBe('/app/src/thing.tsx');
  });
  it('a source relative to the map keeps its node_modules folder (npm layout, Vite deps)', async () => {
    const url = 'http://localhost:1/node_modules/.vite/deps/mui-d.js?v=9';
    serve({ [url]: 'x;\n//# sourceMappingURL=mui-d.js.map', 'http://localhost:1/node_modules/.vite/deps/mui-d.js.map': map('../../@mui/material/esm/Button/Button.js') });
    const loc = await resolveFrame({ url, line: 1, column: 1 });
    expect(loc!.absFile).toBe('/node_modules/@mui/material/esm/Button/Button.js');
    expect(loc!.library).toBe(true);
  });
  it('an inline map\'s relative sources are relative to the chunk (Vite inlines the maps of its deps)', async () => {
    const url = 'http://localhost:1/node_modules/.vite/deps/emo-e.js?v=9';
    const raw = map('../../@emotion/styled/base/dist/x.esm.js');
    const inline = 'data:application/json;base64,' + Buffer.from(JSON.stringify(raw)).toString('base64');
    serve({ [url]: 'x;\n//# sourceMappingURL=' + inline, [inline]: raw });
    const loc = await resolveFrame({ url, line: 1, column: 1 });
    expect(loc!.absFile).toBe('/node_modules/@emotion/styled/base/dist/x.esm.js');
    expect(loc!.library).toBe(true);
  });
  it('keeps the map next to the chunk first', async () => {
    const url = 'http://localhost:1/c-c.js';
    serve({ [url + '.map']: map('/app/src/c.tsx') });
    expect((await resolveFrame({ url, line: 1, column: 1 }))!.absFile).toBe('/app/src/c.tsx');
  });
});

describe('sources of a map', () => {
  it('a root with a scheme stays the map\'s (webpack://)', () => {
    const raw = { version: 3, sources: ['./src/Button.tsx'], sourceRoot: 'webpack://app/', mappings: '' };
    expect(absoluteSources(raw, 'http://x/_next/static/chunks/a.js.map')).toBe(raw);
  });
  it('a root without a trailing slash is joined with one', () => {
    const raw = { version: 3, sources: ['Button.js'], sourceRoot: '../../@mui/material', mappings: '' };
    expect(absoluteSources(raw, 'http://x/node_modules/.vite/deps/m.js.map').sources[0]).toBe('/node_modules/@mui/material/Button.js');
  });
  it('the map of a chunk with a query is asked for before the query, and a sourceMappingURL inside the code does not count', async () => {
    const url = 'http://localhost:1/node_modules/.vite/deps/q-f.js?v=7';
    serve({ [url]: 'const s = "sourceMappingURL=nope.map";\nexport {};', 'http://localhost:1/node_modules/.vite/deps/q-f.js.map?v=7': map('/node_modules/q/index.js') });
    expect((await resolveFrame({ url, line: 1, column: 1 }))!.absFile).toBe('/node_modules/q/index.js');
  });
});


// Two entries pre-bundled into one shared chunk (`import X from 'lib/X'` and `'lib/Y'`): esbuild renames the
// inner functions that clash (`function Typography2`), the map keeps the name the library writes, and Vite
// answers `chunk.js.map?v=…` with an empty map (it is not one of its entries)
describe('a shared chunk of pre-bundled entries', () => {
  const base = 'http://localhost:1/node_modules/.vite/deps/';
  const code = [
    'var Text = forwardRef(function Text2(p, r) {',
    '  return jsx("p", {});',
    '});',
    'var Box = forwardRef(function Box3(p, r) {',
    '  return jsx("div", {});',
    '});',
    'function Plain(p) {',
    '  return jsx("i", {});',
    '}',
    '//# sourceMappingURL=chunk-s.js.map',
  ].join('\n');
  function chunkMap() {
    const g = new SourceMapGenerator({ file: 'chunk-s.js' });
    const text = '../../lib/esm/Text/Text.js', box = '../../lib-system/esm/Box/createBox.js', plain = '../../lib/esm/Plain/Plain.js';
    g.addMapping({ generated: { line: 1, column: 0 }, original: { line: 20, column: 0 }, source: text });
    g.addMapping({ generated: { line: 1, column: 31 }, original: { line: 20, column: 41 }, source: text, name: 'Text' });
    g.addMapping({ generated: { line: 2, column: 2 }, original: { line: 21, column: 2 }, source: text });
    g.addMapping({ generated: { line: 4, column: 0 }, original: { line: 9, column: 2 }, source: box });
    g.addMapping({ generated: { line: 4, column: 30 }, original: { line: 9, column: 40 }, source: box, name: 'Box' });
    g.addMapping({ generated: { line: 5, column: 2 }, original: { line: 10, column: 4 }, source: box });
    g.addMapping({ generated: { line: 7, column: 0 }, original: { line: 3, column: 0 }, source: plain });
    g.addMapping({ generated: { line: 8, column: 2 }, original: { line: 4, column: 2 }, source: plain });
    return g.toJSON();
  }
  const serveChunk = () => serve({
    [base + 'chunk-s.js?v=5']: code,
    // Vite's answer for a chunk's map asked with the version query: a map with no sources
    [base + 'chunk-s.js.map?v=5']: { version: 3, file: 'chunk-s.js.map?v=5', sources: [], sourcesContent: [], names: [], mappings: ';;;;;;;;;' },
    [base + 'chunk-s.js.map']: chunkMap(),
  });
  it('a map with no sources is no answer: the one the chunk names is read', async () => {
    serveChunk();
    const loc = await resolveFrame({ url: base + 'chunk-s.js?v=5', line: 2, column: 3 });
    expect(loc!.absFile).toBe('/node_modules/lib/esm/Text/Text.js');
    expect(loc!.library).toBe(true);
  });
  it('the name a function has in the source, when the bundle renamed it', async () => {
    serveChunk();
    expect(await originalNameAt(base + 'chunk-s.js?v=5', 'Text2')).toBe('Text');
    expect(await originalNameAt(base + 'chunk-s.js?v=5', 'Box3')).toBe('Box');
  });
  it('no other name for a function the bundle did not rename, or one it does not declare', async () => {
    serveChunk();
    expect(await originalNameAt(base + 'chunk-s.js?v=5', 'Plain')).toBe(null);
    expect(await originalNameAt(base + 'chunk-s.js?v=5', 'Missing')).toBe(null);
  });
});
