// The component's .md: what the designer asked the agent for, read back for the page. Its
// description, its sections of text and its variants, each a component written with literal values in a
// `jsx prune` block. Nothing here knows an app, a library or a component: a variant is checked against the
// props the component's type declares, and what can't be drawn keeps its reason.
import type { Variant } from './variants';

export type JsxNode = string | JsxElement;
export interface JsxElement { tag: string; props: Record<string, string | number | boolean | null>; computed: string[]; children: JsxNode[] }
export interface DocVariantSource { name: string; note: string; code: string; background: string | null }
export interface DocSection { title: string; text: string; variants: DocVariantSource[] }
export interface Doc { description: string; sections: DocSection[] }

/** why a variant is not drawn: an i18n key and its values */
export interface NotDrawn { key: string; vars: Record<string, string> }
export type DocCase = Variant & { place: { section: string; title: { text: string }; col: { text: string; id: string } }; background: string | null; notDrawn: NotDrawn | null };

const FENCE = /^(`{3,}|~{3,})\s*(.*)$/;
/** the variant blocks: `jsx prune` or `tsx prune`, then options (`background="…"`) */
const VARIANT_INFO = /^(?:jsx|tsx)\s+prune(?:\s+(.*))?$/;
/** a variant's background: a colour, never something that loads (`url(…)`) */
const COLOR = /^(#[0-9a-f]{3,8}|[a-z]+|(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^()]*\))$/i;
/** lowercase tags a variant may draw: text marks and SVG shapes. Nothing that loads a document, an image or a script */
export const TAGS = new Set(['span', 'b', 'i', 'em', 'strong', 'small', 'code', 'br', 'svg', 'g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon', 'defs', 'title', 'desc', 'linearGradient', 'radialGradient', 'stop', 'clipPath', 'mask', 'symbol', 'text', 'tspan']);
/** attributes that load something, run something, or that React can't take as text */
const NOT_ATTR = /^(on[A-Z]|on[a-z]+$)|^(src|srcSet|srcset|href|xlinkHref|xlink:href|action|formAction|formaction|data|poster|http-equiv|httpEquiv|style|dangerouslySetInnerHTML|ref)$/;
/** deeper than this, a variant is not read (a hostile .md can't exhaust the stack) */
const MAX_DEPTH = 64;

export function parseDoc(md: string): Doc {
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  const doc: Doc = { description: '', sections: [] };
  const desc: string[] = [];
  let sec: (DocSection & { lines: string[]; loose?: boolean }) | null = null;
  let variantName: string | null = null;
  let variantNote: string[] = [];
  const close = () => { if (sec) { sec.text = tidy(sec.lines); doc.sections.push({ title: sec.title, text: sec.text, variants: sec.variants }); } };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const fence = FENCE.exec(l.trim());
    if (fence) {
      // a fenced block: a variant when its info string says so, any other kept as text
      const body: string[] = [];
      let j = i + 1;
      for (; j < lines.length && !(lines[j].trim().startsWith(fence[1]) && /^[`~]*$/.test(lines[j].trim())); j++) body.push(lines[j]);
      const info = VARIANT_INFO.exec(fence[2].trim());
      if (info) {
        if (!sec) sec = { title: '', text: '', variants: [], lines: [], loose: true };
        const bg = /background\s*=\s*"([^"]*)"|background\s*=\s*'([^']*)'/.exec(info[1] || '');
        const color = bg ? (bg[1] ?? bg[2]).trim() : '';
        sec.variants.push({ name: variantName || sec.title, note: tidy(variantNote), code: body.join('\n').trim(), background: COLOR.test(color) ? color : null });
        variantName = null; variantNote = [];
      } else (variantName !== null ? variantNote : sec && !sec.loose ? sec.lines : desc).push(...lines.slice(i, j + 1));
      i = j;
      continue;
    }
    const h = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(l);
    if (h && h[1].length === 1) continue;
    if (h && h[1].length === 2) { close(); sec = { title: h[2], text: '', variants: [], lines: [] }; variantName = null; variantNote = []; continue; }
    if (h && h[1].length === 3) {
      // a variant's name, its text under it until its block; a ### with no block after it is text
      if (variantName !== null && sec) sec.lines.push('### ' + variantName, ...variantNote);
      variantName = h[2]; variantNote = []; continue;
    }
    if (variantName !== null) variantNote.push(l); else (sec && !sec.loose ? sec.lines : desc).push(l);
  }
  if (variantName !== null && sec) sec.lines.push('### ' + variantName, ...variantNote);
  close();
  doc.description = tidy(desc);
  return doc;
}
const tidy = (ls: string[]) => ls.join('\n').trim();

/** One JSX element with literal values: `<Button kind="x" n={2} on>text <svg …/></Button>` */
export function parseJsx(src: string): JsxElement {
  let i = 0;
  const s = src.trim();
  const err = (m: string): never => { throw new Error(m + ' at ' + i); };
  const ws = () => { while (i < s.length && /\s/.test(s[i])) i++; };
  const literal = (raw: string): { ok: true; v: string | number | boolean | null } | { ok: false } => {
    const t = raw.trim();
    if (/^'.*'$/s.test(t)) return { ok: true, v: t.slice(1, -1) };
    try { const v = JSON.parse(t); return ['string', 'number', 'boolean'].includes(typeof v) || v === null ? { ok: true, v } : { ok: false }; } catch { return { ok: false }; }
  };
  // the text of a {…}, with nested braces and strings
  const braces = () => {
    const start = ++i;
    let depth = 1;
    while (i < s.length && depth) {
      const c = s[i];
      if (c === '"' || c === "'" || c === '`') { const q = c; i++; while (i < s.length && s[i] !== q) { if (s[i] === '\\') i++; i++; } }
      else if (c === '{') depth++;
      else if (c === '}') depth--;
      i++;
    }
    if (depth) err('unclosed {');
    return s.slice(start, i - 1);
  };
  let depth = 0;
  const element = (): JsxElement => {
    if (s[i] !== '<') err('expected <');
    if (++depth > MAX_DEPTH) err('too deep');
    i++;
    const name = /^[A-Za-z_$][\w$.:-]*/.exec(s.slice(i));
    if (!name) err('expected a tag');
    i += name![0].length;
    const el: JsxElement = { tag: name![0], props: Object.create(null), computed: [], children: [] };
    for (;;) {
      ws();
      if (s.startsWith('/>', i)) { i += 2; depth--; return el; }
      if (s[i] === '>') { i++; break; }
      if (s[i] === '{') { braces(); el.computed.push('{…}'); continue; }
      const an = /^[A-Za-z_$][\w$:.-]*/.exec(s.slice(i));
      if (!an) err('expected an attribute');
      i += an![0].length;
      ws();
      if (s[i] !== '=') { el.props[an![0]] = true; continue; }
      i++; ws();
      if (s[i] === '"' || s[i] === "'") { const q = s[i++]; const at = i; while (i < s.length && s[i] !== q) i++; if (i >= s.length) err('unclosed string'); el.props[an![0]] = s.slice(at, i++); continue; }
      if (s[i] === '{') { const r = literal(braces()); if (r.ok) el.props[an![0]] = r.v; else el.computed.push(an![0]); continue; }
      err('expected a value');
    }
    // children, until the closing tag
    let text = '';
    const flush = () => {
      // JSX whitespace: lines are trimmed and joined with a space; a run with a line break between tags is dropped
      const ls = text.split('\n');
      const t = ls.length === 1 ? text : ls.map((x, k) => (k === 0 ? x.replace(/\s+$/, '') : k === ls.length - 1 ? x.replace(/^\s+/, '') : x.trim())).filter((x) => x !== '').join(' ');
      if (t !== '' && (ls.length === 1 || t.trim())) el.children.push(t);
      text = '';
    };
    while (i < s.length) {
      if (s.startsWith('</', i)) {
        flush();
        i += 2;
        const close = /^[A-Za-z_$][\w$.:-]*/.exec(s.slice(i));
        if (!close || close[0] !== el.tag) err('expected </' + el.tag + '>');
        i += close![0].length; ws();
        if (s[i] !== '>') err('expected >');
        i++;
        depth--;
        return el;
      }
      if (s[i] === '<') { flush(); el.children.push(element()); continue; }
      if (s[i] === '{') { flush(); const r = literal(braces()); if (r.ok && (typeof r.v === 'string' || typeof r.v === 'number')) el.children.push(String(r.v)); else if (!(r.ok && (r.v === null || typeof r.v === 'boolean'))) el.computed.push('children'); continue; }
      text += s[i++];
    }
    return err('expected </' + el.tag + '>');
  };
  ws();
  const root = element();
  ws();
  if (i < s.length) err('more than one element');
  return root;
}

/** the component's props as its type declares them (names only), or null when the types were not read */
export type Known = Set<string> | null;

/**
 * The page's cases from the .md's variants. `name` is the component's name; `known` its declared props;
 * `design` the props the page varies (put back to their default when a variant doesn't write them);
 * `build(el)` turns a parsed element (a child) into what React renders, or null when it can't (a component
 * not on the page).
 */
export function docCases(doc: Doc, name: string, known: Known, design: string[], captured: Record<string, unknown>, build: (el: JsxElement) => unknown | null): { cases: DocCase[]; sections: { id: string; title: string; text: string }[] } {
  const cases: DocCase[] = [];
  const sections = doc.sections.map((s, k) => ({ id: 'doc:' + k, title: s.title, text: s.text }));
  let n = 0;
  doc.sections.forEach((s, k) => {
    for (const v of s.variants) {
      const id = 'md-' + String(++n).padStart(2, '0');
      const place = { section: 'doc:' + k, title: { text: s.title }, col: { text: v.name || name, id } };
      const base: DocCase = { id, family: 'other', label: 'from the .md: ' + (v.name || name), place, background: v.background, notDrawn: null };
      const fail = (key: string, vars: Record<string, string> = {}) => cases.push({ ...base, notDrawn: { key, vars } });
      let el: JsxElement;
      try { el = parseJsx(v.code); } catch { fail('battery.docUnreadable'); continue; }
      // the component itself, by the name the page shows (a namespaced `Lib.Button` ends with it)
      if (el.tag !== name && el.tag.split('.').pop() !== name) { fail('battery.docOtherTag', { tag: el.tag, name }); continue; }
      const unknown = known ? Object.keys(el.props).find((p) => p !== 'key' && !known.has(p)) : undefined;
      if (unknown) { fail('battery.docNoProp', { name, prop: unknown }); continue; }
      if (el.computed.length) { fail('battery.docNotLiteral', { prop: el.computed[0] }); continue; }
      const kids: unknown[] = [];
      let missing: string | null = null;
      let refused: NotDrawn | null = null;
      const walk = (x: JsxElement): boolean => {
        if (x.computed.length) { missing = missing || ''; return false; }
        if (/^[a-z]/.test(x.tag) && !TAGS.has(x.tag)) { refused = { key: 'battery.docTagNotDrawn', vars: { tag: x.tag } }; return false; }
        const attr = Object.keys(x.props).find((a) => NOT_ATTR.test(a));
        if (attr) { refused = { key: 'battery.docAttrNotDrawn', vars: { attr, tag: x.tag } }; return false; }
        return x.children.every((c) => typeof c === 'string' || walk(c));
      };
      for (const c of el.children) {
        if (typeof c === 'string') { kids.push(c); continue; }
        if (!walk(c)) break;
        let made: unknown = null;
        try { made = build(c); } catch { made = null; }
        if (made == null) { missing = c.tag; break; }
        kids.push(made);
      }
      if (refused) { cases.push({ ...base, notDrawn: refused }); continue; }
      if (missing === '') { fail('battery.docContentNotLiteral'); continue; }
      if (missing) { fail('battery.docNoElement', { tag: missing }); continue; }
      const changes: NonNullable<Variant['more']> = [];
      for (const [k, x] of Object.entries(el.props)) if (k !== 'key') changes.push({ src: 'props', path: [k], fn: () => x });
      // from the defaults: the design props and class it doesn't write go back to theirs
      for (const k of new Set([...design, ...(captured.className !== undefined ? ['className'] : [])])) if (!(k in el.props)) changes.push({ src: 'props', path: [k], fn: () => undefined });
      if (el.children.length) { const c = kids.length === 1 ? kids[0] : kids; changes.push({ src: 'props', path: ['children'], fn: () => c }); }
      if (!changes.length) { cases.push({ ...base }); continue; }
      const [at, ...more] = changes;
      cases.push({ ...base, at, more: more.length ? more : undefined });
    }
  });
  return { cases, sections };
}
