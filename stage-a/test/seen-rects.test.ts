// @vitest-environment jsdom
// What is seen of a case, shared by the width a wider variant grows to and the measurement of what is cut:
// texts and boxes that paint; not what is invisible, a fieldset's box, or what an element clips.
import { afterEach, describe, expect, it } from 'vitest';
import { seenRects } from '../runtime/replica';

const real = Element.prototype.getBoundingClientRect;
afterEach(() => { Element.prototype.getBoundingClientRect = real; document.body.innerHTML = ''; });

describe('what is seen of a case', () => {
  it('is the boxes that paint, not the invisible ones, a fieldset, or what a clipping box holds', () => {
    Element.prototype.getBoundingClientRect = function () { return new DOMRect(0, 0, 10, 10); };
    document.body.innerHTML = `<div id="root">
      <div id="fill" style="background:#000"></div>
      <div id="clear"></div>
      <div id="ghost" style="background:#000;opacity:0"><i id="in-ghost" style="background:#000"></i></div>
      <div id="hidden" style="background:#000;visibility:hidden"></div>
      <fieldset id="fs" style="border:1px solid #000"></fieldset>
      <fieldset id="fs-clip" style="border:1px solid #000;overflow:hidden"></fieldset>
      <div id="clip" style="overflow:hidden"><b id="in-clip" style="background:#000"></b></div>
      <span data-prune-sibling="" style="background:#000"></span>
      <div id="hidden-clip" style="overflow:hidden;visibility:hidden"></div>
    </div>`;
    const ids = seenRects(document.getElementById('root')!).map((x) => (x.node as Element).id);
    expect(ids).toEqual(['fill', 'clip']);
  });
  it('counts a text only when its element is seen (a floating label hidden until it floats)', () => {
    document.body.innerHTML = `<div id="root"><label id="hid" style="visibility:hidden">Name</label><label id="shown">Mail</label></div>`;
    const r = document.createRange();
    const realRects = (r as any).getClientRects;
    (Range.prototype as any).getClientRects = function (this: Range) { return [new DOMRect(0, 0, 10, 10)]; };
    try {
      const seen = seenRects(document.getElementById('root')!).map((x) => (x.node as Node).parentElement!.id);
      expect(seen).toEqual(['shown']);
    } finally { (Range.prototype as any).getClientRects = realRects; }
  });
});
