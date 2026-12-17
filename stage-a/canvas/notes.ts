// The page's last lines: what the page could not show, and why.
import type { WhyUnread } from '../runtime/capture';
import type { Key } from '../ui/i18n';
import { locale, t } from '../ui/i18n';
import type { LeftOut } from '../runtime/variants';
import { internalProp, propWords } from './words';

export const list = (xs: string[]) => { try { return new Intl.ListFormat(locale(), { type: 'conjunction', style: 'long' }).format(xs); } catch { return xs.join(', '); } };

/** One of the page's last lines: a missing variant has its name first (a prop or a pair of props), its reason after,
 * and what to ask the agent for it. One line per prop:
 * the values it misses are named on it, and its one request asks for all of them */
export interface FootLine { name?: string; /** the name as the page shows it, in words («Loading position») */ label?: string; text: string; ask?: FootAsk }
/** what a last line asks the agent for: a prop, and the values of it the page has no case for. `inCode`: the variant is
 *  in the component's code and the page had no room for it (a full page, a cross the page doesn't make): the agent only
 *  documents it in the .md, it does not create it */
export interface FootAsk { prop: string; values?: string[]; inCode?: boolean }

// A missing variant: a design prop, its values or a cross of two that the page has no case for. One line per prop,
// in this order
const VARIANT_ORDER: LeftOut['reason'][] = ['cross-full', 'cross-none', 'crossed', 'limit', 'sample', 'no-branch', 'no-sample', 'one-value', 'reader', 'library'];
// What is not a variant (functions, data, the caller's own styling, React's and HTML's own props, a starting value shown
// through its prop) has no line: nothing to do with it on the page. The
// data states the render has and prune can't show keep theirs (below)
// every reason is one or the other: a new reason that is in neither fails the typecheck, never drops lines
const KIND: Record<LeftOut['reason'], 'variant' | 'rest'> = { 'cross-full': 'variant', 'cross-none': 'variant', crossed: 'variant', limit: 'variant', sample: 'variant', 'no-branch': 'variant', 'no-sample': 'variant', 'one-value': 'variant', reader: 'variant', library: 'variant', behaviour: 'rest', unvaried: 'rest', standard: 'rest', starting: 'rest', data: 'rest' };
// a pair is named the way the page titles a cross
const pairName = (a: string, b: string) => t('battery.titleCross', { rows: a, cols: b });
const pairWords = (a: string, b: string) => t('battery.titleCross', { rows: propWords(a), cols: propWords(b) });
// the reasons of a variant that is in the code and that the page had no room for, or does not cross
const IN_CODE = new Set<LeftOut['reason']>(['limit', 'sample', 'cross-full', 'crossed']);
/** how many missing values a line names before it counts the rest (about one line of 13 px text beside the name) */
export const NAMED_VALUES = 6;
// the values a line names: the first few, then how many more (the request asks for all of them)
const valuesText = (values: string[], more: number) => {
  const shown = values.slice(0, NAMED_VALUES).map((v) => (v === '' ? t('battery.notSet') : v));
  const rest = values.length - shown.length + more;
  // «a, b, c and 3 more», the language's way (Intl.ListFormat)
  return rest > 0 ? list([...shown, t('battery.left.valuesMore', { n: rest })]) : list(shown);
};
function variantLines(x: LeftOut): FootLine[] {
  return variantLinesOf(x).map((l) => ({ ...l, label: x.reason.startsWith('cross-') ? pairWords(x.prop, x.other || '') : propWords(x.prop), ...(l.ask && IN_CODE.has(x.reason) ? { ask: { ...l.ask, inCode: true } } : {}) }));
}
function variantLinesOf(x: LeftOut): FootLine[] {
  const ask = { prop: x.prop };
  switch (x.reason) {
    case 'cross-full': return [{ name: pairName(x.prop, x.other || ''), text: t('battery.left.crossFull'), ask }];
    // the type allows no pair of values together, or only one
    case 'cross-none': return [{ name: pairName(x.prop, x.other || ''), text: t(x.values ? 'battery.left.crossOne' : 'battery.left.crossNone'), ask }];
    // a design prop past the first two: not crossed with any other, each pair named once by the prop after (its
    // partners stay in the data, not in the text: the same list on every line read as a staircase)
    case 'crossed': return [{ name: x.prop, text: t(x.full ? 'battery.left.crossFull' : 'battery.left.crossed'), ask }];
    // the values a full page or a sampled list leaves out: named on the prop's line (the first few, then how many
    // more), and asked for all at once. The playground has every one of them; the line says which the page doesn't
    case 'limit':
    case 'sample': {
      const known = (x.missing || []).slice(0, x.values || 0);
      if (!x.values) return [{ name: x.prop, text: t('battery.left.limit'), ask }];
      if (!known.length) return [{ name: x.prop, text: t('battery.left.valuesCount', { n: x.values }), ask }];
      return [{ name: x.prop, text: t('battery.left.valuesMissing', { values: valuesText(known, x.values - known.length) }), ask: { prop: x.prop, values: known } }];
    }
    case 'no-branch': return [{ name: x.prop, text: t('battery.left.noBranch'), ask }];
    case 'no-sample': return [{ name: x.prop, text: t('battery.left.noSample'), ask }];
    case 'one-value': return [{ name: x.prop, text: t('battery.left.oneValue'), ask }];
    case 'reader': return [{ name: x.prop, text: t('battery.left.reader'), ask }];
    case 'library': return [{ name: x.prop, text: t('battery.left.library', { lib: x.lib || '' }), ask }];
    default: return [{ name: x.prop, text: x.reason, ask }];
  }
}

/** what the composer says when a last line's variant is asked for: the prop and its values, from the line's data */
export const askText = (a: FootAsk) => {
  const vs = a.values || [];
  if (!vs.length) return t('battery.askMissingProp', { prop: a.prop });
  return t(vs.length === 1 ? 'battery.askMissingValue' : 'battery.askMissingValues', { prop: a.prop, value: vs[0], values: list(vs) });
};

// The page's last lines (one line per prop, and only lines with something to do): every missing
// variant on a line of its own, then the data states prune can't show
// The crosses the page doesn't make are not lines when the playground has a control for each prop of the pair:
// any combination is seen there
export function pageFooter(left: LeftOut[], played: Set<string> = new Set()): FootLine[] {
  const out: FootLine[] = [];
  const at = (r: LeftOut['reason']) => { const i = VARIANT_ORDER.indexOf(r); return i < 0 ? VARIANT_ORDER.length : i; };
  const inPlay = (x: LeftOut) => x.reason.startsWith('cross') && played.has(x.prop) && (x.reason === 'crossed' ? (x.partners || []).every((p) => played.has(p)) : played.has(x.other || ''));
  // a prop the component keeps for itself (`_skipSemantic`) has no line: it is not the designer's (words.ts)
  for (const x of left.filter((x) => KIND[x.reason] !== 'rest' && !inPlay(x) && !internalProp(x.prop) && !internalProp(x.other)).sort((a, b) => at(a.reason) - at(b.reason))) {
    for (const l of variantLines(x)) {
      // one line per name: a prop missing for two reasons (not crossed, and values the page has no room for) has
      // both on its line, and one request: the one that names its values
      const same = out.find((o) => o.name === l.name);
      // in the code only when every reason on it is (a prop the page has no room for that is also not crossed)
      if (same) { same.text = t('battery.left.and', { a: same.text, b: l.text }); const inCode = !!(same.ask && same.ask.inCode && l.ask && l.ask.inCode); if (l.ask && l.ask.values) same.ask = l.ask; if (same.ask) { if (inCode) same.ask = { ...same.ask, inCode }; else { const { inCode: _drop, ...rest } = same.ask; same.ask = rest; } } }
      else out.push(l);
    }
  }
  const variants = out.length;
  // data states the render has that are not a case: one line per why, naming the states
  const DATA_WHY: [string, Key][] = [['already', 'battery.left.data.already'], ['suspense', 'battery.left.data.suspense'], ['boundary', 'battery.left.data.boundary'], ['no-query', 'battery.left.data.noQuery'], ['no-data', 'battery.left.data.noData'], ['derived', 'battery.left.data.derived'], ['library', 'battery.left.data.library'], ['effects', 'battery.left.data.effects'], ['limit', 'battery.left.data.limit'], ['unread', 'battery.left.data.unread'], ['code', 'battery.left.data.code']];
  const data = left.filter((x) => x.reason === 'data');
  for (const [why, key] of DATA_WHY) {
    const xs = data.filter((x) => x.why === why);
    if (!xs.length) continue;
    if (why === 'unread' || why === 'code') { out.push({ text: t(key) }); continue; }
    // after the reason, like the other lines' names: all in lower case, the page's language's way
    const states = list([...new Set(xs.map((x) => x.state || x.prop))].map((s) => t(('battery.data.' + s) as Key).toLocaleLowerCase(locale())));
    out.push({ text: t(key, { states }) });
  }
  // the lines that are not about a variant start apart from those that are: an empty line is a gap (layout.ts)
  if (variants && out.length > variants) out.splice(variants, 0, { text: '' });
  return out;
}

/** The component's .md was not read: said, or a page without what the designer asked for looks as if nobody had written
 * it. With no server the Examples' line already says it */
export function docNote(failed: 'timeout' | 'noserver' | 'large' | 'error' | null | undefined, ex: ExamplesState | null): string[] {
  return !failed || (failed === 'noserver' && ex && ex.failed === 'noserver') ? [] : [t(('battery.doc.' + failed) as Key)];
}

/** What the page could not show of the Examples, and why (nothing dropped in silence) */
export interface ExamplesState { more: number; notDrawn: number; sameAsMain?: number; sameDrawn?: number; hidden?: number; failed?: 'nofile' | 'noserver' | 'timeout' | 'error' | WhyUnread | null; unread?: { tests: number; bigFiles: number; failed: number; truncated: boolean; pastCap: number; cap: number } | null }
/** The variants that may be missing because the app lacks what prune reads its props with (an app in JavaScript): said
 * once, the Examples' line says it for both when they failed for the same reason */
export function typesNote(why: WhyUnread | null | undefined, ex: ExamplesState | null): string[] {
  return !why || (ex && ex.failed === why) ? [] : [t(('battery.types.' + why) as Key)];
}
export function exampleNotes(ex: ExamplesState | null): string[] {
  if (!ex) return [];
  // the code could not be read for a reason the designer can't act on: no line
  if (ex.failed === 'error') return [];
  if (ex.failed) return [t(('battery.ex.' + ex.failed) as Key)];
  const out: string[] = [];
  // the opened use is one of the uses grouped with it (it is the main example): the others are counted, and the
  // examples that, once drawn, looked like it
  const same = Math.max(0, (ex.sameAsMain || 0) - 1) + (ex.sameDrawn || 0);
  if (same) out.push(t('battery.ex.same', { n: same }));
  if (ex.more) out.push(t('battery.ex.more', { n: ex.more }));
  if (ex.hidden) out.push(t('battery.ex.hidden', { n: ex.hidden }));
  if (ex.notDrawn) out.push(t('battery.ex.notDrawn', { n: ex.notDrawn }));
  // what was not read, in at most two lines: uses, then files
  const u = ex.unread;
  if (u) {
    if (u.tests + u.pastCap) out.push(t('battery.ex.usesUnread', { n: u.tests + u.pastCap, max: u.cap }));
    if (u.bigFiles + u.failed) out.push(t('battery.ex.filesUnread', { n: u.bigFiles + u.failed }));
    if (u.truncated) out.push(t('battery.ex.truncated'));
  }
  return out;
}
