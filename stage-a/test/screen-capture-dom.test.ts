// @vitest-environment jsdom
// The cut is drawn without touching the app's document: the library's helper iframe goes where prune puts it
// (its shadow root), and the holder chosen is the smallest ancestor that holds the whole box.
import { describe, expect, it } from 'vitest';
import { captureAround, holderOf } from '../ui/screen-capture';

const rect = (x: number, y: number, w: number, h: number) => () => ({ x, y, left: x, top: y, width: w, height: h, right: x + w, bottom: y + h, toJSON() {} }) as DOMRect;

describe('the cut and the app\'s document', () => {
  it('takes the smallest ancestor holding the box, and none when only the page does', () => {
    document.body.innerHTML = '<section id="card"><div id="row"><button id="b">Go</button></div></section>';
    const b = document.getElementById('b')!, row = document.getElementById('row')!, card = document.getElementById('card')!;
    b.getBoundingClientRect = rect(300, 300, 80, 30);
    row.getBoundingClientRect = rect(290, 295, 120, 40);
    card.getBoundingClientRect = rect(100, 100, 600, 500);
    expect(holderOf(b, { x: 250, y: 250, width: 200, height: 120 })).toBe(card);
    expect(holderOf(b, { x: 0, y: 0, width: 1280, height: 800 })).toBeNull();
  });

  it('adds nothing to the app\'s document while it tries, and leaves no helper behind', async () => {
    document.body.innerHTML = '<main><button id="b">Go</button></main>';
    const b = document.getElementById('b')!;
    b.getBoundingClientRect = rect(10, 10, 80, 30);
    const host = document.createElement('div');
    const shadow = host.attachShadow({ mode: 'open' });
    document.documentElement.appendChild(host);
    const seen: MutationRecord[] = [];
    const mo = new MutationObserver((r) => seen.push(...r));
    mo.observe(document.body, { childList: true, subtree: true, attributes: true });
    const warn = console.warn; console.warn = () => {};
    try { await captureAround(b, shadow); } finally { console.warn = warn; }
    await new Promise((r) => setTimeout(r, 0));
    mo.disconnect();
    expect(seen).toEqual([]);
    expect(shadow.querySelector('iframe')).toBeNull();
    host.remove();
  });
});
