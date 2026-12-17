// Runs inside a case's document, before any of the app's code: closes its network, keeps its links in, and
// draws what the page asks for (runtime/case-doc.ts). Served by prune on the case's own origin; built apart, as
// dist/case-frame.js.
import { saysDark, turnTheme } from './app-theme';
import { apart, marksOf, states } from './case-look';
import type { Mark, Watched } from './case-look';
import { installNet, memoryStorage } from './case-net';
import type { Responses } from './case-net';
import { fileFor } from './case-files';
import type { CaseInfo, CaseRect, CaseReport, CaseSpot, CaseStart } from './case-doc';
import { findBy, labelOf, selectorOf } from './element';
import { pointedAt } from './hit';
import { componentChain, fiberOfNode, hostsOf, nameOf } from './react-internals';

const w = window as any;
const d = document;
// before it is hidden from the case
const page = window.parent;
const until = async (ok: () => boolean, ms: number) => { const end = performance.now() + ms; while (!ok() && performance.now() < end) await new Promise((r) => setTimeout(r, 10)); return ok(); };

const report: CaseReport = { missing: [], unused: null, stopped: [], left: [], errors: [] };
let port: MessagePort | null = null;
const add = (list: string[], s: string) => { if (list.includes(s)) return; list.push(s); port?.postMessage({ type: 'report', report }); };

function start({ src, look, app }: CaseStart) {
  let responses: Responses = {};
  let files: Record<string, string> = {};
  let asked = false;
  const unused = (list: string[]) => { if (report.unused && String(list) === String(report.unused)) return; report.unused = list; port?.postMessage({ type: 'report', report }); };
  // an address as the app would write it: its own origin, not this document's
  const resolve = (href: string) => { const u = new URL(href, location.href); return u.origin === location.origin ? new URL(u.pathname + u.search + u.hash, app) : u; };
  const name = (u: URL) => (u.origin === app ? u.pathname : u.origin + u.pathname);
  installNet(w, { responses: () => responses, missing: (s) => add(report.missing, s), answered: () => { asked = true; unused([]); }, base: app + '/', resolve });
  w.__pruneMissing = (s: string) => add(report.missing, s);

  for (const k of ['localStorage', 'sessionStorage']) Object.defineProperty(w, k, { configurable: true, value: memoryStorage() });
  const jar = new Map<string, string>();
  const cookie = { configurable: true, get: () => [...jar].map(([k, v]) => `${k}=${v}`).join('; '), set: (v: string) => {
    const [pair, ...rest] = String(v).split(';'); const at = pair.indexOf('='); const k = pair.slice(0, at).trim();
    if (rest.some((x) => /^\s*max-age=(0|-\d+)\s*$/i.test(x))) jar.delete(k); else jar.set(k, pair.slice(at + 1).trim());
  } };
  Object.defineProperty(Document.prototype, 'cookie', cookie);
  // not there at all, as in a browser without them: code asks before it uses them
  for (const [o, k] of [[w, 'cookieStore'], [Window.prototype, 'cookieStore'], [Navigator.prototype, 'serviceWorker']] as [object, string][]) { try { Reflect.deleteProperty(o, k); } catch { /* its own origin anyway */ } }
  // its own channel, which no policy stops
  for (const k of ['RTCPeerConnection', 'webkitRTCPeerConnection']) { try { Reflect.deleteProperty(w, k); } catch { /* not here */ } }
  // two cases open at once are two visits: they do not talk to each other
  for (const k of ['BroadcastChannel', 'SharedWorker']) if (w[k]) w[k] = class { onmessage = null; port = { postMessage() {}, start() {}, close() {}, addEventListener() {} }; postMessage() {} close() {} addEventListener() {} removeEventListener() {} };
  // a case that looks for the page around it finds only itself
  for (const k of ['parent', 'opener']) { try { Object.defineProperty(w, k, { configurable: true, value: k === 'parent' ? w : null }); } catch { /* not settable here */ } }

  // pictures and documents: the ones the case wrote
  const swap = (proto: any, prop: string) => {
    const real = proto && Object.getOwnPropertyDescriptor(proto, prop);
    if (real?.set) Object.defineProperty(proto, prop, { ...real, set(v: string) { real.set!.call(this, fileFor(files, String(v), resolve) || v); } });
  };
  for (const k of ['HTMLImageElement', 'HTMLIFrameElement', 'HTMLEmbedElement', 'HTMLSourceElement', 'HTMLMediaElement']) swap(w[k]?.prototype, 'src');
  const setAttribute = Element.prototype.setAttribute;
  Element.prototype.setAttribute = function (k: string, v: string) {
    const key = String(k).toLowerCase();
    if ((key === 'src' && this.tagName !== 'SCRIPT') || (key === 'data' && this.tagName === 'OBJECT')) return setAttribute.call(this, k, fileFor(files, String(v), resolve) || v);
    // the same picture in other sizes: the first one the case wrote stands for all
    if (key === 'srcset') { const one = String(v).split(/,\s+/).map((s) => fileFor(files, s.trim().split(/\s+/)[0], resolve)).find(Boolean); if (one) return setAttribute.call(this, 'src', one); }
    return setAttribute.call(this, k, v);
  };

  // leaving: a link, a form, a new window or a redirect stay here, and prune says where they went
  const leave = (href: string) => { let s = href; try { const u = resolve(href); s = name(u) + u.search; } catch { /* as written */ } add(report.left, s); };
  w.__pruneLeft = leave;
  // the frame shares the tab's history: a step of the case must not become one of the app's Back button
  const replace = history.replaceState.bind(history);
  const here = (to: unknown) => { if (to === undefined || to === null) return undefined; const u = new URL(String(to), location.href); return u.origin === app ? u.pathname + u.search + u.hash : String(to); };
  history.pushState = history.replaceState = (state: any, title: string, to?: string | URL | null) => replace(state, title, here(to));
  for (const k of ['back', 'forward', 'go']) w.history[k] = () => {};
  const toHash = (href: string) => {
    const was = location.href;
    replace(null, '', href);
    if (location.href === was) return;
    d.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView();
    w.dispatchEvent(new HashChangeEvent('hashchange', { oldURL: was, newURL: location.href }));
  };
  w.open = (href?: string) => { leave(String(href || '')); return null; };
  // after the app's own handlers: what is left to the browser is what would leave
  addEventListener('click', (e) => {
    const a = (e.composedPath() as Element[]).find((x) => x && x.nodeType === 1 && /^(a|area)$/i.test(x.tagName) && x.hasAttribute('href'));
    if (!a || e.defaultPrevented) return;
    e.preventDefault();
    const href = a.getAttribute('href') || '';
    if (href.startsWith('#')) toHash(href); else leave(href);
  });
  addEventListener('submit', (e) => { if (e.defaultPrevented) return; e.preventDefault(); leave((e.target as HTMLFormElement).getAttribute?.('action') || ''); });
  HTMLFormElement.prototype.submit = function () { leave(this.getAttribute('action') || ''); };
  w.navigation?.addEventListener('navigate', (e: any) => {
    if (!e.cancelable || e.navigationType === 'replace' && (e.hashChange || e.destination.sameDocument)) return;
    e.preventDefault();
    if (e.hashChange && e.navigationType === 'push') { const to = e.destination.url; queueMicrotask(() => toHash(to)); return; }
    leave(e.destination?.url || '');
  });

  d.addEventListener('securitypolicyviolation', (e) => add(report.stopped, `${e.effectiveDirective} ${e.blockedURI}`));
  addEventListener('error', (e: Event) => {
    const el = e.target as any;
    if (el === window || !el?.tagName) { if ((e as ErrorEvent).message) add(report.errors, (e as ErrorEvent).message); return; }
    // a file nobody has: the case has to say what goes there
    try {
      const u = new URL(el.currentSrc || el.src || el.href, location.href);
      if (!/^https?:$/.test(u.protocol) || u.origin !== location.origin) return;
      if (el.tagName === 'SCRIPT' || el.tagName === 'LINK') add(report.errors, `could not load ${u.pathname}`); else add(report.missing, `GET ${u.pathname}`);
    } catch { /* no address */ }
  }, true);
  addEventListener('unhandledrejection', (e) => { const r: any = e.reason; if (r?.name !== 'AbortError') add(report.errors, String(r?.message || r)); });

  // the app's theme and styles
  for (const [el, list] of [[d.documentElement, look.html], [d.body, look.body]] as [Element, [string, string][]][]) for (const [k, v] of list) setAttribute.call(el, k, v);
  for (const css of look.styles) { const s = d.createElement('style'); s.textContent = css; d.head.append(s); }
  // a phone's scrollbars take no room
  const phone = d.createElement('style'); phone.textContent = '@media (max-width: 767px) { html { scrollbar-gutter: auto !important } * { scrollbar-width: none !important } }'; d.head.append(phone);
  // the designer brings the focus in, with a click or Tab; a dialog that opens by itself does not take it from prune
  for (const p of [HTMLElement.prototype, SVGElement.prototype]) { const real = p.focus; p.focus = function (o?: FocusOptions) { if (d.hasFocus()) real.call(this, o); }; }
  const root = d.createElement('div');
  root.id = 'prune-case';
  d.body.append(root);

  // the canvas around it: how tall this is, and the wheel when it is not for a scroll of the case's own
  const tall = () => port?.postMessage({ type: 'height', tall: { width: innerWidth, height: d.documentElement.scrollHeight } });
  const sized = new ResizeObserver(tall); sized.observe(d.documentElement); sized.observe(d.body); sized.observe(root);
  const send = (dx: number, dy: number, e: { clientX: number; clientY: number }, zoom: boolean) => port?.postMessage({ type: 'wheel', wheel: { dx, dy, x: e.clientX, y: e.clientY, zoom } });
  // whether it scrolls by itself in that direction, and whether it has any way left to go
  const scrolls = (el: Element, dx: number, dy: number): { can: boolean; more: boolean } => {
    const html = d.documentElement, c = getComputedStyle(el), rootStyle = getComputedStyle(html);
    // the window scrolls as its <html> says, and as its <body> says when <html> says nothing
    const own = rootStyle.overflowX !== 'visible' || rootStyle.overflowY !== 'visible';
    if (el === d.body && !own) return { can: false, more: false };
    const how = el === html && !own ? getComputedStyle(d.body) : c;
    const value = dy ? how.overflowY : how.overflowX;
    const way = dy ? el.scrollHeight - el.clientHeight : el.scrollWidth - el.clientWidth;
    if (way <= 1 || !(value === 'auto' || value === 'scroll' || (el === html && value === 'visible'))) return { can: false, more: false };
    const at = dy ? el.scrollTop : c.direction === 'rtl' ? way + el.scrollLeft : el.scrollLeft;
    return { can: true, more: (dy || dx) > 0 ? at < way - 1 : at > 0 };
  };
  const line = (e: WheelEvent) => (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1);
  // a zoom is the canvas's, before the case's code can stop it
  addEventListener('wheel', (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault(); e.stopImmediatePropagation();
    send(e.deltaX * line(e), e.deltaY * line(e), e, true);
  }, { passive: false, capture: true });
  addEventListener('wheel', (e) => {
    if (e.defaultPrevented) return;
    const down = Math.abs(e.deltaY) >= Math.abs(e.deltaX);
    const path = (e.composedPath() as Element[]).filter((x) => x instanceof Element).map((x) => scrolls(x, down ? 0 : e.deltaX, down ? e.deltaY : 0));
    if (path.some((x) => x.more)) return;
    // at the end of its own scroll it stops there: past a frame, the browser would go on with the app behind
    e.preventDefault();
    if (!path.some((x) => x.can)) send(e.deltaX * line(e), e.deltaY * line(e), e, false);
  }, { passive: false });
  // the canvas's zoom keys, and an Esc the case had no use for: it neither stopped it nor changed anything with it
  addEventListener('keydown', (e) => {
    const zoom = (e.metaKey || e.ctrlKey) && !e.altKey && /^[-+=0]$/.test(e.key);
    const key = { key: e.key, metaKey: e.metaKey, ctrlKey: e.ctrlKey };
    if (zoom) { e.preventDefault(); e.stopImmediatePropagation(); port?.postMessage({ type: 'key', key }); return; }
    if (e.key !== 'Escape' || e.isComposing) return;
    let used = false;
    const changes = new MutationObserver(() => { used = true; });
    changes.observe(d, { subtree: true, childList: true, attributes: true, characterData: true });
    // after the case's own listeners, and what they draw
    setTimeout(() => { if (changes.takeRecords().length) used = true; changes.disconnect(); if (!used && !e.defaultPrevented) port?.postMessage({ type: 'key', key }); });
  }, true);
  // Safari's own pinch, as wheel steps
  let scale = 1;
  for (const g of ['gesturestart', 'gesturechange', 'gestureend']) addEventListener(g, (e: any) => { e.preventDefault(); if (g === 'gesturechange') send(0, -100 * Math.log(e.scale / scale), e, true); scale = g === 'gesturechange' ? e.scale : 1; }, { passive: false, capture: true });

  // code written for a bundler that fills it in
  w.process ||= { env: { NODE_ENV: 'development' } };
  w.__pruneCaseDoc = true;
  // Next's page code waits for these scripts before it starts: it never does, only the cases run
  if (src.holdNext) w.__next_s = { length: 1, reduce: () => new Promise(() => {}) };

  let own: [string, string | null][] | null = null;
  // html and body before the first case was drawn: a case can have changed them (its own theme button)
  let first: [Element, [string, string][]][] | null = null;
  const isDark = () => { const h = d.documentElement; return saysDark({ class: h.className, 'data-theme': h.dataset.theme, style: h.getAttribute('style') }); };
  const setDark = (dark: boolean, scheme = true) => turnTheme(d.documentElement, dark, scheme);
  const boxOf = (el: Element): CaseRect => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; };
  const around = (nodes: Node[]): CaseRect | null => {
    const all = nodes.filter((n): n is Element => n.nodeType === 1).map(boxOf).filter((r) => r.width && r.height);
    if (!all.length) return null;
    const x = Math.min(...all.map((r) => r.x)), y = Math.min(...all.map((r) => r.y));
    return { x, y, width: Math.max(...all.map((r) => r.x + r.width)) - x, height: Math.max(...all.map((r) => r.y + r.height)) - y };
  };
  const colours = () => [d.documentElement, d.body, ...[...d.body.querySelectorAll('*')].slice(0, 600)].map((el) => { const c = getComputedStyle(el); return [c.color, c.backgroundColor, c.borderTopColor, c.fill].join(); }).join('|');

  /** something read in both themes, the one it has first; it is left as it was, and nothing of it is painted */
  const inBoth = <T,>(read: () => T): [T, T] => {
    const h = d.documentElement; const was = h.getAttributeNames().map((k) => [k, h.getAttribute(k)!] as const);
    const still = d.createElement('style'); still.textContent = '*,*::before,*::after{transition:none!important}'; d.head.append(still);
    const dark = isDark();
    // without color-scheme, which by itself changes the browser's default colours in an app with no theme
    setDark(dark, false); const a = read(); setDark(!dark, false); const b = read();
    for (const k of h.getAttributeNames()) h.removeAttribute(k);
    for (const [k, v] of was) setAttribute.call(h, k, v);
    getComputedStyle(h).color; still.remove();
    return [a, b];
  };

  const doc = {
    // the app's styles can come after the case: while none tells the two apart, read again when there are more
    async themes() {
      const sheets = () => [...d.styleSheets].reduce((n, s) => { try { return n + 1 + s.cssRules.length; } catch { return n + 1; } }, 0);
      for (const end = performance.now() + 8000; ;) {
        const n = sheets(), [a, b] = inBoth(colours);
        if (a !== b || !(await until(() => sheets() !== n, Math.max(0, end - performance.now())))) return { dark: isDark(), both: a !== b };
      }
    },
    async fits({ width }: { width: number }) { return { fits: await until(() => innerWidth === width, 300) }; },
    // how it looks once it is still, in each theme the app has
    async look({ width, both }: { width: number; both: boolean }): Promise<{ looks: Mark[][] | null }> {
      if (!(await until(() => innerWidth === width, 1000))) return { looks: null };
      await Promise.race([d.fonts?.ready, new Promise((ok) => setTimeout(ok, 1000))]);
      let a = marksOf(d);
      const moving = new Set<number>();
      for (let i = 0; i < 10; i++) {
        await new Promise((ok) => setTimeout(ok, 200));
        const b = marksOf(d), diff = apart(a, b);
        a = b;
        if (diff && !diff.size) break;
        // still loading for the first second; from then on, what moves by itself
        if (diff && i >= 5) for (const x of diff) moving.add(x);
      }
      const still = (l: Mark[]) => l.map((m, i): Mark => (moving.has(i) ? [null, 0, 0, 0, 0] : m));
      return { looks: (both ? inBoth(() => marksOf(d)) : [a]).map(still) };
    },
    /** the same case from the start: nothing that was pressed or written in it stays */
    async again(c: { file: string; index: number; width: number }) {
      w.__pruneCase.clear();
      w.localStorage.clear(); w.sessionStorage.clear(); jar.clear(); scrollTo(0, 0);
      for (const [el, had] of first || []) { for (const k of el.getAttributeNames()) if (!had.some(([x]) => x === k)) el.removeAttribute(k); for (const [k, v] of had) setAttribute.call(el, k, v); }
      own = null;
      return doc.draw(c);
    },
    /** from the start, and looked at for as long as what comes late takes to come: a slow answer, a notice that goes */
    async watch({ width, both, ...c }: { file: string; index: number; width: number; both: boolean }): Promise<{ failed?: string | null; watched: Watched[] | null }> {
      const { failed } = await doc.again({ ...c, width });
      if (failed || innerWidth !== width) return { failed, watched: null };
      const EVERY = 150, themes: Mark[][][] = both ? [[], []] : [[]];
      for (const end = performance.now() + 4000; performance.now() < end;) {
        (both ? inBoth(() => marksOf(d)) : [marksOf(d)]).forEach((m, i) => themes[i].push(m));
        await new Promise((ok) => setTimeout(ok, EVERY));
      }
      return { watched: themes.map((l) => states(l, 4)) };
    },
    // what prune's two tools point at: read only, the case gets no event
    spot({ x, y }: { x: number; y: number }): { spot: CaseSpot | null } {
      const el = pointedAt(d, x, y);
      if (!el || el === d.documentElement || el === d.body || el === root) return { spot: null };
      const f = fiberOfNode(el);
      const chain = (f ? componentChain(f) : []).slice(0, 40).flatMap((c) => { const rect = around(hostsOf(c, false).map((h) => h.node)); return rect ? [{ name: nameOf(c), rect }] : []; });
      return { spot: { rect: boxOf(el), selector: selectorOf(el), tag: el.tagName.toLowerCase(), label: labelOf(el), chain } };
    },
    async rects({ list, width }: { list: string[]; width: number }) {
      // just changed: the message can get here before the new width
      await until(() => innerWidth === width, 500);
      return { rects: list.map((s) => { const el = findBy(d, s), r = el && boxOf(el); return r && r.width && r.height ? r : null; }) };
    },
    // null: the app's own, which may be none of the two (data-theme="corporate")
    dark({ dark }: { dark: boolean | null }) {
      const h = d.documentElement;
      own ||= ['class', 'style', 'data-theme'].map((k) => [k, h.getAttribute(k)]);
      if (dark === null) { for (const [k, v] of own) if (v === null) h.removeAttribute(k); else setAttribute.call(h, k, v); own = null; } else setDark(dark);
      return {};
    },
    async load() {
      for (const s of src.scripts) {
        await new Promise<void>((ok) => {
          const el = d.createElement('script');
          if (src.module) el.type = 'module';
          // as written: Turbopack knows each file by the text of its `src`
          el.src = s; el.onload = () => ok(); el.onerror = () => ok();
          d.head.append(el);
        });
      }
      await until(() => !!w.__pruneCase, 20_000);
      const api = w.__pruneCase;
      if (!api) return { ok: false, list: [], broken: [] };
      // never an older version as if it were the last change
      // (a later one is right: another tab asked for it. One with part of the files, made to find a broken one, is not)
      if (src.stamp && (!String(api.stamp).startsWith('prune-mark-') || api.stamp < src.stamp)) { return { ok: false, stale: true, list: [], broken: [] }; }
      return { ok: true, list: api.list.map((c: CaseInfo) => ({ ...c })), broken: api.broken.map((b: { file: string; reason: string }) => ({ file: b.file, reason: b.reason })) };
    },
    async draw({ file, index }: { file: string; index: number }) {
      const api = w.__pruneCase;
      first ||= [d.documentElement, d.body].map((el) => [el, el.getAttributeNames().map((k) => [k, el.getAttribute(k)!])]);
      const a = api.answers(file, index);
      if (!a) return { failed: 'no such case', gone: true };
      responses = a.responses; files = a.files; asked = false;
      // only reads: an answer to a button is asked for when it is pressed
      const reads = Object.keys(responses).filter((k) => /^GET\s/i.test(k));
      if (reads.length) setTimeout(() => { if (!asked && responses === a.responses) unused(reads); }, 2000);
      else unused([]);
      const path = (api.list as CaseInfo[]).find((c) => c.file === file && c.index === index)?.path;
      replace(null, '', path && /^\/(?!\/)/.test(path) ? path : '/');
      let failed: string | null = null;
      try { api.draw(file, index, (reason: string) => { failed = reason; }); } catch (e: any) { failed = String(e?.message || e); }
      // drawn, failed, or waiting for data with nothing to show yet
      await until(() => !!failed || root.childNodes.length > 0 || [...d.body.children].some((x) => x !== root && x.childNodes.length > 0) || report.missing.length > 0, 3000);
      return { failed };
    },
  };
  return doc;
}

addEventListener('message', function first(e) {
  if (e.source !== page || e.data?.prune !== 'case-start' || !e.ports[0]) return;
  removeEventListener('message', first);
  e.stopImmediatePropagation();
  port = e.ports[0];
  const doc = start(e.data.start);
  port.onmessage = async (m) => {
    const { type, id } = m.data;
    let said: object;
    try { said = type === 'start' ? await doc.load() : type === 'draw' ? await doc.draw(m.data) : type === 'themes' ? await doc.themes() : type === 'dark' ? doc.dark(m.data) : type === 'spot' ? doc.spot(m.data) : type === 'rects' ? await doc.rects(m.data) : type === 'look' ? await doc.look(m.data) : type === 'again' ? await doc.again(m.data) : type === 'watch' ? await doc.watch(m.data) : type === 'fits' ? await doc.fits(m.data) : {}; } catch (e: any) { said = { failed: String(e?.message || e), ok: false, list: [], broken: [] }; }
    port!.postMessage({ type: 'answer', id, ...said });
  };
});
page.postMessage({ prune: 'case-ready' }, '*');
