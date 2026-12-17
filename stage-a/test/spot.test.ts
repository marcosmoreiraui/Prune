// @vitest-environment jsdom
// A pin stays on the element it was put on when its case is drawn again at another width.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { commentsStore, setServer } from '../canvas/comments';
import { describeTarget, spotIn } from '../canvas/target';

const cell = (w: number) => {
  const doc = document.implementation.createHTMLDocument('');
  const content = doc.createElement('div'); content.innerHTML = '<section><p>a</p><button>b</button></section>'; doc.body.append(content);
  const box = (el: Element, x: number, y: number, width: number, height: number) => { el.getBoundingClientRect = () => ({ left: x, top: y, right: x + width, bottom: y + height, width, height, x, y } as DOMRect); };
  const b = content.querySelector('button')!;
  box(content, 0, 0, w, 100); box(b, w - 100, 20, 100, 40);
  (doc as any).elementFromPoint = () => b;
  return { doc, content };
};

describe('where a comment is in its case', () => {
  it('is kept as a place in its element', () => {
    const t = describeTarget(cell(1000), 950, 30, { name: 'Card' });
    expect(t.spot).toEqual({ x: 0.5, y: 0.25 });
    expect(spotIn(cell(1000), t.selector, t.spot!)).toEqual({ x: 950, y: 30 });
    expect(spotIn(cell(700), t.selector, t.spot!)).toEqual({ x: 650, y: 30 });
  });
  it('is the element under the pointer, with the case inert (hit testing sees nothing in an inert body)', () => {
    const c = cell(1000), b = c.content.querySelector('button')!;
    (c.doc.body as any).inert = true;
    (c.doc as any).elementFromPoint = () => ((c.doc.body as any).inert ? null : b);
    expect(describeTarget(c, 950, 30, { name: 'Card' }).selector).toBe('section > button');
    expect((c.doc.body as any).inert).toBe(true);
  });
  it('beside the component, is the component: never what stands for its siblings in the app', () => {
    const c = cell(1000), s = c.doc.createElement('div');
    s.setAttribute('data-prune-sibling', ''); c.content.prepend(s);
    for (const at of [null, c.content, s]) {
      (c.doc as any).elementFromPoint = () => at;
      expect(describeTarget(c, 5, 5, { name: 'Card' }).selector).toBe('section');
    }
  });
  it('is the element that takes no pointer (a disabled button), only when nothing else is there', () => {
    const c = cell(1000), b = c.content.querySelector('button')!;
    (c.doc as any).adoptedStyleSheets = [];
    vi.stubGlobal('CSSStyleSheet', class { replaceSync() {} });
    (c.doc as any).elementFromPoint = () => ((c.doc as any).adoptedStyleSheets.length ? b : c.content);
    expect(describeTarget(c, 950, 30, { name: 'Card' }).selector).toBe('section > button');
    expect((c.doc as any).adoptedStyleSheets).toEqual([]);
    const p = c.content.querySelector('p')!;
    (c.doc as any).elementFromPoint = () => ((c.doc as any).adoptedStyleSheets.length ? b : p);
    expect(describeTarget(c, 950, 30, { name: 'Card' }).selector).toBe('section > p');
    // inside what takes the pointer: the control when it is off, never an ornament that only opts out
    const s = c.content.querySelector('section')!;
    (c.doc as any).elementFromPoint = () => ((c.doc as any).adoptedStyleSheets.length ? b : s);
    expect(describeTarget(c, 950, 30, { name: 'Card' }).selector).toBe('section');
    b.disabled = true;
    expect(describeTarget(c, 950, 30, { name: 'Card' }).selector).toBe('section > button');
  });
  it('is not told when its element is gone', () => {
    const c = cell(700); c.content.querySelector('button')!.remove();
    expect(spotIn(c, 'section > button', { x: 0.5, y: 0.5 })).toBeNull();
  });
  it('is this page\'s only: prune\'s server is not told', async () => {
    const sent: any[] = [];
    vi.stubGlobal('fetch', async (_url: string, o: any) => { sent.push(JSON.parse(o.body)); return new Response('{"id":"s1"}', { status: 200 }); });
    setServer('http://prune.test');
    const c = commentsStore.add({ momentId: 'm', place: 'Card', component: 'Card', file: null, chain: ['Card'], selector: 'button', caseId: 'base', caseLabel: 'Card', change: '', frame: 'base', x: 10, y: 10, spot: { x: 0.5, y: 0.25 }, text: 'Bigger' });
    expect(c.spot).toEqual({ x: 0.5, y: 0.25 });
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toBe('Bigger');
    expect(sent[0]).not.toHaveProperty('spot');
  });
});
afterEach(() => { setServer(''); vi.unstubAllGlobals(); });
