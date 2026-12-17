// prune's host in the app page: one <prune-root> element on <html>, in the top layer, with an open
// shadow root that holds all of prune's UI. Nothing here styles or listens to the app's elements,
// except the few guards that keep the app from reacting to what happens inside prune.
import interLatin from '@fontsource-variable/inter/files/inter-latin-opsz-normal.woff2?url';
import geistMonoLatin from '@fontsource-variable/geist-mono/files/geist-mono-latin-wght-normal.woff2?url';

export type ThemeChoice = 'system' | 'light' | 'dark';

export interface Host {
  element: HTMLElement;
  shadow: ShadowRoot;
  /** Inner root: carries the theme and is the React container of prune's UI. */
  root: HTMLDivElement;
  /** Container for menus, tooltips and other floating pieces (inside the shadow root). */
  portal: HTMLDivElement;
  setTheme(theme: ThemeChoice): void;
  theme(): ThemeChoice;
  raise(): void;
  destroy(): void;
}

const HOST_TAG = 'prune-root';
// Inline and !important: outer-document rules (a Tailwind preflight on *, for example) beat :host.
const HOST_STYLE = [
  'all: initial', 'display: block', 'position: fixed', 'inset: 0', 'width: 100vw', 'height: 100vh',
  'margin: 0', 'padding: 0', 'border: 0', 'background: transparent', 'overflow: visible',
  'pointer-events: none', 'z-index: 2147483646', 'color-scheme: normal', 'contain: layout style',
].map((d) => d + ' !important').join('; ');

const BASE_CSS = `
:host { all: initial; }
.pr-root {
  position: fixed; inset: 0; pointer-events: none;
  font-family: var(--pr-font-ui); font-size: 14px; line-height: 20px; letter-spacing: -0.01em;
  font-weight: 400; font-style: normal; text-transform: none; text-align: left; direction: ltr;
  color: var(--pr-foreground); -webkit-font-smoothing: antialiased; text-rendering: optimizeLegibility;
  font-optical-sizing: auto; color-scheme: light;
}
.pr-root[data-theme="dark"], .pr-portal[data-theme="dark"] { color-scheme: dark; }
@media (prefers-color-scheme: dark) { .pr-root[data-theme="system"], .pr-portal[data-theme="system"] { color-scheme: dark; } }
/* the app's own ::selection gets into a shadow root: what is selected here is prune's */
.pr-root ::selection, .pr-portal ::selection { background: color-mix(in oklab, var(--pr-accent) 30%, transparent); color: var(--pr-foreground); }
.pr-root *, .pr-root *::before, .pr-root *::after, .pr-portal *, .pr-portal *::before, .pr-portal *::after { box-sizing: border-box; }
:where(.pr-root, .pr-portal) :where(button, input, textarea) { font: inherit; letter-spacing: inherit; color: inherit; }
.pr-interactive { pointer-events: auto; }
.pr-portal { position: fixed; inset: 0; pointer-events: none; z-index: 50; font-family: var(--pr-font-ui); font-size: 14px; line-height: 20px; letter-spacing: -0.01em; color: var(--pr-foreground); -webkit-font-smoothing: antialiased; }
.pr-portal > * { pointer-events: auto; }
.pr-no-transitions, .pr-no-transitions * { transition: none !important; }
`;

function fontCss(): string {
  return `@font-face { font-family: "Prune Inter"; src: url(${interLatin}) format("woff2"); font-weight: 100 900; font-style: normal; font-display: swap; }
@font-face { font-family: "Prune Geist Mono"; src: url(${geistMonoLatin}) format("woff2"); font-weight: 100 900; font-style: normal; font-display: swap; }`;
}

// Composed events that start inside prune must not reach the app's document and window listeners
// (a Radix menu of the app would close on a pointerdown "outside"; app shortcuts would fire).
const STOPPED = ['pointerdown', 'pointerup', 'pointermove', 'mousemove', 'pointerover', 'pointerout', 'mouseover', 'mouseout', 'mousedown', 'mouseup', 'click', 'dblclick', 'contextmenu',
  'focusin', 'focusout', 'wheel', 'touchstart', 'touchend', 'input', 'beforeinput',
  'copy', 'paste', 'cut', 'compositionstart', 'compositionend'];
// Keys need more: the app's capture listeners on document (Radix Escape, app shortcuts) run before the
// event reaches the host. They are stopped at window capture and replayed as a non-composed clone on
// the same target, which stays inside the shadow root; preventDefault on the clone is reflected.
const KEYS = ['keydown', 'keyup', 'keypress'];

let previous: Host | null = null;

// A modal of the app that traps focus: native, ARIA, Radix (open dialog) or a page-wide pointer lock.
// (Radix marks open layers with data-state; Base UI and others just render role=menu/listbox/dialog.)
const appHasModal = (doc: Document) => !!doc.querySelector('[aria-modal="true"], dialog:modal, [role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]')
  || (!!doc.body && getComputedStyle(doc.body).pointerEvents === 'none');

export function createHost(cssText: string, doc: Document = document): Host {
  if (previous) previous.destroy();
  doc.querySelector(HOST_TAG)?.remove();
  const element = doc.createElement(HOST_TAG) as HTMLElement;
  element.setAttribute('style', HOST_STYLE);
  element.setAttribute('data-prune-host', '');
  const supportsPopover = typeof (element as HTMLElement & { showPopover?: () => void }).showPopover === 'function';
  if (supportsPopover) element.setAttribute('popover', 'manual');
  const shadow = element.attachShadow({ mode: 'open' });

  const sheet = new CSSStyleSheet();
  sheet.replaceSync(BASE_CSS + '\n' + cssText);
  shadow.adoptedStyleSheets = [sheet];

  // @font-face does not work inside a shadow root: declare it once in the document, with names of our own.
  // The font files travel inside prune.js as data URIs (Vite library mode inlines assets), so the
  // tool needs no network and no file route.
  let fonts = doc.querySelector('style[data-prune-fonts]');
  if (!fonts) {
    fonts = doc.createElement('style');
    fonts.setAttribute('data-prune-fonts', '');
    fonts.textContent = fontCss();
    doc.head.appendChild(fonts);
  }

  const root = doc.createElement('div');
  root.className = 'pr-root';
  const portal = doc.createElement('div');
  portal.className = 'pr-portal';
  shadow.append(root, portal);

  // In memory only. (prune writes to the browser's storage only for the tab, in sessionStorage under `prune:`
  // keys: the toolbar's «hidden» (ui/App.tsx), the last review opened (ui/Changes.tsx), the comment or page to
  // open after going to its screen (ui/ScreenComments.tsx) and the routes of page comments
  // (ui/toolbar-page-comments.ts). And the cases already looked at (ui/Cases.tsx).
  let theme: ThemeChoice = 'system';
  let themeFrame = 0;
  const applyTheme = () => {
    root.classList.add('pr-no-transitions'); portal.classList.add('pr-no-transitions');
    root.dataset.theme = theme;
    // the portal follows the root's theme through the same attribute
    portal.dataset.theme = theme;
    cancelAnimationFrame(themeFrame);
    themeFrame = requestAnimationFrame(() => { root.classList.remove('pr-no-transitions'); portal.classList.remove('pr-no-transitions'); });
  };
  applyTheme();

  const win = doc.defaultView!;
  const stop = (e: Event) => { e.stopPropagation(); };
  for (const type of STOPPED) element.addEventListener(type, stop);
  const clones = new WeakSet<Event>();
  const guardKeys = (e: Event) => {
    if (clones.has(e)) return;
    const origin = e.composedPath()[0];
    if (!(origin instanceof Node) || !shadow.contains(origin)) return;
    e.stopImmediatePropagation();
    const clone = new KeyboardEvent(e.type, { ...(e as KeyboardEvent), key: (e as KeyboardEvent).key, code: (e as KeyboardEvent).code,
      location: (e as KeyboardEvent).location, repeat: (e as KeyboardEvent).repeat, isComposing: (e as KeyboardEvent).isComposing,
      ctrlKey: (e as KeyboardEvent).ctrlKey, shiftKey: (e as KeyboardEvent).shiftKey, altKey: (e as KeyboardEvent).altKey, metaKey: (e as KeyboardEvent).metaKey,
      bubbles: true, cancelable: true, composed: false });
    clones.add(clone);
    origin.dispatchEvent(clone);
    if (clone.defaultPrevented) e.preventDefault();
  };
  for (const type of KEYS) win.addEventListener(type, guardKeys, true);
  // A focus moving from the app into prune fires focusout on the app's element with prune as relatedTarget.
  // Only while the app has a modal open (a trapping FocusScope would pull focus back) is it stopped;
  // otherwise the app's own blur handling (validation on blur) must still run.
  const guardFocusOut = (e: FocusEvent) => {
    if (e.relatedTarget === element && appHasModal(doc)) e.stopImmediatePropagation();
  };
  win.addEventListener('focusout', guardFocusOut, true);

  doc.documentElement.appendChild(element);
  const raise = () => {
    if (!supportsPopover) return;
    // hidePopover returns focus to where it came from: keep the focus that was inside prune
    const active = shadow.activeElement as HTMLElement | null;
    try { if ((element as any).matches(':popover-open')) (element as any).hidePopover(); (element as any).showPopover(); } catch { /* not in the document */ }
    if (active && active.isConnected) active.focus({ preventScroll: true });
  };
  raise();
  // A native modal of the app (`showModal()`) makes all that is not inside it inert, prune's host included: it would be
  // seen and would not answer. So while one is open the host is inside it, on top of it, and back on <html> once it closes
  // or goes away. `open` is watched rather than `toggle`, which older browsers do not say for a dialog.
  const opened: Element[] = [];
  // what had the focus in prune when a dialog took it on closing: the dialog gives it to the app's own element
  let leftNow: HTMLElement | null = null;
  const onFocusOut = (e: Event) => { const el = e.target as HTMLElement; leftNow = el; queueMicrotask(() => { if (leftNow === el) leftNow = null; }); };
  shadow.addEventListener('focusout', onFocusOut);
  /** `said`: the dialogs whose `open` changed, in order: one opened again is the last */
  const topModal = (said: Element[]) => {
    const modals = [...doc.querySelectorAll('dialog[open]')].filter((d) => { try { return d.matches(':modal'); } catch { return false; } });
    for (const d of [...opened]) if (!modals.includes(d) || said.includes(d)) opened.splice(opened.indexOf(d), 1);
    for (const d of [...said, ...modals]) if (modals.includes(d) && !opened.includes(d)) opened.push(d);
    return opened[opened.length - 1] || null;
  };
  const goHome = (said: Element[] = []) => {
    const to = topModal(said) || doc.documentElement;
    if (element.parentNode !== to) {
      const active = (shadow.activeElement || (to === doc.documentElement ? leftNow : null)) as HTMLElement | null;
      // moved without being taken out, where the browser can: the documents of a page that is open do not load again
      // before the dialog's last element: the app's rules for the first and the last one (a space between them) still
      // fall on its own, and the dialog keeps its size
      const next = to === doc.documentElement ? null : to.lastElementChild;
      try { (to as any).moveBefore(element, next); } catch { to.insertBefore(element, next); }
      raise();
      if (active && active.isConnected) active.focus({ preventScroll: true });
    } else if (said.includes(to)) raise(); // closed and opened again at once: it is over prune
    // only then can it be taken away with the app's own elements
    if (to === doc.documentElement) gone.disconnect(); else gone.observe(doc.documentElement, { childList: true, subtree: true });
  };
  const gone = new MutationObserver(() => { if (!element.isConnected) goHome(); });
  const modals = new MutationObserver((l) => { const said = l.map((m) => m.target as Element).filter((d) => d.tagName === 'DIALOG'); if (said.length) goHome([...new Set(said.reverse())].reverse()); });
  modals.observe(doc.documentElement, { attributes: true, attributeFilter: ['open'], subtree: true });
  goHome();

  const host: Host = {
    element, shadow, root, portal,
    setTheme(next) { theme = next; applyTheme(); },
    theme: () => theme,
    raise,
    destroy() {
      win.removeEventListener('focusout', guardFocusOut, true);
      for (const type of KEYS) win.removeEventListener(type, guardKeys, true);
      modals.disconnect(); gone.disconnect(); shadow.removeEventListener('focusout', onFocusOut);
      cancelAnimationFrame(themeFrame);
      fonts?.remove();
      element.remove();
      if (previous === host) previous = null;
    },
  };
  previous = host;
  return host;
}
