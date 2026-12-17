// How a case looks, to tell whether a change of the code changed it: what it paints, in order, each thing
// with its place. Read inside the case's document and compared on the page; kept nowhere. A wrapper that paints nothing
// is not in it: code written another way that looks the same is the same.
import { COLOR, TYPE } from './compare';

/** one thing painted: what it is and how (a hash: nothing of the app's text leaves the document), and its box. `what` null: it moves by itself */
export type Mark = [what: string | null, x: number, y: number, width: number, height: number];

// cyrb53: 53 bits, enough to tell two styles apart
function hash(s: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

const SIDES = ['top', 'right', 'bottom', 'left'];
const BOX = [...COLOR.filter((p) => p !== 'color'), ...SIDES.flatMap((s) => [`border-${s}-width`, `border-${s}-style`]), 'border-top-left-radius', 'border-top-right-radius', 'border-bottom-left-radius', 'border-bottom-right-radius', 'background-size', 'background-position', 'background-repeat', 'background-clip', 'mix-blend-mode', 'object-fit', 'object-position', 'filter', 'backdrop-filter', 'clip-path', 'mask-image', 'transform', 'overflow-x', 'overflow-y'];
const PSEUDO = ['content', 'display', 'position', 'top', 'left', 'width', 'height', 'transform', 'background-color', 'background-image', 'border-top-width', 'border-top-color', 'border-top-left-radius', 'box-shadow', 'background-size', 'background-position', 'opacity', ...TYPE, 'color'];
const TEXT = [...TYPE, 'color', 'text-shadow', '-webkit-text-fill-color'];
// what paints by itself, whatever its styles say
const OWN = /^(img|picture|video|canvas|iframe|object|embed|input|textarea|select|progress|meter|path|rect|circle|ellipse|line|polyline|polygon|use|image|text)$/i;
// only of those: a link that goes elsewhere, or a section that was a div, paints the same
const ATTRS = ['src', 'href', 'xlink:href', 'd', 'points', 'x', 'y', 'x1', 'x2', 'y1', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'placeholder', 'type'];
const clear = (c: string) => c === 'transparent' || /^rgba\(.*, 0\)$/.test(c) || /\/ 0\)$/.test(c);
// the same file at another address: each document's own origin and blobs, and the mark Vite puts on what changed
const sameFile = (s: string) => s.replaceAll(location.origin, '').replace(/blob:[^"')\s]*/g, 'blob:').replace(/([?&])t=\d+/g, '$1');

function paints(el: Element, c: CSSStyleDeclaration): boolean {
  return OWN.test(el.tagName) || !clear(c.backgroundColor) || c.backgroundImage !== 'none' || c.boxShadow !== 'none' || c.outlineStyle !== 'none'
    || SIDES.some((s) => parseFloat(c.getPropertyValue(`border-${s}-width`)) > 0 && !clear(c.getPropertyValue(`border-${s}-color`)))
    || c.opacity !== '1' || c.filter !== 'none' || c.clipPath !== 'none';
}

/** what the document shows now, its animations at their end (the endless ones, at their start) */
export function marksOf(d: Document): Mark[] {
  const w = d.defaultView!;
  const held: [Animation, CSSNumberish][] = [];
  for (const a of d.getAnimations?.() || []) {
    if (typeof a.currentTime !== 'number') continue;
    const end = a.effect?.getComputedTiming().endTime;
    held.push([a, a.currentTime]);
    try { a.currentTime = typeof end === 'number' && Number.isFinite(end) ? end : 0; } catch { /* not its own clock */ }
  }
  const out: Mark[] = [];
  const add = (what: string, r: DOMRect) => { if (r.width && r.height) out.push([hash(sameFile(what)), r.x, r.y, r.width, r.height]); };
  const visit = (el: Element) => {
    if (/^(script|style|template|noscript)$/i.test(el.tagName)) return;
    const c = w.getComputedStyle(el);
    if (c.display === 'none') return;
    const seen = c.visibility === 'visible';
    if (seen) {
      const own = ['::before', '::after'].map((p) => { const s = w.getComputedStyle(el, p); return s.content !== 'none' && s.content !== 'normal' ? p + PSEUDO.map((k) => s.getPropertyValue(k)).join() : ''; }).join('');
      if (own || paints(el, c)) {
        const x = el as HTMLInputElement;
        const self = OWN.test(el.tagName);
        add([...(self ? [el.tagName, ...ATTRS.map((a) => el.getAttribute(a) || '')] : []), typeof x.value === 'string' ? x.value : '', x.checked ? 'on' : '', ...BOX.map((k) => c.getPropertyValue(k)), c.fill, c.stroke, c.strokeWidth, self ? c.color : '', own].join('|'), el.getBoundingClientRect());
      }
    }
    // pieces of text one after the other are one text: how the code cuts them is not seen
    let run: Node[] = [];
    const say = () => {
      const text = run.map((n) => n.textContent).join('').replace(/\s+/g, ' ').trim();
      if (seen && text) {
        const r = d.createRange(); r.setStartBefore(run[0]); r.setEndAfter(run[run.length - 1]);
        add(['#', text, ...TEXT.map((k) => c.getPropertyValue(k))].join('|'), r.getBoundingClientRect());
      }
      run = [];
    };
    for (const n of (el.shadowRoot || el).childNodes) {
      if (n.nodeType === 3) run.push(n);
      else if (n.nodeType === 1) { say(); visit(n as Element); }
    }
    say();
  };
  try { visit(d.body); } finally { for (const [a, t] of held) { try { a.currentTime = t; } catch { /* it ended */ } } }
  return out;
}

/** which things are not the same, by their place in the list; null: they are not the same things */
export function apart(a: Mark[], b: Mark[]): Set<number> | null {
  if (a.length !== b.length) return null;
  const out = new Set<number>();
  for (let i = 0; i < a.length; i++) {
    const x = a[i], y = b[i];
    if (x[0] === null || y[0] === null) continue;
    if (x[0] !== y[0] || [1, 2, 3, 4].some((k) => Math.abs((x[k] as number) - (y[k] as number)) >= 1)) out.add(i);
  }
  return out;
}

/** `again`: the first one drawn once more. What is never the same twice (a random number, a clock) says nothing */
export function changed(before: Mark[], after: Mark[], again: Mark[] = before): boolean {
  const diff = apart(before, after);
  if (!diff) return true;
  const loose = apart(before, again);
  return [...diff].some((i) => !loose?.has(i));
}

/** how a case looked while it was watched from its start: every state, and the ones that stayed */
export interface Watched { seen: Mark[][]; steady: Mark[][] }
/** samples one after the other, in order. `stay`: in how many in a row a state has to be to count as one that stayed */
export function states(samples: Mark[][], stay: number): Watched {
  // what moves by itself in a stretch with the same things says nothing
  const parts: Mark[][][] = [];
  for (const s of samples) { const last = parts[parts.length - 1]; if (last && apart(last[last.length - 1], s)) last.push(s); else parts.push([s]); }
  const out: Watched = { seen: [], steady: [] };
  for (const part of parts) {
    const times = new Map<number, number>();
    part.forEach((s, i) => { if (i) for (const x of apart(part[i - 1], s)!) times.set(x, (times.get(x) || 0) + 1); });
    const still = part.map((s) => s.map((m, i): Mark => ((times.get(i) || 0) >= 5 ? [null, 0, 0, 0, 0] : m)));
    let from = 0;
    still.forEach((s, i) => {
      if (i + 1 < still.length && !apart(s, still[i + 1])!.size) return;
      out.seen.push(s);
      if (i - from + 1 >= stay) out.steady.push(s);
      from = i + 1;
    });
  }
  return out;
}
const closest = (a: Mark[], list: Mark[][]): Mark[] | undefined => {
  let best: Mark[] | undefined, n = Infinity;
  for (const b of list) { const d = apart(a, b); if (d && d.size < n) { best = b; n = d.size; } }
  return best;
};
/** one case before and after, each watched from its start: is there something that stayed in one and the other never
 *  showed? When each thing came says nothing. null: nothing stayed in any of the two */
export function another(before: Watched, after: Watched, again: Watched = before): boolean | null {
  if (!before.steady.length && !after.steady.length) return null;
  const same = (b: Mark[], a: Mark[]) => !changed(b, a, closest(b, again.seen));
  return before.steady.some((b) => !after.seen.some((a) => same(b, a))) || after.steady.some((a) => !before.seen.some((b) => same(b, a)));
}
