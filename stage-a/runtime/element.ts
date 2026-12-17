// What an element is called and where it is, by its structure and by what is seen. No part of prune's interface: a case's
// document uses it too (runtime/case-frame.ts).

/** The way from `root` down to the element, by structure only: tags and their position among siblings of the same tag.
 *  No id, class or attribute value: any of them can be the app's data (`row-ada`, `invoice-12345`) */
export function stepsTo(el: Element, root: Element | null): string {
  const parts: string[] = [];
  for (let e: Element | null = el; e && e !== root && e.parentElement; e = e.parentElement) {
    const tag = e.tagName.toLowerCase();
    const same = Array.from(e.parentElement.children).filter((x) => x.tagName === e!.tagName);
    parts.push(same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(e) + 1})` : tag);
  }
  return parts.reverse().join(' > ');
}
/** A selector from the document to the element: it names one element, so `findBy` finds that one again after a reload */
export function selectorOf(el: Element): string {
  const { body, documentElement } = el.ownerDocument;
  const steps = el === documentElement ? '' : stepsTo(el, body);
  return steps ? `body > ${steps}` : 'body';
}
/** The element of a `selectorOf`. One that does not start at the document (the server cuts the outer steps of a very long
 *  one) could be another element: none */
export function findBy(doc: Document, selector: string): Element | null {
  if (!/^body( > |$)/.test(selector)) return null;
  try { return doc.querySelector(selector); } catch { return null; }
}

const FIELD = new Set(['INPUT', 'TEXTAREA', 'SELECT']);
const cut = (s: string | null | undefined): string => (s || '').replace(/\s+/g, ' ').trim().slice(0, 60);
// anything someone can type into: a field, an editable box in any of its spellings (contenteditable, ="", ="true",
// ="plaintext-only"), a textbox role
export const TYPED = 'input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"]';
const typedInto = (e: Element) => FIELD.has(e.tagName) || (e as HTMLElement).isContentEditable || e.matches('[contenteditable]:not([contenteditable="false"]),[role="textbox"]');
/** What the person sees the element called: its aria-label or title, else its rendered text when it is short
 *  (a label, not a whole card), else for a field its placeholder, never what was typed into it. An element
 *  with none (an icon) takes its nearest parent's, two up. */
export function labelOf(el: Element): string | null {
  for (let e: Element | null = el, up = 0; e && up < 3; e = e.parentElement, up++) {
    const named = cut(e.getAttribute('aria-label')) || cut(e.getAttribute('title'));
    if (named) return named;
    if (typedInto(e)) { const ph = cut(e.getAttribute('placeholder')); if (ph) return ph; return null; }
    // what is drawn (innerText): no field's value, no hidden text; a region of text is not a label
    if (e.querySelector(TYPED)) return null;
    const raw = (e as HTMLElement).innerText;
    const text = (typeof raw === 'string' ? raw : e.textContent || '').replace(/\s+/g, ' ').trim();
    if (text.length > 80) return null;
    if (text) return text.slice(0, 60);
  }
  return null;
}
