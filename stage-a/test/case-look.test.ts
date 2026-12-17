// @vitest-environment jsdom
// Whether a case looks another way after a change.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { another, apart, changed, marksOf, states } from '../runtime/case-look';
import type { Mark } from '../runtime/case-look';

const page: Mark[] = [['title', 0, 0, 100, 20], ['clock', 0, 20, 100, 20], ['button', 0, 40, 100, 20]];
const but = (i: number, m: Partial<Record<number, string | number | null>>): Mark[] => page.map((x, j) => (j === i ? x.map((v, k) => (k in m ? m[k] : v)) as Mark : x));

describe('what a case looks like, before and after', () => {
  it('the same things in the same places are the same, up to a pixel', () => {
    expect(changed(page, page)).toBe(false);
    expect(changed(page, but(0, { 1: 0.6 }))).toBe(false);
    expect(changed(page, but(0, { 1: 1 }))).toBe(true);
  });

  it('another look, another size, one more or one less: changed', () => {
    expect(changed(page, but(2, { 0: 'red button' }))).toBe(true);
    expect(changed(page, but(2, { 4: 44 }))).toBe(true);
    expect(changed(page, page.slice(1))).toBe(true);
  });

  it('what is not the same in two drawings of the same code says nothing; the rest still does', () => {
    const again = but(1, { 0: 'later' }), after = but(1, { 0: 'later still' });
    expect(changed(page, after, again)).toBe(false);
    expect(changed(page, after.map((m, i) => (i === 2 ? ['red button', 0, 40, 100, 20] : m)) as Mark[], again)).toBe(true);
  });

  it('what moves by itself is left out', () => {
    expect([...apart(page, but(1, { 0: null }))!]).toEqual([]);
  });
});

describe('what is read of a page', () => {
  afterEach(() => { document.body.innerHTML = ''; vi.restoreAllMocks(); });
  const read = (html: string) => {
    const r = () => new DOMRect(0, 0, 10, 10);
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(r); Range.prototype.getBoundingClientRect = r;
    document.body.innerHTML = html; return marksOf(document);
  };
  const same = (a: string, b: string) => !changed(read(a), read(b));
  const bg = 'style="background-color: red"';

  it('code written another way that paints the same is the same', () => {
    expect(same(`<div ${bg}>Hi</div>`, `<section ${bg}>Hi</section>`)).toBe(true);
    expect(same(`<button ${bg}>Hi</button>`, `<button type="button" ${bg}>Hi</button>`)).toBe(true);
    expect(same(`<a href="/a" ${bg}>Hi</a>`, `<a href="/b" ${bg}>Hi</a>`)).toBe(true);
    const whole = read('<p>Total: 3</p>'); const p = document.querySelector('p')!; p.textContent = 'Total: '; p.append('3');
    expect(p.childNodes).toHaveLength(2); expect(changed(whole, marksOf(document))).toBe(false);
  });

  it('another text, colour, picture or fit is not', () => {
    expect(same('<p>Hi</p>', '<p>Ho</p>')).toBe(false);
    expect(same('<p>Hi</p>', '<p style="color: red">Hi</p>')).toBe(false);
    expect(same('<img src="/a.png">', '<img src="/b.png">')).toBe(false);
    expect(same('<img src="/a.png" style="object-fit: cover">', '<img src="/a.png" style="object-fit: contain">')).toBe(false);
    expect(same('<p>Hi</p>', '<p style="text-shadow: 1px 1px red">Hi</p>')).toBe(false);
  });

  it('no text of the app is in it', () => { expect(JSON.stringify(read('<p>Secret name</p>'))).not.toContain('Secret'); });
});

describe('a case watched from its start, before and after', () => {
  const T: Mark = ['title', 0, 0, 100, 20], late: Mark = ['late', 0, 20, 100, 20], notice: Mark = ['sent', 0, 40, 100, 20];
  const run = (...l: [Mark[], number][]) => states(l.flatMap(([m, n]) => Array.from({ length: n }, () => m)), 4);

  it('what comes late, sooner or later, is not a change', () => {
    expect(another(run([[T], 4], [[T, late], 20]), run([[T], 1], [[T, late], 23]))).toBe(false);
    expect(another(run([[T, late], 24]), run([[T], 3], [[T, late], 21]))).toBe(false);
  });
  it('nor is a notice that goes', () => { expect(another(run([[T, notice], 20], [[T], 4]), run([[T, notice], 18], [[T], 6]))).toBe(false); });
  it('a change in what comes late, or in a notice that goes, is', () => {
    const other: Mark = ['late 2', 0, 20, 100, 20], gone: Mark = ['sent 2', 0, 40, 100, 20];
    expect(another(run([[T], 3], [[T, late], 21]), run([[T], 3], [[T, other], 21]))).toBe(true);
    expect(another(run([[T, notice], 20], [[T], 4]), run([[T, gone], 20], [[T], 4]))).toBe(true);
    expect(another(run([[T], 24]), run([[T], 3], [[T, late], 21]))).toBe(true);
  });
  it('what moves all the time says nothing, and the rest still does', () => {
    const spin = (from: number, t: Mark = T) => states(Array.from({ length: 24 }, (_, i): Mark[] => [t, ['spin' + (from + i), 0, 20, 10, 10]]), 4);
    expect(another(spin(0), spin(100))).toBe(false);
    expect(another(spin(0), spin(100, ['title 2', 0, 0, 100, 20]))).toBe(true);
  });
  it('what is never the same twice says nothing either', () => {
    const r = (n: number) => run([[T, ['r' + n, 0, 20, 10, 10]], 24]);
    expect(another(r(1), r(2))).toBe(true);
    expect(another(r(1), r(2), r(3))).toBe(false);
  });
  it('with nothing that stayed there is no answer', () => {
    const x = states(Array.from({ length: 6 }, (_, i) => Array.from({ length: i + 1 }, () => T)), 4);
    expect(another(x, x)).toBe(null);
  });
});
