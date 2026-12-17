// @vitest-environment jsdom
// The cut check also sees a text that
// passes the edge of the painted shape of the element that holds it (a round button with a long label), not
// only what falls outside the case's window. The shape is what is painted (fill or border, with its rounded
// corners), never a component's name or a prop.
import { afterEach, describe, expect, it } from 'vitest';
import { lengthOf, outsideShape, radiiOf, textOutsideShape } from '../runtime/replica';
import { shapeOutside } from '../runtime/index';

const realBox = Element.prototype.getBoundingClientRect;
const realRects = (Range.prototype as any).getClientRects;
afterEach(() => {
  Element.prototype.getBoundingClientRect = realBox;
  (Range.prototype as any).getClientRects = realRects;
  document.body.innerHTML = '';
});

// rounded corners as longhands: jsdom does not expand the border-radius shorthand (a browser does)
// a layout for jsdom: each element's box by id, each text's lines by its parent's id
const realFrags = Element.prototype.getClientRects;
afterEach(() => { Element.prototype.getClientRects = realFrags; });
// `frags`: the line boxes of an inline element, by id
function layout(boxes: Record<string, DOMRect>, texts: Record<string, DOMRect[]>, frags: Record<string, DOMRect[]> = {}) {
  Element.prototype.getBoundingClientRect = function (this: Element) { return boxes[this.id] || new DOMRect(0, 0, 0, 0); };
  Element.prototype.getClientRects = function (this: Element) { return (frags[this.id] || (boxes[this.id] ? [boxes[this.id]] : [])) as any; };
  (Range.prototype as any).getClientRects = function (this: Range) {
    const n = this.startContainer;
    const pe = (n.nodeType === 3 ? n.parentElement : (n as Element)) as Element | null;
    return (pe && texts[pe.id]) || [];
  };
}

describe('the painted shape of a box', () => {
  it('reads its rounded corners in px, percentages against its own size, scaled down when they overlap', () => {
    const cs = { borderTopLeftRadius: '50%', borderTopRightRadius: '50%', borderBottomRightRadius: '50%', borderBottomLeftRadius: '50%' } as CSSStyleDeclaration;
    expect(radiiOf(cs, 80, 32)).toEqual([[40, 16], [40, 16], [40, 16], [40, 16]]);
    const pill = { borderTopLeftRadius: '9999px', borderTopRightRadius: '9999px', borderBottomRightRadius: '9999px', borderBottomLeftRadius: '9999px' } as CSSStyleDeclaration;
    const r = radiiOf(pill, 100, 20);
    expect(r[0][0]).toBeCloseTo(10); expect(r[0][1]).toBeCloseTo(10);
    const square = { borderTopLeftRadius: '0px', borderTopRightRadius: '0px', borderBottomRightRadius: '0px', borderBottomLeftRadius: '0px' } as CSSStyleDeclaration;
    expect(radiiOf(square, 100, 20)).toEqual([[0, 0], [0, 0], [0, 0], [0, 0]]);
  });
  it('a text wider than its box is outside; one inside a square box is not', () => {
    const box = { x: 0, y: 0, width: 56, height: 56 };
    const none: [number, number][] = [[0, 0], [0, 0], [0, 0], [0, 0]];
    expect(outsideShape({ x: -14, y: 10, width: 84, height: 18 }, box, none)).toBe(true);
    expect(outsideShape({ x: 4, y: 10, width: 48, height: 18 }, box, none)).toBe(false);
  });
  it('a text inside the box but in its rounded corners is outside (an ellipse); the same text in a pill is not', () => {
    const box = { x: 0, y: 0, width: 154, height: 32 };
    const ellipse: [number, number][] = [[77, 16], [77, 16], [77, 16], [77, 16]];
    const text = { x: 0, y: 5, width: 154, height: 22 };
    expect(outsideShape(text, box, ellipse)).toBe(true);
    const pill: [number, number][] = [[16, 16], [16, 16], [16, 16], [16, 16]];
    expect(outsideShape({ x: 16, y: 5, width: 122, height: 22 }, box, pill)).toBe(false);
  });
});

describe('a text out of the painted shape of what holds it', () => {
  it('is found in a filled box (a round button with a label wider than it)', () => {
    document.body.innerHTML = `<div id="root"><button id="fab" style="background:#1976d2;border-top-left-radius:50%;border-top-right-radius:50%;border-bottom-right-radius:50%;border-bottom-left-radius:50%"><span id="label">New event</span></button></div>`;
    layout({ root: new DOMRect(0, 0, 56, 56), fab: new DOMRect(0, 0, 56, 56), label: new DOMRect(-14, 10, 84, 36) },
      { label: [new DOMRect(-14, 10, 84, 18), new DOMRect(-10, 28, 76, 18)] });
    const hit = textOutsideShape(Array.from(document.getElementById('root')!.childNodes));
    expect(hit && (hit.box as Element).id).toBe('fab');
  });
  it('is found by a border alone, in its rounded corners', () => {
    document.body.innerHTML = `<div id="root"><button id="circle" style="border:1px solid #d9d9d9;border-top-left-radius:50%;border-top-right-radius:50%;border-bottom-right-radius:50%;border-bottom-left-radius:50%"><span id="label">Save changes</span></button></div>`;
    layout({ circle: new DOMRect(0, 0, 154, 32), label: new DOMRect(0, 5, 154, 22) }, { label: [new DOMRect(0, 5, 154, 22)] });
    expect(textOutsideShape([document.getElementById('circle')!])).not.toBeNull();
  });
  // a box that clips: its texts never reach the rule (seenRects does not go inside it)
  it('is not found when the text fits, when nothing around it paints, or when a box between clips it', () => {
    document.body.innerHTML = `<div id="root">
      <button id="fits" style="background:#000;border-radius:4px"><span id="a">Ok</span></button>
      <label id="float"><span id="b">Name</span></label>
      <div id="card" style="background:#fff"><div id="clip" style="overflow:hidden"><span id="c">A long truncated line</span></div></div>
      <div id="clear" style="background:transparent"><span id="d">Out</span></div>
    </div>`;
    layout({ fits: new DOMRect(0, 0, 60, 32), card: new DOMRect(0, 100, 100, 40), clip: new DOMRect(0, 100, 100, 20), clear: new DOMRect(0, 200, 10, 10) },
      { a: [new DOMRect(10, 8, 30, 16)], b: [new DOMRect(0, -20, 40, 16)], c: [new DOMRect(0, 102, 300, 16)], d: [new DOMRect(0, 200, 80, 16)] });
    expect(textOutsideShape(Array.from(document.getElementById('root')!.childNodes))).toBeNull();
  });
  it('does not climb past the component: the case around it is not its shape', () => {
    document.body.innerHTML = `<div id="case" style="background:#fff"><span id="t">Wide text</span></div>`;
    layout({ case: new DOMRect(0, 0, 20, 20) }, { t: [new DOMRect(0, 0, 80, 16)] });
    expect(textOutsideShape(Array.from(document.getElementById('case')!.childNodes))).toBeNull();
  });
});

describe('the corners as a browser computes them', () => {
  const cs = (tl: string, tr: string, br: string, bl: string) => ({ borderTopLeftRadius: tl, borderTopRightRadius: tr, borderBottomRightRadius: br, borderBottomLeftRadius: bl }) as CSSStyleDeclaration;
  it('keeps the rounded top corners of a box whose bottom ones are square (a side with none shrinks nothing)', () => {
    expect(radiiOf(cs('20px', '20px', '0px', '0px'), 100, 40)).toEqual([[20, 20], [20, 20], [0, 0], [0, 0]]);
  });
  it('reads two values (across and down), percentages each against its own side, and calc()', () => {
    expect(radiiOf(cs('10px 20px', '50% 25%', '0px', '0px'), 100, 40)).toEqual([[10, 20], [50, 10], [0, 0], [0, 0]]);
    expect(lengthOf('calc(50% - 2px)', 40)).toBe(18);
    expect(lengthOf('calc(-2px + 50%)', 40)).toBe(18);
    expect(radiiOf(cs('calc(50% - 2px) calc(25% + 1px)', '0px', '0px', '0px'), 100, 40)[0]).toEqual([48, 11]);
  });
  it('shrinks all corners by the side that overflows most, not only that side', () => {
    // across: 80 + 80 on a 100 px side (0.625); down: 10 + 10 on 40 (fits)
    const r = radiiOf(cs('80px 10px', '80px 10px', '0px', '0px'), 100, 40);
    expect(r[0][0]).toBeCloseTo(50); expect(r[0][1]).toBeCloseTo(6.25);
  });
  it('counts the letters, not the font room above and below them (a filled box with line-height 1)', () => {
    const box = { x: 0, y: 0, width: 60, height: 16 };
    const none: [number, number][] = [[0, 0], [0, 0], [0, 0], [0, 0]];
    // a 16 px font: its line is 19 px tall, 1.5 px above and below the box
    expect(outsideShape({ x: 4, y: -1.5, width: 40, height: 19 }, box, none, 1.5)).toBe(false);
    expect(outsideShape({ x: 4, y: -1.5, width: 40, height: 19 }, box, none)).toBe(true);
  });
});

describe('which painted box a text is measured against', () => {
  it('the nearest one that paints, not a smaller one further up', () => {
    document.body.innerHTML = `<div id="outer" style="background:#000"><span id="inner" style="background:#fff"><b id="t">Label</b></span></div>`;
    layout({ outer: new DOMRect(0, 0, 20, 20), inner: new DOMRect(0, 0, 100, 20) }, { t: [new DOMRect(4, 2, 80, 16)] });
    expect(textOutsideShape([document.getElementById('outer')!])).toBeNull();
  });
  it('a wrapped painted inline element is its line boxes, without the corners of their union', () => {
    document.body.innerHTML = `<p id="root"><span id="pill" style="display:inline;background:#000;border-top-left-radius:10px;border-top-right-radius:10px;border-bottom-right-radius:10px;border-bottom-left-radius:10px"><i id="t">Two lines</i></span></p>`;
    layout({ pill: new DOMRect(0, 0, 100, 40) }, { t: [new DOMRect(0, 2, 100, 16), new DOMRect(0, 22, 100, 16)] },
      { pill: [new DOMRect(0, 0, 100, 20), new DOMRect(0, 20, 100, 20)] });
    expect(textOutsideShape([document.getElementById('pill')!])).toBeNull();
    layout({ pill: new DOMRect(0, 0, 100, 40) }, { t: [new DOMRect(0, 2, 130, 16)] }, { pill: [new DOMRect(0, 0, 100, 20)] });
    expect(textOutsideShape([document.getElementById('pill')!])).not.toBeNull();
  });
  it('not a text placed out of the flow with no paint of its own (its parent is not its shape)', () => {
    document.body.innerHTML = `<button id="b" style="background:#000"><span id="t" style="position:absolute">Hint</span></button>`;
    layout({ b: new DOMRect(0, 0, 40, 40) }, { t: [new DOMRect(0, -30, 80, 16)] });
    expect(textOutsideShape([document.getElementById('b')!])).toBeNull();
  });
  it('not a text under a zero-size painted element, nor under a transform that turns', () => {
    document.body.innerHTML = `<div id="root"><div id="zero" style="background:#000"><span id="t">A</span></div><div id="rot" style="background:#000;transform:matrix(0.7, 0.7, -0.7, 0.7, 0, 0)"><span id="u">B</span></div></div>`;
    layout({ zero: new DOMRect(0, 0, 0, 0), rot: new DOMRect(0, 100, 40, 40) }, { t: [new DOMRect(0, 0, 80, 16)], u: [new DOMRect(0, 100, 80, 16)] });
    expect(textOutsideShape(Array.from(document.getElementById('root')!.childNodes))).toBeNull();
  });
  it('scales the corners like the box when the box is drawn smaller than its own size (scale 0.5)', () => {
    document.body.innerHTML = `<div id="b" style="background:#000;border-top-left-radius:8px;border-top-right-radius:8px;border-bottom-right-radius:8px;border-bottom-left-radius:8px"><span id="t">Fits</span></div>`;
    const el = document.getElementById('b')!;
    Object.defineProperty(el, 'offsetWidth', { value: 100 }); Object.defineProperty(el, 'offsetHeight', { value: 40 });
    // on screen 50 x 20: corners of 4 px, not 8; the line's corner sits 1.5 px in from the left and the top,
    // inside a 4 px corner and outside an 8 px one
    layout({ b: new DOMRect(0, 0, 50, 20) }, { t: [new DOMRect(0.5, 0.5, 40, 16)] });
    expect(textOutsideShape([el])).toBeNull();
  });
});

describe('the reason the measurement writes', () => {
  it('names the text\'s element, where it is, and the painted element it passes, with its size', () => {
    document.body.innerHTML = `<button id="fab" class="round big" style="background:#000;border-top-left-radius:50%;border-top-right-radius:50%;border-bottom-right-radius:50%;border-bottom-left-radius:50%"><span id="label" class="txt">New event</span></button>`;
    layout({ fab: new DOMRect(10, 10, 56, 56) }, { label: [new DOMRect(-4, 20, 84, 18)] });
    expect(shapeOutside([document.getElementById('fab')!])).toBe('text in span.txt -14,10 84x18 outside the painted shape of button.round.big 56x56');
  });
});

describe('turned, mirrored and nested boxes', () => {
  it('does not look under the rotate property or a mirroring transform (its corners sit elsewhere)', () => {
    document.body.innerHTML = `<div id="root"><div id="rot" style="background:#000;rotate:45deg"><span id="t">A</span></div><div id="mir" style="background:#000;transform:matrix(-1, 0, 0, 1, 0, 0)"><span id="u">B</span></div></div>`;
    layout({ rot: new DOMRect(0, 0, 40, 40), mir: new DOMRect(0, 100, 40, 40) }, { t: [new DOMRect(0, 0, 80, 16)], u: [new DOMRect(0, 100, 80, 16)] });
    expect(textOutsideShape(Array.from(document.getElementById('root')!.childNodes))).toBeNull();
  });
  it('keeps the rounded corners of a painted inline element on one line', () => {
    document.body.innerHTML = `<p id="root"><span id="pill" style="display:inline;background:#000;border-top-left-radius:50%;border-top-right-radius:50%;border-bottom-right-radius:50%;border-bottom-left-radius:50%"><i id="t">Ellipse</i></span></p>`;
    // a 154 x 32 ellipse with its text as wide as it: out in the corners
    layout({ pill: new DOMRect(0, 0, 154, 32) }, { t: [new DOMRect(0, 5, 154, 22)] }, { pill: [new DOMRect(0, 0, 154, 32)] });
    expect(textOutsideShape([document.getElementById('pill')!])).not.toBeNull();
  });
  it('measures the letters at the text\'s own scale, not the painter\'s (a scaled child of an unscaled box)', () => {
    document.body.innerHTML = `<div id="b" style="background:#000"><span id="t" style="font-size:16px">Big</span></div>`;
    const t = document.getElementById('t')!;
    // drawn twice its size: its letters are 32 px on a 38 px line, 3 px of room above and below, not 11
    Object.defineProperty(t, 'offsetHeight', { value: 19 });
    layout({ b: new DOMRect(0, 0, 200, 30), t: new DOMRect(10, -4, 100, 38) }, { t: [new DOMRect(10, -4, 100, 38)] });
    expect(textOutsideShape([document.getElementById('b')!])).not.toBeNull();
  });
});
