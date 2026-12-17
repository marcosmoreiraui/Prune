// @vitest-environment jsdom
// Pointing at an element and finding it again, the same on the app, a component's page and a case.
import { afterEach, describe, expect, it } from 'vitest';
import { findBy, selectorOf } from '../runtime/element';
import { offAt, pointedAt } from '../runtime/hit';
import { appElementAt } from '../ui/screen-target';
import { cleanSelector } from '../server/server.mjs';

afterEach(() => { document.body.innerHTML = ''; delete (document as any).elementFromPoint; });

describe('an element and its selector', () => {
  it('goes from the document to the element and back', () => {
    document.body.innerHTML = '<div><p>a</p><p>b</p></div>';
    const p = document.querySelectorAll('p')[1];
    expect(selectorOf(p)).toBe('body > div > p:nth-of-type(2)');
    expect(findBy(document, selectorOf(p))).toBe(p);
    expect(findBy(document, selectorOf(document.body))).toBe(document.body);
  });
  it('one the server cut finds nothing, never another element', () => {
    const deep = (n: number) => { let top = document.createElement('section'); const first = top; for (let i = 0; i < n; i++) { top.append(document.createElement('div')); const d = document.createElement('div'); top.append(d); top = d; } return { first, last: top }; };
    const a = deep(60), b = deep(60); document.body.append(a.first, b.first);
    const whole = selectorOf(b.last), cut = cleanSelector(whole);
    expect(whole.length).toBeGreaterThan(1024); expect(cut.length).toBeLessThanOrEqual(1024);
    const other = document.querySelector(cut); expect(other).not.toBeNull(); expect(other).not.toBe(b.last);
    expect(findBy(document, cut)).toBeNull(); expect(findBy(document, whole)).toBe(b.last);
  });
  it('a disabled button that takes no pointer is picked, not the box around it', () => {
    document.body.innerHTML = '<div><button disabled>Pay</button></div>';
    const box = document.querySelector('div')!, b = document.querySelector('button')!;
    b.style.pointerEvents = 'none';
    b.getBoundingClientRect = () => ({ left: 10, top: 10, right: 50, bottom: 30, width: 40, height: 20 }) as DOMRect;
    (document as any).elementFromPoint = () => box;
    (document as any).elementsFromPoint = () => [box, document.body];
    // in a case and on a component's page, and on the app's screen
    for (const at of [pointedAt(document, 20, 20), appElementAt(20, 20)]) expect(at).toBe(b);
    for (const at of [pointedAt(document, 5, 5), appElementAt(5, 5)]) expect(at).toBe(box);
    delete (document as any).elementsFromPoint;
  });
});

describe('a control that is off and out of sight', () => {
  it('cut by a list that scrolls is not picked', () => {
    document.body.innerHTML = '<div id="out"><div id="list" style="overflow-x:hidden;overflow-y:hidden"><button disabled>x</button></div></div>';
    const at = (s: string, r: [number, number, number, number]) => { const e = document.querySelector(s)!; e.getBoundingClientRect = () => ({ left: r[0], top: r[1], right: r[2], bottom: r[3] }) as DOMRect; return e; };
    const out = at('#out', [0, 0, 100, 100]); at('#list', [0, 50, 100, 100]); const b = at('button', [0, 20, 100, 70]);
    expect(offAt(out, 10, 30)).toBe(out);
    expect(offAt(out, 10, 60)).toBe(b);
    // placed out of the list, it is not cut by it
    (b as HTMLElement).style.position = 'fixed'; expect(offAt(out, 10, 30)).toBe(b);
    (b as HTMLElement).style.position = 'absolute'; expect(offAt(out, 10, 30)).toBe(b);
  });
});
