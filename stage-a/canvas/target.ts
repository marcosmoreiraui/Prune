// What a comment points at inside a frame: the element under the pin in the replica's document, as a
// selector relative to the component and the chain of components above it. The label shown in the
// composer shows the component chain only; nothing of the captured data leaves.
import { stepsTo } from '../runtime/element';
import { pointedAt } from '../runtime/hit';
import { componentChain, fiberOfNode, isComponent, nameOf } from '../runtime/react-internals';

export interface Target { selector: string; chain: string[]; label: string; /** where in its element the spot is (0 to 1 across and down): kept when the case is drawn at another width */ spot?: { x: number; y: number } }

export function describeTarget(cell: any, x: number, y: number, input: { name: string }): Target {
  const doc: Document = cell.doc;
  const content: Element = cell.content;
  const portals: Element | null = cell.portalHost || null;
  // an element the component drew: not the case's own box, nor what stands for its siblings in the app
  const drawn = (e: Element | null): e is Element => !!e && e !== content && e !== portals && (content.contains(e) || !!(portals && portals.contains(e))) && !e.closest('[data-prune-sibling]');
  let el = pointedAt(doc, x, y, drawn);
  // beside the component, in the case's margin: the component
  if (!el) el = Array.from(content.children).find((c) => !c.hasAttribute('data-prune-sibling')) || (portals && portals.firstElementChild) || content;
  const f = fiberOfNode(el);
  const names = f ? componentChain(f).filter(isComponent).map(nameOf).filter((n) => n && !/Provider$|^(Slot|SlotClone|Primitive\..*)$/.test(n)) : [];
  const upto = names.indexOf(input.name);
  const chain = (upto >= 0 ? names.slice(0, upto + 1) : names.slice(0, 4)).reverse();
  const label = chain.join(' › ') || input.name;
  const r = el.getBoundingClientRect();
  return { selector: stepsTo(el, content) || ':root', chain, label, ...(r.width > 0 && r.height > 0 ? { spot: { x: (x - r.left) / r.width, y: (y - r.top) / r.height } } : {}) };
}

/** the spot of a target in its case as it is drawn now, in the case's document; null when its element is not there */
export function spotIn(cell: any, selector: string, spot: { x: number; y: number }): { x: number; y: number } | null {
  if (!cell || !cell.doc || !cell.content) return null;
  let el: Element | null = null;
  // (a portal's element is outside the content: its selector starts at the case's body)
  try { el = selector === ':root' ? cell.content : cell.content.querySelector(':scope > ' + selector) || cell.doc.querySelector(':root > ' + selector); } catch { return null; }
  const r = el && el.getBoundingClientRect();
  return r && r.width > 0 && r.height > 0 ? { x: r.left + spot.x * r.width, y: r.top + spot.y * r.height } : null;
}
