// @vitest-environment jsdom
// An element of the page drawn over the component (a floating button of the app) shows in the original
// screenshot and not in the replica's. The measurement finds it by structure and leaves its box out.
import { describe, expect, it } from 'vitest';
import { coveringBoxes } from '../runtime/index';

describe('boxes drawn over the component', () => {
  it('finds an element apart from the component on top of it, not the component or its ancestors', () => {
    const page = document.createElement('main'); document.body.appendChild(page);
    const comp = document.createElement('section'); page.appendChild(comp);
    const inner = document.createElement('span'); comp.appendChild(inner);
    const fab = document.createElement('div'); document.body.appendChild(fab);
    const btn = document.createElement('button'); fab.appendChild(btn);
    fab.getBoundingClientRect = () => ({ left: 0, top: 900, width: 1440, height: 0 } as DOMRect);
    btn.getBoundingClientRect = () => ({ left: 40, top: 40, width: 20, height: 20 } as DOMRect);
    (document as any).elementFromPoint = (x: number, y: number) => (x >= 40 && x < 60 && y >= 40 && y < 60 ? btn : x < 20 ? page : inner);
    const out = coveringBoxes([comp], [{ x: 0, y: 0, width: 80, height: 80 }]);
    expect(out).toEqual([{ tag: 'button', x: 40, y: 40, width: 20, height: 20 }]);
  });
});
