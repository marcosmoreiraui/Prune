// Tab inside prune while a page covers the app: from one control to the next, and past the last one on from the first
// (and back), never to the app behind, where Enter would press something nobody sees. Every step is prune's, not only
// the ones at the ends: Safari's own Tab skips buttons, and would go on to the app's next field.
const STOPS = 'a[href], button, input, select, textarea, [tabindex], [contenteditable="true"]';

/** What Tab can reach in prune, in order */
function stopsIn(shadow: ShadowRoot): HTMLElement[] {
  return [...shadow.querySelectorAll<HTMLElement>(STOPS)].filter((e) => e.tabIndex >= 0 && !(e as HTMLButtonElement).disabled && !e.closest('[inert]')
    // `checkVisibility` where there is one (Chrome 105, Safari 17.4): a hidden control is not a stop
    && (typeof e.checkVisibility !== 'function' || e.checkVisibility({ visibilityProperty: true })));
}

/** The stop a Tab from the focused control goes to */
export function nextStop(shadow: ShadowRoot, back: boolean): HTMLElement | null {
  const stops = stopsIn(shadow), at = shadow.activeElement;
  if (back) stops.reverse();
  return (at && stops.find((e) => at.compareDocumentPosition(e) & (back ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING))) || stops[0] || null;
}

/** Moves the focus as the browser's Tab does: a text field with its text selected */
export function goTo(stop: HTMLElement): void {
  stop.focus();
  if (stop instanceof HTMLInputElement) stop.select();
}

/** While prune covers the app, a key with the focus anywhere in the app behind (its <body>, a field that takes the focus by
 *  itself) is prune's: `take` gives the focus back to prune and handles it, and it types nothing behind. The browser's own
 *  shortcuts go on. Returns how to stop */
export function takeStrayKeys(within: () => Element | null | undefined, take: (e: KeyboardEvent) => void): () => void {
  const on = (e: KeyboardEvent) => {
    const at = document.activeElement, own = within();
    if ((at && (own?.contains(at) || at === (own?.getRootNode() as ShadowRoot | undefined)?.host)) || (e.metaKey && e.key === 'Tab')) return;
    e.stopImmediatePropagation();
    take(e);
    if (at && at !== document.body && !e.metaKey && !e.ctrlKey && !e.altKey) e.preventDefault();
  };
  window.addEventListener('keydown', on, true);
  return () => window.removeEventListener('keydown', on, true);
}
