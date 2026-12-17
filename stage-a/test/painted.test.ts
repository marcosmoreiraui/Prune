// @vitest-environment jsdom
// The replica's pixels are compared only where the component paints something of its own.
// A translucent backdrop shows what is behind it.
import { describe, expect, it } from 'vitest';
import { paintedRects } from '../runtime/index';

let n = 0;
function box(css: string, tag = 'div', parent: Element = document.body) {
  const el = document.createElement(tag); el.style.cssText = css; parent.appendChild(el);
  const i = ++n; el.getBoundingClientRect = () => ({ left: i, top: i, width: 10, height: 10 } as DOMRect);
  return el;
}

describe('painted boxes', () => {
  it('leaves out a translucent backdrop and keeps what paints inside it', () => {
    const backdrop = box('background-color: rgba(0, 0, 0, 0.5)');
    const dialog = box('background-color: rgb(255, 255, 255)', 'div', backdrop);
    const out = paintedRects([backdrop]);
    expect(out).toEqual([{ x: (dialog.getBoundingClientRect() as DOMRect).left, y: (dialog.getBoundingClientRect() as DOMRect).top, width: 10, height: 10 }]);
  });

  it('counts a visible border and replaced content, not an empty transparent box', () => {
    const wrap = box('');
    box('border: 1px solid rgb(0, 0, 0)', 'div', wrap);
    box('border: 1px solid transparent', 'div', wrap);
    box('', 'img', wrap);
    box('', 'div', wrap);
    expect(paintedRects([wrap])).toHaveLength(2);
  });

  it('counts the boxes of its text and of an input', () => {
    const wrap = box('');
    const input = box('', 'input', wrap);
    const label = box('', 'span', wrap);
    label.textContent = 'Name';
    (document as any).createRange = () => ({ selectNodeContents() {}, getClientRects: () => [{ left: 90, top: 90, width: 30, height: 12 }] });
    const out = paintedRects([wrap]);
    expect(out).toContainEqual({ x: 90, y: 90, width: 30, height: 12 });
    expect(out).toContainEqual({ x: (input.getBoundingClientRect() as DOMRect).left, y: (input.getBoundingClientRect() as DOMRect).top, width: 10, height: 10 });
    expect(out).toHaveLength(2);
    // blank text paints nothing
    label.textContent = '   ';
    expect(paintedRects([wrap])).toHaveLength(1);
  });

  it('skips a hidden box but still visits its children', () => {
    const hidden = box('visibility: hidden; background-color: rgb(0, 0, 0)');
    box('visibility: visible; background-color: rgb(0, 0, 0)', 'div', hidden);
    expect(paintedRects([hidden])).toHaveLength(1);
  });
});

describe('what a box paints outside itself', () => {
  it('grows by its shadow and outline', async () => {
    const { paintsOutside } = await import('../runtime/index');
    const cs = (css: string) => { const d = document.createElement('div'); d.style.cssText = css; document.body.appendChild(d); return getComputedStyle(d); };
    expect(paintsOutside(cs('box-shadow: 0 0 0 1px rgb(0, 0, 0)'))).toBe(1);
    expect(paintsOutside(cs('box-shadow: 0px 2px 4px 0px rgba(0, 0, 0, 0.1)'))).toBe(6);
    expect(paintsOutside(cs('outline-style: solid; outline-width: 2px; outline-color: red; outline-offset: 1px'))).toBe(3);
    expect(paintsOutside(cs('box-shadow: inset 0 0 0 1px red'))).toBe(0);
  });
  it('counts a translucent fill only when asked (two replicas over the same backdrop)', () => {
    const el = box('background-color: rgba(0, 0, 0, 0.5)');
    expect(paintedRects([el])).toHaveLength(0);
    expect(paintedRects([el], { translucent: true })).toHaveLength(1);
  });
});
