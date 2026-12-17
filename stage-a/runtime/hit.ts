/** The element at a point of a replica's document. The replica's body is inert (not interactive), which also hides it
 *  from hit testing: lifted for one call. `all`: what opts out of the pointer too (a disabled button with
 *  `pointer-events: none`), through a constructed sheet: no change of the document its observers could see. */
export function elementAt(doc: Document, x: number, y: number, all = false): Element | null {
  const body = doc.body, was = !!body && body.inert;
  const sheets = doc.adoptedStyleSheets;
  if (was) body.inert = false;
  try {
    if (all) {
      const s = new ((doc.defaultView as any) || window).CSSStyleSheet();
      s.replaceSync('*{pointer-events:auto!important}');
      doc.adoptedStyleSheets = [...sheets, s];
    }
    return doc.elementFromPoint(x, y);
  } finally { if (all) doc.adoptedStyleSheets = sheets; if (was) body.inert = true; }
}

/** What prune's tools point at: the element drawn there; a control that is off (it takes no pointer) inside it before the
 *  box around it. `drawn`: which elements count, by default any */
export function pointedAt(doc: Document, x: number, y: number, drawn: (e: Element | null) => e is Element = (e): e is Element => !!e): Element | null {
  const el = elementAt(doc, x, y);
  if (drawn(el)) return offAt(el, x, y);
  // only then what takes no pointer: an ornament over the component that opts out of it is never picked first
  let off: Element | null = null;
  try { off = elementAt(doc, x, y, true); } catch { /* no constructed sheets: what takes the pointer */ }
  return drawn(off) ? off : null;
}

/** out of the sight of a box that cuts what is past its edge (a list that scrolls), up to `top` */
function clipped(c: Element, top: Element, x: number, y: number): boolean {
  const win = c.ownerDocument.defaultView || window;
  let at = win.getComputedStyle(c).position;
  for (let p = c.parentElement; p; p = p === top ? null : p.parentElement) {
    // a box cuts only what is placed inside it
    if (at === 'fixed') return false;
    const s = win.getComputedStyle(p), r = p.getBoundingClientRect();
    if (at === 'absolute' && s.position === 'static') continue;
    at = s.position;
    if (/hidden|clip|auto|scroll/.test(s.overflowX || s.overflow) && (x < r.left || x >= r.right)) return true;
    if (/hidden|clip|auto|scroll/.test(s.overflowY || s.overflow) && (y < r.top || y >= r.bottom)) return true;
  }
  return false;
}

/** a control that is off and takes no pointer, inside what does take it (a table's «next page»): the control, not the box
 *  around it. Found by its place: nothing of the document changes, so it serves on the app's own screen too */
export function offAt(el: Element, x: number, y: number): Element {
  let best: Element = el;
  for (const c of el.querySelectorAll(':disabled, [aria-disabled="true"]')) {
    const r = c.getBoundingClientRect();
    if (x < r.left || x >= r.right || y < r.top || y >= r.bottom) continue;
    if ((c.ownerDocument.defaultView || window).getComputedStyle(c).visibility !== 'hidden' && !clipped(c, el, x, y)) best = c;
  }
  return best;
}
