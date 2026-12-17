// @vitest-environment jsdom
// A component out of the flow, with made-up components:
// (1) a root out of the flow measures its percentages and position against its containing block, which the case
// gets from the app; (2) a case is framed on everything seen of it, also what falls above or left of its root.
import { afterEach, describe, expect, it } from 'vitest';
import { containerBoxOf } from '../runtime/capture';
import { seenBox } from '../runtime/replica';

const real = Element.prototype.getBoundingClientRect;
afterEach(() => { Element.prototype.getBoundingClientRect = real; document.body.innerHTML = ''; });

describe('a root out of the flow', () => {
  it('takes the size of its containing block (the nearest positioned box), not of its parent', () => {
    document.body.innerHTML = `<div id="board" style="position:relative"><div id="row"><div id="piece" style="position:absolute;width:25%"></div></div></div><div id="inflow"></div>`;
    const sizes: Record<string, DOMRect> = { board: new DOMRect(0, 0, 346, 346), row: new DOMRect(0, 0, 78, 78), piece: new DOMRect(0, 0, 78, 78) };
    Element.prototype.getBoundingClientRect = function (this: Element) { return sizes[this.id] || new DOMRect(0, 0, 0, 0); };
    expect(containerBoxOf(document.getElementById('piece')!)).toEqual({ width: 346, height: 346 });
    expect(containerBoxOf(document.getElementById('inflow')!)).toBeNull();
  });
});

describe('the box a case is framed on', () => {
  it('holds what is seen of it, also above and left of its root (a message centred over a short bar)', () => {
    document.body.innerHTML = `<div id="bar"><div id="msg" style="position:absolute;background:#fff"></div></div>`;
    const sizes: Record<string, DOMRect> = { bar: new DOMRect(0, 0, 488, 89), msg: new DOMRect(44, -80, 400, 250) };
    Element.prototype.getBoundingClientRect = function (this: Element) { return sizes[this.id] || new DOMRect(0, 0, 0, 0); };
    const b = seenBox([document.getElementById('bar')!], window);
    expect(b).toEqual({ x: 0, y: -80, width: 488, height: 250 });
  });
});

describe('what is cut, now that a case is framed on what is seen of it', () => {
  it('is what falls outside the case window: above it (y < 0) a part is cut; inside it nothing is', async () => {
    const { firstOutside } = await import('../runtime/index');
    const { windowPart } = await import('../runtime/replica');
    document.body.innerHTML = `<div id="msg"></div>`;
    const node = document.getElementById('msg')!;
    const above = { node, rect: new DOMRect(10, -30, 100, 60) };
    const framed = { x: 10, y: -30, width: 100, height: 60 };
    expect(firstOutside([above], windowPart(framed, 800, 600))).toMatch(/^div/);
    const inside = { node, rect: new DOMRect(10, 20, 100, 60) };
    expect(firstOutside([inside], windowPart({ x: 10, y: 20, width: 100, height: 60 }, 800, 600))).toBeNull();
  });
});

describe('a case with something seen above or left of its document', () => {
  it('moves in by that much; a case inside stays where it is', async () => {
    const { shiftIn } = await import('../runtime/replica');
    expect(shiftIn({ x: 10, y: -80, width: 400, height: 250 })).toEqual({ x: 0, y: 80 });
    expect(shiftIn({ x: -5, y: 3, width: 10, height: 10 })).toEqual({ x: 5, y: 0 });
    expect(shiftIn({ x: 0, y: 0, width: 10, height: 10 })).toEqual({ x: 0, y: 0 });
  });
});

describe('a case and its window', () => {
  it('a case as tall as its window goes to its top edge; a taller one grows the window once; a small one stays', async () => {
    const { fitWindow } = await import('../runtime/replica');
    // a bar 100vh tall, moved 20 px in: up to the top, no growth
    expect(fitWindow({ x: 20, y: 20, width: 240, height: 900 }, 1440, 900)).toEqual({ x: 0, y: -20, height: 900 });
    // a page longer than the window: to the top edge too, and the window grows to it exactly (what is measured by
    // the window, a 100vh bar inside, then fits it)
    expect(fitWindow({ x: 20, y: 20, width: 1200, height: 1195 }, 1440, 900)).toEqual({ x: 0, y: -20, height: 1195 });
    // something above the document: moved in (shiftIn)
    expect(fitWindow({ x: 20, y: -80, width: 400, height: 250 }, 1440, 900)).toEqual({ x: 0, y: 80, height: 900 });
    // a button: nothing changes
    expect(fitWindow({ x: 20, y: 20, width: 100, height: 36 }, 1440, 900)).toEqual({ x: 0, y: 0, height: 900 });
  });
});

describe('out of flow, its edges', () => {
  it('a case nearly as tall as its window moves up just enough for its end to fit', async () => {
    const { fitWindow } = await import('../runtime/replica');
    // calc(100vh - 10px) at 20 px in: up 10
    expect(fitWindow({ x: 20, y: 20, width: 240, height: 890 }, 1440, 900)).toEqual({ x: 0, y: -10, height: 900 });
  });
  it('the containing block can be a transformed box, and percentages measure its padding box', () => {
    document.body.innerHTML = `<div id="cb" style="transform:translateX(0);border:10px solid #000"><div id="mid"><div id="abs" style="position:absolute"></div></div></div>`;
    Element.prototype.getBoundingClientRect = function (this: Element) { return this.id === 'cb' ? new DOMRect(0, 0, 220, 120) : new DOMRect(0, 0, 10, 10); };
    expect(containerBoxOf(document.getElementById('abs')!)).toEqual({ width: 200, height: 100 });
  });
  it('a root that clips frames only itself', () => {
    document.body.innerHTML = `<div id="clip" style="overflow:hidden"><div id="big" style="background:#000"></div></div>`;
    const sizes: Record<string, DOMRect> = { clip: new DOMRect(0, 0, 50, 50), big: new DOMRect(0, 0, 2000, 50) };
    Element.prototype.getBoundingClientRect = function (this: Element) { return sizes[this.id] || new DOMRect(0, 0, 0, 0); };
    expect(seenBox([document.getElementById('clip')!], window)).toEqual({ x: 0, y: 0, width: 50, height: 50 });
  });
});
