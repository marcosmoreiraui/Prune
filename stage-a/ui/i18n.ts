// Every visible string comes from locales/<lang>.json through t(). Components never hold text.
// Supports {name} interpolation and ICU plurals: {count, plural, =0 {...} one {...} other {...}} with #.
import en from '../../locales/en.json';
import esAR from '../../locales/es-AR.json';

export type Key = keyof typeof en;
type Catalog = Record<string, string>;
const catalogs: Record<string, Catalog> = { en, 'es-AR': esAR };
let lang = 'en';
let current: Catalog = en;
const warned = new Set<string>();

export function setLocale(next: string): void {
  lang = catalogs[next] ? next : 'en';
  current = catalogs[lang];
}
export const locale = (): string => lang;

// Finds "{name, plural, ...}" with balanced braces (forms may contain {vars}).
function expandPlurals(template: string, vars: Record<string, string | number>): string {
  let out = '';
  let i = 0;
  while (i < template.length) {
    const m = /\{(\w+), plural, /y;
    m.lastIndex = i;
    const hit = template[i] === '{' ? m.exec(template) : null;
    if (!hit) { out += template[i++]; continue; }
    let depth = 1; let j = m.lastIndex;
    while (j < template.length && depth) { if (template[j] === '{') depth++; else if (template[j] === '}') depth--; j++; }
    const body = template.slice(m.lastIndex, j - 1);
    const forms: Record<string, string> = {};
    const re = /(=\d+|\w+) \{/g;
    let f: RegExpExecArray | null;
    while ((f = re.exec(body))) {
      let d = 1; let k = re.lastIndex;
      while (k < body.length && d) { if (body[k] === '{') d++; else if (body[k] === '}') d--; k++; }
      forms[f[1]] = body.slice(re.lastIndex, k - 1);
      re.lastIndex = k;
    }
    const n = Number(vars[hit[1]]);
    const form = forms['=' + n] ?? forms[new Intl.PluralRules(lang).select(n)] ?? forms.other ?? '';
    out += form.replace(/#/g, new Intl.NumberFormat(lang).format(n));
    i = j;
  }
  return out;
}

export function t(key: Key, vars: Record<string, string | number> = {}): string {
  let s = current[key];
  // a value marked [pendiente] (not translated yet) falls back to English
  if (s == null || s.startsWith('[pendiente]')) s = (en as Catalog)[key];
  if (s == null) {
    if (!warned.has(key)) { warned.add(key); console.warn('[prune] missing text for ' + key); }
    return key;
  }
  return expandPlurals(s, vars).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}

export const percent = (n: number): string => new Intl.NumberFormat(lang, { style: 'percent', maximumFractionDigits: 0 }).format(n);

// Modifier glyphs per platform: ⌘ on Apple, Ctrl elsewhere.
export const isApple = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
export const mod = (key: string): string => (isApple ? '⌘' + key : 'Ctrl+' + key);
