// @vitest-environment jsdom
// Where the playground offers an icon: a use with an icon there, styles for an
// <svg> inside the component, or a type that takes an element and not text. Never by the prop's or component's name.
import * as React from 'react';
import * as ReactDOMClient from 'react-dom/client';
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { contentStart, holdsIcon, iconIndexIn, iconSignals, rootPartOf, splitSelectors, stylesExpectSvg } from '../runtime/icon-slots';
import { playCase } from '../runtime/variants';
import { fiberOfNode } from '../runtime/react-internals';

const cleanup: (() => void)[] = [];
afterEach(() => { while (cleanup.length) cleanup.pop()!(); });
const style = (css: string) => { const el = document.createElement('style'); el.textContent = css; document.head.appendChild(el); cleanup.push(() => el.remove()); };

describe('icon slots', () => {
  it('tells an icon element in a slot', () => {
    const Icon = () => null;
    const types = new Set<unknown>([Icon]);
    expect(holdsIcon(React.createElement(Icon), types)).toBe(true);
    expect(holdsIcon([React.createElement(Icon), 'Save'], types)).toBe(true);
    expect(holdsIcon([['a', React.createElement(Icon)]], types)).toBe(true);
    expect(holdsIcon('Save', types)).toBe(false);
    expect(holdsIcon(React.createElement('span'), types)).toBe(false);
    expect(holdsIcon(React.createElement(React.Fragment, null, React.createElement(Icon), 'Save'), types)).toBe(true);
  });
  it('starts a slot at the icon it already has, alone or with its text', () => {
    const A = () => null, B = () => null;
    const types = [A, B];
    expect(iconIndexIn([React.createElement(B), 'x'], types)).toBe(1);
    expect(iconIndexIn('x', types)).toBe(-1);
    expect(contentStart(React.createElement(B), types)).toEqual({ mode: 'icon', icon: 1 });
    expect(contentStart([React.createElement(A), 'Download'], types)).toEqual({ mode: 'iconText', icon: 0 });
    expect(contentStart('Download', types)).toEqual({ mode: 'text', icon: 0 });
    // a number is drawn as text: an icon with a count is not an icon alone
    expect(contentStart([React.createElement(A), 3], types)).toEqual({ mode: 'iconText', icon: 0 });
    expect(contentStart(React.createElement(React.Fragment, null, React.createElement(A), 0), types)).toEqual({ mode: 'iconText', icon: 0 });
    expect(contentStart(React.createElement(React.Fragment, null, React.createElement(A), 'Save'), types)).toEqual({ mode: 'iconText', icon: 0 });
  });
  it("reads the part of a selector that is the component's root", () => {
    expect(rootPartOf('.btn svg')).toBe('.btn');
    expect(rootPartOf('.btn > svg:not([class*=size-])')).toBe('.btn');
    expect(rootPartOf('.has-\\[\\>svg\\]\\:px-3:has(> svg)')).toBe('.has-\\[\\>svg\\]\\:px-3');
    expect(rootPartOf('.\\[\\&_svg\\]\\:size-4 svg')).toBe('.\\[\\&_svg\\]\\:size-4');
    // `svg` inside a class name or alone is not a rule for an svg inside something
    expect(rootPartOf('.icon-svg')).toBeNull();
    expect(rootPartOf('svg')).toBeNull();
    // a rule for something else when the element has an svg; parentheses inside :has(); a state; a reset
    expect(rootPartOf('.group:has(svg) .label')).toBeNull();
    expect(rootPartOf('.x:has(> svg:not(.y))')).toBe('.x');
    expect(rootPartOf('.btn:hover svg')).toBe('.btn');
    expect(rootPartOf('* svg')).toBeNull();
    expect(rootPartOf('button svg')).toBeNull();
    expect(splitSelectors('.a :is(svg, img), .b svg')).toEqual(['.a :is(svg, img)', '.b svg']);
  });
  it('resolves nested rules, with and without &, and with a list of parents', () => {
    const root = document.createElement('button'); root.className = 'btn';
    const doc = (rules: any[]) => ({ styleSheets: [{ cssRules: rules }] }) as any;
    expect(stylesExpectSvg(root, doc([{ selectorText: '.btn', cssRules: [{ selectorText: '& svg' }] }]))).toBe(true);
    expect(stylesExpectSvg(root, doc([{ selectorText: '.btn', cssRules: [{ selectorText: '> svg' }] }]))).toBe(true);
    expect(stylesExpectSvg(root, doc([{ selectorText: '.card, .btn', cssRules: [{ selectorText: '& svg' }] }]))).toBe(true);
    expect(stylesExpectSvg(root, doc([{ selectorText: '.card', cssRules: [{ selectorText: '& svg' }] }]))).toBe(false);
    // an escaped & in a class name is not the parent
    expect(stylesExpectSvg(root, doc([{ selectorText: '.card', cssRules: [{ selectorText: '.\\[\\&_svg\\]\\:x' }] }]))).toBe(false);
  });
  it("puts a node prop's icon pick on the main example", () => {
    const icon = React.createElement('svg', { key: 'prune-icon' });
    const m: any = { id: 'np', props: {}, options: {}, branches: [], play: [{ prop: 'start', kind: 'slot', values: ['x', undefined], current: 1 }] };
    expect(playCase(m, { start: 2 }, {}, [icon])!.variant.at!.fn(undefined)).toBe(icon);
    // an icon the page no longer has: nothing set
    expect(playCase(m, { start: 3 }, {}, [icon])!.variant.at).toBeUndefined();
  });
  it('finds styles for an svg inside the root, nested rules included', () => {
    const a = document.createElement('button'); a.className = 'btn'; document.body.appendChild(a); cleanup.push(() => a.remove());
    const b = document.createElement('div'); b.className = 'card'; document.body.appendChild(b); cleanup.push(() => b.remove());
    style('.card h3 { color: red } .card .svg-free { color: blue }');
    expect(stylesExpectSvg(a)).toBe(false);
    style('@media (min-width: 1px) { .btn svg { width: 16px } }');
    expect(stylesExpectSvg(a)).toBe(true);
    expect(stylesExpectSvg(b)).toBe(false);
  });
  it('says which slots of a use take an icon, and why', async () => {
    const Icon = () => React.createElement('svg', { width: 16, height: 16 });
    const Button = (p: any) => React.createElement('button', { className: 'b' }, p.start, p.children);
    const Card = (p: any) => React.createElement('div', { className: 'c' }, React.createElement('h3', null, p.title), p.children);
    const App = () => React.createElement('div', null,
      React.createElement(Button, { id: 'one' }, 'Save'),
      React.createElement(Button, { start: React.createElement(Icon) }, React.createElement(Icon), 'Add'),
      React.createElement(Card, { id: 'card', title: 'Title' }, 'Body'));
    const el = document.createElement('div'); document.body.appendChild(el);
    const root = ReactDOMClient.createRoot(el);
    await act(async () => { root.render(React.createElement(App)); });
    cleanup.push(() => { root.unmount(); el.remove(); });
    const fiberOf = (sel: string, type: any) => { let f: any = fiberOfNode(el.querySelector(sel)); while (f && f.elementType !== type) f = f.return; return f; };
    const types = new Set<unknown>([Icon]);
    const btn = fiberOf('button', Button);
    const m: any = { fiber: btn, elementType: Button, props: btn.memoizedProps, options: {} };
    // another Button has an icon in its children and in `start`: use
    expect(iconSignals(m, ['children', 'start'], types)).toEqual({ children: ['use'], start: ['use'] });
    const card = fiberOf('.c', Card);
    const c: any = { fiber: card, elementType: Card, props: card.memoizedProps, options: { title: { node: true, accepts: 'text', values: [], from: 'type' }, media: { node: true, accepts: 'element', values: [], from: 'type' } } };
    // no use, no styles: only a prop typed as an element gets it
    expect(iconSignals(c, ['children', 'title', 'media'], types)).toEqual({ children: [], title: [], media: ['type'] });
    // the styles speak for its children, not for a title drawn elsewhere
    style('.c > svg { margin: 4px }');
    expect(iconSignals(c, ['children', 'title'], types)).toEqual({ children: ['styles'], title: [] });
  });
});
