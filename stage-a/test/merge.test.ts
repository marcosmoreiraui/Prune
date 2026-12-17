// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { mergeOptions, typesUnread } from '../runtime/index';
import { stageAPlan } from '../runtime/variants';
import { optionsFromSource } from '../runtime/prop-options';
import { inZone, keptStyles, openZone, watchAppDom } from '../runtime/isolation';

const typed = (props: Record<string, any>) => ({ names: ['X'], branches: [], props: Object.fromEntries(Object.entries(props).map(([k, v]) => [k, { own: true, optional: true, values: [], free: [], node: false, fn: false, object: false, total: 0, ...v }])) });

describe('merging what is known about the props', () => {
  it('drops only what React and the DOM say is not a look (handlers, refs, data-*, aria-*, as/asChild): no list of names decides the rest', () => {
    const o = mergeOptions(typed({ shallow: { values: [false, true] }, linkScroll: { values: [false, true] }, tooltipSide: { values: ['top', 'left'] }, labelAlign: { values: ['left', 'right'] }, defaultChecked: { values: [false, true] }, preventCloseOnOutsideClick: { values: [false, true] }, 'data-testid': { values: ['a', 'b'] }, 'aria-pressed': { values: [false, true] }, asChild: { values: [false, true] }, refSetter: { values: ['a', 'b'] }, onPick: { values: ['a', 'b'] }, size: { values: ['sm', 'lg'] } }), {}, {}, {});
    // drawn like any design prop: what they do is seen on the page
    expect(Object.keys(o)).toEqual(['shallow', 'linkScroll', 'tooltipSide', 'labelAlign', 'defaultChecked', 'preventCloseOnOutsideClick', 'size']);
  });
  it('a type with no props of its own (a library wrapper) leaves the code and the page to speak', () => {
    const o = mergeOptions({ ...typed({ disabled: { values: [false, true] } }), props: { disabled: { own: false, optional: true, values: [false, true], free: [], node: false, fn: false, object: false, total: 2 } } }, { tone: { values: ['a', 'b'], from: 'union' } }, { size: ['sm', 'lg'] }, {});
    expect(Object.keys(o).sort()).toEqual(['size', 'tone']);
  });
  it('a type whose props come from a library (a Radix switch) is used', () => {
    const o = mergeOptions({ ...typed({}), props: { checked: { own: false, lib: '@radix-ui/react-switch', optional: true, values: [false, true], free: [], node: false, fn: false, object: false, total: 2 } } }, { tone: { values: ['a', 'b'], from: 'union' } }, {}, {});
    expect(Object.keys(o)).toEqual(['checked']);
  });
  it('a long list shows the values the app uses first', () => {
    const icons = Array.from({ length: 40 }, (_, i) => 'i' + i);
    const o = mergeOptions(typed({ icon: { values: icons, total: 40 } }), {}, { icon: ['i30', 'i7'] }, {});
    expect(o.icon.values.slice(0, 2)).toEqual(['i30', 'i7']);
    expect(o.icon.values).toHaveLength(6);
  });
});

describe('a long list from other uses', () => {
  it('shows a sample and the note says how many values are left out', () => {
    const vals = Array.from({ length: 14 }, (_, i) => 'v' + i);
    const options = mergeOptions(null, {}, { tone: vals }, {});
    const { omitted } = stageAPlan({ props: {}, options, typed: false, interactive: false, branches: [] } as any);
    expect(omitted).toContainEqual({ prop: 'tone', reason: 'sample', values: 2 });
  });
});

describe('reading on/off props from the source', () => {
  it('reads declarations, not object literals', () => {
    const o = optionsFromSource('type P = { loading?: boolean; withDot?: true }; const q = useQuery({ ssr: true, refetchOnWindowFocus: true });');
    expect(Object.keys(o).sort()).toEqual(['loading', 'withDot']);
  });
});

describe('undoing changes to the app document', () => {
  it('replicas mounting at once never undo each other in a cascade', async () => {
    const a = watchAppDom(), b = watchAppDom();
    openZone('m');
    const s1 = document.createElement('style'), s2 = document.createElement('style');
    inZone('m', () => { document.head.appendChild(s1); document.head.appendChild(s2); });
    await Promise.resolve();
    expect(a()).toBe(2);
    // b saw the same two additions, already undone: nothing comes back
    b();
    expect(document.head.querySelectorAll('style')).toHaveLength(0);
  });
});

describe('the styles a replica adds to the app', () => {
  it('leave the app\'s <head> but prune keeps their text for the replicas (a CSS-in-JS variant style)', async () => {
    keptStyles.clear();
    const undo = watchAppDom();
    openZone('m2');
    const s = document.createElement('style'); s.textContent = '.css-variant { color: purple }'; inZone('m2', () => document.head.appendChild(s));
    await Promise.resolve();
    undo();
    expect(document.head.contains(s)).toBe(false);
    expect([...keptStyles].some((t) => t.includes('.css-variant'))).toBe(true);
  });
});

describe('"No types"', () => {
  const d = (props: string[], left: string[] = []) => ({ props: Object.fromEntries(props.map((k) => [k, { own: false, node: false, fn: false, object: false, values: 0 }])), left: Object.fromEntries(left.map((k) => [k, 'html'])) });
  it('when the checker did not answer', () => expect(typesUnread({ typed: false, typesUnread: true })).toBe(true));
  it('when it answered with nothing at all', () => expect(typesUnread({ typed: false, declared: d([]) })).toBe(true));
  it('not for a component with only standard HTML props', () => {
    expect(typesUnread({ typed: false, declared: d([], ['id', 'title']) })).toBe(false);
    expect(typesUnread({ typed: false, declared: d(['disabled']) })).toBe(false);
  });
  it('not with props of its own', () => expect(typesUnread({ typed: true, declared: d(['tone']) })).toBe(false));
});

