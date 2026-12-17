// The values a component's own style props can take (color, size, variant...), read from its source:
// class-variance-authority / tailwind-variants configs (`variants: { color: { primary, ... } }`) and
// string-literal unions in its prop types (`size?: "sm" | "md"`). Read-only, from the dev server's
// source maps; nothing is evaluated.

export interface PropOption { values: any[]; def?: any; from: 'variants' | 'union' | 'bool' | 'seen' }

// Top-level entries of the object literal that opens at text[start] ('{'): key -> [valueStart, valueEnd).
export function objectEntries(text: string, start: number): Map<string, [number, number]> | null {
  if (text[start] !== '{') return null;
  const out = new Map<string, [number, number]>();
  let depth = 0, i = start, key: string | null = null, vStart = -1, expectKey = true;
  const close = (end: number) => { if (key !== null && vStart >= 0) out.set(key, [vStart, end]); key = null; vStart = -1; expectKey = true; };
  for (; i < text.length; i++) {
    const ch = text[i];
    if (ch === '/' && text[i + 1] === '/') { const e = text.indexOf('\n', i); i = e < 0 ? text.length : e; continue; }
    if (ch === '/' && text[i + 1] === '*') { const e = text.indexOf('*/', i + 2); i = e < 0 ? text.length : e + 1; continue; }
    if (ch === '"' || ch === "'" || ch === '`') {
      let j = i + 1;
      while (j < text.length && text[j] !== ch) j += text[j] === '\\' ? 2 : 1;
      if (depth === 1 && expectKey) { key = text.slice(i + 1, j); expectKey = false; }
      i = j; continue;
    }
    if (ch === '{' || ch === '[' || ch === '(') { depth++; continue; }
    if (ch === '}' || ch === ']' || ch === ')') { depth--; if (depth === 0) { close(i); return out; } continue; }
    if (depth !== 1) continue;
    if (ch === ',') { close(i); continue; }
    if (ch === ':' && key !== null && vStart < 0) { vStart = i + 1; continue; }
    if (expectKey && /[A-Za-z_$0-9]/.test(ch)) {
      let j = i; while (j < text.length && /[\w$-]/.test(text[j])) j++;
      key = text.slice(i, j); expectKey = false; i = j - 1;
    }
  }
  return null;
}

const firstBrace = (text: string, from: number, end: number) => { for (let i = from; i < end; i++) { if (text[i] === '{') return i; if (!/\s/.test(text[i])) return -1; } return -1; };

// A top-level declaration starts a line at column 0 (formatted code nests everything else). Read by
// lines, not by brackets: JSX text ("don't") would fool a bracket scanner.
const TOP = /^(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:async\s+)?(?:function\s*\*?\s*|class\s+|const\s+|let\s+|var\s+|type\s+|interface\s+|enum\s+)([A-Za-z_$][\w$]*)/;
const STARTS = /^(?:export|import|const|let|var|function|async|class|type|interface|enum|declare)\b|^[A-Za-z_$][\w$]*\.displayName\b/;
// JSX that closes (`</div>`, `/>`) or createElement: a component, not a type or a style config
const RENDERS = /<\/[\w.]*>|\/>|createElement\(/;

/**
 * The part of a file that belongs to one component: its own declaration and the top-level types and
 * constants it uses (its props type, a cva config), followed through what those use. Other components
 * of the same file stay out, with their props. Found by the component's name, else by a line inside it
 * (`memo(function Name…)`, a displayName, an anonymous component), else the whole text; null when the
 * file declares other components and not this one (a frame at a caller).
 */
export function ownPart(text: string, name?: string, line?: number): string | null {
  const lines = text.split('\n');
  const chunks: { start: number; end: number; name: string | null; body: string }[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!STARTS.test(lines[i])) continue;
    if (chunks.length) chunks[chunks.length - 1].end = i;
    const m = lines[i].match(TOP);
    chunks.push({ start: i, end: lines.length, name: m ? m[1] : null, body: '' });
  }
  if (!chunks.length) return text;
  for (const c of chunks) c.body = lines.slice(c.start, c.end).join('\n');
  const isComponent = (c: typeof chunks[number]) => !!c.name && /^[A-Z]/.test(c.name) && RENDERS.test(c.body);
  // React's name for a component with none ("Anonymous") says nothing: only the line goes
  const plain = name && name !== 'Anonymous' && /^[A-Za-z_$][\w$]*$/.test(name) ? name : null;
  const word = (n: string) => n.replace(/\$/g, '\\$') + '(?![\\w$])';
  // declared here: a function, class or variable of that name, or a displayName that names it
  const declares = (t: string) => !!plain && new RegExp('(function\\s*\\*?\\s*|class\\s+|(const|let|var)\\s+)' + word(plain) + '|(^|[^\\w$.])' + word(plain) + '\\s*=[^=]|\\.displayName\\s*=\\s*[\'"`]' + plain.replace(/\$/g, '\\$') + '[\'"`]').test(t);
  // a file that declares other components and not this one is another one's: a frame at a caller
  if (plain && !declares(text) && chunks.some(isComponent)) return null;
  let target = plain ? chunks.find((c) => c.name === plain) : undefined;
  // else the chunk the line is in (`memo(function Name…)`, a displayName, an anonymous component)
  if (!target && line) target = chunks.find((c) => line - 1 >= c.start && line - 1 < c.end);
  if (!target) return text;
  const keep = new Set([target]);
  const queue = [target];
  while (queue.length) {
    const c = queue.shift()!;
    for (const o of chunks) {
      if (keep.has(o) || !o.name || isComponent(o) || !new RegExp('(^|[^\\w$])' + word(o.name)).test(c.body)) continue;
      keep.add(o); queue.push(o);
    }
  }
  return chunks.filter((c) => keep.has(c)).map((c) => c.body).join('\n');
}

/** the style props of a source text (pass a component's part of its file: ownPart) */
export function optionsFromSource(text: string): Record<string, PropOption> {
  const out: Record<string, PropOption> = {};
  // variants: { key: { value: ..., ... } } (cva, tailwind-variants)
  for (const m of text.matchAll(/\bvariants\s*:\s*\{/g)) {
    const at = m.index! + m[0].length - 1;
    const entries = objectEntries(text, at);
    if (!entries) continue;
    for (const [k, [s, e]] of entries) {
      const b = firstBrace(text, s, e);
      if (b < 0) continue;
      const vals = [...(objectEntries(text, b) || new Map()).keys()];
      if (vals.length < 2 || vals.every((v) => v === 'true' || v === 'false')) continue;
      out[k] = { values: [...new Set([...(out[k] ? out[k].values : []), ...vals])], from: 'variants' };
    }
  }
  for (const m of text.matchAll(/\bdefaultVariants\s*:\s*\{/g)) {
    const entries = objectEntries(text, m.index! + m[0].length - 1);
    if (entries) for (const [k, [s, e]] of entries) { const v = text.slice(s, e).trim().replace(/^['"`]|['"`]$/g, ''); if (out[k] && out[k].values.includes(v)) out[k].def = v; }
  }
  // prop?: "a" | "b" | "c"
  for (const m of text.matchAll(/\b(\w+)\??\s*:\s*((?:["'][\w-]+["']\s*\|\s*)+["'][\w-]+["'])/g)) {
    if (out[m[1]]) continue;
    const vals = [...m[2].matchAll(/["']([\w-]+)["']/g)].map((x) => x[1]);
    if (vals.length >= 2) out[m[1]] = { values: [...new Set(vals)], from: 'union' };
  }
  // prop?: boolean (or `prop?: true`): an on/off prop the component declares even if this use doesn't
  // pass it. A plain `key: true` is an object literal (`{ ssr: true }`), not a declaration
  for (const m of text.matchAll(/\b(\w+)(?:\??\s*:\s*boolean|\?\s*:\s*true)\s*[;,\n}|]/g)) {
    if (!out[m[1]]) out[m[1]] = { values: [false, true], from: 'bool' };
  }
  return out;
}

// `type Alias = "a" | "b"` definitions in a text.
export function unionAliases(text: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const m of text.matchAll(/\btype\s+(\w+)\s*=\s*\|?\s*((?:["'][\w-]+["']\s*\|\s*)+["'][\w-]+["'])/g)) out[m[1]] = [...new Set([...m[2].matchAll(/["']([\w-]+)["']/g)].map((x) => x[1]))];
  // enum Alias { A = "a", B = "b" }
  for (const m of text.matchAll(/\benum\s+(\w+)\s*\{([^}]*)\}/g)) {
    const vals = [...m[2].matchAll(/=\s*["']([\w-]+)["']/g)].map((x) => x[1]);
    if (vals.length >= 2) out[m[1]] = vals;
  }
  return out;
}

// props typed with a named type (`color?: ButtonColor`), resolved against aliases found anywhere
export function aliasOptions(text: string, aliases: Record<string, string[]>): Record<string, PropOption> {
  const out: Record<string, PropOption> = {};
  for (const m of text.matchAll(/\b(\w+)\??\s*:\s*([A-Z]\w*)\s*[;,\n}|]/g)) {
    const vals = aliases[m[2]];
    if (vals && vals.length >= 2 && !out[m[1]]) out[m[1]] = { values: vals, from: 'union' };
  }
  return out;
}
