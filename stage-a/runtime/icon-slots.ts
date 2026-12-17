// Where the playground offers an icon of the app's (not in any text: only where the
// component takes an icon among its children). A slot takes an icon when at least one says so,
// never by its name:
//   1. use: another use of the component on the page (or the opened one) has an icon of the app's there;
//   2. styles: the component's CSS has rules for an <svg> inside its root element (shadcn's `[&_svg]:size-4`);
//   3. type: the prop's type takes an element and not text.
import type { Moment } from './capture';
import { hostsOf, propsOfFiber, usesOfType } from './react-internals';

const FRAGMENT = Symbol.for('react.fragment');
import { isPruneNode } from './gate';

export type IconSignal = 'use' | 'styles' | 'type';

/** an element of one of the icon types, alone, in the slot's list (one level down) or in a fragment */
export function holdsIcon(v: unknown, iconTypes: Set<unknown>, depth = 0): boolean {
  if (depth > 3 || v == null) return false;
  if (Array.isArray(v)) return v.some((x) => holdsIcon(x, iconTypes, depth + 1));
  if (typeof v !== 'object') return false;
  const t = (v as any).type;
  if (iconTypes.has(t)) return true;
  // React's fragment is its own symbol (the same in every React this runs on)
  return t === FRAGMENT && holdsIcon((v as any).props && (v as any).props.children, iconTypes, depth + 1);
}

/** the index (in `iconTypes`, page order) of the first icon of the app's a slot holds, or -1 */
export function iconIndexIn(v: unknown, iconTypes: unknown[], depth = 0): number {
  if (depth > 3 || v == null) return -1;
  if (Array.isArray(v)) { for (const x of v) { const i = iconIndexIn(x, iconTypes, depth + 1); if (i >= 0) return i; } return -1; }
  if (typeof v !== 'object') return -1;
  const t = (v as any).type;
  const i = iconTypes.indexOf(t);
  if (i >= 0) return i;
  return t === FRAGMENT ? iconIndexIn((v as any).props && (v as any).props.children, iconTypes, depth + 1) : -1;
}
// text (a number is drawn as text too), in the slot's list or in a fragment
const hasText = (v: unknown): boolean => (typeof v === 'string' && v.trim() !== '') || typeof v === 'number' || typeof v === 'bigint' || (Array.isArray(v) && v.some(hasText))
  || (!!v && typeof v === 'object' && (v as any).type === FRAGMENT && hasText((v as any).props && (v as any).props.children));

/** where a content control starts: the icon the opened use already has there (with its text or alone), else none */
export function contentStart(v: unknown, iconTypes: unknown[]): { mode: 'text' | 'iconText' | 'icon'; icon: number } {
  const i = iconIndexIn(v, iconTypes);
  return i < 0 ? { mode: 'text', icon: 0 } : { mode: hasText(v) ? 'iconText' : 'icon', icon: i };
}

// `svg` as a type selector of its own (not `.svg-x`, not `[&_svg]` in an escaped class name)
const SVG = /(^|[\s>+~(,])svg(?=$|[\s>+~):.[,])/;
// states the element is in only now and then: the rule still reaches it
const DYNAMIC = /:(hover|focus|focus-visible|focus-within|active|visited)\b/g;
/** a selector list split at its top-level commas (not inside :is(), :not() or [..]) */
export function splitSelectors(list: string): string[] {
  const out: string[] = [];
  let depth = 0, from = 0;
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    if (c === '\\') { i++; continue; }
    if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (c === ',' && depth === 0) { out.push(list.slice(from, i).trim()); from = i + 1; }
  }
  out.push(list.slice(from).trim());
  return out.filter(Boolean);
}
// only a tag or `*`: a reset for every element of that kind, not the component's own styles
const bare = (sel: string) => /^([a-z][a-z0-9-]*|\*)$/i.test(sel.trim());
/** the part of a selector that must match the component's root for the rule to reach an <svg> inside it, or null */
export function rootPartOf(sel: string): string | null {
  // `.x:has(> svg)`: the element itself, when the :has() ends the selector
  const has = sel.match(/^(.*?):has\((.*)\)$/);
  if (has && SVG.test(' ' + has[2])) { const s = has[1].replace(DYNAMIC, '').trim(); return s && !bare(s) ? s : null; }
  if (/:has\(/.test(sel)) return null;
  const m = SVG.exec(sel);
  if (!m || (m.index === 0 && !m[1])) return null;
  const before = sel.slice(0, m.index + m[1].length).replace(/[\s>+~(,]+$/, '').replace(DYNAMIC, '').trim();
  return before && !bare(before) && !/:(is|where|not)$/.test(before) ? before : null;
}
const matches = (el: Element, sel: string) => { try { return el.matches(sel); } catch { return false; } };
const isOwn = (sheet: CSSStyleSheet) => { try { return !!sheet.ownerNode && isPruneNode(sheet.ownerNode); } catch { return false; } };
/** whether the document's styles have a rule for an <svg> inside `root` (nested rules, @media/@layer and @import
 *  included; prune's own sheets and another origin's, which can't be read, are not) */
export function stylesExpectSvg(root: Element, doc: Pick<Document, 'styleSheets'> & { adoptedStyleSheets?: readonly CSSStyleSheet[] } = root.ownerDocument): boolean {
  const seen = (rules: CSSRuleList | undefined, parent: string): boolean => {
    if (!rules) return false;
    for (const r of Array.from(rules)) {
      const sr = r as CSSStyleRule;
      if (typeof sr.selectorText === 'string') {
        // a nested rule's `&` is its parent (an escaped `\&` in a class name is not)
        const sels = splitSelectors(sr.selectorText).map((s) => (parent ? (/(?<!\\)&/.test(s) ? s.replace(/(?<!\\)&/g, () => parent) : parent + ' ' + s) : s));
        for (const s of sels) { const part = rootPartOf(s); if (part && matches(root, part)) return true; }
        if (sr.cssRules && sr.cssRules.length && seen(sr.cssRules, sels.length === 1 ? sels[0] : ':is(' + sels.join(',') + ')')) return true;
      } else if ((r as CSSImportRule).styleSheet) {
        let inner: CSSRuleList | undefined;
        try { inner = (r as CSSImportRule).styleSheet!.cssRules; } catch { inner = undefined; }
        if (seen(inner, parent)) return true;
      } else if ((r as CSSGroupingRule).cssRules && seen((r as CSSGroupingRule).cssRules, parent)) return true;
    }
    return false;
  };
  for (const sheet of [...Array.from(doc.styleSheets || []), ...(doc.adoptedStyleSheets || [])] as CSSStyleSheet[]) {
    if (isOwn(sheet)) continue;
    let rules: CSSRuleList | undefined;
    try { rules = sheet.cssRules; } catch { continue; } // a sheet of another origin: not readable
    if (seen(rules, '')) return true;
  }
  return false;
}

/** for each slot of the opened use (its text slots and node props), what says it takes an icon (none: not offered).
 *  The styles speak for `children`, React's own slot for what goes inside the root: another prop is drawn somewhere
 *  the rule may not reach (a card's title next to its close icon) */
export function iconSignals(m: Moment, slots: string[], iconTypes: Set<unknown>): Record<string, IconSignal[]> {
  const out: Record<string, IconSignal[]> = {};
  if (!slots.length) return out;
  const uses = usesOfType(m.elementType);
  let styled: boolean | null = null;
  const styles = () => {
    if (styled === null) {
      const root = hostsOf(m.fiber, false).map((h) => h.node).find((n): n is Element => n.nodeType === 1) || null;
      styled = !!root && stylesExpectSvg(root);
    }
    return styled;
  };
  const opts = m.options || {};
  for (const k of slots) {
    const s: IconSignal[] = [];
    if (holdsIcon((m.props || {})[k], iconTypes) || uses.some((f) => holdsIcon(propsOfFiber(f)[k], iconTypes))) s.push('use');
    if (k === 'children' && styles()) s.push('styles');
    if (opts[k] && opts[k].node && opts[k].accepts === 'element') s.push('type');
    out[k] = s;
  }
  return out;
}
