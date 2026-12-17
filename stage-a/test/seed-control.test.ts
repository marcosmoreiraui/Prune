// @vitest-environment jsdom
// The rule's positive controls change one thing a designer sees on a replica. They must land where the
// comparison looks (inside the crop) and change something that shows: 1 px more radius on a square box,
// 1 px less on a pill (more draws the same pill).
import { describe, expect, it } from 'vitest';
import { seedOn } from '../runtime/index';

function box(css: string, rect: { left: number; top: number; width: number; height: number }, parent: Element = document.body) {
  const el = document.createElement('div'); el.style.cssText = css; parent.appendChild(el); el.textContent = 'x';
  el.getBoundingClientRect = () => rect as DOMRect;
  return el;
}

describe('seeded controls', () => {
  it('adds 1 px of radius to a box and takes 1 px off a pill', () => {
    const square = box('background-color: rgb(0, 0, 0); border-top-left-radius: 4px', { left: 0, top: 0, width: 40, height: 20 });
    expect(seedOn([square], 'radius', window)).toMatchObject({ property: 'border-radius', before: '4px', after: '5px' });
    const pill = box('background-color: rgb(0, 0, 0); border-top-left-radius: 9999px', { left: 0, top: 0, width: 40, height: 20 });
    expect(seedOn([pill], 'radius', window)).toMatchObject({ before: '9999px', after: '9px' });
  });

  it('skips an element outside the compared crop, like a full-screen backdrop', () => {
    const backdrop = box('background-color: rgb(0, 0, 0)', { left: 0, top: 0, width: 1440, height: 900 });
    const dialog = box('background-color: rgb(255, 255, 255)', { left: 500, top: 300, width: 400, height: 200 }, backdrop);
    const out = seedOn([backdrop], 'radius', window, { x: 500, y: 300, width: 400, height: 200 });
    expect(out).toMatchObject({ element: 'div', after: '1px' });
    expect(dialog.style.borderRadius).toBe('1px');
    expect(backdrop.style.borderRadius).toBe('');
  });
});

describe('a seeded control under a backdrop', () => {
  it('goes to an element on top instead', () => {
    const trigger = box('background-color: rgb(0, 0, 0)', { left: 10, top: 10, width: 40, height: 20 });
    const overlay = box('background-color: rgba(0, 0, 0, 0.5)', { left: 0, top: 0, width: 100, height: 100 });
    overlay.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100 } as DOMRect);
    const panel = box('background-color: rgb(255, 255, 255)', { left: 100, top: 0, width: 200, height: 300 });
    const out = seedOn([trigger, panel], 'radius', window);
    expect(out).toMatchObject({ after: '1px' });
    expect(panel.style.borderTopLeftRadius || panel.style.borderRadius).toBe('1px');
    expect(trigger.style.borderRadius).toBe('');
  });
});

describe('the clip of a replica in place', () => {
  it('is measured against the frame it is drawn in', async () => {
    const { clipInset } = await import('../runtime/index');
    // a box at y 200..400 in a frame 2400 px tall shows down to 400: 2000 px off the bottom, not 500
    expect(clipInset({ x: 10, y: 200, width: 300, height: 200 }, { width: 1440, height: 2400 })).toBe('inset(200px 1130px 2000px 10px)');
  });
});

describe('seeded controls, their edges', () => {
  it('adds 1 px to a radius just below a pill', () => {
    const near = box('background-color: rgb(0, 0, 0); border-top-left-radius: 9px', { left: 0, top: 0, width: 40, height: 20 });
    expect(seedOn([near], 'radius', window)).toMatchObject({ before: '9px', after: '10px' });
  });
  it('puts the light gray on a box that shows white, not on a colored one', () => {
    const blue = box('background-color: rgb(0, 0, 255)', { left: 0, top: 0, width: 40, height: 20 });
    const plain = box('', { left: 0, top: 30, width: 40, height: 20 });
    expect(seedOn([blue, plain], 'background', window)).toMatchObject({ before: expect.anything(), after: 'rgb(241, 245, 249)' });
    expect(blue.style.backgroundColor).toBe('rgb(0, 0, 255)');
    expect(plain.style.backgroundColor).toBe('rgb(241, 245, 249)');
  });
});


describe('white and the ring control', () => {
  it('reads white in any color syntax through a canvas', async () => {
    const { isWhite } = await import('../runtime/index');
    // jsdom has no canvas: a fake one that paints what a browser would
    const paint: Record<string, number[]> = { 'oklch(1 0 0)': [255, 255, 255, 255], 'rgb(0, 0, 255)': [0, 0, 255, 255] };
    let fill = '';
    const ctx = { set fillStyle(v: string) { fill = v; }, get fillStyle() { return fill; }, fillRect() {}, getImageData: () => ({ data: paint[fill] || [0, 0, 0, 255] }) };
    const win = { document: { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) } } as unknown as Window;
    expect(isWhite('oklch(1 0 0)', win)).toBe(true);
    expect(isWhite('rgb(0, 0, 255)', win)).toBe(false);
  });
  it('puts a 1 px ring around a painted box', () => {
    const card = box('background-color: rgb(255, 255, 255)', { left: 0, top: 0, width: 40, height: 20 });
    expect(seedOn([card], 'ring', window)).toMatchObject({ property: 'box-shadow', after: expect.stringContaining('0 0 0 1px') });
  });
});
