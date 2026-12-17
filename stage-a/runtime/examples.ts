// The documentation page's Examples: every design of the component the app's code writes,
// anywhere in the app (not only on the open page), drawn with the component that was opened. A use in the
// code (server/usages.mjs) says what it sets (literal values; computed props are kept as captured, computed content shown as written) and what
// it holds. Uses that set the same look and hold the same kind of content (text, an icon, both) are one
// example, named by where it is used. What a use holds is drawn with the same component found on the page
// (the icon it names); a use that holds something the page doesn't show can't be drawn and is counted.
import type { Moment } from './capture';
import type { Variant } from './variants';
import { BEHAVIOUR, humanize, uncontrolledOf } from './variants';
import { STYLING } from '../server/react-props.mjs';
// React's styling props by name, for resetting them (the same two STYLING matches)
const STYLING_KEYS = new Set(['className', 'style'].filter((k) => STYLING.test(k)));

export interface CodeUse {
  file: string; line: number; owner: string;
  props: Record<string, string | number | boolean>; dynamic: string[]; spread: boolean;
  children: { text: string | null; elements: string[]; dynamic: boolean; parts: ({ text: string } | { element: string; from?: string; fromFile?: string; fromRel?: string; holds?: boolean } | { computed: true; code?: string; jsx?: boolean })[]; fromParent?: boolean };
}

// the package a file belongs to: `node_modules/<pkg>/…`, or Vite's prebundled copy `node_modules/.vite/deps/<pkg with _>.js`
const packageIn = (f: string): string | null => {
  const dep = f.match(/\/node_modules\/\.vite\/deps\/([^/?]+?)\.js/);
  if (dep) return dep[1];
  const m = f.match(/.*\/node_modules\/((?:@[^/]+\/)?[^/.][^/]*)\//);
  if (!m) return null;
  // a package's DefinitelyTyped types are that package (`@types/react-x` → react-x, `@types/scope__name` → @scope/name)
  const pkg = m[1].replace(/^@types\/(.+)__(.+)$/, '@$1/$2').replace(/^@types\//, '');
  return pkg.replace(/\//g, '_');
};
/** Whether the component found on the page (its file) is the one a use's file imports (where that import resolves):
 * the same file, or the same package. Two components with the same name from different places are not the same. */
export function sameSource(found: string, imported: string, importedRel?: string): boolean {
  if (found === imported) return true;
  // a file of the app as the page's source map names it: from the app's root, absolute or not
  if (importedRel && (found === importedRel || found.endsWith('/' + importedRel))) return true;
  const a = packageIn(found), b = packageIn(imported);
  return !!a && a === b;
}
export type Example = Variant & { place: { section: string; title: { key: string }; col: { text: string; id: string } }; where: { file: string; line: number }[] };

/**
 * Whether a prop a use writes is part of how it looks, by what the type reader says of it (no list of names):
 * a design prop (one with cases) is; with the types read, so is its class or style and what the reader could
 * not place, and not what it set aside as the element's own attributes, behaviour, content or another
 * library's, nor free text or data it declares (a label, a link) nor what it does not declare at all (a
 * `data-*`). React's styling props (`className`, `style`) always count. With no types, only those and what the
 * page varies (the props with cases): a link or a placeholder the use writes is data.
 */
// where a computed text goes, until it is placed next to the written text
type Computed = { computedText: string };
const isComputed = (x: unknown): x is Computed => !!x && typeof x === 'object' && 'computedText' in (x as object);
/** The text a computed content is shown with: the first string the code
 * writes that reads as text (`{connected ? 'Connected' : 'Connect'}` → «Connected»), never the code itself. A string
 * that reads as a key or a path (`t('apps.connect')`, `'icons/x'`: no space, a dot, colon, slash or underscore inside)
 * is not text; a template with `${…}` is not either. Null: the code writes none */
export function textInCode(code: string): string | null {
  const re = /(['"`])((?:\\.|(?!\1)[^\\])*)\1/g;
  for (let m = re.exec(code); m; m = re.exec(code)) {
    const x = m[2].replace(/\\(.)/g, '$1');
    if (m[1] === '`' && x.includes('${')) continue;
    if (!/\p{L}/u.test(x)) continue;
    if (/^[^\s]*[.:/_][^\s]*$/.test(x)) continue;
    return x.trim() || null;
  }
  return null;
}
export function looksBy(m: Pick<Moment, 'options' | 'declared'>): (k: string) => boolean {
  const design = new Set(Object.keys(m.options || {}));
  const d = m.declared;
  return (k) => {
    if (BEHAVIOUR.test(k)) return false;
    if (design.has(k)) return true;
    // React's own styling props are styling wherever they are declared (on a component that takes a div's
    // props they come from the DOM's types), and with no types too: the reader names them so (leftReason)
    if (STYLING.test(k)) return true;
    if (!d) return false;
    const why = d.left[k];
    if (why) return why === 'styling' || why === 'limit';
    return false;
  };
}
const kindOf = (u: CodeUse) => {
  const p = u.children.parts;
  if (!p.length) return 'none';
  if (p.every((x) => 'computed' in x)) return 'computed';
  const el = p.some((x) => 'element' in x), tx = p.some((x) => 'text' in x);
  return el && tx ? 'icon+text' : el ? 'icon' : tx ? 'text' : 'computed';
};

/**
 * The examples of a moment from its uses in the code. `sample(tag)` gives an element of that component as
 * the page renders it (null when the page has none); `make(tag)` an empty host element (`span`).
 */
export function examplesOf(m: Moment, uses: CodeUse[], sample: (tag: string, fromFile?: string) => unknown, make: (tag: string) => unknown, max: number, sampleText: string | null, onOff: (prop: string, on: boolean) => string = (k, on) => `${humanize(k)}: ${on ? 'on' : 'off'}`): { cases: Example[]; more: number; notDrawn: number; sameAsMain: number } {
  // a use written as the value of another element's prop takes that element's content (the server reads it): only
  // for a component that takes content, the opened one has some. An icon passed as a prop (`icon={<Search />}`)
  // has none, and the button's text around it is not its own
  if ((m.props || {}).children === undefined) uses = uses.map((u) => (u.children.fromParent ? { ...u, children: { text: null, elements: [], dynamic: false, parts: [] } } : u));
  const design = new Set(Object.keys(m.options || {}));
  const looks = looksBy(m);
  // React's uncontrolled form looks like its prop (`defaultChecked` like `checked`, the battery's pair): read as it
  const startOf = new Map((m.omitted || []).filter((o) => o.reason === 'starting' && o.other).map((o) => [o.prop, o.other!] as [string, string]));
  const asProp = (k: string) => startOf.get(k) || ([...design].find((x) => uncontrolledOf(x) === k) ?? k);
  const look = (u: CodeUse) => {
    const o: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(u.props)) { const x = asProp(k); if (looks(x) && !(x !== k && x in u.props)) o[x] = v; }
    return o;
  };
  const keyOf = (o: Record<string, unknown>, kind: string) => JSON.stringify(Object.keys(o).sort().map((k) => [k, o[k]])) + '|' + kind;
  // the use that was opened is already the page's main example: the same look and content is not repeated
  const captured0 = m.props || {};
  const openedLook: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(captured0)) { const x = asProp(k); if (k !== 'children' && ['string', 'number', 'boolean'].includes(typeof v) && looks(x) && !(x !== k && captured0[x] !== undefined)) openedLook[x] = v; }
  const c0 = captured0.children;
  const items = (Array.isArray(c0) ? c0.flat(4) : c0 == null || c0 === false ? [] : [c0]).filter((x: unknown) => x != null && x !== false && x !== '');
  const el = items.some((x: unknown) => typeof x === 'object'), tx = items.some((x: unknown) => typeof x === 'string' || typeof x === 'number');
  const openedKey = (o: Record<string, unknown>, kind: string) => JSON.stringify(Object.keys(o).sort().map((k) => [k, o[k]])) + '|' + kind;
  const opened = openedKey(openedLook, el && tx ? 'icon+text' : el ? 'icon' : tx ? 'text' : 'none');
  const groups = new Map<string, CodeUse[]>();
  for (const u of uses) {
    // a design prop the use computes draws as its default (the value is not known): the same look as leaving it
    // out; it is named for the agent. An on/off it computes draws with the captured value
    // (below), so it groups by that value: the same example whatever use comes first
    const onOff = Object.fromEntries(u.dynamic.filter((d) => design.has(d) && typeof captured0[d] === 'boolean').map((d) => [d, captured0[d]]));
    const k = keyOf({ ...look(u), ...onOff }, kindOf(u));
    (groups.get(k) || groups.set(k, []).get(k)!).push(u);
  }
  const cases: Example[] = [];
  const useOf = new Map<string, CodeUse>();
  let more = 0, notDrawn = 0, n = 0, sameAsMain = 0;
  for (const [key, us] of groups) {
    // the uses that look like the opened one are the main example: counted, not repeated
    if (key === opened) { sameAsMain += us.length; continue; }
    const u = us[0];
    const changes: NonNullable<Variant['more']> = [];
    // drawn with what this use writes, its data too (a placeholder, a label): never the opened use's data
    for (const [k, v] of Object.entries(u.props)) if (!BEHAVIOUR.test(k)) changes.push({ src: 'props', path: [k], fn: () => v });
    // a design prop or class the use leaves out takes its default, not the captured one's value; unless it
    // spreads props (`{...props}`): what it leaves out may come through there, so nothing is reset. One the code
    // computes takes its default too (never the opened use's value), and the label says it is computed
    const captured = m.props || {};
    // what the code computes, named for the agent (the comment's case), not in the label
    const computed: string[] = [];
    // and the opened use's own data (a placeholder it wrote, a title) never stays in another use's example
    const capturedData = Object.keys(captured).filter((k) => k !== 'children' && !BEHAVIOUR.test(k) && ['string', 'number', 'boolean'].includes(typeof captured[k]));
    if (!u.spread) for (const k of new Set([...design, ...capturedData, ...[...STYLING_KEYS].filter((x) => captured[x] !== undefined)])) {
      if (k in u.props) continue;
      if (u.dynamic.includes(k)) computed.push(k + '={…}');
      // an on/off the use computes (open={isOpen}) keeps the captured value, design or data: at its default a
      // dialog would be closed and draw nothing (seen in shadcn-admin's ConfirmDialog, 3 examples to 0)
      if (u.dynamic.includes(k) && typeof captured[k] === 'boolean') continue;
      // data the use computes (a link, a name): a neutral value of the same kind (a component may need it to
      // draw), never the opened use's text; numbers and on/off keep the captured value; text with no sample, nothing
      if (u.dynamic.includes(k) && !design.has(k) && !STYLING_KEYS.has(k)) {
        const v = captured[k];
        // text: the sample text; with none to give, nothing (never the opened use's text)
        if (typeof v === 'string') changes.push({ src: 'props', path: [k], fn: () => sampleText || undefined });
        continue;
      }
      changes.push({ src: 'props', path: [k], fn: () => undefined });
    }
    // what it holds, in order. What the code computes is drawn with the text the code writes, else a short sample text,
    // and the code goes to the agent, not on the page: never the content
    // of the use that was opened
    const kind = kindOf(u);
    if (!(kind === 'none' && captured.children === undefined)) {
      const parts: unknown[] = [];
      let missing = false;
      for (const x of u.children.parts) {
        if ('text' in x) parts.push(x.text);
        else if ('element' in x) {
          // an element of the page's own tags (a <div>) that holds something: what it holds is not read, so it is
          // not drawn as an empty box
          // the same for a component that holds something: drawn with the page's instance, it would show another
          // use's content
          if (x.holds) { missing = true; break; }
          const e = /^[a-z]/.test(x.element) ? make(x.element) : sample(x.element, x.fromFile);
          if (e == null) { missing = true; break; }
          parts.push(e);
        } else if (x.code && !x.jsx && (textInCode(x.code) || sampleText)) { parts.push({ computedText: textInCode(x.code) || sampleText! }); computed.push('{' + x.code + '}'); }
        // computed elements (an icon chosen by state): drawn as the word «Text» they would change the component's
        // shape; with written text beside them, the text alone shows the use; alone, it is not drawn
        else if (x.jsx && u.children.parts.some((y) => 'text' in y)) computed.push('{' + (x.code || '…') + '}');
        else { missing = true; break; }
      }
      if (missing) { notDrawn++; continue; }
      // a computed text is a word of its own next to written text, before or after it («Continue Connected»)
      for (let i = 0; i < parts.length; i++) { const x = parts[i]; if (isComputed(x)) {
        const before = typeof parts[i - 1] === 'string' && !/\s$/.test(parts[i - 1] as string);
        const after = typeof parts[i + 1] === 'string' && !/^\s/.test(parts[i + 1] as string);
        parts[i] = (before ? ' ' : '') + x.computedText + (after ? ' ' : '');
      } }
      // nothing written inside, but props spread in (`{...props}`): its content comes from there, unknown here. A
      // sample text (the agent is told it comes from the spread)
      if (!parts.length && u.spread && captured.children !== undefined) {
        if (!sampleText) { notDrawn++; continue; }
        parts.push(sampleText); computed.push('{…}');
      }
      const kids = parts.length === 0 ? undefined : parts.length === 1 ? parts[0] : parts;
      changes.push({ src: 'props', path: ['children'], fn: () => kids });
    }
    if (!changes.length) continue;
    if (n >= max) { more++; continue; }
    n++;
    const owner = u.owner || u.file.split('/').pop() || '';
    // named by where it is used, never by the code it computes: the agent gets that code in the case's label below
    const label = us.length > 1 ? `${owner} +${us.length - 1}` : owner;
    const [at, ...rest] = changes;
    useOf.set('ex-' + String(n).padStart(2, '0'), u);
    cases.push({ id: 'ex-' + String(n).padStart(2, '0'), family: 'other', label: 'used in ' + owner + (computed.length ? ' (' + computed.join(' ') + ')' : ''), at, more: rest.length ? rest : undefined,
      place: { section: 'examples', title: { key: 'battery.examples' }, col: { text: label, id: 'ex-' + String(n).padStart(2, '0') } }, where: us.map((x) => ({ file: x.file, line: x.line })) });
  }
  // two examples with the same label are told apart by the design values their uses set
  const count = (xs: Example[]) => { const m = new Map<string, number>(); for (const c of xs) m.set(c.place.col.text, (m.get(c.place.col.text) || 0) + 1); return m; };
  let seen = count(cases);
  for (const c of cases) if ((seen.get(c.place.col.text) || 0) > 1) {
    const u = useOf.get(c.id)!;
    // (the values it writes, an on/off with its prop's name; «true» alone says nothing; one it computes is not named)
    const values = Object.entries(look(u)).filter(([k]) => design.has(k)).map(([k, v]) => (typeof v === 'boolean' ? onOff(k, v) : String(v)));
    if (values.length) c.place.col.text += ' · ' + values.join(' · ');
  }
  // still the same: numbered, so a comment on one is never about the other
  seen = count(cases);
  const nth = new Map<string, number>();
  for (const c of cases) if ((seen.get(c.place.col.text) || 0) > 1) { const i = (nth.get(c.place.col.text) || 0) + 1; nth.set(c.place.col.text, i); c.place.col.text += ' · ' + i; }
  return { cases, more, notDrawn, sameAsMain };
}
