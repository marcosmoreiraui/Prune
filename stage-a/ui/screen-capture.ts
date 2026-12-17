// A cut of the screen around the element a comment marks, for the agent to see
// what the designer means. Drawn in the page from the DOM (modern-screenshot: the app's styles as they are,
// prune's own layer left out), the element framed, at most 800 × 600 px, as a JPEG data URL. It stays in the
// page's memory and in prune's server's memory, never on disk; the agent gets it with get_comment.
// The app's document is not touched: the library's helper iframe lives in prune's shadow root, which the app's
// observers on its own tree do not see.
import { createContext, destroyContext, domToCanvas } from 'modern-screenshot';
import { isPruneNode } from '../runtime/gate';

// enough around it to see where it sits (its row, its card)
const MARGIN = 96;
const MAX_W = 800;
const MAX_H = 600;
// a page too big to draw in time gives no cut rather than a frozen page
const TIMEOUT_MS = 5000;

export interface Box { x: number; y: number; width: number; height: number }

/** The part of the page to draw: the element and a margin around it, inside the viewport, at most
 *  MAX_W × MAX_H (a large element is cut around its centre). */
export function cropBox(el: Box, view: { width: number; height: number }): Box {
  const w = Math.min(MAX_W, el.width + MARGIN * 2, view.width);
  const h = Math.min(MAX_H, el.height + MARGIN * 2, view.height);
  const cx = el.x + el.width / 2, cy = el.y + el.height / 2;
  const x = Math.max(0, Math.min(view.width - w, cx - w / 2));
  const y = Math.max(0, Math.min(view.height - h, cy - h / 2));
  return { x: Math.round(x), y: Math.round(y), width: Math.round(w), height: Math.round(h) };
}

const contains = (r: DOMRect, b: Box) => r.left <= b.x && r.top <= b.y && r.right >= b.x + b.width && r.bottom >= b.y + b.height;

/** The smallest of the element's ancestors that holds the whole box (a card, a section): drawn on its own it is
 *  quicker than the page, and fixed or sticky pieces of the page do not shift. Null when only the page does. */
export function holderOf(el: Element, box: Box): Element | null {
  for (let e: Element | null = el; e && e !== e.ownerDocument.body && e !== e.ownerDocument.documentElement; e = e.parentElement) {
    if (contains(e.getBoundingClientRect(), box)) return e;
  }
  return null;
}

/** The page's own background, white when it sets none (the browser's): a JPEG has no transparency. */
function backgroundOf(doc: Document): string {
  const win = doc.defaultView!;
  for (const e of [doc.body, doc.documentElement]) {
    const c = e ? win.getComputedStyle(e).backgroundColor : '';
    if (c && c !== 'transparent' && !/rgba\(.*,\s*0\)$/.test(c)) return c;
  }
  return '#ffffff';
}

const timeout = <T>(p: Promise<T>, ms: number): Promise<T> => new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error(`took more than ${ms} ms`)), ms);
  p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
});

/** The cut around `el`, with the element framed. `helperParent` is where the library's helper iframe goes
 *  (prune's shadow root). Null, with the reason in the console, when it cannot be drawn. */
export async function captureAround(el: Element, helperParent: Node, doc: Document = document): Promise<string | null> {
  const win = doc.defaultView;
  const why = (s: string) => { console.warn('[prune] no cut of the screen for this comment: ' + s); return null; };
  if (!win || !el.isConnected) return why('the element is gone');
  const r = el.getBoundingClientRect();
  if (!r.width || !r.height || r.bottom < 0 || r.right < 0 || r.top > win.innerHeight || r.left > win.innerWidth) return why('the element is off screen');
  const box = cropBox({ x: r.left, y: r.top, width: r.width, height: r.height }, { width: win.innerWidth, height: win.innerHeight });
  const scale = Math.min(2, win.devicePixelRatio || 1);
  const holder = holderOf(el, box);
  const root = holder || doc.documentElement;
  const at = holder ? holder.getBoundingClientRect() : { left: 0, top: 0 };
  // the library's helper iframe in prune's own tree, not in the app's body
  const helper = doc.createElement('iframe');
  helper.setAttribute('aria-hidden', 'true');
  helper.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden;';
  helperParent.appendChild(helper);
  let ctx: Awaited<ReturnType<typeof createContext>> | null = null;
  try {
    ctx = await createContext(root, {
      scale,
      backgroundColor: backgroundOf(doc),
      filter: (n: Node) => !isPruneNode(n),
      timeout: 4000,
      ...(holder ? {} : { width: win.innerWidth, height: win.innerHeight, style: { transform: `translate(${-win.scrollX}px, ${-win.scrollY}px)` } }),
    });
    (ctx as any).sandbox = helper;
    const page = await timeout(domToCanvas(ctx), TIMEOUT_MS);
    const out = doc.createElement('canvas');
    out.width = Math.round(box.width * scale);
    out.height = Math.round(box.height * scale);
    const c2 = out.getContext('2d');
    if (!c2) return why('no canvas');
    c2.fillStyle = backgroundOf(doc);
    c2.fillRect(0, 0, out.width, out.height);
    c2.drawImage(page, (box.x - at.left) * scale, (box.y - at.top) * scale, box.width * scale, box.height * scale, 0, 0, out.width, out.height);
    // the element framed, so the agent sees which one was marked
    c2.strokeStyle = '#e5484d';
    c2.lineWidth = 2 * scale;
    c2.strokeRect((r.left - box.x - 2) * scale, (r.top - box.y - 2) * scale, (r.width + 4) * scale, (r.height + 4) * scale);
    try { return out.toDataURL('image/jpeg', 0.85); } catch { return why('an image from another site keeps the canvas from being read'); }
  } catch (e) {
    return why(e instanceof Error ? e.message : String(e));
  } finally {
    if (ctx) destroyContext(ctx);
    helper.remove();
  }
}
