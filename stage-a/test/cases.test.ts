import { describe, expect, it } from 'vitest';
import { fitBranch, leftOut, MAX_CASES, stageA, stageAPlan } from '../runtime/variants';
import { defaultIndex, indexByName, isOwnFrame, REACT_RUNTIME } from '../runtime/gate';
import { pageFooter, exampleNotes, typesNote } from '../canvas/notes';
const leftNotes = (xs: Parameters<typeof pageFooter>[0]) => pageFooter(xs).map((l) => (l.name ? l.name + ': ' + l.text : l.text));
import { mergeOptions } from '../runtime/index';

// a Badge-like moment: an icon passed, a dot allowed only without it
const m: any = {
  props: { startIcon: 'clock', label: 'x' }, typed: true, interactive: false,
  options: {
    variant: { values: ['default', 'red'], def: 'default', from: 'type' },
    startIcon: { values: ['clock', 'plus'], from: 'type', total: 156 },
    withDot: { values: [true], from: 'type' },
    rounded: { values: [false, true], from: 'type' },
    customDot: { values: [], node: true, from: 'type', sample: { $$typeof: Symbol.for('react.element') } },
    customIcon: { values: [], node: true, from: 'type' },
  },
  branches: [{ never: ['withDot'], required: [] }, { never: ['startIcon'], required: [] }, { never: ['startIcon', 'withDot'], required: [] }],
};

describe('cases from the props type', () => {
  const cases = stageA(m);
  const ids = cases.map((c) => c.id);
  it('has a section for every prop', () => {
    for (const s of ['prop:variant', 'prop:startIcon', 'flags', 'slots']) expect(cases.some((c) => c.place.section === s), s).toBe(true);
    expect(cases.filter((c) => c.place.section === 'flags').map((c) => c.place.col.prop).sort()).toEqual(['rounded', 'withDot']);
  });
  it('turns the dot on by clearing the icon (the type forbids both)', () => {
    const dot = cases.find((c) => c.id === 'prop-withDot')!;
    expect(dot.at!.fn(undefined)).toBe(true);
    expect(dot.more!.map((x) => x.path[0])).toEqual(['startIcon']);
  });
  it('an on/off prop is one frame: the other value (the value as rendered is the reference)', () => {
    expect(ids.filter((x) => x.startsWith('prop-rounded'))).toEqual(['prop-rounded']);
    expect(cases.find((c) => c.id === 'prop-rounded')!.place.col.key).toBe('battery.on');
  });
  it('a slot gets a case with what another use passes, else with the page\'s own sample for what its type accepts', () => {
    expect(ids).toContain('node-customDot');
    expect(cases.find((c) => c.id === 'node-customDot')!.place.col.key).toBe('battery.set');
    // a slot whose type takes neither text nor one element: no sample, no case
    expect(ids).not.toContain('node-customIcon');
  });
  it('adds no states or disabled to something that is not a control', () => {
    expect(ids.some((x) => /hover|pressed|focus|disabled|loading/.test(x))).toBe(false);
  });
  it('puts the main prop in one row when there are no states to cross', () => {
    expect(cases.filter((c) => c.place.section === 'prop:variant').every((c) => c.place.row === undefined)).toBe(true);
  });
});

describe('an on/off prop started by the use in React\'s uncontrolled form', () => {
  it('the case is the other value of the default, with the start left out (every other case starts from the default)', () => {
    // the other cases are all off and this one is
    // the only one on
    const sw: any = { props: { defaultChecked: true }, typed: true, interactive: false, branches: [],
      options: { checked: { values: [false, true], from: 'type' }, defaultChecked: { values: [false, true], from: 'type' } } };
    const c = stageA(sw).find((x) => x.id === 'prop-checked')!;
    expect(c.at!.fn(undefined)).toBe(true);
    expect(c.place.col.key).toBe('battery.on');
    expect((c.more || []).some((x) => x.path[0] === 'defaultChecked' && x.fn(true) === undefined)).toBe(true);
  });
});

describe('the uncontrolled form of a prop the page varies', () => {
  const sw: any = { props: { defaultChecked: true, size: 'small' }, typed: true, interactive: false, branches: [],
    options: { checked: { values: [false, true], from: 'type' }, defaultChecked: { values: [false, true], from: 'type' }, size: { values: ['small', 'default'], from: 'type', def: 'default' } } };
  const { cases, omitted } = stageAPlan(sw);
  it('has no case of its own: it is the same look, set once, and is named with its prop', () => {
    expect(cases.some((c) => c.id === 'prop-defaultChecked')).toBe(false);
    expect(omitted).toContainEqual({ prop: 'defaultChecked', other: 'checked', reason: 'starting' });
    // no line for it on the page: nothing to do with it there
    expect(leftNotes(omitted).some((l) => /defaultChecked/.test(l))).toBe(false);
  });
  it('goes back to its default with its prop: a Switch started on with it is drawn like one passed `checked`', () => {
    // also when the type reader gives no `defaultChecked` of its own (only `checked`)
    const noStart: any = { ...sw, options: { checked: sw.options.checked, size: sw.options.size } };
    const small = stageAPlan(noStart).cases.find((c) => c.id === 'opt-size-default')!;
    expect([small.at!, ...(small.more || [])].some((c) => c.path[0] === 'defaultChecked' && c.fn(true) === undefined)).toBe(true);
    // the on/off case of its prop leaves it out once, not twice
    const off = cases.find((c) => c.id === 'prop-checked')!;
    expect([off.at!, ...(off.more || [])].filter((c) => c.path[0] === 'defaultChecked')).toHaveLength(1);
  });
  it('without the types, the pair is read from what the use passes', () => {
    const raw: any = { props: { checked: false, defaultChecked: true }, typed: false, interactive: false, branches: [], options: {} };
    const { cases: cs, omitted: om } = stageAPlan(raw);
    expect(cs.some((c) => c.id === 'prop-defaultChecked')).toBe(false);
    expect(om).toContainEqual({ prop: 'defaultChecked', other: 'checked', reason: 'starting' });
  });
  it('not when its prop has no case the type admits: then the start is what the page varies', () => {
    const br: any = { props: { defaultChecked: true }, typed: true, interactive: false,
      options: { checked: { values: [false, true], from: 'type' }, defaultChecked: { values: [false, true], from: 'type' } },
      branches: [{ never: [], required: ['checked', 'onChange'], only: {} }, { never: ['checked'], required: [], only: {} }] };
    const { cases: cs, omitted: om } = stageAPlan(br);
    expect(om.some((x) => x.reason === 'starting')).toBe(false);
    expect(cs.some((c) => c.id === 'prop-defaultChecked')).toBe(true);
  });
  it('a start the use passes as undefined is paired by its type', () => {
    const un: any = { props: { defaultChecked: undefined }, typed: true, interactive: false, branches: [],
      options: { checked: { values: [false, true], from: 'type' }, defaultChecked: { values: [false, true], from: 'type' } } };
    const ids = stageAPlan(un).cases.map((c) => c.id);
    expect(ids).toContain('prop-checked');
    expect(ids).not.toContain('prop-defaultChecked');
  });
  it('only with the same kind of value: a `defaultSize` number is not the start of a `size` list', () => {
    const sz: any = { props: { defaultSize: 30, size: 'lg' }, typed: true, interactive: false, branches: [],
      options: { size: { values: ['sm', 'lg'], from: 'type' }, tone: { values: ['a', 'b'], from: 'type' } } };
    const { cases: cs, omitted: om } = stageAPlan(sz);
    expect(om.some((x) => x.reason === 'starting')).toBe(false);
    const a = cs.find((c) => c.id === 'opt-tone-a')!;
    expect([a.at!, ...(a.more || [])].some((c) => c.path[0] === 'defaultSize')).toBe(false);
  });
  it('alone (no `checked` to pair with) it is an on/off prop like any other', () => {
    const only: any = { ...sw, options: { defaultChecked: { values: [false, true], from: 'type' } } };
    expect(stageAPlan(only).cases.some((c) => c.id === 'prop-defaultChecked')).toBe(true);
  });
});

describe('props a list of names used to hide: drawn, decided by what is seen', () => {
  it('a prop named like an alignment or a placement gets its block, like any design prop', () => {
    // the whole way, from what the type reader says
    const t = (values: unknown[]) => ({ own: true, optional: true, values, free: [], node: false, fn: false, object: false, total: values.length });
    const form: any = { props: {}, typed: true, interactive: false, branches: [], options: mergeOptions({ names: ['Form'], branches: [], props: { labelAlign: t(['left', 'right']), autoFocus: t([false, true]) } } as any, {}, {}, {}) };
    const ids = stageAPlan(form).cases.map((c) => c.id);
    expect(ids).toContain('opt-labelAlign-left');
    expect(ids).toContain('prop-autoFocus');
  });
  it('functions and the props that change which element is drawn stay "Behavior only"', () => {
    const kinds = (o: object) => ({ own: true, node: false, fn: false, object: false, values: 0, ...o });
    const m: any = { props: {}, typed: true, interactive: false, branches: [], options: {},
      declared: { props: { asChild: kinds({ values: 2 }), render: kinds({ fn: true }), onChange: kinds({ fn: true }), sideOffset: kinds({}) }, left: {} } };
    const why = Object.fromEntries(stageAPlan(m).omitted.map((x) => [x.prop, x.reason]));
    expect(why).toEqual({ asChild: 'behaviour', render: 'behaviour', onChange: 'behaviour', sideOffset: 'unvaried' });
  });
});

describe('a design prop that only shows with an on/off prop on (m.needs, found by what is seen)', () => {
  it('turns that prop on in every value case, and says so beside the block title', () => {
    const btn: any = { props: {}, typed: true, interactive: false, branches: [], needs: { loadingPosition: { prop: 'loading', value: true } },
      options: { loadingPosition: { values: ['start', 'center', 'end'], from: 'type' }, loading: { values: [false, true], from: 'type' } } };
    const cs = stageA(btn).filter((c) => c.id.startsWith('opt-loadingPosition-'));
    expect(cs).toHaveLength(3);
    for (const c of cs) expect((c.more || []).some((x) => x.path[0] === 'loading' && x.fn(undefined) === true)).toBe(true);
    // the title is the prop alone; what it needs on is said small beside it (no «(with …)» in a title)
    expect(cs[0].place.title).toEqual({ text: 'loadingPosition' });
    expect((cs[0].place as any).aside).toEqual({ key: 'battery.withNeed', vars: { need: 'loading' } });
    // and in the cross with it
    const two: any = { ...btn, options: { color: { values: ['a', 'b'], from: 'type' }, ...btn.options } };
    const xs = stageA(two).filter((c) => c.place.section.startsWith('cross:'));
    expect(xs.length).toBeGreaterThan(1);
    for (const c of xs) expect((c.more || []).some((x) => x.path[0] === 'loading' && x.fn(undefined) === true)).toBe(true);
  });
});

describe('a design prop that only shows with another design prop at a value (m.needs)', () => {
  it('sets that value in every case of it, the states too, and says so beside the block title', () => {
    const btn: any = { props: {}, typed: true, interactive: true, branches: [], needs: { color: { prop: 'variant', value: 'solid' } },
      options: { color: { values: ['primary', 'danger'], from: 'type' }, variant: { values: ['outlined', 'solid'], from: 'type', def: 'outlined' }, disabled: { values: [false, true], from: 'type' } } };
    const cs = stageA(btn).filter((c) => c.id.startsWith('opt-color-'));
    expect(cs.length).toBeGreaterThan(2);
    for (const c of cs) expect([c.at, ...(c.more || [])].some((x) => x && x.path[0] === 'variant' && x.fn(undefined) === 'solid')).toBe(true);
    expect(cs[0].place.title).toEqual({ text: 'color' });
    expect((cs[0].place as any).aside).toEqual({ key: 'battery.withNeedValue', vars: { need: 'variant', value: 'solid' } });
  });
});

describe('a design prop that only shows with a slot filled (m.needs with another use\'s sample)', () => {
  it('fills the slot in every case of it and names the slot, not its content, beside the block title', () => {
    const icon = { $$typeof: Symbol.for('react.element'), type: 'svg', props: {} };
    const btn: any = { props: {}, typed: true, interactive: false, branches: [], needs: { iconPosition: { prop: 'icon', value: icon } },
      options: { iconPosition: { values: ['start', 'end'], from: 'type' }, icon: { values: [], from: 'type', node: true, sample: icon } } };
    const cs = stageA(btn).filter((c) => c.id.startsWith('opt-iconPosition-'));
    expect(cs).toHaveLength(2);
    for (const c of cs) expect((c.more || []).some((x) => x.path[0] === 'icon' && x.fn(undefined) === icon)).toBe(true);
    expect(cs[0].place.title).toEqual({ text: 'iconPosition' });
    expect((cs[0].place as any).aside).toEqual({ key: 'battery.withNeed', vars: { need: 'icon' } });
  });
});

describe('a design prop whose values all look the same, with nothing that makes them differ (m.silent)', () => {
  it('keeps its block: the designer sees them even when they look the same', () => {
    const btn: any = { props: {}, typed: true, interactive: false, branches: [], silent: ['htmlType'],
      options: { htmlType: { values: ['button', 'submit', 'reset'], from: 'type' }, size: { values: ['small', 'large'], from: 'type' } } };
    const { cases, omitted } = stageAPlan(btn);
    expect(cases.some((c) => c.id.startsWith('opt-htmlType-'))).toBe(true);
    expect(omitted.some((o) => o.prop === 'htmlType')).toBe(false);
  });
});

describe('the reasons the page gives for the cross', () => {
  const opts = (n: number) => Object.fromEntries(['alpha', 'beta', 'gamma'].slice(0, n).map((k) => [k, { values: [k + '1', k + '2', k + '3'], from: 'type' }]));
  it('names the pair crossed when more than two design props have a list, and the pair left out when the page is full', () => {
    const three: any = { props: {}, typed: true, interactive: false, branches: [], options: opts(3) };
    // every design prop past the first two names the ones it is not crossed with (a line per missing variant)
    expect(stageAPlan(three).omitted).toContainEqual({ prop: 'gamma', reason: 'crossed', partners: ['alpha', 'beta'] });
    expect(stageAPlan(three).omitted.filter((o) => o.reason === 'crossed')).toHaveLength(1);
    const two: any = { props: {}, typed: true, interactive: false, branches: [], options: opts(2) };
    expect(stageAPlan(two).omitted.some((o) => o.reason === 'crossed')).toBe(false);
    const flips: Record<string, any> = {};
    for (let i = 0; i < MAX_CASES - 5; i++) flips['f' + String(i).padStart(2, '0')] = { values: [true, false], from: 'type' };
    const full: any = { ...two, options: { ...two.options, ...flips } };
    expect(stageAPlan(full).omitted).toContainEqual({ prop: 'alpha', other: 'beta', reason: 'cross-full' });
  });
  it('says so when the type lets no two values be crossed, and a design prop with no case keeps its own reason', () => {
    // a branch that refuses every value of alpha: no cross, and alpha named with its reason, not hidden by the cross lines
    const m: any = { props: {}, typed: true, interactive: false, branches: [{ never: ['alpha'], required: [] }], options: opts(3), declared: { props: { alpha: { own: true, node: false, fn: false, object: false, values: 3 } }, left: {} } };
    const { cases, omitted } = stageAPlan(m);
    expect(omitted).toContainEqual({ prop: 'alpha', other: 'beta', reason: 'cross-none', values: 0 });
    const all = [...omitted, ...leftOut(m, cases, omitted)];
    expect(all).toContainEqual({ prop: 'alpha', reason: 'no-branch' });
  });
  it('tells «only one combination» from «none»', () => {
    const m: any = { props: {}, typed: true, interactive: false, branches: [{ never: [], required: [], only: { alpha: ['alpha1'], beta: ['beta1'] } }], options: opts(2) };
    expect(stageAPlan(m).omitted).toContainEqual({ prop: 'alpha', other: 'beta', reason: 'cross-none', values: 1 });
  });
  it('says the other props are not crossed because the page is full when the first pair was not either', () => {
    const flips: Record<string, any> = {};
    for (let i = 0; i < MAX_CASES - 5; i++) flips['f' + String(i).padStart(2, '0')] = { values: [true, false], from: 'type' };
    const full: any = { props: {}, typed: true, interactive: false, branches: [], options: { ...opts(3), ...flips } };
    const { omitted } = stageAPlan(full);
    expect(omitted).toContainEqual({ prop: 'alpha', other: 'beta', reason: 'cross-full' });
    expect(omitted).toContainEqual({ prop: 'gamma', reason: 'crossed', partners: ['alpha', 'beta'], full: true });
  });
  it('names the values a full page leaves out, in the page\'s order', () => {
    // the budget's own test moment: more colors and sizes than the page has room for
    const many: any = { props: {}, typed: true, interactive: true, branches: [], options: {
      color: { values: Array.from({ length: 14 }, (_, i) => 'c' + i), from: 'type' },
      size: { values: Array.from({ length: 30 }, (_, i) => 's' + i), from: 'type' },
      ...Object.fromEntries(Array.from({ length: 40 }, (_, i) => ['flag' + i, { values: [false, true], from: 'type' }])),
    } };
    const { omitted } = stageAPlan(many);
    for (const prop of ['color', 'size']) {
      const x = omitted.find((o) => o.prop === prop && o.reason === 'limit')!;
      const all = many.options[prop].values as string[];
      // the last values of the list, as many as the line counts
      expect(x.missing).toEqual(all.slice(all.length - x.values!));
    }
  });
  it('says what the type reader left out as that, not as a full page', () => {
    const m: any = { props: {}, typed: true, interactive: false, branches: [], options: opts(1), declared: { props: {}, left: { variant: 'limit' } } };
    expect(stageAPlan(m).omitted).toContainEqual({ prop: 'variant', reason: 'reader' });
  });
  it('turns them into lines of the page', () => {
    const lines = leftNotes([{ prop: 'gamma', reason: 'crossed', partners: ['alpha', 'beta'] }, { prop: 'x', other: 'y', reason: 'cross-full' }, { prop: 'variant', reason: 'reader' }]);
    expect(lines.join('\n')).toMatch(/gamma: Not crossed: only the first two/);
    expect(lines.join('\n')).not.toMatch(/alpha × beta/);
    expect(lines.join('\n')).toMatch(/x × y/);
    expect(lines.join('\n')).toMatch(/variant/);
  });
});

describe('a need that is an element (an icon another use passes)', () => {
  it('is said by its prop name in titles and labels, never as [object Object]', () => {
    const icon = { $$typeof: Symbol.for('react.element'), type: 'svg', props: {} };
    const m: any = { props: {}, typed: true, interactive: false, branches: [], needs: { at: { prop: 'icon', value: icon } },
      options: { at: { values: ['start', 'end'], from: 'type' }, tone: { values: ['red', 'blue'], from: 'type' }, icon: { values: [], from: 'type', node: true, sample: icon } } };
    const cases = stageAPlan(m).cases;
    expect(cases.some((c) => c.place.section === 'prop:at' || c.place.section.startsWith('cross:'))).toBe(true);
    for (const c of cases) {
      expect(c.label).not.toContain('[object Object]');
      expect(JSON.stringify(c.place.title)).not.toContain('[object Object]');
    }
  });
});

describe('a need of the main prop that is a state column itself', () => {
  it('is not set: the rest column and the disabled one would be the same', () => {
    const m: any = { props: {}, typed: true, interactive: true, branches: [], needs: { tone: { prop: 'disabled', value: true } },
      options: { tone: { values: ['red', 'blue'], from: 'type' }, disabled: { values: [false, true], from: 'type' } } };
    const main = stageAPlan(m).cases.filter((c) => c.place.section === 'prop:tone');
    expect(main.length).toBeGreaterThan(2);
    const rest = main.filter((c) => c.id === 'opt-tone-red' || c.id === 'opt-tone-blue');
    expect(rest.length).toBe(2);
    for (const c of rest) expect((c.more || []).some((x) => x.path[0] === 'disabled')).toBe(false);
  });
});

describe('a cross whose axes need the same prop at different values', () => {
  it('sets neither (no value shows both)', () => {
    const m: any = { props: {}, typed: true, interactive: false, branches: [], needs: { alpha: { prop: 'mode', value: 'one' }, beta: { prop: 'mode', value: 'two' } },
      options: { alpha: { values: ['a1', 'a2'], from: 'type' }, beta: { values: ['b1', 'b2'], from: 'type' }, mode: { values: ['one', 'two'], from: 'type' } } };
    const xs = stageAPlan(m).cases.filter((c) => c.place.section.startsWith('cross:'));
    expect(xs.length).toBeGreaterThan(1);
    for (const c of xs) expect((c.more || []).some((x) => x.path[0] === 'mode' && x.fn(undefined) !== undefined)).toBe(false);
  });
});

describe('branches', () => {
  const props = { startIcon: 'clock' };
  it('picks the branch that clears the fewest props, whatever order the checker gives', () => {
    const a = [{ never: ['startIcon', 'withDot'], required: [] }, { never: ['withDot'], required: [] }];
    expect(fitBranch(a, props, { variant: 'red' })).toEqual([]);
    expect(fitBranch([...a].reverse(), props, { variant: 'red' })).toEqual([]);
  });
  it('a prop every branch requires but this use leaves out does not block the case', () => {
    expect(fitBranch([{ never: [], required: ['alt'] }], {}, { size: 'lg' })).toEqual([]);
    expect(fitBranch([{ never: [], required: ['alt'] }], { alt: 'x' }, { alt: undefined })).toBeNull();
  });
  it('a value a branch narrows away is not admitted by it', () => {
    const b = [{ never: [], required: ['href'], only: { kind: ['link'] } }, { never: ['href'], required: [], only: { kind: ['button'] } }];
    const clear = fitBranch(b, { kind: 'link', href: '/x' }, { kind: 'button' })!;
    expect(clear.map((x) => x.path[0])).toEqual(['href']);
    expect(fitBranch([b[0]], { kind: 'link', href: '/x' }, { kind: 'button' })).toBeNull();
  });
});

describe('the budget', () => {
  const many: any = { props: {}, typed: true, interactive: true, branches: [], options: {
    color: { values: Array.from({ length: 14 }, (_, i) => 'c' + i), from: 'type' },
    size: { values: Array.from({ length: 30 }, (_, i) => 's' + i), from: 'type' },
    ...Object.fromEntries(Array.from({ length: 40 }, (_, i) => ['flag' + i, { values: [false, true], from: 'type' }])),
  } };
  const { cases, omitted } = stageAPlan(many);
  it('never goes past the limit, reference apart', () => expect(cases.length - 1).toBeLessThanOrEqual(MAX_CASES));
  it('names what it leaves out: values cut and whole props', () => {
    expect(omitted.some((x) => x.prop === 'color' && x.reason === 'limit' && x.values! > 0)).toBe(true);
    expect(omitted.some((x) => x.prop === 'size' && x.reason === 'limit' && x.values! > 0)).toBe(true);
    expect(omitted.some((x) => /^flag\d+$/.test(x.prop) && x.reason === 'limit' && !x.values)).toBe(true);
  });
  it('the main axis is the colour-like prop with the most values', () => {
    const two: any = { ...many, options: { variant: { values: ['a', 'b'], from: 'type' }, color: { values: ['x', 'y', 'z'], from: 'type' } } };
    expect(stageAPlan(two).cases.some((c) => c.place.section === 'prop:color' && c.place.row)).toBe(true);
  });
});

describe('every declared prop gets a case or a reason', () => {
  const kinds = (o: Partial<{ own: boolean; node: boolean; fn: boolean; object: boolean; values: number }>) => ({ own: true, node: false, fn: false, object: false, values: 0, ...o });
  const m: any = { props: { tone: 'a' }, typed: true, interactive: false, branches: [],
    options: { tone: { values: ['a', 'b'], from: 'type' }, only: { values: ['x'], from: 'type' }, icon: { values: [], node: true, from: 'type' } },
    declared: { props: { tone: kinds({ values: 2 }), only: kinds({ values: 1 }), icon: kinds({ node: true }), onPick: kinds({ fn: true }), asChild: kinds({ values: 2 }), label: kinds({}), meta: kinds({ object: true }), disabled: kinds({ own: false, values: 2 }) },
      left: { checked: 'library:@radix-ui/react-switch', title: 'html', ref: 'behaviour', children: 'content', className: 'styling' } } };
  const { cases, omitted } = stageAPlan(m);
  const why = Object.fromEntries(omitted.map((x) => [x.prop, x.reason + (x.lib ? ':' + x.lib : '')]));
  it('names each prop with no case and its reason', () => expect(why).toEqual({
    only: 'one-value', icon: 'no-sample', onPick: 'behaviour', asChild: 'behaviour', label: 'unvaried', meta: 'unvaried', disabled: 'standard',
    checked: 'library:@radix-ui/react-switch', title: 'standard', ref: 'behaviour', children: 'unvaried', className: 'unvaried',
  }));
  it('a prop with cases is not in the note', () => {
    expect(cases.some((c) => c.at && c.at.path[0] === 'tone')).toBe(true);
    expect(why.tone).toBeUndefined();
  });
  it('naming them changes no case', () => {
    expect(stageAPlan({ ...m, declared: undefined }).cases.map((c) => c.id)).toEqual(cases.map((c) => c.id));
    const big: any = { props: {}, typed: true, interactive: true, branches: [], options: Object.fromEntries(Array.from({ length: 40 }, (_, i) => ['flag' + i, { values: [false, true], from: 'type' }])) };
    expect(stageAPlan({ ...big, declared: { props: {}, left: { x: 'html' } } }).cases.map((c) => c.id)).toEqual(stageAPlan(big).cases.map((c) => c.id));
  });
  it('a standard prop the battery knows is named', () => expect(omitted.find((x) => x.prop === 'disabled')!.named).toBe(true));
  it('without the type, no prop is blamed on its branches', () => {
    const aside: any = { ...m, typed: false, branches: [], options: { shade: { values: ['a', 'b'], from: 'source' } }, declared: { props: { shade: kinds({ values: 2 }) }, left: {} } };
    expect(stageAPlan(aside).omitted.find((x) => x.prop === 'shade')!.reason).toBe('unvaried');
  });
  it('every declared prop is accounted for', () => {
    const all = [...Object.keys(m.declared.props), ...Object.keys(m.declared.left)];
    const withCase = new Set(cases.filter((c) => c.at && c.at.src === 'props').map((c) => String(c.at!.path[0])));
    expect(all.filter((k) => !withCase.has(k) && !why[k])).toEqual([]);
  });
});

describe('the note', () => {
  it('one line per missing variant, its values named on its prop\'s line, and none for what is not a variant', () => {
    const lines = leftNotes([
      { prop: 'meta', reason: 'unvaried' }, { prop: 'title', reason: 'standard' }, { prop: 'checked', reason: 'library', lib: '@radix-ui/react-switch' },
      { prop: 'icon', reason: 'limit', values: 3 }, { prop: 'open', reason: 'library', lib: 'next' }, { prop: 'flag', reason: 'limit' },
      { prop: 'size', reason: 'limit', values: 3, missing: ['lg'] },
    ]);
    expect(lines).toEqual(['icon: Not shown: 3 values', 'flag: Not shown: the page is full', 'size: Not shown: lg and 2 more',
      'checked: Set by @radix-ui/react-switch, not varied', 'open: Set by next, not varied']);
  });
  it('has no line for the standard props', () => {
    expect(leftNotes([{ prop: 'disabled', reason: 'standard', named: true }, { prop: 'title', reason: 'standard' }])).toEqual([]);
  });
});

describe('disabled on a control', () => {
  // a control with no type of its own answered (a FormItem: a div around a field). Without the checker
  // the battery tries disabled; with it, only when the component declares disabled
  const m: any = { props: {}, typed: false, interactive: true, branches: [], options: {} };
  const ids = (x: any) => stageAPlan(x).cases.map((c) => c.id);
  it('is tried when the checker did not answer', () => expect(ids(m)).toContain('prop-disabled'));
  it('is not tried when the checker answered without disabled', () => expect(ids({ ...m, declared: { props: { id: { own: false, node: false, fn: false, object: false, values: 0 } }, left: {} } })).not.toContain('prop-disabled'));
  it('is tried when the checker answered with disabled', () => expect(ids({ ...m, declared: { props: { disabled: { own: false, node: false, fn: false, object: false, values: 2 } }, left: {} } })).toContain('prop-disabled'));
});

describe('where a component comes from', () => {
  it('React\'s runtime is told apart by package, not by a /react/ folder', () => {
    expect(REACT_RUNTIME.test('/a/node_modules/react-dom/cjs/react-dom.development.js')).toBe(true);
    expect(REACT_RUNTIME.test('/a/node_modules/next/dist/compiled/react/cjs/react-jsx-dev-runtime.development.js')).toBe(true);
    expect(REACT_RUNTIME.test('/a/node_modules/@radix-ui/react-popper/dist/packages/react/popper/src/Popper.tsx')).toBe(false);
    expect(REACT_RUNTIME.test('/a/node_modules/@emotion/react/dist/emotion-element.esm.js')).toBe(false);
  });
  const item = (name: string, absFile: string) => ({ id: name, name, fiber: {} as any, file: { file: absFile, absFile, line: 1, column: 1, library: /node_modules/.test(absFile) } });
  it('a click picks the app component that wrote the element, past a library wrapper around it', async () => {
    // Radix's Tooltip wraps a link the app's NavigationItem wrote (asChild); the app's Tooltip sits between
    const chain = [{ ...item('PopperAnchor', '/a/node_modules/@radix-ui/react-popper/dist/index.mjs') }, { ...item('Tooltip', '/a/src/Tooltip.tsx') }, { ...item('NavigationItem', '/a/src/NavigationItem.tsx'), wrote: 0 }];
    expect(await defaultIndex(chain)).toBe(2);
  });
  it('a clone with any name: the component that wrote the element is the one', async () => {
    // Base UI-like: the clone resolves to the app's file and is not plumbing by name; React's owners say
    // NavigationItem wrote the element
    const lib = '/a/node_modules/@base-ui/react/dist/index.mjs';
    const chain = [item('Clone', '/a/src/NavigationItem.tsx'), item('TooltipTrigger', lib), item('Tooltip', '/a/src/Tooltip.tsx'), { ...item('NavigationItem', '/a/src/NavigationItem.tsx'), wrote: 0 }];
    expect(await defaultIndex(chain)).toBe(3);
  });
  it('a frame is the component\'s own when its function has the component\'s name', () => {
    expect(isOwnFrame('TableHead', 'TableHead')).toBe(true);
    expect(isOwnFrame('Object.TableHead', 'TableHead')).toBe(true);
    expect(isOwnFrame('NavBadge', 'Slot.SlotClone')).toBe(false);
    expect(isOwnFrame('useRender', 'Button')).toBe(false);
  });
  it('a skipped piece defined in its own file does not lead to another component of that file', async () => {
    // a checkbox in a table header: TableHead and TableRow are skipped by the default pick and live in
    // table.tsx with Table; their file is their own definition, not a line that wrote the element, so
    // Table is not the author. UsersTable wrote the element
    const own = (name: string) => ({ ...item(name, '/a/src/ui/table.tsx'), file: { ...item(name, '/a/src/ui/table.tsx').file, own: true } });
    const chain = [own('TableHead'), own('TableRow'), own('Table'), { ...item('UsersTable', '/a/src/users-table.tsx'), wrote: 0 }];
    expect(await defaultIndex(chain)).toBe(3);
  });
  it('a component that only passes the clicked subtree along is not its author', async () => {
    // Radix's Portal clones its children, so React names the app's DialogPortal as their owner; it got
    // <Content> as children from the app's DialogContent, which wrote it
    const Content = () => null, Overlay = () => null, Portal = () => null;
    const el = (type: unknown) => ({ $$typeof: Symbol.for('react.transitional.element'), type, props: {} });
    const lib = '/a/node_modules/@radix-ui/react-dialog/dist/index.mjs';
    const chain = [
      { ...item('DialogContent', lib), fiber: { type: Content } as any },
      { ...item('DialogPortal', '/a/src/ui/dialog.tsx'), fiber: { type: Portal, memoizedProps: { children: [el(Overlay), el(Content)] } } as any, wrote: 0 },
      { ...item('DialogContent', '/a/src/ui/dialog.tsx'), fiber: { type: () => null, memoizedProps: { children: el(Overlay) } } as any, wrote: 1 },
    ];
    expect(await defaultIndex(chain)).toBe(2);
  });
  it('with stacks, the very element passed along decides, not its type', async () => {
    // React 19: an element and its clones share a debug stack. A Card receives <Button>Save</Button> as
    // children and writes its own close Button: a click on the close one is the Card's
    const Button = () => null;
    const saveStack = new Error('save'), closeStack = new Error('close');
    const el = (type: unknown, _debugStack: unknown) => ({ $$typeof: Symbol.for('react.transitional.element'), type, props: {}, _debugStack });
    const card = { ...item('Card', '/a/src/Card.tsx'), fiber: { type: () => null, memoizedProps: { children: el(Button, saveStack) } } as any, wrote: 0 };
    const close = { ...item('Button', '/a/node_modules/kit/Button.js'), fiber: { type: Button, _debugStack: closeStack } as any };
    expect(await defaultIndex([close, card, { ...item('Page', '/a/src/Page.tsx'), wrote: 1 }])).toBe(1);
    // the Save button came from the children: the Card passed it along
    const save = { ...item('Button', '/a/node_modules/kit/Button.js'), fiber: { type: Button, _debugStack: saveStack } as any };
    expect(await defaultIndex([save, card, { ...item('Page', '/a/src/Page.tsx'), wrote: 1 }])).toBe(2);
  });
  it('a placeholder stack (past React\'s owner-stack limit, shared by every element) proves nothing', async () => {
    const Anchor = () => null;
    const shared = { stack: 'Error: react-stack-top-frame\n    at UnknownOwner (http://x/react.js:1:1)' };
    const el = { $$typeof: Symbol.for('react.transitional.element'), type: () => null, props: {}, _debugStack: shared };
    const nav = { ...item('NavigationItem', '/a/src/NavigationItem.tsx'), fiber: { type: () => null, memoizedProps: { children: el } } as any, wrote: 0 };
    const anchor = { ...item('PopperAnchor', '/a/node_modules/@radix-ui/react-popper/dist/index.mjs'), fiber: { type: Anchor, _debugStack: shared } as any };
    expect(await defaultIndex([anchor, nav, { ...item('Page', '/a/src/Page.tsx'), wrote: 1 }])).toBe(1);
  });
  it('by name, the app\'s component wins over a library one with the same name', async () => {
    const chain = [item('Select', '/a/node_modules/react-select/dist/Select.js'), item('Select', '/a/src/Select.tsx')];
    expect(await indexByName(chain, 'Select')).toBe(1);
    expect(await indexByName([chain[0]], 'Select')).toBe(0);
    expect(await indexByName(chain, 'Nope')).toBe(-1);
  });
  it('by name, also the name the source writes when a bundle renamed the function (Grid3)', async () => {
    const renamed = { ...item('Grid3', '/a/node_modules/lib/esm/Grid/createGrid.js'), file: { file: 'createGrid.js', absFile: '/a/node_modules/lib/esm/Grid/createGrid.js', line: 1, column: 1, library: true, name: 'Grid' } };
    expect(await indexByName([item('Page', '/a/src/Page.tsx'), renamed], 'Grid')).toBe(1);
    expect(await indexByName([renamed], 'Grid3')).toBe(0);
  });
  it('by name with no files: the one that rendered the other wraps it', async () => {
    const outer = { tag: 0 } as any, inner = { tag: 0, _debugOwner: outer } as any;
    const none = (name: string, fiber: any) => ({ id: name, name, fiber, file: null });
    expect(await indexByName([none('Toggle', inner), none('Toggle', outer)], 'Toggle')).toBe(1);
    // through a piece in between (a library's Switch renders its inner Switch through a Wave that clones it)
    const lib = { tag: 0 } as any, wave = { tag: 0, _debugOwner: lib } as any, piece = { tag: 0, _debugOwner: wave } as any;
    const libFile = (name: string, fiber: any) => ({ id: name + Math.random(), name, fiber, file: { library: true } as any });
    expect(await indexByName([libFile('Switch', piece), libFile('Wave', wave), libFile('Switch', lib)], 'Switch')).toBe(2);
    // two of the same name, neither rendering the other: the nearest
    expect(await indexByName([none('Toggle', { tag: 0 }), none('Toggle', { tag: 0 })], 'Toggle')).toBe(0);
  });
});

describe('labels the note and the sheet use', () => {
  it('a long list the battery samples is a sample, not a cut', () => {
    const m: any = { props: {}, typed: true, interactive: false, branches: [], options: { icon: { values: ['a', 'b', 'c', 'd', 'e', 'f'], total: 156, from: 'type' } } };
    expect(stageAPlan(m).omitted).toEqual([{ prop: 'icon', reason: 'sample', values: 150 }]);
  });
  it('an on/off prop is marked default only when the code says so', () => {
    const flag = (def?: boolean): any => ({ props: {}, typed: true, interactive: false, branches: [], options: { on: { values: [false, true], from: 'type', ...(def === undefined ? {} : { def }) } } });
    expect(stageAPlan(flag()).cases.find((c) => c.id === 'prop-on')!.place.isDefault).toBe(false);
    expect(stageAPlan(flag(true)).cases.find((c) => c.id === 'prop-on')!.place.isDefault).toBe(false);
    // the app passes the other value: the case shows the declared default, and says so
    expect(stageAPlan({ ...flag(true), props: { on: false } }).cases.find((c) => c.id === 'prop-on')!.place.isDefault).toBe(true);
  });
});

describe('two design props crossed', () => {
  // Propstar / Ant Design's "Color & Variant": one grid, a cell per pair of values. Names are neutral: the
  // pair is the first two style props the code declares
  const m: any = { props: {}, typed: true, interactive: false, branches: [], options: {
    alpha: { values: ['a1', 'a2', 'a3'], from: 'type' },
    beta: { values: ['b1', 'b2', 'b3'], from: 'type' },
    gamma: { values: ['g1', 'g2'], from: 'type' },
  } };
  const cross = (x: any) => stageAPlan(x).cases.filter((c) => c.place.section.startsWith('cross:'));
  it('crosses the first two style props the code declares, rows the first, columns the second', () => {
    const c = cross(m);
    expect(c).toHaveLength(9);
    expect(c[0].place.section).toBe('cross:alpha:beta');
    expect([...new Set(c.map((x) => x.place.row))]).toEqual(['a1', 'a2', 'a3']);
    expect([...new Set(c.map((x) => x.place.col.text))]).toEqual(['b1', 'b2', 'b3']);
  });
  it('takes every value of both axes before deciding whether it fits (no axis cut to 16 first)', () => {
    const long: any = { ...m, options: { alpha: { values: Array.from({ length: 17 }, (_, i) => 'a' + i), from: 'type' }, beta: { values: ['b1', 'b2'], from: 'type' } } };
    const c = cross(long);
    expect(c).toHaveLength(34);
    expect(new Set(c.map((x) => x.place.row)).size).toBe(17);
  });
  it('is not made with a single style prop', () => {
    expect(cross({ ...m, options: { alpha: m.options.alpha } })).toHaveLength(0);
  });
  it('only takes what is left of the budget, whole: every other case is the same with or without room for it', () => {
    const flips: Record<string, any> = {};
    for (let i = 0; i < MAX_CASES - 10; i++) flips['f' + String(i).padStart(2, '0')] = { values: [true, false], from: 'type' };
    const tight: any = { ...m, options: { ...m.options, ...flips } };
    const plan = stageAPlan(tight);
    expect(plan.cases.some((c) => c.place.section.startsWith('cross:'))).toBe(false);
    // every on/off prop the budget had room for before the cross existed still has its case
    // too little room left for the whole cross (9 cells): every on/off prop keeps its case
    expect(plan.cases.filter((c) => /^prop-f\d+$/.test(c.id))).toHaveLength(MAX_CASES - 10);
    // the props themselves are not left out: only their cross, said so on the page
    expect(plan.omitted.filter((o) => (o.prop === 'alpha' || o.prop === 'beta') && o.reason !== 'cross-full' && o.reason !== 'crossed')).toEqual([]);
    expect(plan.omitted).toContainEqual({ prop: 'alpha', other: 'beta', reason: 'cross-full' });
    // with room, the same cases plus the whole cross after them
    const roomy: any = { ...m, options: { ...m.options, f00: flips.f00 } };
    const r = stageAPlan(roomy).cases;
    expect(r.filter((c) => !c.place.section.startsWith('cross:')).map((c) => c.id)).toEqual(r.slice(0, r.length - 9).map((c) => c.id));
  });
});

describe('every case starts from the defaults', () => {
  it('puts back to its default a design prop the opened use passes and the case does not set', () => {
    // the opened use passes `kind: "loud"`, which in its library wins over `tint`: the tint cases must not keep it
    const m: any = { props: { kind: 'loud', label: 'Save' }, typed: true, interactive: false, branches: [], options: {
      tint: { values: ['red', 'blue'], from: 'type' }, kind: { values: ['loud', 'quiet'], from: 'type' },
    } };
    const red = stageAPlan(m).cases.find((c) => c.id === 'opt-tint-red')!;
    const changes = [red.at!, ...(red.more || [])].map((c) => [c.path[0], c.fn('x')]);
    expect(changes).toContainEqual(['tint', 'red']);
    expect(changes).toContainEqual(['kind', undefined]);
    expect(changes.some(([k]) => k === 'label')).toBe(false);
    expect(stageAPlan(m).cases[0].more).toBeUndefined();
  });
});

describe('what goes back to its default', () => {
  it('only the design props the page varies: a behaviour prop stays as captured; `open` is one more design prop (by what it does, not its name)', () => {
    const m: any = { props: { kind: 'loud', asChild: true, open: true }, typed: true, interactive: false, branches: [], options: {
      tint: { values: ['red', 'blue'], from: 'type' }, kind: { values: ['loud', 'quiet'], from: 'type' },
      asChild: { values: [true, false], from: 'type' }, open: { values: [true, false], from: 'type' },
    } };
    const red = stageAPlan(m).cases.find((c) => c.id === 'opt-tint-red')!;
    const keys = [red.at!, ...(red.more || [])].map((c) => c.path[0]);
    expect(keys).toContain('kind');
    expect(keys).not.toContain('asChild');
    expect(keys).toContain('open');
  });
  it('does not reset when the type would not admit the case with the default', () => {
    // a branch that needs kind set whenever tint is set: resetting kind would make a case the type forbids
    const m: any = { props: { kind: 'loud' }, typed: true, interactive: false, options: {
      tint: { values: ['red', 'blue'], from: 'type' }, kind: { values: ['loud', 'quiet'], from: 'type' },
    }, branches: [{ never: [], required: ['kind'], only: {} }] };
    const red = stageAPlan(m).cases.find((c) => c.id === 'opt-tint-red')!;
    expect([red.at!, ...(red.more || [])].map((c) => c.path[0])).not.toContain('kind');
  });
});

describe('the page\'s last lines for the Examples', () => {
  it('say why the section is empty when the code could not be read', () => {
    expect(exampleNotes({ more: 0, notDrawn: 0, failed: 'timeout' })).toEqual(["No examples: the app's code was not read in time"]);
  });
  it('say the app has no TypeScript, or one prune can\'t use, once for the examples and the variants', () => {
    const ex = { more: 0, notDrawn: 0, failed: 'notypescript' as const };
    expect(exampleNotes(ex)).toEqual(["No examples, and some variants may be missing: prune needs TypeScript 5 in the app"]);
    expect(typesNote('notypescript', ex)).toEqual([]);
    // the examples failed for another reason: each its own line
    expect(typesNote('notypescript', { ...ex, failed: 'nofile' as const })).toEqual(["Some variants may be missing: prune needs TypeScript 5 in the app"]);
    expect(typesNote('notsconfig', { ...ex, failed: null })).toEqual(['Some variants may be missing: prune needs a tsconfig.json in the app to read the component\'s props']);
    expect(typesNote(null, ex)).toEqual([]);
  });
  it('count what was not shown or not read', () => {
    const lines = exampleNotes({ more: 2, notDrawn: 1, failed: null, unread: { tests: 7, bigFiles: 0, failed: 0, truncated: false, pastCap: 3, cap: 300 } });
    expect(lines).toEqual(["2 more examples don't fit on the page", "1 use has content prune can't show", '10 uses not read: in tests or Storybook, or after the first 300']);
  });
  it('count the files that could not be read', () => {
    expect(exampleNotes({ more: 0, notDrawn: 0, failed: null, unread: { tests: 0, bigFiles: 0, failed: 2, truncated: false, pastCap: 0, cap: 300 } })).toEqual(['2 files not read: too large or could not be opened']);
  });
  it('count the other uses that look like the main example (the opened one is the main example itself)', () => {
    expect(exampleNotes({ more: 0, notDrawn: 0, sameAsMain: 3, failed: null })).toEqual(['2 more uses look like the one at the top']);
    expect(exampleNotes({ more: 0, notDrawn: 0, sameAsMain: 1, failed: null })).toEqual([]);
  });
  it('count the uses that, on their own, draw nothing', () => {
    expect(exampleNotes({ more: 0, notDrawn: 0, hidden: 1, failed: null })).toEqual(['1 use shows nothing on its own']);
  });
  it('say nothing when everything was read and shown', () => {
    expect(exampleNotes({ more: 0, notDrawn: 0, failed: null, unread: { tests: 0, bigFiles: 0, failed: 0, truncated: false, pastCap: 0, cap: 300 } })).toEqual([]);
  });
});

describe('no prop left out by its name', () => {
  it('a component whose `open`, `defaultOpen` or `hidden` is its own on/off prop gets its cases; asChild and React\'s suppress…Warning do not', () => {
    const m: any = { props: { open: false }, typed: true, interactive: false, branches: [], options: {
      open: { values: [true, false], from: 'type' }, hidden: { values: [true, false], from: 'type' },
      asChild: { values: [true, false], from: 'type' }, suppressHydrationWarning: { values: [true, false], from: 'type' },
    } };
    const ids = stageAPlan(m).cases.map((c) => c.id).join(' ');
    expect(ids).toMatch(/open/);
    expect(ids).toMatch(/hidden/);
    expect(ids).not.toMatch(/asChild|suppress/);
  });
});

it('an aria-* or data-* on/off prop the component styles by still gets its case (aria-invalid on an input)', () => {
  const m: any = { props: {}, typed: true, interactive: true, branches: [], options: { 'aria-invalid': { values: [true, false], from: 'type' } } };
  expect(stageAPlan(m).cases.map((c) => c.id).join(' ')).toMatch(/aria-invalid/);
});
