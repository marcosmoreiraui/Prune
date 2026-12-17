// @vitest-environment jsdom
// The copy of a <style> into a replica's document: the CSSOM is read for rules a CSS-in-JS library inserted
// with insertRule (not in the element's text), but the browser serialises a shorthand that holds a var()
// (`font: 500 9.5px/1 var(--font-mono)`) as empty longhands, which the copy then drops. When the text has
// every rule the sheet has, the text is copied as written.
import { afterEach, describe, expect, it } from 'vitest';
import { sheetText } from '../runtime/replica';

const style = (text: string, rules: string[]) => {
  const el = document.createElement('style');
  el.textContent = text;
  Object.defineProperty(el, 'sheet', { configurable: true, value: { cssRules: rules.map((cssText) => ({ cssText })) } });
  return el;
};
// a browser's parser, for the count of rules in a text (jsdom has no constructable sheets)
const G = globalThis as any;
const real = G.CSSStyleSheet;
afterEach(() => { G.CSSStyleSheet = real; });
// like a browser, a constructed sheet ignores `@import` (not allowed there)
const parser = () => { G.CSSStyleSheet = class { cssRules: unknown[] = []; replaceSync(t: string) { this.cssRules = t.replace(/@import[^;]*;/g, '').split('}').filter((x) => x.trim()); } }; };

describe('the text of a <style> copied into a replica', () => {
  it('is the text as written when the text has every rule of the sheet (a var() inside a shorthand survives)', () => {
    parser();
    const el = style('.idx { font: 500 9.5px/1 var(--font-mono); }', ['.idx { font-style: ; font-weight: ; }']);
    expect(sheetText(el)).toContain('var(--font-mono)');
  });
  it('is the rules of the sheet when a library inserted rules the text does not have', () => {
    parser();
    const el = style('', ['.a { color: red; }', '.b { color: blue; }']);
    expect(sheetText(el)).toBe('.a { color: red; }\n.b { color: blue; }');
    const mixed = style('.a { color: red; }', ['.a { color: red; }', '.b { color: blue; }']);
    expect(sheetText(mixed)).toContain('.b');
  });
  it('is the text as written when it starts with an `@import` (a constructed sheet does not count those)', () => {
    parser();
    const el = style('@import url(fonts.css);\n.idx { font: 500 9.5px/1 var(--font-mono); }', ['@import url("fonts.css");', '.idx { font-style: ; font-weight: ; }']);
    (el.sheet as any).cssRules[0].type = 3;
    expect(sheetText(el)).toContain('var(--font-mono)');
  });
});
