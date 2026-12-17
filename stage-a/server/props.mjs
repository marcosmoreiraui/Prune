// A component's props, read with the app's own TypeScript checker. The page sends where the component
// is (its definition, or the line that renders it, from the source maps) or just its name, never
// captured values. The server only reads files inside the app root it was started with, never imports
// or runs app code, and keeps nothing on disk. It runs in a worker (server/props-worker.mjs) so a slow
// first answer never blocks the rest of the server.
import fs from 'node:fs';
import { STYLING } from './react-props.mjs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { bindingsOf, usesIn } from './usages.mjs';
import { dataStates } from './states.mjs';

const EXT = /\.(tsx?|jsx?|mts|cts)$/;
// inherited HTML attributes that still matter for how a component looks
const DOM_KEEP = new Set(['disabled']);
const MAX_VALUES = 200;
const MAX_PROPS = 80;
const MAX_FILE = 2_000_000;
// a project's checker is kept for the last few tsconfigs; a service that grew too many roots starts over
const MAX_SERVICES = 2;
const MAX_ROOTS = 400;
const MAX_ANSWERS = 500;
// Examples: files read for the uses of a component, and uses sent back
const MAX_USAGE_FILES = 8000;
const MAX_USES = 300;
const SKIP_DIRS = /^(node_modules|\.next|\.turbo|\.git|dist|build|out|coverage|\.cache|storybook-static)$/;

// the words of a name or a path, lower case: `SearchInput` → search, input; `ui/date-picker` → ui, date, picker
export const wordsOf = (s) => String(s).replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1);

/** The patterns of a monorepo's packages in a folder: package.json `workspaces` (a list, or `{ packages }`), or
 *  the `packages:` of a pnpm-workspace.yaml; null when the folder is not a monorepo's root. */
function workspacePatterns(d) {
  try {
    const y = fs.readFileSync(path.join(d, 'pnpm-workspace.yaml'), 'utf8');
    const out = [];
    let on = false;
    for (const line of y.split('\n')) {
      if (/^packages\s*:/.test(line)) { on = true; continue; }
      if (on && /^\S/.test(line)) on = false;
      const m = on && line.match(/^\s*-\s*['"]?([^'"#]+?)['"]?\s*(#.*)?$/);
      if (m) out.push(m[1]);
    }
    if (out.length) return out;
  } catch { /* no pnpm workspace here */ }
  try {
    const w = JSON.parse(fs.readFileSync(path.join(d, 'package.json'), 'utf8')).workspaces;
    const list = Array.isArray(w) ? w : w && Array.isArray(w.packages) ? w.packages : null;
    return list && list.length ? list.filter((x) => typeof x === 'string') : null;
  } catch { return null; }
}
/** The folders a pattern names: `packages/*` its subfolders with a package.json, `libs/**` the folder itself
 *  (all below), `tools/ds` that one. Negations (`!x`) name none. */
function foldersOf(d, pattern) {
  if (pattern.startsWith('!')) return [];
  const p = pattern.replace(/\/+$/, '');
  if (p.endsWith('/**')) return [path.join(d, p.slice(0, -3))];
  if (p.endsWith('/*')) {
    const base = path.join(d, p.slice(0, -2));
    try { return fs.readdirSync(base, { withFileTypes: true }).filter((e) => e.isDirectory() && fs.existsSync(path.join(base, e.name, 'package.json'))).map((e) => path.join(base, e.name)); } catch { return []; }
  }
  return p.includes('*') ? [] : [path.join(d, p)];
}
const isWithin = (f, dir) => f === dir || f.startsWith(dir + path.sep);
/** The monorepo an app is a package of: the nearest folder above it, up to its repository's root (the one with
 *  .git) and never the home folder or /, whose workspace patterns name the app. Its other packages (a design
 *  system in packages/) are the app's own code too; the rest of that folder is not. */
export function workspaceOf(root) {
  const home = os.homedir();
  // an app that is a repository of its own is not a package of a monorepo above it
  if (fs.existsSync(path.join(root, '.git'))) return null;
  for (let d = path.dirname(root); d !== path.dirname(d) && d !== home; d = path.dirname(d)) {
    const patterns = workspacePatterns(d);
    if (patterns) {
      // a pattern that names the root itself (`.`) or a folder outside it (`../x`) opens nothing
      const packages = [...new Set(patterns.flatMap((p) => foldersOf(d, p)).filter((f) => isWithin(f, d) && f !== d))].map((f) => { try { return fs.realpathSync(f); } catch { return null; } }).filter(Boolean);
      if (packages.some((f) => isWithin(root, f))) return { root: d, packages };
    }
    if (fs.existsSync(path.join(d, '.git'))) return null;
  }
  return null;
}
/** The monorepo's root folder, or null (for tests and docs). */
export const workspaceRootOf = (root) => { try { const w = workspaceOf(fs.realpathSync(root)); return w ? w.root : null; } catch { return null; } };

const SKIP_SEGMENT = /(^|\/)(node_modules|dist|build|out|\.next|\.turbo)\//;

export function createPropsService({ root, typescript = null }) {
  const realRoot = fs.realpathSync(root);
  // the app's folder, and the other packages of its monorepo when it is one: a component it imports from one
  const workspace = workspaceOf(realRoot);
  const realWorkspace = workspace ? (() => { try { return fs.realpathSync(workspace.root); } catch { return null; } })() : null;
  const packages = workspace ? workspace.packages : [];
  const services = new Map();
  const answers = new Map();
  let index = null;

  const inside = (real) => isWithin(real, realRoot) || packages.some((p) => isWithin(real, p));
  /** a path from the page (absolute, file://, or the bundler's virtual project path) to a file inside the root */
  function resolveFile(file) {
    if (typeof file !== 'string' || file.length > 1024) return null;
    const clean = file.replace(/^file:\/\//, '').replace(/^turbopack:\/\/\/\[project\]\//, '').replace(/^webpack:\/\/[^/]*\//, '').replace(/\?.*$/, '');
    let f = clean;
    if (!path.isAbsolute(f)) f = path.join(realRoot, f);
    let real;
    try { real = fs.realpathSync(f); } catch {
      // a bundler's path from the app root (`/src/App.tsx`, what Vite's source maps give), or from the
      // monorepo's (`packages/ui/button.tsx`)
      try { real = fs.realpathSync(path.join(realRoot, f)); } catch {
        try { if (!realWorkspace) return null; real = fs.realpathSync(path.join(realWorkspace, clean.replace(/^\/+/, ''))); } catch { return null; }
      }
    }
    if (!inside(real)) return null;
    if (!EXT.test(real) || /\/node_modules\//.test(real)) return null;
    // a package of the monorepo: its sources, not what it publishes (dist/*.d.ts goes the library's way)
    if (!isWithin(real, realRoot)) {
      const pkg = packages.find((p) => isWithin(real, p));
      if (/\.d\.[mc]?ts$/.test(real) || !pkg || SKIP_SEGMENT.test(real.slice(pkg.length))) return null;
    }
    try { if (fs.statSync(real).size > MAX_FILE) return null; } catch { return null; }
    return real;
  }

  function findTsconfig(file) {
    for (let d = path.dirname(file); inside(d); d = path.dirname(d)) {
      const c = path.join(d, 'tsconfig.json');
      if (fs.existsSync(c)) return c;
      if (d === realRoot) break;
    }
    return null;
  }

  // the app's TypeScript, resolved from the app (prune's own may be a version without this API)
  function loadTs(dir) {
    const ts = createRequire(path.join(dir, 'noop.js'))('typescript');
    if (typeof ts.createLanguageService !== 'function') throw new Error(`TypeScript ${ts.version || '?'} in the app has no createLanguageService`);
    return ts;
  }
  // Why the app's code can't be read at all, for the page to say it (a question that failed for a reason of its own
  // has none): the app has no TypeScript, or one without this API. Not when a package of it was read with its own
  function whyUnread() {
    if (typescript || services.size) return null;
    try { loadTs(realRoot); return null; } catch (e) { return e && e.code === 'MODULE_NOT_FOUND' ? 'notypescript' : 'tsversion'; }
  }
  const saying = (op) => (args) => {
    let r; try { r = op(args); } catch (e) { r = { error: String((e && e.message) || e).slice(0, 300) }; }
    const why = r && r.error && (whyUnread() || r.why);
    return why ? { ...r, why } : r;
  };

  function serviceFor(cfg) {
    let s = services.get(cfg);
    const cfgTime = fs.statSync(cfg).mtimeMs;
    if (s && s.cfgTime === cfgTime && s.roots.size - s.baseRoots < MAX_ROOTS) { services.delete(cfg); services.set(cfg, s); return s; }
    if (s) { s.ls.dispose(); services.delete(cfg); }
    while (services.size >= MAX_SERVICES) { const [k, old] = services.entries().next().value; old.ls.dispose(); services.delete(k); }
    // a package of the monorepo may have no TypeScript of its own (pnpm): the app's then
    const ts = typescript || (() => { try { return loadTs(path.dirname(cfg)); } catch (e) { if (isWithin(cfg, realRoot)) throw e; return loadTs(realRoot); } })();
    const parsed = ts.getParsedCommandLineOfConfigFile(cfg, {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => {} });
    if (!parsed) throw new Error('could not read ' + cfg);
    // roots: the files asked about plus the project's ambient declarations (not the whole project:
    // the checker loads what the asked files import, lazily)
    const roots = new Set(parsed.fileNames.filter((f) => f.endsWith('.d.ts')));
    const mtime = (f) => { try { return String(fs.statSync(f).mtimeMs); } catch { return '0'; } };
    const host = {
      getScriptFileNames: () => [...roots],
      getScriptVersion: mtime,
      getScriptSnapshot: (f) => { const t = ts.sys.readFile(f); return t === undefined ? undefined : ts.ScriptSnapshot.fromString(t); },
      getCurrentDirectory: () => path.dirname(cfg),
      getCompilationSettings: () => ({ ...parsed.options, ...(s && s.js ? { allowJs: true } : {}), noEmit: true }),
      getDefaultLibFileName: (o) => ts.getDefaultLibFilePath(o),
      getProjectReferences: () => parsed.projectReferences,
      fileExists: ts.sys.fileExists, readFile: ts.sys.readFile, readDirectory: ts.sys.readDirectory,
      directoryExists: ts.sys.directoryExists, getDirectories: ts.sys.getDirectories, realpath: ts.sys.realpath,
    };
    s = { ts, roots, baseRoots: roots.size, cfgTime, ls: ts.createLanguageService(host, ts.createDocumentRegistry()) };
    services.set(cfg, s);
    return s;
  }

  // A tsconfig.json can hold no files and point at the real projects with `references` (what create-vite
  // writes: "files": [] plus tsconfig.app.json and tsconfig.node.json). A program on it sees the
  // referenced projects' files only as their build outputs, so the source never loads. Like tsserver,
  // use the referenced project that includes the file; keep the tsconfig.json when none does.
  const parsedConfigs = new Map();
  const real = (f) => { try { return fs.realpathSync(f); } catch { return path.resolve(f); } };
  function fileNamesOf(cfg, fresh = false) {
    let time; try { time = fs.statSync(cfg).mtimeMs; } catch { return null; }
    const c = parsedConfigs.get(cfg);
    if (c && c.time === time && !fresh) return c;
    // a package of the monorepo may have no TypeScript of its own (pnpm): the app's then
    const ts = typescript || (() => { try { return loadTs(path.dirname(cfg)); } catch (e) { if (isWithin(cfg, realRoot)) throw e; return loadTs(realRoot); } })();
    const parsed = ts.getParsedCommandLineOfConfigFile(cfg, {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => {} });
    // real paths, like the file asked about (pnpm and /tmp links)
    const entry = { time, files: new Set(parsed ? parsed.fileNames.map(real) : []), refs: parsed && parsed.projectReferences ? parsed.projectReferences.map((r) => ts.resolveProjectReferencePath(r)) : [] };
    parsedConfigs.set(cfg, entry);
    return entry;
  }
  function projectFor(abs, cfg, seen = new Set(), fresh = false) {
    if (seen.has(cfg) || seen.size > 20) return null;
    seen.add(cfg);
    const c = fileNamesOf(cfg, fresh);
    if (!c) return null;
    if (c.files.has(abs)) return cfg;
    for (const ref of c.refs) {
      let r; try { r = fs.realpathSync(ref); } catch { continue; }
      if (!inside(r)) continue;
      const hit = projectFor(abs, r, seen, fresh);
      if (hit) return hit;
    }
    return null;
  }
  // a file created after the projects were read (an agent adds a component) is in none of them yet:
  // read them again once before falling back to the top tsconfig
  const projectOf = (abs, top) => projectFor(abs, top) || (fileNamesOf(top)?.refs.length ? projectFor(abs, top, new Set(), true) : null);

  function programFor(abs) {
    const top = findTsconfig(abs);
    if (!top) return { error: 'no tsconfig.json for this file', ...(isWithin(abs, realRoot) ? { why: 'notsconfig' } : {}) };
    const cfg = projectOf(abs, top) || top;
    const s = serviceFor(cfg);
    s.roots.add(abs);
    // a component in JavaScript is read too when the app's tsconfig.json leaves those files out (prune only reads)
    if (/\.[cm]?jsx?$/.test(abs)) s.js = true;
    const program = s.ls.getProgram();
    const sf = program && program.getSourceFile(abs);
    if (!sf) return { error: 'TypeScript could not load the file' };
    return { ts: s.ts, program, sf, checker: program.getTypeChecker() };
  }

  // the same question against the same program has the same answer
  function remember(key, program, fn) {
    const a = answers.get(key);
    if (a && a.program === program) return a.result;
    const result = fn();
    answers.delete(key);
    answers.set(key, { program, result });
    if (answers.size > MAX_ANSWERS) answers.delete(answers.keys().next().value);
    return result;
  }

  const posOf = (sf, line, column) => {
    const lines = sf.getLineStarts();
    const ln = Math.min(Math.max(1, line | 0), lines.length) - 1;
    return Math.min(lines[ln] + Math.max(0, (column | 0) - 1), sf.end - 1);
  };

  function answer(ts, checker, comp) {
    const propsType = propsTypeOf(ts, checker, comp);
    // the data states its render branches on (server/states.mjs): kinds and paths, never values
    // (a reading that fails is said, statesUnread, not taken for "no states")
    let states = [], statesUnread = false;
    try { states = comp.fn ? dataStates(ts, checker, comp.fn) : []; statesUnread = !!states.truncated; } catch (e) {
      statesUnread = true;
      // the reader's own failure (no values of the app): for whoever runs the server
      console.warn('[prune] could not read the render\'s branches of', comp.names[0], '-', String((e && e.message) || e).slice(0, 200));
    }
    // a library's component (only its types are read) or a class: its render is not read for branches
    const base = { ts: ts.version, name: comp.names[0], names: comp.names, states, statesRead: !!comp.fn, ...(statesUnread ? { statesUnread } : {}) };
    if (!propsType) return { ...base, props: {}, branches: [] };
    const out = describe(ts, checker, propsType, comp.at);
    const defs = comp.fn ? destructuringDefaults(ts, comp.fn) : {};
    for (const [k, v] of Object.entries(defs)) if (out.props[k]) out.props[k].def = v;
    return { ...base, ...out };
  }

  /** the component whose definition contains a position */
  function props({ file, line, column }) {
    const abs = resolveFile(file);
    if (!abs) return { error: 'file outside the app and the packages of its monorepo, or not a source file' };
    const p = programFor(abs);
    if (p.error) return p;
    return remember(`at:${abs}:${line}:${column}`, p.program, () => {
      const comp = componentNear(p.ts, p.sf, posOf(p.sf, line, column), p.checker);
      return comp ? answer(p.ts, p.checker, comp) : { error: 'no component at that position' };
    });
  }

  /** Where a component's code writes the element it returns (Safari's stacks keep no line for it): the component at
   *  a position, by its name. Told only when there is one such element: with several, the one with that tag */
  function returned({ file, line, column, name, tag }) {
    const abs = resolveFile(file);
    if (!abs) return { error: 'file outside the app and the packages of its monorepo, or not a source file' };
    if (!validName(name)) return { error: 'bad component name' };
    const ts = typescript || loadTs(realRoot);
    const sf = sourceOf(ts, abs, fs.readFileSync(abs, 'utf8'));
    const comp = componentAt(ts, sf, posOf(sf, line, column));
    if (!comp || !comp.fn || !comp.names.includes(name)) return { error: 'no such component at that position' };
    const all = returnedElements(ts, comp.fn);
    const tagOf = (el) => (ts.isJsxElement(el) ? el.openingElement : el).tagName.getText(sf);
    // what another function gives (`return emptyState()`) loses its line too, and could be the one asked about
    if (all.includes(null)) return { error: 'returns what another function gives' };
    // by its tag; an element whose tag is the component's own variable (`const Comp = asChild ? Slot : 'button'`,
    // `<Comp>`) is drawn as any, so it counts too
    const own = ownNames(ts, comp.fn);
    const hits = all.filter((el) => tagOf(el) === tag || own.has(tagOf(el)));
    if (hits.length !== 1) return { error: hits.length ? 'several returned elements' : 'no such returned element' };
    const at = sf.getLineAndCharacterOfPosition(hits[0].getStart(sf));
    return { line: at.line + 1, column: at.character + 1 };
  }

  /** the component a line renders (`<Badge …>` at file:line), followed through its import */
  function propsAtUse({ file, line, column, name }) {
    const abs = resolveFile(file);
    if (!abs) return { error: 'file outside the app and the packages of its monorepo, or not a source file' };
    if (!validName(name)) return { error: 'bad component name' };
    const p = programFor(abs);
    if (p.error) return p;
    return remember(`use:${abs}:${line}:${name}`, p.program, () => {
      const decl = declarationRenderedAt(p.ts, p.checker, p.sf, posOf(p.sf, line, column), name);
      if (!decl) return { error: 'no <' + name + '> on that line' };
      const target = resolveFile(decl.getSourceFile().fileName);
      // a library's component the app writes as it is (MUI's or Ant Design's Button): its declaration is
      // only types; its props are what the checker accepts at the element the app's code writes. Read
      // only, from the app's use; nothing of the library is run
      if (!target) {
        const open = lastTag.get(decl);
        if (!open) return { error: 'the component is outside the app and its monorepo\'s packages' };
        return answer(p.ts, p.checker, { names: [name], at: open.tagName, jsx: open });
      }
      const comp = componentOfDeclaration(p.ts, decl, p.checker);
      return comp ? answer(p.ts, p.checker, comp) : { error: 'no component at its declaration' };
    });
  }

  /** a component found by name in the app's files, when the page has no stack for it */
  // `<Badge` anywhere in a file, followed through its import
  function renderedIn(abs, name) {
    const p = programFor(abs);
    if (p.error) return null;
    return remember(`in:${abs}:${name}`, p.program, () => {
      const decl = declarationRenderedAt(p.ts, p.checker, p.sf, null, name);
      const comp = decl && resolveFile(decl.getSourceFile().fileName) && componentOfDeclaration(p.ts, decl, p.checker);
      return comp ? answer(p.ts, p.checker, comp) : null;
    });
  }

  // A component by name, when the page has no stack for it. `file` is where the page's source maps put
  // the component (what the gate shows): a declaration of that name there is the one. Else `owner`, the
  // component that renders it, and `near`, its file: the `<Badge` written there leads to the right
  // declaration. Else the only declaration of that name, or the one closest to `near` in the folder tree.
  /** @param {{ name: string, file?: string | null, near?: string | null, owner?: string | null }} q */
  function propsByName({ name, file = null, near = null, owner = null }) {
    if (!validName(name)) return { error: 'bad component name' };
    const own = file ? resolveFile(file) : null;
    // the index covers the app's folder; a file of a shared package of the monorepo is read on its own
    const there = own && ((indexOf().get(name) || []).find((h) => h.file === own) || declarationIn(own, name));
    if (there) return props(there);
    const where = [];
    // `file` with no declaration of it: the file renders it (an import), and its `<Name` leads to the declaration
    if (own) where.push(own);
    const nearFile = near ? resolveFile(near) : null;
    if (nearFile) where.push(nearFile);
    if (validName(owner)) for (const h of (indexOf().get(owner) || []).slice(0, 3)) where.push(h.file);
    for (const f of new Set(where)) { const r = renderedIn(f, name); if (r) return r; }
    // `near` outside the app's index (a package of the monorepo) that declares it
    const nearHit = nearFile && declarationIn(nearFile, name);
    if (nearHit) return props(nearHit);
    let hits = indexOf().get(name) || [];
    // declared in the owner's own file (rendered through another name: `memo(Item)` as <MemoizedItem>)
    const local = hits.filter((h) => where.includes(h.file));
    if (local.length) return props(local[0]);
    if (!hits.length) return { error: 'no declaration of ' + name };
    const files = [...new Set(hits.map((h) => h.file))];
    if (files.length > 1) {
      // only a path to compare folders with: it is never read
      const from = typeof near === 'string' && near.length < 1024 ? path.resolve(realRoot, near.replace(/^file:\/\//, '').replace(/^turbopack:\/\/\/\[project\]\//, '')) : null;
      const shared = (f) => { const a = f.split(path.sep), b = (from || '').split(path.sep); let i = 0; while (i < a.length && a[i] === b[i]) i++; return i; };
      const best = from ? Math.max(...files.map(shared)) : -1;
      const top = files.filter((f) => shared(f) === best);
      if (!from || top.length !== 1) return { error: `${name} is declared in ${files.length} files`, candidates: files.slice(0, 5).map((f) => path.relative(realRoot, f)) };
      hits = hits.filter((h) => h.file === top[0]);
    }
    return props(hits[0]);
  }

  // every upper-case function, class or variable declared in the app's files (built once, then again
  // when asked for a name it doesn't know and it is older than a minute)
  /** where `name` is declared in one file (`function Button`, `const Button =`, or a displayName), or null */
  function declarationIn(f, name) {
    let text;
    try { if (fs.statSync(f).size > MAX_FILE) return null; text = fs.readFileSync(f, 'utf8'); } catch { return null; }
    const at = (pos) => { const before = text.slice(0, pos); return { file: f, line: before.split('\n').length, column: pos - before.lastIndexOf('\n') }; };
    const decl = /^[ \t]*(?:export\s+)?(?:default\s+)?(?:(?:async\s+)?function\s*\*?\s*|class\s+|(?:const|let|var)\s+)([A-Z][A-Za-z0-9_]*)/gm;
    const found = new Map();
    for (const m of text.matchAll(decl)) if (!found.has(m[1])) found.set(m[1], at(m.index + m[0].length - m[1].length));
    if (found.has(name)) return found.get(name);
    for (const m of text.matchAll(/^[ \t]*([A-Z][A-Za-z0-9_]*)\.displayName\s*=\s*['"]([^'"]+)['"]/gm)) if (m[2] === name && found.has(m[1])) return found.get(m[1]);
    return null;
  }

  function indexOf() {
    if (index && Date.now() - index.at < 60_000) return index.map;
    const map = new Map();
    const decl = /^[ \t]*(?:export\s+)?(?:default\s+)?(?:(?:async\s+)?function\s*\*?\s*|class\s+|(?:const|let|var)\s+)([A-Z][A-Za-z0-9_]*)/gm;
    const display = /^[ \t]*([A-Z][A-Za-z0-9_]*)\.displayName\s*=\s*['"]([^'"]+)['"]/gm;
    // the names the app's code writes as an element (not `<Name.Member`: a context's Provider, a namespace)
    const element = /<([A-Z][A-Za-z0-9_$]*)(?=[\s/>])/g;
    const jsx = new Set();
    // a context: React 19 writes it as an element too (`<SearchContext value>`), and it is not a component
    const contexts = new Set();
    const madeByCreateContext = /^\s*(?::[^=;]*)?=\s*(?:React\.)?createContext\b/;
    const add = (name, hit) => (map.get(name) || map.set(name, []).get(name)).push(hit);
    const walk = (dir, depth) => {
      if (depth > 12) return;
      let ents = [];
      try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const e of ents) {
        if (e.isDirectory()) { if (!SKIP_DIRS.test(e.name) && !e.name.startsWith('.')) walk(path.join(dir, e.name), depth + 1); continue; }
        if (!e.isFile() || !/\.(tsx|jsx|ts)$/.test(e.name) || /\.d\.ts$|\.(test|spec|stories)\./.test(e.name)) continue;
        const f = path.join(dir, e.name);
        let text;
        try { if (fs.statSync(f).size > MAX_FILE) continue; text = fs.readFileSync(f, 'utf8'); } catch { continue; }
        const at = (pos) => { const before = text.slice(0, pos); const line = before.split('\n').length; return { file: f, line, column: pos - before.lastIndexOf('\n') }; };
        const here = new Map();
        for (const m of text.matchAll(decl)) {
          const hit = at(m.index + m[0].length - m[1].length); here.set(m[1], hit); add(m[1], hit);
          if (madeByCreateContext.test(text.slice(m.index + m[0].length, m.index + m[0].length + 200))) contexts.add(hit.file + ':' + hit.line);
        }
        // `SheetHeader.displayName = "Sheet.Header"`: the name React shows points to the same declaration
        for (const m of text.matchAll(display)) if (here.has(m[1]) && m[2] !== m[1]) add(m[2], here.get(m[1]));
        if (/\.(tsx|jsx)$/.test(f)) for (const m of text.matchAll(element)) jsx.add(m[1]);
      }
    };
    walk(realRoot, 0);
    index = { at: Date.now(), map, jsx, contexts };
    return map;
  }

  // The app's components that may serve for something new: the declarations of the index in
  // .tsx and .jsx files that the app's code writes as an element somewhere (`<Name …>`, `<Name/>`: a component,
  // not a context, written `<Name.Provider>` or made by createContext, nor a constant), whose name or folder shares words with what the
  // agent is about to build. Words, not a judgement: the agent reads the files and decides.
  function components({ words }) {
    const want = [...new Set((Array.isArray(words) ? words : []).flatMap(wordsOf))].slice(0, 20);
    if (!want.length) return { error: 'words are required' };
    const out = [];
    const map = indexOf();
    for (const [name, hits] of map) {
      if (!index.jsx.has(name)) continue;
      for (const h of hits) {
        if (!/\.(tsx|jsx)$/.test(h.file) || index.contexts.has(h.file + ':' + h.line)) continue;
        const rel = path.relative(realRoot, h.file);
        const inName = new Set(wordsOf(name)), inPath = new Set(wordsOf(path.dirname(rel)).concat(wordsOf(path.basename(rel).replace(/\.\w+$/, ''))));
        const matched = want.filter((w) => inName.has(w) || inPath.has(w));
        if (!matched.length) continue;
        // a word in the name counts twice: a folder names many things
        const score = matched.reduce((n, w) => n + (inName.has(w) ? 2 : 1), 0);
        out.push({ name, file: rel, line: h.line, matched, score });
      }
    }
    out.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
    return { components: out.slice(0, 25), total: out.length };
  }

  // Every place the app's code writes a component, for the page's Examples: the component is a file of the
  // app (its definition) or a library package (`@mui/material`), named. Each file is parsed alone (no
  // checker); imports are followed with the module resolution of the file's tsconfig (paths aliases).
  const parsed = new Map();
  const optionsOf = new Map();
  function optionsFor(ts, abs) {
    const top = findTsconfig(abs);
    if (!top) return {};
    const cfg = projectOf(abs, top) || top;
    let o = optionsOf.get(cfg);
    if (!o) {
      const pc = ts.getParsedCommandLineOfConfigFile(cfg, {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => {} });
      o = (pc && pc.options) || {};
      optionsOf.set(cfg, o);
    }
    return o;
  }
  function sourceOf(ts, f, text) {
    let mt = 0; try { mt = fs.statSync(f).mtimeMs; } catch { /* gone */ }
    const c = parsed.get(f);
    if (c && c.mt === mt) return c.sf;
    const kind = /\.tsx$/.test(f) ? ts.ScriptKind.TSX : /\.jsx$/.test(f) ? ts.ScriptKind.JSX : /\.js$/.test(f) ? ts.ScriptKind.JSX : ts.ScriptKind.TS;
    const sf = ts.createSourceFile(f, text, ts.ScriptTarget.Latest, true, kind);
    parsed.set(f, { mt, sf });
    return sf;
  }
  // whether a package lists another among its dependencies (its package.json, read once)
  const pkgDeps = new Map();
  function dependsOn(pkgDir, other) {
    let deps = pkgDeps.get(pkgDir);
    if (!deps) {
      deps = new Set();
      try {
        const j = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8'));
        for (const k of ['dependencies', 'peerDependencies']) for (const d of Object.keys((j && j[k]) || {})) deps.add(d);
      } catch { /* no package.json: depends on nothing */ }
      pkgDeps.set(pkgDir, deps);
    }
    return deps.has(other);
  }
  function usages({ file, name }) {
    if (!validName(name)) return { error: 'bad component name' };
    const raw = String(file || '').replace(/^file:\/\//, '');
    const pkgM = raw.match(/node_modules\/((?:@[^/]+\/)?[^/.][^/]*)\//);
    const pkg = pkgM ? pkgM[1] : null;
    // a bundler's path from the app root (`/src/ui/button.tsx`, what Vite's source maps give) when no such
    // absolute file exists
    const own = pkg ? null : resolveFile(raw);
    if (!own && !pkg) return { error: 'file outside the app and the packages of its monorepo, or not a source file' };
    const ts = typescript || loadTs(realRoot);
    const short = name.split('.').pop();
    // whether a file of the app hands on the opened component under this name: an `export { X } from` or
    // `export * from` that leads (followed module by module, never by matching text) to the component's own file
    const reexports = new Map();
    const reexportsName = (f, as = short, seen = new Set()) => {
      const key = f + '#' + as;
      if (reexports.has(key)) return reexports.get(key);
      // a module already on this path: a cycle of barrels (no cap: every module is read once per name)
      if (seen.has(key)) return false;
      // the first call's answer is final (a cycle cut below it returns to a module this same walk is reading)
      const top = seen.size === 0;
      seen.add(key);
      let text = '';
      try { text = fs.readFileSync(f, 'utf8'); } catch { /* unreadable */ }
      let found = false;
      if (text.includes('export')) {
        const sf = sourceOf(ts, f, text);
        const options = optionsFor(ts, f);
        for (const st of sf.statements) {
          if (found) break;
          if (!ts.isExportDeclaration(st) || st.isTypeOnly || !st.moduleSpecifier || !ts.isStringLiteral(st.moduleSpecifier)) continue;
          // the name it has in the module it comes from: `export { Button as Btn }` hands on Button as Btn
          let from = null;
          // `export *` hands on every name but the default
          if (!st.exportClause) { if (as === 'default') continue; from = as; }
          else if (ts.isNamedExports(st.exportClause)) { const el = st.exportClause.elements.find((e) => !e.isTypeOnly && e.name.text === as); if (el) from = (el.propertyName || el.name).text; }
          if (!from) continue;
          const m = ts.resolveModuleName(st.moduleSpecifier.text, f, options, ts.sys).resolvedModule;
          if (!m) continue;
          let r; try { r = fs.realpathSync(m.resolvedFileName); } catch { r = m.resolvedFileName; }
          found = r === own ? (from === short || from === 'default') : inside(r) && !/\/node_modules\//.test(r) && reexportsName(r, from, seen);
        }
      }
      // a false that came from cutting a cycle is not final for another path: only what was found is kept
      if (found || top) reexports.set(key, found);
      return found;
    };
    const matches = (resolved, imported) => {
      let r; try { r = fs.realpathSync(resolved); } catch { r = resolved; }
      if (own) {
        if (r === own) return imported === short || imported === 'default';
        return imported === short && inside(r) && !/\/node_modules\//.test(r) && reexportsName(r);
      }
      // the package the import resolves into: the component's own, or one that depends on it (a library
      // that builds the component with another package's factory: `Grid = createGrid()`)
      const pm = [...r.matchAll(/\/node_modules\/((?:@[^/]+\/)?[^/.][^/]*)\//g)].pop();
      if (!pm || !(pm[1] === pkg || dependsOn(r.slice(0, pm.index + pm[0].length), pkg))) return false;
      const at = pm.index;
      return imported === short || (imported === 'default' && new RegExp('/' + short.replace(/\$/g, '\\$&') + '(/|\\.|$)').test(r.slice(at)));
    };
    // what is not read for examples is counted, never dropped in silence: uses in tests and stories (they
    // are not the app's designs), files too large, files past the cap, uses past the cap
    const unread = { tests: 0, bigFiles: 0, failed: 0, truncated: false, pastCap: 0, cap: MAX_USES };
    // the app's own files and, apart, its tests and stories: these are read only to count their uses and never
    // take the app's place under the files cap
    const files = [], testFiles = [];
    const walk = (dir, depth) => {
      if (depth > 12) { unread.truncated = true; return; }
      if (files.length > MAX_USAGE_FILES) { unread.truncated = true; return; }
      let ents = [];
      try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { unread.failed++; return; }
      for (const e of ents) {
        if (e.isDirectory()) { if (!SKIP_DIRS.test(e.name) && !e.name.startsWith('.')) walk(path.join(dir, e.name), depth + 1); continue; }
        if (e.isFile() && /\.(tsx|jsx|js)$/.test(e.name)) { const test = /\.(test|spec|stories)\./.test(e.name); if (test && testFiles.length > MAX_USAGE_FILES) unread.truncated = true; else (test ? testFiles : files).push(path.join(dir, e.name)); }
      }
    };
    walk(realRoot, 0);
    const out = [];
    let total = 0;
    // whether an element is the value of a prop its owner is drawn as: asked to the app's type checker, only in the
    // files where a use's content depends on it. The program reads its own copy of the file, so the use is read again there
    const read = (f, sf, names, rel, resolveReal) => {
      let asks = false;
      const uses = usesIn(ts, sf, names, rel, resolveReal, () => { asks = true; return false; });
      if (!asks) return uses;
      try {
        const p = programFor(f);
        return p.error ? uses : usesIn(p.ts, p.sf, names, rel, resolveReal, (el) => isDrawnAs(p.ts, p.checker, el));
      } catch { return uses; }
    };
    for (const f of [...files, ...testFiles]) {
      let text;
      try { if (fs.statSync(f).size > MAX_FILE) { unread.bigFiles++; continue; } text = fs.readFileSync(f, 'utf8'); } catch { unread.failed++; continue; }
      if (!text.includes(short) && !(pkg && text.includes(pkg))) continue;
      const sf = sourceOf(ts, f, text);
      const options = optionsFor(ts, f);
      const resolve = (spec) => { const m = ts.resolveModuleName(spec, f, options, ts.sys).resolvedModule; return m ? m.resolvedFileName : null; };
      const names = bindingsOf(ts, sf, resolve, matches, short);
      if (own && f === own) names.add(short);
      if (!names.size) continue;
      const test = /\.(test|spec|stories)\./.test(path.basename(f));
      const resolveReal = (spec) => { const r = resolve(spec); if (!r) return null; try { return fs.realpathSync(r); } catch { return r; } };
      resolveReal.root = realRoot;
      const rel = path.relative(realRoot, f);
      for (const u of test ? usesIn(ts, sf, names, rel, resolveReal) : read(f, sf, names, rel, resolveReal)) {
        if (test) { unread.tests++; continue; }
        total++;
        if (out.length < MAX_USES) out.push(u); else unread.pastCap++;
      }
    }
    return { name, total, uses: out, unread };
  }

  function dispose() { for (const s of services.values()) s.ls.dispose(); services.clear(); answers.clear(); }

  return { props: saying(props), propsAtUse: saying(propsAtUse), propsByName: saying(propsByName), returned: saying(returned), usages: saying(usages), components: saying(components), resolveFile, dispose, root: realRoot };
}

const validName = (n) => typeof n === 'string' && /^[A-Z][\w$]*(\.[A-Z][\w$]*)?$/.test(n) && n.length <= 80;
const isFn = (ts, n) => ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n);
const isClass = (ts, n) => ts.isClassDeclaration(n) || ts.isClassExpression(n);
const upper = (s) => !!s && /^[A-Z]/.test(s);
// calls that wrap a component and keep it one: forwardRef(...), memo(...), React.memo(...)
const WRAPPERS = /(^|\.)(forwardRef|memo|observer|styled)$/;
const calleeName = (ts, call) => { const e = call.expression; return ts.isIdentifier(e) ? e.text : ts.isPropertyAccessExpression(e) ? e.getText() : ''; };

// The names a component goes by: the variable it is assigned to, its function's own name, and any
// `X.displayName = "..."` in its file (what React shows: "Sheet.Header").
function namesOf(ts, sf, varName, fnName) {
  const names = [varName, fnName].filter(Boolean);
  for (const st of sf.statements) {
    if (!ts.isExpressionStatement(st) || !ts.isBinaryExpression(st.expression)) continue;
    const { left, right } = st.expression;
    if (ts.isPropertyAccessExpression(left) && left.name.text === 'displayName' && ts.isIdentifier(left.expression) && names.includes(left.expression.text) && ts.isStringLiteralLike(right)) names.push(right.text);
  }
  return [...new Set(names)];
}

// The component that contains a position: the closest function or class named like a component, or a
// function passed to forwardRef / memo (or to any call whose result is a capitalised variable). Plain
// callbacks inside a component (`items.map(() => …)`, `useCallback(…)`) are not it: keep climbing.
function componentAt(ts, sf, pos) {
  let node = sf;
  const dive = (n) => { if (pos >= n.getStart(sf) && pos < n.end) { node = n; ts.forEachChild(n, dive); } };
  ts.forEachChild(sf, dive);
  for (let n = node; n && n !== sf; n = n.parent) {
    if (isClass(ts, n) && upper(n.name && n.name.text)) return classComponent(ts, sf, n);
    if (!isFn(ts, n)) continue;
    const comp = fnComponent(ts, sf, n);
    if (comp) return comp;
  }
  return null;
}

// inside a component, or on its declaration (`const SheetHeader = …`, `export function Badge`)
function componentNear(ts, sf, pos, checker) {
  const inner = componentAt(ts, sf, pos);
  if (inner) return inner;
  let node = sf;
  const dive = (n) => { if (pos >= n.getStart(sf) && pos < n.end) { node = n; ts.forEachChild(n, dive); } };
  ts.forEachChild(sf, dive);
  for (let n = node; n && n !== sf; n = n.parent) if (ts.isVariableDeclaration(n) || ts.isFunctionDeclaration(n) || isClass(ts, n)) return componentOfDeclaration(ts, n, checker);
  return null;
}

// the names a function declares for itself: its parameters and variables (not the ones of the functions inside it)
function ownNames(ts, fn) {
  const out = new Set();
  const name = (n) => { if (ts.isIdentifier(n)) out.add(n.text); else for (const e of n.elements) if (e.name) name(e.name); };
  for (const p of fn.parameters) name(p.name);
  const visit = (n) => { if (isFn(ts, n) || isClass(ts, n)) return; if (ts.isVariableDeclaration(n)) name(n.name); ts.forEachChild(n, visit); };
  if (fn.body) ts.forEachChild(fn.body, visit);
  return out;
}

// the elements a function returns: its returns (not the ones of the functions inside it), through `?:`, `&&` and
// parentheses; null for what a call gives. A variable or a prop is no doubt: what it holds was written before, with its line
function returnedElements(ts, fn) {
  const out = [];
  const take = (e) => {
    if (!e) return;
    if (ts.isJsxElement(e) || ts.isJsxSelfClosingElement(e)) out.push(e);
    else if (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isNonNullExpression(e)) take(e.expression);
    else if (ts.isConditionalExpression(e)) { take(e.whenTrue); take(e.whenFalse); }
    else if (ts.isBinaryExpression(e)) {
      const op = e.operatorToken.kind;
      // the left of `&&` is given only when it is nothing to draw; a sum or a comparison is no element
      if (op === ts.SyntaxKind.BarBarToken || op === ts.SyntaxKind.QuestionQuestionToken) take(e.left);
      if (op === ts.SyntaxKind.BarBarToken || op === ts.SyntaxKind.QuestionQuestionToken || op === ts.SyntaxKind.AmpersandAmpersandToken || op === ts.SyntaxKind.CommaToken) take(e.right);
    } else if (ts.isCallExpression(e) || ts.isTaggedTemplateExpression(e) || ts.isAwaitExpression(e)) out.push(null);
  };
  if (!fn.body) return out;
  if (!ts.isBlock(fn.body)) { take(fn.body); return out; }
  const visit = (n) => { if (isFn(ts, n) || isClass(ts, n)) return; if (ts.isReturnStatement(n)) take(n.expression); else ts.forEachChild(n, visit); };
  ts.forEachChild(fn.body, visit);
  return out;
}

function fnComponent(ts, sf, n) {
  const fnName = n.name && n.name.text;
  let outer = n;
  let viaWrappers = true;
  while (outer.parent && ts.isCallExpression(outer.parent)) { if (!WRAPPERS.test(calleeName(ts, outer.parent))) viaWrappers = false; outer = outer.parent; }
  const decl = outer.parent && ts.isVariableDeclaration(outer.parent) && ts.isIdentifier(outer.parent.name) ? outer.parent.name : null;
  const varName = decl && upper(decl.text) ? decl.text : null;
  const wrapped = outer !== n;
  // a function in a call counts only through known wrappers, or when the call's result is a component
  if (wrapped ? !(viaWrappers || varName) : !(upper(fnName) || varName)) return null;
  return { fn: n, at: varName ? decl : n, names: namesOf(ts, sf, varName, fnName), wrapped };
}

function classComponent(ts, sf, n) {
  const name = n.name.text;
  return { fn: null, cls: n, at: n.name, names: namesOf(ts, sf, name, null) };
}

// `<Badge …>` or `<Sheet.Header …>` on a line: the declaration its tag points to, through imports
function declarationRenderedAt(ts, checker, sf, pos, name) {
  // no position: anywhere in the file
  const lineStart = pos == null ? 0 : sf.getLineStarts()[sf.getLineAndCharacterOfPosition(pos).line];
  const nl = pos == null ? -1 : sf.text.indexOf('\n', lineStart);
  // the last line of a file has no newline: it ends with the file
  const lineEnd = pos == null ? -1 : nl < 0 ? sf.text.length : nl;
  const hit = [];
  const visit = (n) => {
    if (n.end < lineStart || (pos != null && n.getStart(sf) > lineEnd + 200)) return;
    if ((ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) && n.tagName.getText(sf) === name) hit.push(n);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  if (!hit.length) return null;
  // the one on that line, else the closest after it (a tag split over lines)
  const tag = (hit.find((h) => h.getStart(sf) >= lineStart && (pos == null || h.getStart(sf) <= lineEnd)) || hit[0]).tagName;
  const id = ts.isPropertyAccessExpression(tag) ? tag.name : tag;
  let sym = checker.getSymbolAtLocation(id);
  if (sym && sym.flags & ts.SymbolFlags.Alias) sym = checker.getAliasedSymbol(sym);
  const d = sym && (sym.valueDeclaration || (sym.declarations || [])[0]);
  if (d) lastTag.set(d, tag.parent);
  return d || null;
}
// the element the app's code writes for a declaration found from it: a library component's props are read
// at that element (what the checker accepts there), its declaration being only types
const lastTag = new WeakMap();

// from a declaration (a function, a class, `const X = forwardRef(...)`, `{ Header: SheetHeader }`) to
// the component
function componentOfDeclaration(ts, d, checker = null, depth = 0) {
  if (!d || depth > 4) return null;
  const sf = d.getSourceFile();
  if (ts.isFunctionDeclaration(d)) return fnComponent(ts, sf, d);
  if (isClass(ts, d)) return classComponent(ts, sf, d);
  // `{ Header: SheetHeader }` or `{ Header }`: follow the name to its own declaration
  const follow = (sym) => {
    if (sym && sym.flags & ts.SymbolFlags.Alias) sym = checker.getAliasedSymbol(sym);
    return componentOfDeclaration(ts, sym && (sym.valueDeclaration || (sym.declarations || [])[0]), checker, depth + 1);
  };
  if (ts.isShorthandPropertyAssignment(d)) return checker ? follow(checker.getShorthandAssignmentValueSymbol(d)) : null;
  let e = ts.isVariableDeclaration(d) || ts.isPropertyAssignment(d) ? d.initializer : null;
  for (let i = 0; e && i < 6; i++) {
    if (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || (ts.isSatisfiesExpression && ts.isSatisfiesExpression(e))) { e = e.expression; continue; }
    if (isFn(ts, e)) return componentAt(ts, sf, e.body ? e.body.getStart(sf) : e.getStart(sf));
    if (isClass(ts, e)) return classComponent(ts, sf, e);
    if (ts.isCallExpression(e)) { e = e.arguments.find((a) => isFn(ts, a) || ts.isCallExpression(a) || isClass(ts, a) || ts.isIdentifier(a)) || null; continue; }
    if (ts.isIdentifier(e)) return checker ? follow(checker.getSymbolAtLocation(e)) : null;
    break;
  }
  return null;
}

function propsTypeOf(ts, checker, comp) {
  if (comp.cls) {
    // a class component: the type of this.props
    const inst = checker.getDeclaredTypeOfSymbol(checker.getSymbolAtLocation(comp.cls.name));
    const p = inst && inst.getProperty('props');
    return p ? checker.getTypeOfSymbolAtLocation(p, comp.cls) : null;
  }
  // a library component read at the element the app writes: the signature the checker resolves there
  if (comp.jsx) {
    const sig = checker.getResolvedSignature(comp.jsx);
    if (sig && sig.parameters[0]) return checker.getTypeOfSymbolAtLocation(sig.parameters[0], comp.jsx);
    return null;
  }
  // the public contract first: what a caller can pass (a forwardRef / memo result keeps its props)
  if (ts.isIdentifier(comp.at)) {
    const t = checker.getTypeAtLocation(comp.at);
    const sig = t.getCallSignatures()[0];
    if (sig && sig.parameters[0]) return checker.getTypeOfSymbolAtLocation(sig.parameters[0], comp.at);
  }
  const p = comp.fn && comp.fn.parameters[0];
  return p ? checker.getTypeAtLocation(p) : null;
}

const isLib = (f) => /\/node_modules\//.test(f) || /\/typescript\/lib\//.test(f);
// React's and the DOM's own types: an element's HTML attributes, hundreds of them
const isDomTypes = (f) => /\/typescript\/lib\/|\/node_modules\/(@types\/react(-dom)?|csstype)\//.test(f);
// A declaration of React's or the DOM's own types: in their files, or added to them by a library
// (`declare module 'react' { interface HTMLAttributes { tw?: string } }`, or the global JSX namespace).
// Decided by where it is declared, never by the prop's name
function isDomDecl(ts, d) {
  if (isDomTypes(d.getSourceFile().fileName)) return true;
  for (let n = d.parent; n; n = n.parent) if (ts.isModuleDeclaration(n) && /^(react|react-dom|global|JSX)$/.test(n.name.text)) return true;
  return false;
}
// the package a declaration comes from: `@radix-ui/react-switch`, `react-select`
const packageOf = (f) => { const m = f.match(/.*\/node_modules\/((?:@[^/]+\/)?[^/.][^/]*)\//); return m ? m[1] : path.basename(f); };
// why a declared prop is not described: names only, read by the battery's note
function leftReason(ts, k, decls) {
  const files = decls.map((d) => d.getSourceFile().fileName);
  if (files.length && decls.every((d) => isDomDecl(ts, d))) return 'html';
  // declared by the component or a library, or read from a destructuring (a .jsx): named for what it is
  if (/^(ref|key)$/.test(k)) return 'behaviour';
  if (k === 'children') return 'content';
  if (STYLING.test(k)) return 'styling';
  // no declaration: a prop inferred from a destructuring default, past the 40 counted as own
  if (!files.length) return 'limit';
  return 'library:' + packageOf(files.find((f) => !isDomTypes(f)) || files[0]);
}
// React's own node types, by name: ReactNode (an alias), ReactElement, ReactPortal, JSX.Element
const NODE_ALIAS = /^(ReactNode|ReactChild|ReactFragment)$/;
const NODE_SYMBOL = /^(ReactElement|ReactPortal|Element|ReactNode)$/;
function isNodeType(checker, t) {
  if (t.aliasSymbol && NODE_ALIAS.test(t.aliasSymbol.name)) return true;
  const s = t.getSymbol && t.getSymbol();
  if (!s) return false;
  if (NODE_SYMBOL.test(s.name)) return s.name !== 'Element' || /JSX/.test(String(s.parent && s.parent.name));
  // Iterable<ReactNode> (a list of nodes)
  return s.name === 'Iterable' && checker.getTypeArguments(t).some((a) => isNodeType(checker, a));
}
// A prop an element is drawn as (Base UI's and Ariakit's `render`), by its type: an element, or a function that takes
// an element's props (HTML's own attributes are in their type) and gives one; never text. A function that takes other
// data (an error, for what to show instead) is a slot all the same. A slot (ReactNode) takes text too, and a prop that only takes an element (an
// icon) has no function to hand its props to
function isDrawnAs(ts, checker, el) {
  let e = el;
  while (ts.isParenthesizedExpression(e.parent)) e = e.parent;
  const t = checker.getContextualType(e);
  if (!t || !t.isUnion()) return false;
  const text = ts.TypeFlags.StringLike | ts.TypeFlags.NumberLike | ts.TypeFlags.Any | ts.TypeFlags.Unknown;
  if (t.types.some((x) => x.flags & text)) return false;
  const takesProps = (p) => { const pt = p && checker.getTypeOfSymbolAtLocation(p, e); return !!pt && !(pt.flags & ts.TypeFlags.Any) && ['className', 'style'].every((k) => checker.getPropertyOfType(checker.getApparentType(pt), k)); };
  const gives = (x) => checker.getSignaturesOfType(x, ts.SignatureKind.Call).some((s) => takesProps(s.parameters[0]) && (isNodeType(checker, s.getReturnType()) || isElementType(s.getReturnType())));
  return t.types.some(gives) && t.types.some((x) => isElementType(x));
}
// a single element (ReactElement, JSX.Element): what a slot that takes no text takes
function isElementType(t) {
  const s = t.getSymbol && t.getSymbol();
  return !!s && (s.name === 'ReactElement' || (s.name === 'Element' && /JSX/.test(String(s.parent && s.parent.name))));
}

function classify(ts, checker, type) {
  const parts = type.isUnion() ? type.types : [type];
  const c = { values: [], free: [], node: false, fn: false, object: false, optional: false, never: false, total: 0 };
  let nodeParts = 0, otherObjects = 0, elements = 0;
  if (isNodeType(checker, type)) nodeParts++;
  for (const t of parts) {
    const f = t.flags;
    if (f & (ts.TypeFlags.Undefined | ts.TypeFlags.Null | ts.TypeFlags.Void)) { c.optional = true; continue; }
    if (f & ts.TypeFlags.Never) { c.never = true; continue; }
    if (f & ts.TypeFlags.BooleanLiteral) { c.values.push(checker.typeToString(t) === 'true'); continue; }
    if (f & ts.TypeFlags.StringLiteral || f & ts.TypeFlags.NumberLiteral) { c.values.push(t.value); continue; }
    if (f & ts.TypeFlags.EnumLiteral && t.value !== undefined) { c.values.push(t.value); continue; }
    if (f & ts.TypeFlags.String || f & ts.TypeFlags.TemplateLiteral) { if (!c.free.includes('string')) c.free.push('string'); continue; }
    if (f & ts.TypeFlags.Number) { if (!c.free.includes('number')) c.free.push('number'); continue; }
    if (f & ts.TypeFlags.Object || f & ts.TypeFlags.Intersection) {
      if (isNodeType(checker, t)) { nodeParts++; if (isElementType(t)) elements++; }
      else if (t.getCallSignatures().length) c.fn = true;
      else { c.object = true; otherObjects++; }
    }
  }
  // a node prop takes React's nodes and nothing else that is an object (an array of options is data)
  // ReactNode by name is a node whatever its parts look like
  const alias = type.aliasSymbol && NODE_ALIAS.test(type.aliasSymbol.name);
  c.node = alias || (nodeParts > 0 && otherObjects === 0 && !c.fn);
  // what a node prop accepts, by its type (never its name): text when it takes a string (ReactNode does), else a
  // single element; neither (a portal, a list of nodes) leaves it without a sample
  if (c.node) c.accepts = alias || c.free.includes('string') ? 'text' : elements || isElementType(type) ? 'element' : undefined;
  if (c.node) c.object = false;
  if (type.flags & ts.TypeFlags.Never) c.never = true;
  c.total = c.values.length;
  if (c.values.length > MAX_VALUES) c.values = c.values.slice(0, MAX_VALUES);
  return c;
}

// Every prop the type declares (the component's code and its libraries'; of React's and the DOM's own
// attributes, only the ones that matter), with its
// values, and the branches of the type: in each, which props it forbids (`never`), which it requires,
// and which values it narrows a prop to (`kind: 'a'`), so a case never mixes props that can't go together.
function describe(ts, checker, type, at) {
  const branches = type.isUnion() ? type.types.filter((t) => !(t.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Null))) : [type];
  const props = {};
  const left = {};
  const bOut = [];
  let undeclared = 0;
  for (const b of branches) {
    const never = [];
    const required = [];
    const only = {};
    for (const p of checker.getPropertiesOfType(b)) {
      const k = p.getName();
      const decls = p.declarations || [];
      // props inferred from a destructuring default have no declaration: they are the component's own
      const files = decls.map((d) => d.getSourceFile().fileName);
      const own = files.length ? files.some((f) => !isLib(f)) : ++undeclared <= 40;
      // a library's own props (a Radix or Base UI switch's `checked`) count like the component's; only
      // what React's and the DOM's types declare (an element's attributes) is set aside
      const libDecl = own ? null : decls.find((d) => !isDomDecl(ts, d));
      const lib = libDecl ? packageOf(libDecl.getSourceFile().fileName) : null;
      if (!own && !lib && !DOM_KEEP.has(k)) { left[k] = left[k] || leftReason(ts, k, decls); continue; }
      if (/^(ref|key|children|className|style)$/.test(k)) { left[k] = leftReason(ts, k, decls); continue; }
      // `withDot?: never` reads as `undefined`: look at what was written. In an intersection one side
      // saying never is enough
      if (decls.some((d) => d.type && d.type.kind === ts.SyntaxKind.NeverKeyword)) { never.push(k); continue; }
      const pt = checker.getTypeOfSymbolAtLocation(p, at);
      const c = classify(ts, checker, pt);
      if (p.flags & ts.SymbolFlags.Optional) c.optional = true;
      // a node prop: its booleans and strings are what React accepts, not options
      if (c.node) { c.values = []; c.free = []; c.total = 0; }
      if (c.never) { never.push(k); continue; }
      if (!c.optional) required.push(k);
      if (c.values.length && !c.free.length) only[k] = c.values;
      const cur = props[k] || (props[k] = { own, optional: false, values: [], free: [], node: false, fn: false, object: false, total: 0 });
      cur.own = cur.own || own;
      if (lib && !cur.own) cur.lib = lib;
      if (cur.own) delete cur.lib;
      cur.optional = cur.optional || c.optional;
      for (const v of c.values) if (!cur.values.includes(v)) cur.values.push(v);
      for (const v of c.free) if (!cur.free.includes(v)) cur.free.push(v);
      cur.node = cur.node || c.node; cur.fn = cur.fn || c.fn; cur.object = cur.object || c.object;
      // text wins over an element: a branch that takes text takes it
      if (c.accepts && cur.accepts !== 'text') cur.accepts = c.accepts;
      cur.total = Math.max(cur.total, c.total, cur.values.length);
    }
    bOut.push({ never, required, only });
  }
  // past the cap, the component's own props first, then its libraries', then the element's
  const rank = (k) => (props[k].own ? 0 : props[k].lib ? 1 : 2);
  const keys = Object.keys(props).map((k, i) => ({ k, i })).sort((a, b) => rank(a.k) - rank(b.k) || a.i - b.i).map((x) => x.k).slice(0, MAX_PROPS);
  for (const k of Object.keys(props)) if (!keys.includes(k)) left[k] = 'limit';
  for (const k of Object.keys(left)) if (props[k] && keys.includes(k)) delete left[k];
  const kept = Object.fromEntries(keys.map((k) => [k, props[k]]));
  // a branch narrows a prop only when it allows fewer values than the whole type
  const branchesOut = bOut.map((b) => ({
    never: b.never.filter((k) => kept[k]),
    required: b.required.filter((k) => kept[k]),
    only: Object.fromEntries(Object.entries(b.only).filter(([k, vs]) => kept[k] && vs.length < kept[k].values.length)),
  }));
  // identical branches collapse (a union that only differs in a prop we drop)
  const seen = new Set();
  return { props: kept, branches: branchesOut.filter((b) => { const s = JSON.stringify(b); if (seen.has(s)) return false; seen.add(s); return true; }), omitted: Object.keys(props).length - keys.length, left };
}

// `const { size = "md", rounded = false } = props` or `function X({ size = "md" })`
function destructuringDefaults(ts, fn) {
  const out = {};
  const lit = (e) => {
    if (!e) return undefined;
    if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return e.text;
    if (ts.isNumericLiteral(e)) return Number(e.text);
    if (e.kind === ts.SyntaxKind.TrueKeyword) return true;
    if (e.kind === ts.SyntaxKind.FalseKeyword) return false;
    return undefined;
  };
  const take = (pat) => { for (const el of pat.elements) if (ts.isIdentifier(el.propertyName || el.name) && el.initializer) { const v = lit(el.initializer); if (v !== undefined) out[(el.propertyName || el.name).text] = v; } };
  const p0 = fn.parameters[0];
  if (p0 && ts.isObjectBindingPattern(p0.name)) take(p0.name);
  const pName = p0 && ts.isIdentifier(p0.name) ? p0.name.text : null;
  const walk = (n) => {
    if (ts.isVariableDeclaration(n) && ts.isObjectBindingPattern(n.name) && n.initializer && ts.isIdentifier(n.initializer) && n.initializer.text === pName) take(n.name);
    if (!isFn(ts, n) || n === fn) ts.forEachChild(n, walk);
  };
  if (fn.body) ts.forEachChild(fn.body, walk);
  return out;
}
