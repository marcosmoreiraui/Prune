// Prepares a file only when a case asks for it (`?prune-case`): the copy the app uses never goes through here. The
// app's own imports keep the query; what only runs on the server gets a stand-in. The code is read with a parser
// (parser.cjs, @babel/parser, put here when the package is built), never by its text.
const fs = require('node:fs');
const path = require('node:path');
const { builtinModules } = require('node:module');
const { parse } = require('./parser.cjs');

const KIT = __dirname;
const BUILD = path.dirname(KIT);
const APP = path.resolve(BUILD, '../..');
const ASSET = /\.(css|scss|sass|less|svg|png|jpe?g|gif|webp|avif|ico|woff2?|json|mdx?)$/i;
// Node's modules Next itself gives a browser version of: a file that uses them may run there
const IN_BROWSER = new Set(['assert', 'buffer', 'constants', 'crypto', 'domain', 'events', 'http', 'https', 'os', 'path', 'process', 'punycode', 'querystring', 'stream', 'string_decoder', 'sys', 'timers', 'tty', 'url', 'util', 'vm', 'zlib']);
// what a case has of its own instead of Next's, which needs a server or a router around it
const OWN = { 'server-only': 'empty.js', 'client-only': 'empty.js', 'next/headers': 'headers.js', 'next/link': 'link.js', 'next/dynamic': 'dynamic.js', 'next/cache': 'cache.js', 'next/server': 'server.js' };

/** the app's import shortcuts, written next to this file when prune starts the cases' server */
let known = null;
const shortcuts = () => { if (!known) { try { known = JSON.parse(fs.readFileSync(path.join(KIT, 'prefixes.json'), 'utf8')); } catch { known = { own: [], base: null }; } } return known; };

/** the packages Next itself leaves out of any bundle because they need Node (its own list), and the ones the app adds */
let outside = null;
function nodePackages(more = []) {
  if (!outside) {
    outside = new Set();
    for (const f of ['json', 'jsonc']) {
      try {
        const text = fs.readFileSync(require.resolve(`next/dist/lib/server-external-packages.${f}`, { paths: [APP] }), 'utf8');
        for (const m of text.replace(/\/\/[^\n]*/g, '').matchAll(/"([^"]+)"/g)) outside.add(m[1]);
      } catch { /* the other name, or a Next without it */ }
    }
  }
  return more.length ? new Set([...outside, ...more]) : outside;
}
const packageOf = (s) => s.split('/').slice(0, s[0] === '@' ? 2 : 1).join('/');

/** the code as a tree, or null when it has an error: the bundler says it better */
function read(code, file) {
  const ts = /\.[cm]?tsx?$/.test(file);
  const plugins = [...(ts ? ['typescript'] : []), ...(/\.[cm]?ts$/.test(file) ? [] : ['jsx']), 'decorators-legacy'];
  try { return parse(code, { sourceType: 'unambiguous', allowReturnOutsideFunction: true, allowAwaitOutsideFunction: true, errorRecovery: true, plugins }).program; } catch { return null; }
}

/** every node, parents first */
function walk(node, see, up = []) {
  see(node, up);
  const next = [node, ...up];
  for (const k of Object.keys(node)) {
    if (k === 'loc' || k === 'extra' || k.endsWith('Comments')) continue;
    const v = node[k];
    for (const x of Array.isArray(v) ? v : [v]) if (x && typeof x.type === 'string') walk(x, see, next);
  }
}

/** every module a file asks for: where its name is written, and whether only for types */
function importsOf(program) {
  const out = [];
  const take = (s, types = false) => { if (s && s.type === 'StringLiteral') out.push({ name: s.value, start: s.start, end: s.end, types }); };
  walk(program, (n) => {
    if (n.type === 'ImportDeclaration') take(n.source, n.importKind === 'type' || (n.specifiers.length > 0 && n.specifiers.every((s) => s.importKind === 'type')));
    else if (n.type === 'ExportNamedDeclaration' || n.type === 'ExportAllDeclaration') take(n.source, n.exportKind === 'type');
    else if (n.type === 'ImportExpression') take(n.source);
    else if (n.type === 'TSExternalModuleReference') take(n.expression);
    else if (n.type === 'CallExpression' && (n.callee.type === 'Import' || (n.callee.type === 'Identifier' && n.callee.name === 'require'))) take(n.arguments[0]);
  });
  return out;
}

const says = (node, name) => (node.directives || []).some((d) => d.value.value === name);
const needsNode = (name, external) => name.startsWith('node:') || (builtinModules.includes(name) && !IN_BROWSER.has(name.split('/')[0])) || external.has(packageOf(name));

/** a file that cannot run in a browser: server actions, one that uses Node or a package that does, or a data file marked as the server's */
function onServer(program, file, external = nodePackages()) {
  if (says(program, 'use server')) return true;
  if (says(program, 'use client')) return false;
  const names = importsOf(program).filter((i) => !i.types).map((i) => i.name);
  // marked as the server's and using some package: nobody can say it runs in a browser (a database). With only fetch
  // and the app's own files it does, and the case answers its requests
  if (names.includes('server-only') && !/\.[jt]sx$/.test(file) && names.some((n) => !ownImport(n) && !/^(react|next|server-only)(\/|$)/.test(n))) return true;
  return names.some((n) => needsNode(n, external));
}

const where = (file) => path.relative(APP, file).replace(/\\/g, '/').replace(/\.[cm]?[jt]sx?$/, '');
const FUNCTION = /^(FunctionDeclaration|FunctionExpression|ArrowFunctionExpression)$/;

/** what stands for a file of the server: its fixed values as written; its functions and the rest, answered by the case */
function standIn(program, code, file, external) {
  const at = (n) => JSON.stringify(`${where(file)}#${n}`);
  const text = (n) => code.slice(n.start, n.end);
  // every name of the file, and what it is
  const top = new Map();
  const named = (p, see) => { if (!p) return; if (p.type === 'Identifier') see(p.name); else if (p.type === 'ObjectPattern') p.properties.forEach((x) => named(x.type === 'RestElement' ? x.argument : x.value, see)); else if (p.type === 'ArrayPattern') p.elements.forEach((x) => named(x && x.type === 'RestElement' ? x.argument : x, see)); else if (p.type === 'AssignmentPattern') named(p.left, see); };
  for (const s of program.body) {
    if (s.type === 'ImportDeclaration') for (const x of s.specifiers) top.set(x.local.name, s.importKind === 'type' || x.importKind === 'type' ? { is: 'type' } : { is: 'import', from: s.source.value, name: x.type === 'ImportDefaultSpecifier' ? 'default' : x.type === 'ImportNamespaceSpecifier' ? '*' : x.imported.name || x.imported.value });
    const d = /^Export(Named|Default)Declaration$/.test(s.type) ? s.declaration : s;
    if (!d) continue;
    if (d.type === 'VariableDeclaration') for (const v of d.declarations) { if (v.id.type === 'Identifier') top.set(v.id.name, { is: 'value', init: v.init, fixedName: d.kind === 'const' }); else named(v.id, (n) => top.set(n, { is: 'value' })); }
    else if (d.id && d.id.name && !top.has(d.id.name)) top.set(d.id.name, /^TS(Interface|TypeAlias)/.test(d.type) || d.declare ? { is: 'type' } : { is: d.type === 'ClassDeclaration' ? 'class' : d.type === 'TSEnumDeclaration' ? 'enum' : FUNCTION.test(d.type) || d.type === 'TSDeclareFunction' ? 'function' : 'value', node: d });
  }
  const out = [], done = new Set(), local = new Set();
  // a value with nothing of the server in it: texts, numbers, and lists, objects and sums of them
  const fixed = (n, needs) => {
    if (!n) return false;
    switch (n.type) {
      case 'StringLiteral': case 'NumericLiteral': case 'BooleanLiteral': case 'NullLiteral': case 'BigIntLiteral': case 'RegExpLiteral': return true;
      case 'TemplateLiteral': return n.expressions.every((x) => fixed(x, needs));
      case 'UnaryExpression': return n.operator !== 'delete' && fixed(n.argument, needs);
      case 'BinaryExpression': case 'LogicalExpression': return fixed(n.left, needs) && fixed(n.right, needs);
      case 'ConditionalExpression': return fixed(n.test, needs) && fixed(n.consequent, needs) && fixed(n.alternate, needs);
      case 'ArrayExpression': return n.elements.every((x) => !x || fixed(x.type === 'SpreadElement' ? x.argument : x, needs));
      case 'ObjectExpression': return n.properties.every((p) => (p.type === 'SpreadElement' ? fixed(p.argument, needs) : p.type === 'ObjectProperty' && (!p.computed || fixed(p.key, needs)) && fixed(p.value, needs)));
      case 'MemberExpression': return fixed(n.object, needs) && (!n.computed || fixed(n.property, needs));
      case 'TSAsExpression': case 'TSSatisfiesExpression': case 'TSNonNullExpression': case 'TSTypeAssertion': case 'ParenthesizedExpression': return fixed(n.expression, needs);
      case 'Identifier': {
        if (n.name === 'undefined' || n.name === 'NaN' || n.name === 'Infinity') return true;
        const b = top.get(n.name);
        if (!b || needs.includes(n.name)) return !!b;
        if (b.is === 'enum') { needs.push(n.name); return true; }
        if (b.is !== 'value' || !b.fixedName || !fixed(b.init, needs)) return false;
        needs.push(n.name);
        return true;
      }
      default: return false;
    }
  };
  const declare = (n) => {
    if (local.has(n)) return;
    local.add(n);
    const b = top.get(n);
    out.push(b.is === 'enum' ? text(b.node) : `const ${n} = ${text(b.init)};`);
  };
  const say = (name, expression) => out.push(name === 'default' ? `export default ${expression};` : `export const ${name} = ${expression};`);
  const call = (name) => `(...args) => window.__pruneServer(${at(name)}, args)`;
  // a value made on the server: it can be called or read by parts, and says what the case did not write
  const value = (name) => `__pruneValue(${at(name)})`;
  const thrower = (name) => `class { constructor() { throw new Error(${JSON.stringify(`${name} (${where(file)}) runs on the server: a case cannot create one`)}); } }`;
  const give = (name, b) => {
    if (done.has(name) || !b || b.is === 'type') return;
    done.add(name);
    const needs = [];
    if (b.is === 'function' || (b.init && FUNCTION.test(b.init.type))) say(name, call(name));
    else if (b.is === 'class') say(name, thrower(name));
    else if (b.is === 'import') { if (needsNode(b.from, external)) say(name, value(name)); else out.push(b.name === '*' ? `export * as ${name} from ${JSON.stringify(b.from)};` : `export { ${b.name} as ${name} } from ${JSON.stringify(b.from)};`); }
    else if (b.local && (b.is === 'enum' || (b.fixedName && fixed(b.init, needs)))) { needs.forEach(declare); declare(b.local); out.push(`export { ${b.local} as ${name} };`); }
    else if (!b.local && fixed(b.init, needs)) { needs.forEach(declare); say(name, text(b.init)); }
    else say(name, value(name));
  };
  const own = (n) => top.has(n) ? { ...top.get(n), local: n } : null;
  for (const s of program.body) {
    if (s.type === 'ExportAllDeclaration') { if (s.exportKind !== 'type' && !needsNode(s.source.value, external)) out.push(text(s)); continue; }
    if (s.type === 'ExportDefaultDeclaration') {
      const d = s.declaration;
      give('default', d.type === 'Identifier' ? own(d.name) : { is: FUNCTION.test(d.type) ? 'function' : /^Class/.test(d.type) ? 'class' : /^TS.*Declaration$/.test(d.type) ? 'type' : 'value', init: d });
      continue;
    }
    if (s.type !== 'ExportNamedDeclaration' || s.exportKind === 'type') continue;
    if (s.declaration) {
      const d = s.declaration;
      if (d.type === 'VariableDeclaration') d.declarations.forEach((v) => named(v.id, (n) => give(n, own(n)))); else if (d.id) give(d.id.name, own(d.id.name));
      continue;
    }
    for (const x of s.specifiers) {
      if (x.exportKind === 'type') continue;
      const name = x.exported.name || x.exported.value;
      if (s.source) give(name, { is: 'import', from: s.source.value, name: x.type === 'ExportNamespaceSpecifier' ? '*' : x.type === 'ExportDefaultSpecifier' ? 'default' : x.local.name || x.local.value });
      else give(name, own(x.local.name));
    }
  }
  const values = out.some((x) => x.includes('__pruneValue('));
  return [...(values ? [`import { value as __pruneValue } from ${JSON.stringify(kit('value.js', file))};`] : []), ...out, 'export {};', ''].join('\n');
}

const kit = (name, file) => { const r = path.relative(path.dirname(file), path.join(KIT, name)).replace(/\\/g, '/'); return r.startsWith('.') ? r : './' + r; };

/** what changes inside a file that does run in the browser: its actions, its cache marks */
function inlineServer(program, file) {
  const edits = [];
  for (const d of program.directives) if (/^use cache(:|$)/.test(d.value.value)) edits.push({ start: d.start, end: d.end, text: ';' });
  walk(program, (n, up) => {
    if (n.type !== 'BlockStatement' || !n.directives.length) return;
    for (const d of n.directives) if (/^use cache(:|$)/.test(d.value.value)) edits.push({ start: d.start, end: d.end, text: ';' });
    // an action written inside a component: the case answers it, like one in a file of its own
    if (!says(n, 'use server')) return;
    const [f, holder] = up;
    const name = (f.id && f.id.name) || (f.key && f.key.name) || (holder && ((holder.id && holder.id.name) || (holder.key && holder.key.name))) || 'action';
    edits.push({ start: n.start, end: n.end, text: `{ return window.__pruneServer(${JSON.stringify(`${where(file)}#${name}`)}, []); }` });
  });
  return edits;
}

const CODE = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '/index.ts', '/index.tsx', '/index.js', '/index.jsx'];
/** an import that starts at the app's base folder (`components/card`, with `baseUrl`), not at a package */
function fromBase(s) {
  const { base } = shortcuts();
  if (!base || (/^[@./]|:/.test(s) && !s.startsWith('@/'))) return false;
  return CODE.some((e) => { try { return fs.statSync(path.join(base, s + e)).isFile(); } catch { return false; } });
}
const ownImport = (s) => s.startsWith('.') || shortcuts().own.some((p) => s.startsWith(p)) || fromBase(s);

function prepare(code, file, more = []) {
  const external = nodePackages(more);
  let program = read(code, file);
  if (!program) return code;
  if (onServer(program, file, external)) { code = standIn(program, code, file, external); program = read(code, file); if (!program) throw new Error(`prune could not prepare ${where(file)}, a file of the server`); }
  const edits = inlineServer(program, file);
  for (const i of importsOf(program)) {
    const s = i.name;
    const to = i.types || s.includes('?') || ASSET.test(s) ? null : Object.hasOwn(OWN, s) ? kit(OWN[s], file) : ownImport(s) && !path.resolve(path.dirname(file), s).startsWith(KIT + path.sep) ? s + '?prune-case' : null;
    if (to) edits.push({ start: i.start, end: i.end, text: code[i.start] + to + code[i.start] });
  }
  let out = '', at = 0, jsx = false;
  walk(program, (n) => { if (n.type === 'JSXElement' || n.type === 'JSXFragment') jsx = true; });
  for (const e of edits.sort((a, b) => a.start - b.start || b.end - a.end)) { if (e.start < at) continue; out += code.slice(at, e.start) + e.text; at = e.end; }
  out += code.slice(at);
  return jsx ? `/** @jsxImportSource ${kit('jsx', file)} */ ${out}` : out;
}

module.exports = function pruneCase(code) { return prepare(code, this.resourcePath, ((this.getOptions && this.getOptions()) || {}).external || []); };
Object.assign(module.exports, { prepare, onServer: (code, file = '/app/x.tsx') => { const p = read(code, file); return !!p && onServer(p, file); } });
