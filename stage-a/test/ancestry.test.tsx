// @vitest-environment jsdom
// The page's selectors reach a component from outside: a rule on the parent's class
// (`.space-y-4 > :not(:last-child)` gives a form item its margin) or code that looks up (Radix's Switch
// adds a hidden input only inside a <form>). The capture keeps what is around the component so the
// replica can rebuild it: ancestors, the parent's attributes and the siblings' tags.
import { describe, expect, it } from 'vitest';
import { ancestryOf } from '../runtime/capture';

describe('what is around a component', () => {
  it('keeps the parent, the siblings before and after, and the ancestors outermost first', () => {
    document.body.innerHTML = '<main class="dark" id="m" style="color:red"><form class="space-y-4" data-state="open" onclick="x()"><label></label><div id="c1"></div>text<div id="c2"></div><p></p><span style="position:absolute"></span><button></button></form></main>';
    const nodes = [document.getElementById('c1')!, document.getElementById('c1')!.nextSibling!, document.getElementById('c2')!];
    const a = ancestryOf(nodes);
    expect(a).toMatchObject({ parent: { tag: 'form', attrs: { class: 'space-y-4', 'data-state': 'open' } }, flow: true, above: [{ tag: 'main', attrs: { class: 'dark' } }] });
    expect(a.before.map((x) => x.tag)).toEqual(['label']);
    expect(a.after.map((x) => x.tag)).toEqual(['p', 'button']);
    expect(a.before[0].display).toBe('inline-block');
  });

  it('has nothing to rebuild for a component placed right in the body', () => {
    document.body.innerHTML = '<div id="c"></div>';
    expect(ancestryOf([document.getElementById('c')!]).parent).toBeNull();
  });
});
