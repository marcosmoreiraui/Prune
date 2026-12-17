// Structural comparison of two renderings of a component: same tree of elements and text, same
// computed styles for layout, color and typography, and rectangles within 1 px of each other
// (relative to the component's root box). Works without Playwright, in the designer's browser.
import { hostsOf } from './react-internals';
import type { Fiber } from './react-internals';

export const LAYOUT = ['display', 'position', 'box-sizing', 'float', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
  'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'border-top-width', 'border-right-width', 'border-bottom-width',
  'border-left-width', 'flex-direction', 'flex-wrap', 'align-items', 'justify-content', 'gap', 'grid-template-columns', 'overflow-x', 'overflow-y',
  'visibility', 'z-index'];
export const COLOR = ['color', 'background-color', 'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color',
  'opacity', 'box-shadow', 'outline-style', 'outline-width', 'outline-color', 'background-image'];
export const TYPE = ['font-family', 'font-size', 'font-weight', 'font-style', 'line-height', 'letter-spacing', 'text-align',
  'text-transform', 'text-decoration-line', 'white-space'];
const PROPS = [...LAYOUT, ...COLOR, ...TYPE];
// how a box arranges what it holds: seen only through where its children land, and every child (text too)
// is compared by its own box. Two cases that differ only here look the same (a row reversed around one child).
// Not for a box with a ::before or ::after: a pseudo-element is arranged like a child but has no box of its own
// here (a CSS-only switch whose knob moves with justify-content)
const ARRANGE = new Set(['flex-direction', 'flex-wrap', 'align-items', 'justify-content', 'gap', 'grid-template-columns'].map((p) => PROPS.indexOf(p)));
// with no outline, its width and color paint nothing (the browser's :focus-visible rule sets a width anyway)
const NO_OUTLINE = new Set(['outline-width', 'outline-color']);

export interface NodeSig { path: string; tag: string; text?: string; rect: [number, number, number, number]; style?: string[]; attrs?: string; /** it has a ::before or ::after with content */ pseudo?: boolean }
export interface Signature { nodes: NodeSig[]; origin: { x: number; y: number } }

function rectOf(n: Node, doc: Document): DOMRect {
  // a document that gives text no boxes (jsdom in the tests): an empty box
  if (n.nodeType === 3) { const r = doc.createRange(); r.selectNodeContents(n); return r.getBoundingClientRect ? r.getBoundingClientRect() : new DOMRect(0, 0, 0, 0); }
  return (n as Element).getBoundingClientRect();
}

export function signatureOfNodes(roots: Node[], origin: { x: number; y: number }): Signature {
  const nodes: NodeSig[] = [];
  const visit = (n: Node, path: string) => {
    if (n.nodeType === 8) return;
    const doc = n.ownerDocument!;
    const win = doc.defaultView!;
    if (n.nodeType === 3) {
      const text = (n.textContent || '').replace(/\s+/g, ' ');
      if (!text.trim()) return;
      const r = rectOf(n, doc);
      nodes.push({ path, tag: '#text', text, rect: [r.left - origin.x, r.top - origin.y, r.width, r.height] });
      return;
    }
    if (n.nodeType !== 1) return;
    const el = n as Element;
    if (el.tagName === 'SCRIPT' || el.tagName === 'STYLE' || el.tagName === 'PRUNE-ROOT') return;
    const cs = win.getComputedStyle(el);
    const r = rectOf(el, doc);
    // what changes the picture without changing boxes: control values and visual attributes
    const anyEl = el as any;
    const pseudos = ['::before', '::after'].map((ps) => { const c = win.getComputedStyle(el, ps); return c.content !== 'none' && c.content !== 'normal' ? ps + c.content + c.color + c.display : ''; });
    const attrs = [
      'value' in anyEl && typeof anyEl.value === 'string' ? 'v=' + anyEl.value : '',
      'checked' in anyEl && anyEl.checked ? 'checked' : '',
      ...['src', 'href', 'xlink:href', 'd', 'fill', 'stroke', 'placeholder'].map((a) => (el.hasAttribute(a) ? a + '=' + el.getAttribute(a) : '')),
      ...['transform', 'border-top-left-radius', 'border-top-style', 'text-overflow', 'filter', 'clip-path'].map((p) => cs.getPropertyValue(p)),
      ...pseudos,
    ].join('|');
    nodes.push({ path, tag: el.tagName, rect: [r.left - origin.x, r.top - origin.y, r.width, r.height], style: PROPS.map((p) => (NO_OUTLINE.has(p) && cs.getPropertyValue('outline-style') === 'none' ? '' : cs.getPropertyValue(p))), attrs, ...(pseudos.some(Boolean) ? { pseudo: true } : {}) });
    let i = 0;
    for (const c of Array.from(el.childNodes)) visit(c, path + '/' + i++);
  };
  roots.forEach((n, i) => visit(n, String(i)));
  return { nodes, origin };
}

export function signatureOfFiber(f: Fiber, origin: { x: number; y: number }): Signature {
  return signatureOfNodes(hostsOf(f, true).map((h) => h.node), origin);
}

export interface Comparison {
  equal: boolean;
  nodes: [number, number];
  tree: boolean;
  styleDiffs: number;
  rectDiffs: number;
  textDiffs: number;
  maxRectDelta: number;
  first: string[];
}

// tolerance: rectangles must differ by less than 1 px
// `seen`: only what changes the picture (the arrangement props left out: their effect is in the children's boxes)
export function compareSignatures(a: Signature, b: Signature, tolerance = 1, seen = false): Comparison {
  const out: Comparison = { equal: false, nodes: [a.nodes.length, b.nodes.length], tree: true, styleDiffs: 0, rectDiffs: 0, textDiffs: 0, maxRectDelta: 0, first: [] };
  const note = (s: string) => { if (out.first.length < 8) out.first.push(s); };
  if (a.nodes.length !== b.nodes.length) { out.tree = false; note(`node count ${a.nodes.length} vs ${b.nodes.length}`); }
  const n = Math.min(a.nodes.length, b.nodes.length);
  for (let i = 0; i < n; i++) {
    const x = a.nodes[i], y = b.nodes[i];
    if (x.tag !== y.tag || x.path !== y.path) { out.tree = false; note(`${x.path}: <${x.tag}> vs ${y.path}: <${y.tag}>`); break; }
    if (x.attrs !== y.attrs) { out.styleDiffs++; note(`${x.path} <${x.tag}>: values or visual attributes differ`); }
    if (x.text !== y.text) { out.textDiffs++; note(`${x.path}: text "${(x.text || '').slice(0, 30)}" vs "${(y.text || '').slice(0, 30)}"`); }
    const d = Math.max(...x.rect.map((v, k) => Math.abs(v - y.rect[k])));
    out.maxRectDelta = Math.max(out.maxRectDelta, d);
    if (d >= tolerance) { out.rectDiffs++; note(`${x.path} <${x.tag}>: rect off by ${d.toFixed(2)} px`); }
    if (x.style && y.style) {
      for (let k = 0; k < x.style.length; k++) if (x.style[k] !== y.style[k] && !(seen && ARRANGE.has(k) && !x.pseudo && !y.pseudo)) { out.styleDiffs++; note(`${x.path} <${x.tag}>: ${PROPS[k]} ${x.style[k]} vs ${y.style[k]}`); break; }
    }
  }
  out.equal = out.tree && !out.styleDiffs && !out.rectDiffs && !out.textDiffs;
  return out;
}

// what only paints the text of a box (its own text is what changes, not the box)
const TEXT_ONLY = new Set(['color', 'text-decoration-line', ...TYPE].map((p) => PROPS.indexOf(p)));
const COLORS = new Set(COLOR.filter((p) => p !== 'opacity' && p !== 'box-shadow' && p !== 'background-image' && p !== 'outline-style' && p !== 'outline-width').map((p) => PROPS.indexOf(p)));
// the first colour function in a computed value (`rgb(…)`, `oklch(…)`, `color(srgb …)`)
const COLOR_FN = /\b(rgba?|oklch|oklab|color|lab|lch|hsla?|hwb)\(([^)]*)\)/;
// a computed colour as sRGB 0-255 and alpha. The browser gives rgb() for most colours, but keeps oklch(), oklab()
// and color() as written (Tailwind 4 writes its colours in oklch): those are converted too. null for a colour
// space not converted here (lab, lch)
function rgba(s: string): [number, number, number, number] | null {
  const m = COLOR_FN.exec(s);
  if (!m) return null;
  const parts = m[2].trim().split(/\s*\/\s*/);
  const nums = parts[0].split(/[\s,]+/).filter(Boolean);
  const alpha = (t: string | undefined) => (t === undefined ? 1 : t.endsWith('%') ? parseFloat(t) / 100 : parseFloat(t));
  const fn = m[1];
  if (fn === 'rgb' || fn === 'rgba') {
    const v = nums.map(Number);
    if (v.length < 3 || v.slice(0, 3).some(isNaN)) return null;
    const a = alpha(parts[1] ?? nums[3]);
    return [v[0], v[1], v[2], isNaN(a) ? 1 : a];
  }
  const num = (t: string, whole = 1) => (t === 'none' ? 0 : t.endsWith('%') ? (parseFloat(t) / 100) * whole : parseFloat(t));
  const a = alpha(parts[1]);
  let lin: number[] | null = null;
  if (fn === 'color' && nums[0] === 'srgb') {
    const v = nums.slice(1, 4).map((t) => num(t));
    return v.length === 3 && !v.some(isNaN) ? [v[0] * 255, v[1] * 255, v[2] * 255, isNaN(a) ? 1 : a] : null;
  }
  if (fn === 'oklab' || fn === 'oklch') {
    const L = num(nums[0]);
    let A: number, B: number;
    if (fn === 'oklab') { A = num(nums[1], 0.4); B = num(nums[2], 0.4); } else {
      const C = num(nums[1], 0.4), h = (num(nums[2]) * Math.PI) / 180;
      A = C * Math.cos(h); B = C * Math.sin(h);
    }
    if ([L, A, B].some(isNaN)) return null;
    // OKLab to linear sRGB (Björn Ottosson's matrices)
    const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3, mm = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3, s3 = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
    lin = [4.0767416621 * l - 3.3077115913 * mm + 0.2309699292 * s3, -1.2684380046 * l + 2.6097574011 * mm - 0.3413193965 * s3, -0.0041960863 * l - 0.7034186147 * mm + 1.707614701 * s3];
  }
  if (!lin) return null;
  const gamma = (c: number) => Math.round(255 * Math.min(1, Math.max(0, c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)));
  return [gamma(lin[0]), gamma(lin[1]), gamma(lin[2]), isNaN(a) ? 1 : a];
}
// how far apart two colours look, 0 to 1 (a transparent one is as far as its paint); two colours this cannot read
// (a colour space not converted here) count half: a change, not a full one
function colorGap(x: string, y: string): number {
  const a = rgba(x), b = rgba(y);
  if (!a || !b) return 0.5;
  // what each one paints over a light ground and over a dark one (the case's ground follows the theme): the mean
  const gap = (g: number) => {
    const p = a.slice(0, 3).map((v) => v * a[3] + g * (1 - a[3])), q = b.slice(0, 3).map((v) => v * b[3] + g * (1 - b[3]));
    return Math.max(...p.map((v, k) => Math.abs(v - q[k]))) / 255;
  };
  return (gap(255) + gap(0)) / 2;
}

const SIDES = ['top', 'right', 'bottom', 'left'] as const;
const BORDER = new Map(SIDES.map((d) => [PROPS.indexOf(`border-${d}-color`), d]));
const OUTLINE = new Set(['outline-style', 'outline-width', 'outline-color'].map((p) => PROPS.indexOf(p)));
type Rect = [number, number, number, number];
const SHADOW = PROPS.indexOf('box-shadow'), OPACITY = PROPS.indexOf('opacity');
const BORDER_WIDTH = new Map(SIDES.map((d) => [PROPS.indexOf(`border-${d}-width`), d]));
// a box-shadow's shadows, each with its colour, how far it reaches past the box (offset, blur and spread), whether
// it falls inside, and its geometry as written
function shadowsOf(s: string): { color: string; reach: number; inset: boolean; shape: string }[] {
  if (!s || s === 'none') return [];
  return s.split(/,(?![^(]*\))/).map((one) => {
    const color = (COLOR_FN.exec(one) || ['rgb(0, 0, 0)'])[0];
    const rest = one.replace(COLOR_FN, '');
    const n = rest.match(/-?[\d.]+px/g)?.map((v) => parseFloat(v)) || [];
    const reach = Math.max(Math.abs(n[0] || 0), Math.abs(n[1] || 0)) + Math.max(0, n[2] || 0) + Math.max(0, n[3] || 0);
    return { color, reach, inset: /\binset\b/.test(one), shape: rest.replace(/\s+/g, ' ').trim() };
  });
}

/**
 * How much of a drawing changes from `a` to `b`, by what is seen: the part of the drawn area that changes, each part weighed by how far apart its colours look (a colour
 * swap from red to blue counts more than from light pink to light blue). Each change counts the area it paints: a
 * text colour the text, a border colour the border's own width, a border's width its side, an outline or a
 * shadow (each layer) its ring, an opacity the box by how much it changes, a background (and anything else) the
 * whole box. 0 when they look the same, up to 1 when all of it changes fully. On a 4 px grid, each cell by how much
 * of it is covered, so nested boxes are not counted twice; in a document that gives no boxes (jsdom
 * in the tests), each node is one part. Never by name: boxes, colours and what is drawn.
 */
export function seenChange(a: Signature, b: Signature): number {
  const G = 4;
  const flat = ![a, b].some((s) => s.nodes.some((n) => n.rect[2] > 0 && n.rect[3] > 0));
  const changed = new Map<number | string, number>();
  const drawn = new Map<number | string, number>();
  // each grid cell a box covers, with how much of it (0 to 1)
  const cover = (z: NodeSig, r: Rect, each: (k: number | string, c: number) => void) => {
    if (flat) { each(z.path, 1); return; }
    if (r[2] <= 0 || r[3] <= 0) return;
    const x0 = Math.floor(r[0] / G), y0 = Math.floor(r[1] / G), x1 = Math.ceil((r[0] + r[2]) / G), y1 = Math.ceil((r[1] + r[3]) / G);
    // a box far larger than a component (a page-wide backdrop): its first 512 cells a side
    for (let gx = x0; gx < Math.min(x1, x0 + 512); gx++) for (let gy = y0; gy < Math.min(y1, y0 + 512); gy++) {
      const ox = Math.min(r[0] + r[2], (gx + 1) * G) - Math.max(r[0], gx * G), oy = Math.min(r[1] + r[3], (gy + 1) * G) - Math.max(r[1], gy * G);
      if (ox > 0 && oy > 0) each(gx * 65536 + gy, (ox * oy) / (G * G));
    }
  };
  // what changes is drawn too (an outline's or a shadow's ring falls outside the boxes): the result stays a part
  const mark = (z: NodeSig, w: number, r: Rect = z.rect) => cover(z, r, (k, c) => {
    if ((changed.get(k) || 0) < w * c) changed.set(k, w * c);
    if ((drawn.get(k) || 0) < c) drawn.set(k, c);
  });
  for (const s of [a, b]) for (const z of s.nodes) cover(z, z.rect, (k, c) => { if ((drawn.get(k) || 0) < c) drawn.set(k, c); });
  if (!drawn.size) return 0;
  const px = (z: NodeSig, p: string) => parseFloat((z.style || [])[PROPS.indexOf(p)] || '') || 0;
  // the strip of a box's side, inside (a border) or outside it (an outline)
  const strip = (r: Rect, d: (typeof SIDES)[number], t: number, out = false): Rect => {
    const [x, y, w, h] = out ? [r[0] - t, r[1] - t, r[2] + 2 * t, r[3] + 2 * t] : r;
    return d === 'top' ? [x, y, w, t] : d === 'bottom' ? [x, y + h - t, w, t] : d === 'left' ? [x, y, t, h] : [x + w - t, y, t, h];
  };
  const textOf = (s: Signature, path: string) => s.nodes.filter((z) => z.tag === '#text' && z.path.startsWith(path + '/') && !z.path.slice(path.length + 1).includes('/'));
  const n = Math.min(a.nodes.length, b.nodes.length);
  let i = 0;
  for (; i < n; i++) {
    const x = a.nodes[i], y = b.nodes[i];
    if (x.tag !== y.tag || x.path !== y.path) break;
    if (Math.max(...x.rect.map((v, k) => Math.abs(v - y.rect[k]))) >= 1 || x.text !== y.text || x.attrs !== y.attrs) { mark(x, 1); mark(y, 1); continue; }
    if (!x.style || !y.style) continue;
    let box = 0, text = 0, ring = 0;
    for (let k = 0; k < x.style.length; k++) {
      if (x.style[k] === y.style[k] || (ARRANGE.has(k) && !x.pseudo && !y.pseudo)) continue;
      const w = COLORS.has(k) ? colorGap(x.style[k], y.style[k]) : 1;
      const side = BORDER.get(k);
      if (side) { for (const z of [x, y]) { const t = px(z, `border-${side}-width`); if (t > 0) mark(z, w, strip(z.rect, side, t)); } }
      // a shadow paints a ring as wide as it reaches, by how far apart its colours look (a faint tint, little)
      // (every layer; one that moves, grows or appears paints by its own colour)
      else if (k === SHADOW) {
        const sa = shadowsOf(x.style[k]), sb = shadowsOf(y.style[k]);
        const paint = (c: string) => colorGap(c, 'rgba(0, 0, 0, 0)');
        for (let l = 0; l < Math.max(sa.length, sb.length); l++) {
          const p = sa[l], q = sb[l];
          const g = p && q ? Math.max(colorGap(p.color, q.color), p.shape !== q.shape || p.inset !== q.inset ? Math.max(paint(p.color), paint(q.color)) : 0) : paint((p || q)!.color);
          for (const [z, sh] of [[x, p], [y, q]] as const) if (sh && sh.reach > 0 && g > 0) for (const d of SIDES) mark(z, g, strip(z.rect, d, sh.reach, !sh.inset));
        }
      }
      // a border that changes width: that side's strip, as wide as the wider one
      else if (BORDER_WIDTH.has(k)) {
        const d = BORDER_WIDTH.get(k)!, t = Math.max(px(x, `border-${d}-width`), px(y, `border-${d}-width`));
        if (t > 0) for (const z of [x, y]) mark(z, 1, strip(z.rect, d, t));
      }
      // what a change of opacity paints: by how much it changes
      else if (k === OPACITY) box = Math.max(box, Math.min(1, Math.abs((parseFloat(x.style[k]) || 0) - (parseFloat(y.style[k]) || 0))));
      else if (OUTLINE.has(k)) ring = Math.max(ring, w);
      else if (TEXT_ONLY.has(k)) text = Math.max(text, w);
      else box = Math.max(box, w);
    }
    if (box) mark(x, box);
    if (ring) for (const z of [x, y]) { const t = z.style![PROPS.indexOf('outline-style')] === 'none' ? 0 : px(z, 'outline-width'); if (t > 0) for (const d of SIDES) mark(z, ring, strip(z.rect, d, t, true)); }
    if (text) for (const t of [...textOf(a, x.path), ...textOf(b, y.path)]) mark(t, text);
  }
  // from where the trees part, all that either draws changes
  for (const s of [a, b]) for (const z of s.nodes.slice(i)) mark(z, 1);
  let sum = 0, all = 0;
  for (const w of changed.values()) sum += w;
  for (const c of drawn.values()) all += c;
  return sum / all;
}

// ------------------------------------------------------------------ the app, before and after

function hash(s: string): number { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h; }

export interface AppState { focus: string; open: string[]; scroll: string; domHash: number; domLength: number; html?: string }

function pathOf(el: Element | null): string {
  if (!el || el === document.body) return 'body';
  const parts: string[] = [];
  for (let e: Element | null = el; e && e !== document.body; e = e.parentElement) {
    const i = e.parentElement ? Array.from(e.parentElement.children).indexOf(e) : 0;
    parts.push(e.tagName.toLowerCase() + ':' + i);
  }
  return parts.reverse().join('/');
}

// Focus, open menus/popovers/dialogs, scroll of the window and of every scrolled element, and the
// DOM of the app (prune's host excluded).
export function appState(): AppState {
  const active = document.activeElement && document.activeElement.tagName === 'PRUNE-ROOT' ? null : document.activeElement;
  const open = Array.from(document.querySelectorAll('[data-state="open"], [aria-expanded="true"], [role="menu"], [role="dialog"], [role="listbox"]'))
    .filter((e) => !e.closest('prune-root')).map((e) => pathOf(e)).sort();
  const scrolls: string[] = [`w:${window.scrollX},${window.scrollY}`];
  for (const e of Array.from(document.querySelectorAll('*'))) if ((e.scrollTop || e.scrollLeft) && !e.closest('prune-root')) scrolls.push(pathOf(e) + ':' + e.scrollLeft + ',' + e.scrollTop);
  let html = '';
  // prune's host and Next's dev overlay are not the app
  for (const c of Array.from(document.body.childNodes)) if (!(c as Element).matches?.('prune-root, nextjs-portal')) html += (c as Element).outerHTML || c.textContent || '';
  return { focus: pathOf(active), open, scroll: scrolls.join('|'), domHash: hash(html), domLength: html.length, html };
}

export function sameAppState(a: AppState, b: AppState): { same: boolean; diffs: string[] } {
  const diffs: string[] = [];
  if (a.focus !== b.focus) diffs.push(`focus ${a.focus} -> ${b.focus}`);
  if (a.open.join() !== b.open.join()) diffs.push(`open ${a.open.length} -> ${b.open.length}`);
  if (a.scroll !== b.scroll) diffs.push('scroll');
  if (a.domHash !== b.domHash) {
    let i = 0;
    const x = a.html || '', y = b.html || '';
    while (i < x.length && x[i] === y[i]) i++;
    diffs.push(`dom ${a.domLength} -> ${b.domLength} at ${JSON.stringify(x.slice(Math.max(0, i - 60), i + 40))} vs ${JSON.stringify(y.slice(Math.max(0, i - 60), i + 40))}`);
  }
  return { same: !diffs.length, diffs };
}

// The colours a drawing shows, element by element in document order: text, background, border, SVG fill and stroke.
// For the theme check of a component that does not draw the same twice (an animation run by script, an id made at
// random each time): what the theme changes is colour, and that stays put when the
// shapes do not. Hidden elements are left out
const COLOR_PROPS = ['color', 'background-color', 'border-top-color', 'border-bottom-color', 'fill', 'stroke', 'outline-color'];
export function colorsOfNodes(roots: Node[]): string[] {
  const out: string[] = [];
  const visit = (n: Node) => {
    if (n.nodeType !== 1) return;
    const el = n as Element;
    if (el.tagName === 'SCRIPT' || el.tagName === 'STYLE' || el.tagName === 'PRUNE-ROOT') return;
    const cs = el.ownerDocument!.defaultView!.getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return;
    out.push(el.tagName + ':' + COLOR_PROPS.map((p) => cs.getPropertyValue(p)).join('|'));
    for (const c of Array.from(el.childNodes)) visit(c);
  };
  roots.forEach(visit);
  return out;
}
export const sameColors = (a: string[], b: string[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);
