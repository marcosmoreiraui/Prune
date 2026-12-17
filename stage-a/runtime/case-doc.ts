// A case's document, from the page's side: an iframe on an origin of its own, served by prune
// (package/lib/case-host.mjs), where the app's code runs with its own width, network, storage and address. The app's
// page and the case cannot reach each other: all they share is the messages below. Unlike a replica its
// buttons can be pressed. The other side is runtime/case-frame.ts.

import { t } from '../ui/i18n';
import { ruleCount } from './replica';
import type { Mark, Watched } from './case-look';

export interface CaseInfo { file: string; index: number; name: string; group: string; look: string; path: string }
export interface CaseScripts {
  files: string[];
  /** what the document loads, as paths of its own origin */
  scripts: string[];
  /** where prune serves the documents: a name that is only theirs, so no cookie of theirs is anyone else's */
  host?: string;
  port?: number;
  module?: boolean;
  holdNext?: boolean;
  /** the version of the cases these scripts are: the document refuses another */
  stamp?: string;
  broken: Broken[];
  error?: string;
  /** which of prune's own reasons `error` is, to say it in the designer's language */
  code?: string;
}
export interface Broken { file: string; reason: string }
export interface CaseReport {
  /** requests with no answer written: `GET /api/users` */
  missing: string[];
  /** the reads the case wrote an answer for, when none of its answers was asked for: what it shows comes from somewhere else */
  /** null: not known yet */
  unused: string[] | null;
  /** what the browser itself stopped: an image of another site, a frame */
  stopped: string[];
  /** links and redirects that would have left the case */
  left: string[];
  errors: string[];
}
/** the app's look, as the document gets it: the attributes of its html and body, and its styles with their files inside */
export interface CaseLook { html: [string, string][]; body: [string, string][]; styles: string[] }
export interface CaseStart { src: CaseScripts; look: CaseLook; app: string }
export interface CaseWheel { dx: number; dy: number; x: number; y: number; zoom: boolean }
export interface CaseKey { key: string; metaKey: boolean; ctrlKey: boolean }
export interface CaseRect { x: number; y: number; width: number; height: number }
/** what is at a point of the case, in its own pixels */
export interface CaseSpot {
  rect: CaseRect;
  /** where it is in the document, by structure only */
  selector: string;
  tag: string;
  label: string | null;
  /** the components around it, the nearest first, each with what it takes */
  chain: { name: string; rect: CaseRect }[];
}
export interface CaseDoc {
  frame: HTMLIFrameElement;
  report: CaseReport;
  /** the cases of every file that could be built, and the files that could not */
  list: CaseInfo[];
  broken: Broken[];
  /** the document loaded another version of the cases than the one asked for */
  stale: boolean;
  /** the cases' server went away */
  lost: boolean;
  /** why it can't draw any case; null while it can */
  failed: string | null;
  draw(c: { file: string; index: number }): Promise<void>;
  /** called each time the report grows: a button of the case pressed can ask for something new */
  onReport: (() => void) | null;
  /** how tall its content is, and the width it was measured at: the last one, and each time it changes */
  tall: { width: number; height: number } | null;
  onHeight: (() => void) | null;
  /** a wheel over it that is not for its own scroll: a zoom, or nothing in it scrolls that way. In its own pixels */
  onWheel: ((e: CaseWheel) => void) | null;
  /** a key pressed in it that is prune's: a zoom, or an Esc it had no use for */
  onKey: ((e: CaseKey) => void) | null;
  /** the theme it has, and whether the app's other one changes what it shows (known only by trying it) */
  themes(): Promise<{ dark: boolean; both: boolean }>;
  /** what is at a point of it; null where there is nothing */
  spot(x: number, y: number): Promise<CaseSpot | null>;
  /** where those elements are now; null for one that is not there */
  rects(selectors: string[], width: number): Promise<(CaseRect | null)[]>;
  /** how it looks at this width, in each theme when the app has two; null when it did not answer */
  look(width: number, both: boolean): Promise<Mark[][] | null>;
  /** drawn once more from the start, at this width */
  again(c: { file: string; index: number }, width: number): Promise<void>;
  /** drawn from the start and watched for a while, in each theme the app has; null if it could not be */
  watch(c: { file: string; index: number }, width: number, both: boolean): Promise<Watched[] | null>;
  /** gives the document a size; false when it did not take it */
  size(width: number, height: number): Promise<boolean>;
  /** null: the app's theme, as it was */
  setDark(dark: boolean | null): void;
  close(): void;
}

const IMPORTS = /@import\s+(?:url\(\s*(?:"[^"]*"|'[^']*'|[^)]*)\s*\)|"[^"]*"|'[^']*')[^;]*;/gi;
const URLS = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)'"]*))\s*\)/g;

/** a sheet's text with its files (fonts, backgrounds) inside, so the document asks the app for nothing */
export async function inlineFiles(css: string, at: string, read: (url: string) => Promise<string | null>): Promise<string> {
  const found = new Map<string, string | null>();
  for (const m of css.matchAll(URLS)) {
    const u = (m[1] ?? m[2] ?? m[3] ?? '').trim();
    if (u && !/^(data:|blob:|#)/i.test(u)) found.set(u, null);
  }
  await Promise.all([...found.keys()].map(async (u) => { try { found.set(u, await read(new URL(u, at).href)); } catch { /* not an address */ } }));
  return css.replace(URLS, (all, a, b, c) => { const data = found.get((a ?? b ?? c ?? '').trim()); return data ? `url("${data}")` : all; });
}

const asData = (b: Blob) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => no(r.error); r.readAsDataURL(b); });
const attributes = (e: Element): [string, string][] => [...e.attributes].filter((a) => !/^on/i.test(a.name)).map((a) => [a.name, a.value]);

/** the open page's styles and theme, read once for all the cases */
export async function readLook(doc: Document = document): Promise<CaseLook> {
  const kept = new Map<string, Promise<string | null>>();
  const read = (url: string) => {
    let p = kept.get(url);
    if (!p) { p = fetch(url, { credentials: 'omit' }).then((r) => (r.ok ? r.blob().then(asData) : null)).catch(() => null); kept.set(url, p); }
    return p;
  };
  const text = async (sheet: CSSStyleSheet): Promise<string> => {
    const at = sheet.href || doc.baseURI;
    let rules: CSSRule[];
    try { rules = [...sheet.cssRules]; } catch {
      // another site's sheet (a font service): read if it lets us
      const css = await fetch(sheet.href!, { credentials: 'omit' }).then((r) => (r.ok ? r.text() : '')).catch(() => '');
      return inlineFiles(css, at, read);
    }
    // the browser gives back a shorthand with a var() in it (`background: linear-gradient(var(--a), …)`) as empty
    // longhands when another rule of the same block follows: then the text as written, if it has every rule of the sheet
    if (rules.some((r) => /:\s*;/.test(r.cssText))) {
      const own = sheet.ownerNode as Element | null;
      const css = own?.tagName === 'STYLE' ? own.textContent || '' : sheet.href ? await fetch(sheet.href, { credentials: 'same-origin' }).then((r) => (r.ok ? r.text() : '')).catch(() => '') : '';
      const imports = rules.filter((r) => (r as CSSImportRule).styleSheet);
      if (css.trim() && ruleCount(css) === rules.length - imports.length) {
        const before = await Promise.all(imports.map((r) => text((r as CSSImportRule).styleSheet!).then((x) => { const m = (r as CSSImportRule).media?.mediaText; return m ? `@media ${m} {\n${x}\n}` : x; })));
        return [...before, await inlineFiles(css.replace(IMPORTS, ''), at, read)].join('\n');
      }
    }
    const parts = await Promise.all(rules.map(async (rule) => {
      const inner = (rule as CSSImportRule).styleSheet;
      if (!inner) return inlineFiles(rule.cssText, at, read);
      const media = (rule as CSSImportRule).media?.mediaText;
      const css = await text(inner);
      return media ? `@media ${media} {\n${css}\n}` : css;
    }));
    return parts.join('\n');
  };
  const sheets = [...doc.styleSheets, ...(doc.adoptedStyleSheets || [])].filter((s) => !s.disabled && !(s.ownerNode as Element | null)?.closest?.('[data-prune]'));
  const styles = await Promise.all(sheets.map(async (s) => { const css = await text(s); const media = s.media?.mediaText; return media ? `@media ${media} {\n${css}\n}` : css; }));
  return { html: attributes(doc.documentElement), body: attributes(doc.body), styles: styles.filter(Boolean) };
}

const READY_MS = 30_000;
// the frame itself answers within 3 s, drawn or not: past this, its code never gave the thread back
const DRAW_MS = 15_000;

/** why the cases could not be built: prune's own reason in the designer's language, or the bundler's words */
export const whyNot = (x: { error?: string; message?: string; code?: string }): string => {
  const own = x.code === 'late' ? t('cases.tooLongToStart') : x.code === 'stopped' ? t('cases.stoppedStarting') : x.code === 'old' ? t('cases.notReady') : x.code === 'failed' ? t('cases.notBuilt') : '';
  const said = x.error ?? x.message ?? '';
  // what the process wrote before it stopped goes along
  return x.code === 'stopped' ? `${own}\n${said.replace(/^[^\n.]*\.\s*/, '')}`.trim() : own || said;
};

export async function openCaseDoc(box: HTMLElement, src: CaseScripts, { width, height, look, errorsOf, alive, signal }: { width: number; height: number; look: CaseLook; signal?: AbortSignal; errorsOf?: () => Promise<{ text: string; files: string[] }[]>; alive?: () => Promise<boolean> }): Promise<CaseDoc> {
  const report: CaseReport = { missing: [], unused: null, stopped: [], left: [], errors: [] };
  const frame = document.createElement('iframe');
  frame.setAttribute('data-prune', 'case');
  // its own origin, and no more: it cannot move the app's page nor open a window; forms stay so their event runs
  frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-modals');
  frame.referrerPolicy = 'no-referrer';
  frame.style.cssText = `width:${width}px;height:${height}px;border:0;display:block;background:#fff`;
  const doc: CaseDoc = {
    frame, report, broken: [...src.broken], list: [], stale: false, lost: false, failed: src.error ? whyNot(src) : null,
    draw: async () => { throw new Error(doc.failed || t('cases.notLoaded')); },
    onReport: null, tall: null, onHeight: null, onWheel: null, onKey: null, themes: async () => ({ dark: false, both: false }), setDark: () => {}, spot: async () => null, rects: async (list) => list.map(() => null), look: async () => null, again: async () => {}, watch: async () => null, size: async () => false,
    close: () => { off(); frame.remove(); },
  };
  let off = () => {};
  if (!src.port || !src.scripts.length) { box.append(frame); return doc; }

  const at = `http://${src.host}:${src.port}`;
  const { port1: port, port2 } = new MessageChannel();
  const waits = new Map<number, (v: any) => void>();
  let turn = 0;
  const ask = (type: string, more: object = {}, transfer: Transferable[] = []) => new Promise<any>((ok) => { const id = ++turn; waits.set(id, ok); port.postMessage({ type, id, ...more }, transfer); });
  // what is asked again and again: one that does not answer is given up, and its wait forgotten
  const soon = async (type: string, more: object) => { const r = ask(type, more), id = turn; const got = await Promise.race([r, gone, late(1000)]); waits.delete(id); return typeof got === 'string' ? null : got; };
  port.onmessage = (e) => {
    if (e.data.type === 'report') { Object.assign(report, e.data.report); doc.onReport?.(); }
    else if (e.data.type === 'height') { doc.tall = e.data.tall; doc.onHeight?.(); }
    else if (e.data.type === 'wheel') doc.onWheel?.(e.data.wheel);
    else if (e.data.type === 'key') doc.onKey?.(e.data.key);
    else { waits.get(e.data.id)?.(e.data); waits.delete(e.data.id); }
  };
  let times = 0;
  let loaded = () => {};
  const ready = new Promise<void>((ok) => { loaded = ok; });
  const hear = (e: MessageEvent) => {
    if (e.source !== frame.contentWindow || e.origin !== at || e.data?.prune !== 'case-ready') return;
    if (++times === 1) loaded(); else { doc.failed = t('cases.wentAway'); doc.onReport?.(); }
  };
  addEventListener('message', hear);
  let closed = () => {};
  const gone = new Promise<'gone'>((ok) => { closed = () => ok('gone'); });
  off = () => { removeEventListener('message', hear); port.close(); closed(); };
  signal?.addEventListener('abort', () => doc.close(), { once: true });
  // prune's script runs before the document is loaded: loaded without a word, it is not ours
  const shut = new Promise<'shut'>((ok) => frame.addEventListener('load', () => setTimeout(() => ok('shut'), 1000), { once: true }));
  frame.src = at + '/';
  box.append(frame);
  const late = (ms: number) => new Promise<'late'>((ok) => setTimeout(() => ok('late'), ms));
  const first = await Promise.race([ready, gone, shut, late(READY_MS)]);
  if (first === 'gone' || signal?.aborted || !frame.contentWindow) return doc;
  if (first) {
    // the process that builds them went away: it has to start again
    if (alive && !(await alive().catch(() => true))) { doc.lost = true; doc.failed = t('cases.notLoaded'); return doc; }
    doc.failed = t('cases.notOpened', { at });
    return doc;
  }
  const start: CaseStart = { src, look, app: location.origin };
  port.start();
  const answer = ask('start');
  frame.contentWindow!.postMessage({ prune: 'case-start', start }, at, [port2]);
  const got = await Promise.race([answer, gone, late(READY_MS)]);
  if (got === 'gone') return doc;
  if (got === 'late') { doc.failed = t('cases.tooLong'); return doc; }
  doc.stale = !!got.stale;
  doc.list = got.list;
  doc.broken.push(...got.broken);
  // the browser only says that a module did not load; the bundler says why
  const vague = doc.broken.filter((b) => /dynamically imported module|Importing a module script failed/i.test(b.reason));
  if (errorsOf && vague.length) {
    const why = (await errorsOf().catch(() => [])).reverse();
    const names = (x: { text: string; files: string[] }, b: Broken) => x.files.includes(b.file) || x.text.includes(b.file === 'setup' ? 'cases/setup' : `cases/${b.file}`);
    const said = vague.map((b) => why.find((x) => names(x, b)));
    // one that names no case file (it broke in a file the case imports) is of the only one left without a reason
    const loose = why.find((x) => !vague.some((b) => names(x, b)));
    const alone = said.filter((x) => !x).length === 1;
    vague.forEach((b, i) => { b.reason = (said[i] || (alone && loose) || null)?.text || b.reason; });
  }
  if (!got.ok) doc.failed = got.stale ? t('cases.changed') : [t('cases.notLoaded'), ...report.errors].join('\n');
  else {
    const draws = (type: string) => async ({ file, index }: { file: string; index: number }, width?: number) => {
      const r = await Promise.race([ask(type, { file, index, width }), gone, late(DRAW_MS)]);
      if (r === 'late') throw new Error(t('cases.tooLong'));
      if (r !== 'gone' && r.failed) throw new Error(r.gone ? t('cases.changed') : r.failed);
    };
    doc.draw = draws('draw'); doc.again = draws('again');
  }
  doc.look = async (width, both) => { const r = await Promise.race([ask('look', { width, both }), gone, late(8000)]); return typeof r === 'string' ? null : r.looks || null; };
  doc.watch = async (c, width, both) => { const r = await Promise.race([ask('watch', { file: c.file, index: c.index, width, both }), gone, late(DRAW_MS)]); return typeof r === 'string' ? null : r.watched || null; };
  let sized = 0;
  doc.size = async (w, h) => {
    const mine = ++sized;
    frame.style.width = w + 'px'; frame.style.height = h + 'px';
    const fits = async () => !!(await soon('fits', { width: w }))?.fits;
    if (await fits()) return true;
    // Chrome can leave a document of another origin at the width it had, when that changes twice and it is far from the
    // window: hidden and shown at once, it takes the new one, and nothing is seen
    if (mine !== sized) return false;
    frame.style.visibility = 'hidden'; void frame.offsetWidth; frame.style.visibility = '';
    return fits();
  };
  doc.themes = async () => { const r = await Promise.race([ask('themes'), gone]); return r === 'gone' ? { dark: false, both: false } : { dark: !!r.dark, both: !!r.both }; };
  doc.spot = async (x, y) => (await soon('spot', { x, y }))?.spot ?? null;
  doc.rects = async (list, width) => (await soon('rects', { list, width }))?.rects ?? list.map(() => null);
  doc.setDark = (dark) => { void ask('dark', { dark }); };
  return doc;
}
