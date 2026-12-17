// prune's loader, in the app page during development only: hands prune the app's own React (its replicas
// render with it) and adds prune's script from the local server. Nothing here runs in a production build:
// only the dev server's config (the Vite plugin, withPrune for Next) ever references it.
import { NOTICE_TEXTS } from './notice-texts.mjs';

// a binding of this module's own: the Vite plugin puts noticeText's source in the page with a `const TEXTS` of its own
const TEXTS = NOTICE_TEXTS;

/** The note for a React, Next or Vite prune does not run on, in English and Spanish, with its close button's name:
 *  the locales' texts (notice.*, through package/notice-texts.mjs, generated from them). Nothing outside it but
 *  TEXTS: the Vite plugin puts its source in the page */
export function noticeText(kind, found) {
  const fillIn = (s, vars) => s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
  // what prune needs, in each language's words
  const NEEDS = {
    react: (T) => fillIn(T['notice.either'], { a: 18, b: 19 }),
    next: (T) => fillIn(T['notice.orLater'], { v: 14 }),
    vite: (T) => fillIn(T['notice.orLater'], { v: 5 }),
  };
  const out = { close: {} };
  for (const lang of ['en', 'es']) {
    const T = TEXTS[lang];
    out[lang] = fillIn(T['notice.' + kind], { needed: NEEDS[kind](T), found });
    out.close[lang] = T['notice.close'];
  }
  return out;
}
export function loadPrune(url, React, ReactDOM, ReactDOMClient) {
  if (typeof window === 'undefined' || !url || window.__pruneBridge) return;
  if (+String(React.version).split('.')[0] < 18) {
    console.warn(`[prune] needs React 18 or 19; this app has React ${React.version}. The app runs without prune.`);
    // said on the page too, where the designer looks: a small note that can be closed (locales: notice.react)
    showNotice(noticeText('react', React.version));
    return;
  }
  holdNetwork(window);
  window.__pruneBridge = { React, ReactDOM, ReactDOMClient, version: React.version };
  const script = document.createElement('script');
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  // opened from another machine (a tunnel to `prune-dev share`): prune's local server is not reachable at
  // its loopback URL, so the page asks its own origin, where `share` forwards /__prune-dev/ to it
  const base = !local && /^https?:\/\//.test(url) ? '/__prune-dev' : url;
  script.src = `${base}/dist/prune.js`;
  script.async = true;
  script.dataset.prune = 'loader';
  script.onerror = () => console.warn(local
    ? `[prune] could not load ${script.src}. Is the dev server still running? Restart it to start prune again.`
    : '[prune] prune only works when the app is opened on localhost, or through `npx --no-install prune-dev share <app port>`.');
  document.head.appendChild(script);
}

// Before the app's own code runs, the page's fetch and sendBeacon become prune's, which call the hub's current ones
// (`window.__pruneNet`): what the app keeps of them (`const f = window.fetch`, a data library's client) still goes
// through prune's safety net once prune's runtime sets it.
// Until then, and with no replica open, they call the browser's own: the app sees no difference.
export function holdNetwork(w) {
  if (!w || w.__pruneNet) return;
  const nav = w.navigator;
  const hub = { fetch: typeof w.fetch === 'function' ? w.fetch : null, beacon: nav && typeof nav.sendBeacon === 'function' ? nav.sendBeacon : null };
  w.__pruneNet = hub;
  if (hub.fetch) w.fetch = function fetch(input, init) { return hub.fetch.call(w, input, init); };
  if (hub.beacon) nav.sendBeacon = function sendBeacon(u, d) { return hub.beacon.call(nav, u, d); };
}

// prune can't run in this page (the app's React, Next or Vite is one it does not support): a small note at the
// bottom right says why, in the page's language (English or Spanish), in its own shadow root so the app's styles
// don't reach it and its own don't reach the app. Closing it removes it. The texts come from the locales
// (noticeText). Plain DOM and nothing outside it: the Vite plugin puts its source in the page as it is.
export function showNotice(text) {
  if (typeof document === 'undefined' || document.querySelector('prune-notice')) return;
  const es = /^es\b/i.test((typeof navigator !== 'undefined' && navigator.language) || '');
  const put = () => {
    const host = document.createElement('prune-notice');
    host.setAttribute('data-prune', 'notice');
    host.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483647;';
    const root = host.attachShadow({ mode: 'open' });
    const box = document.createElement('div');
    box.setAttribute('role', 'status');
    box.style.cssText = 'display:flex;align-items:center;gap:8px;max-width:360px;padding:8px 8px 8px 16px;border-radius:16px;background:#fff;color:#1a1a1a;box-shadow:0 0 0 1px rgba(0,0,0,.12),0 4px 16px rgba(0,0,0,.12);font:500 13px/18px system-ui,-apple-system,"Segoe UI",sans-serif;';
    const msg = document.createElement('span');
    msg.textContent = es ? text.es : text.en;
    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = '\u00d7';
    close.setAttribute('aria-label', (text.close && (es ? text.close.es : text.close.en)) || (es ? 'Cerrar' : 'Close'));
    close.style.cssText = 'all:unset;flex:none;width:28px;height:28px;border-radius:8px;text-align:center;font-size:18px;line-height:28px;cursor:pointer;color:#555;';
    close.onclick = () => host.remove();
    box.append(msg, close);
    root.append(box);
    document.documentElement.appendChild(host);
  };
  if (document.body) put(); else document.addEventListener('DOMContentLoaded', put, { once: true });
}
