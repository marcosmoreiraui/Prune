// The page's Examples from the uses in the code: one per look and kind of content, named by where it is used
import { describe, expect, it } from 'vitest';
import { examplesOf, textInCode } from '../runtime/examples';
import type { CodeUse } from '../runtime/examples';

const use = (owner: string, props: CodeUse['props'], parts: CodeUse['children']['parts'], dynamic: string[] = []): CodeUse =>
  ({ file: `src/${owner}.tsx`, line: 1, owner, props, dynamic, spread: false, children: { text: null, elements: [], dynamic: parts.some((p) => 'computed' in p), parts } });
const m: any = { props: { variant: 'ghost', children: 'x' }, options: { variant: { values: ['default', 'ghost'] }, size: { values: ['sm', 'icon'] } } };
const icon = { icon: true };

describe('examples from the code', () => {
  const uses = [
    use('Header', { variant: 'ghost', size: 'icon', 'aria-label': 'Theme' }, [{ element: 'Sun' }], ['onClick']),
    use('Sidebar', { variant: 'ghost', size: 'icon', 'aria-label': 'Menu' }, [{ element: 'Menu' }]),
    use('Form', { variant: 'default' }, [{ text: 'Save' }]),
    use('Table', { size: 'sm' }, [{ element: 'Unknown' }]),
    use('Dialog', {}, [{ computed: true, code: 'cancelText' }], ['variant']),
  ];
  const r = examplesOf(m, uses, (tag) => (tag === 'Unknown' ? null : icon), (tag) => ({ tag }), 10, 'Text');
  it('joins uses with the same look and kind of content, whatever they say for accessibility or which icon', () => {
    expect(r.cases.map((c) => c.place.col.text)).toEqual(['Header +1', 'Form', 'Dialog']);
    expect(r.cases[0].where).toHaveLength(2);
  });
  it('sets what the use sets, and puts the design props it leaves out or computes back to their default', () => {
    const form = r.cases[1];
    const changes = [form.at!, ...(form.more || [])].map((c) => [c.path[0], c.fn(undefined)]);
    expect(changes).toEqual([['variant', 'default'], ['size', undefined], ['children', 'Save']]);
    const dialog = r.cases[2];
    // computed content: a short sample text inside, not the opened use's content
    expect([dialog.at!, ...(dialog.more || [])].map((c) => [c.path[0], c.fn(undefined)])).toEqual([['variant', undefined], ['size', undefined], ['children', 'Text']]);
    // no code on the page: the computed prop and content are named for the agent only
    expect(dialog.place.col.text).toBe('Dialog');
    expect(dialog.label).toBe('used in Dialog (variant={…} {cancelText})');
  });
  it('tells two examples of one place apart by an on/off with its prop\'s name, never «true» alone', () => {
    const b: any = { props: { children: 'x' }, omitted: [], options: { ...m.options, loading: { values: [true, false], boolean: true }, withDot: { values: [true, false], boolean: true } } };
    const uses2 = [use('Form', { loading: true }, [{ text: 'A' }]), use('Form', { withDot: false, size: 'sm' }, [{ text: 'B' }])];
    expect(examplesOf(b, uses2, () => null, () => null, 10, 'Text').cases.map((c) => c.place.col.text)).toEqual(['Form · loading: on', 'Form · with dot: off · sm']);
    // the page says it in its own words and language
    expect(examplesOf(b, uses2, () => null, () => null, 10, 'Text', (p, on) => `${p}=${on ? 'Yes' : 'No'}`).cases[0].place.col.text).toBe('Form · loading=Yes');
  });
  it('counts a use whose content the page has no sample for, instead of drawing something else', () => {
    expect(r.notDrawn).toBe(1);
  });
  it('counts the examples past the limit', () => {
    expect(examplesOf(m, uses, () => icon, () => ({}), 1, 'Text').more).toBe(3);
  });
});

describe('the opened use', () => {
  it('is not repeated among the examples: it is the main example', () => {
    const opened: any = { props: { variant: 'default', children: 'Save' }, options: { variant: { values: ['default', 'ghost'] } } };
    const r = examplesOf(opened, [use('Form', { variant: 'default' }, [{ text: 'Send' }]), use('Bar', { variant: 'ghost' }, [{ text: 'Go' }])], () => null, () => null, 10, 'Text');
    expect(r.cases.map((c) => c.place.col.text)).toEqual(['Bar']);
    // counted, not dropped in silence
    expect(r.sameAsMain).toBe(1);
  });
});

describe('which props a use writes count as its look, by what the type reader says (no list of names)', () => {
  const typed: any = { props: { type: 'default', children: 'Save' },
    options: { type: { values: ['default', 'primary', 'link'] } },
    declared: { props: { type: { own: true }, label: { own: true, values: 0 } }, left: { title: 'html', className: 'styling', href: 'html' } } };
  it('a design prop counts even with a name that is an HTML attribute elsewhere (Ant Design Button type)', () => {
    const r = examplesOf(typed, [use('Form', { type: 'primary' }, [{ text: 'Save' }]), use('Bar', { type: 'link' }, [{ text: 'Go' }])], () => null, () => null, 10, 'Text');
    expect(r.cases.map((c) => c.place.col.text)).toEqual(['Form', 'Bar']);
  });
  it('a class counts even when the DOM\'s types declare it (a component that takes a div\'s props)', () => {
    const div: any = { ...typed, declared: { props: { type: { own: true } }, left: { className: 'html', title: 'html' } } };
    const r = examplesOf(div, [use('A', { type: 'primary', className: 'p-2' }, [{ text: 'Go' }]), use('B', { type: 'primary', className: 'p-8' }, [{ text: 'Go' }])], () => null, () => null, 10, 'Text');
    expect(r.cases.map((c) => c.place.col.text)).toEqual(['A', 'B']);
  });
  it('the element\'s own attributes and declared free text do not; a class does', () => {
    const r = examplesOf(typed, [
      use('A', { type: 'primary', title: 'One', label: 'x', href: '/a' }, [{ text: 'Go' }]),
      use('B', { type: 'primary', title: 'Two', label: 'y', href: '/b' }, [{ text: 'Go' }]),
      use('C', { type: 'primary', className: 'wide' }, [{ text: 'Go' }]),
    ], () => null, () => null, 10, 'Text');
    expect(r.cases.map((c) => c.place.col.text)).toEqual(['A +1', 'C']);
  });
});

describe('computed content after written text', () => {
  it('is a word of its own', () => {
    const r = examplesOf(m, [use('Form', { variant: 'default' }, [{ text: 'Continue' }, { computed: true, code: 'icon' }])], () => null, () => null, 10, 'Text');
    expect([r.cases[0].at!, ...(r.cases[0].more || [])].find((c) => c.path[0] === 'children')!.fn(undefined)).toEqual(['Continue', ' Text']);
    const before = examplesOf(m, [use('Form', { variant: 'default' }, [{ computed: true, code: 'icon' }, { text: 'Next' }])], () => null, () => null, 10, 'Text');
    expect([before.cases[0].at!, ...(before.cases[0].more || [])].find((c) => c.path[0] === 'children')!.fn(undefined)).toEqual(['Text ', 'Next']);
  });
});

describe('a use that spreads props', () => {
  it('with nothing written inside, shows a sample text and says its content comes through the spread', () => {
    const sp = { ...use('Calendar', { variant: 'default' }, []), spread: true };
    const r = examplesOf(m, [sp], () => null, () => null, 10, 'Text');
    expect(r.cases[0].place.col.text).toBe('Calendar');
    expect(r.cases[0].label).toMatch(/\{…\}/);
    expect([r.cases[0].at!, ...(r.cases[0].more || [])].find((c) => c.path[0] === 'children')!.fn(undefined)).toBe('Text');
  });
  it('resets nothing it leaves out: it may come through the spread', () => {
    const sp = { ...use('Wrap', { variant: 'default' }, [{ text: 'Go' }]), spread: true };
    const r = examplesOf(m, [sp], () => null, () => null, 10, 'Text');
    expect([r.cases[0].at!, ...(r.cases[0].more || [])].map((c) => c.path[0])).toEqual(['variant', 'children']);
  });
});

describe('with no types', () => {
  it('only what the page varies separates examples: a link or a placeholder is data', () => {
    const untyped: any = { props: { tone: 'plain', children: 'x' }, options: { tone: { values: ['plain', 'loud'] } } };
    const r = examplesOf(untyped, [
      use('A', { tone: 'loud', href: '/a', placeholder: 'One' }, [{ text: 'Go' }]),
      use('B', { tone: 'loud', href: '/b', placeholder: 'Two' }, [{ text: 'Go' }]),
    ], () => null, () => null, 10, 'Text');
    expect(r.cases.map((c) => c.place.col.text)).toEqual(['A +1']);
  });
  it('a class still separates them', () => {
    const untyped: any = { props: { tone: 'plain', children: 'x' }, options: { tone: { values: ['plain', 'loud'] } } };
    const r = examplesOf(untyped, [use('A', { tone: 'loud', className: 'a' }, [{ text: 'Go' }]), use('B', { tone: 'loud', className: 'b' }, [{ text: 'Go' }])], () => null, () => null, 10, 'Text');
    expect(r.cases.map((c) => c.place.col.text)).toEqual(['A', 'B']);
  });
});

describe('which component on the page draws what a use holds', () => {
  it('is the one from the file or package the use imports, not another with the same name', async () => {
    const { sameSource } = await import('../runtime/examples');
    expect(sameSource('/app/node_modules/.vite/deps/lucide-react.js', '/app/node_modules/lucide-react/dist/esm/lucide-react.js')).toBe(true);
    expect(sameSource('/app/node_modules/.vite/deps/@radix-ui_react-dropdown-menu.js', '/app/node_modules/lucide-react/dist/esm/lucide-react.js')).toBe(false);
    expect(sameSource('/app/src/icons.tsx', '/app/src/icons.tsx')).toBe(true);
    expect(sameSource('/app/src/menu.tsx', '/app/src/icons.tsx')).toBe(false);
    // the page's source map may name an app file from the app's root
    expect(sameSource('/src/components/ui/card.tsx', '/Users/x/app/src/components/ui/card.tsx', 'src/components/ui/card.tsx')).toBe(true);
    expect(sameSource('src/components/ui/card.tsx', '/Users/x/app/src/components/ui/card.tsx', 'src/components/ui/card.tsx')).toBe(true);
  });
});

describe('what an example is drawn with', () => {
  it('is what its use writes, its data too (a placeholder), never the opened use\'s data', () => {
    const typed: any = { props: { type: 'default', placeholder: 'Display name' }, options: { type: { values: ['default', 'primary'] } }, declared: { props: { type: { own: true } }, left: { placeholder: 'html' } } };
    const r = examplesOf(typed, [use('Form', { type: 'primary', placeholder: 'Nickname' }, [])], () => null, () => null, 10, 'Text');
    expect([r.cases[0].at!, ...(r.cases[0].more || [])].map((c) => [c.path[0], c.fn(undefined)])).toContainEqual(['placeholder', 'Nickname']);
  });
  it('not an empty box for a tag of the page that holds something not read (a <div> with content)', () => {
    const r = examplesOf(m, [use('AppTitle', { variant: 'default' }, [{ element: 'div', holds: true } as any])], () => null, (tag) => ({ tag }), 10, 'Text');
    expect(r.cases).toHaveLength(0);
    expect(r.notDrawn).toBe(1);
  });
});

describe('examples of other uses', () => {
  const kids = (c: any) => [c.at!, ...(c.more || [])].find((x: any) => x.path[0] === 'children')?.fn(undefined);
  const sets = (c: any) => [c.at!, ...(c.more || [])].map((x: any) => [x.path[0], x.fn(undefined)]);
  it('the opened use\'s own data does not stay in another use\'s example', () => {
    const opened: any = { props: { variant: 'ghost', placeholder: 'Email', children: 'x' }, options: { variant: { values: ['default', 'ghost'] } } };
    const r = examplesOf(opened, [use('Form', { variant: 'default' }, [{ text: 'Go' }])], () => null, () => null, 10, 'Text');
    expect(sets(r.cases[0])).toContainEqual(['placeholder', undefined]);
  });
  it('a component that holds something is not drawn with the page\'s instance', () => {
    const r = examplesOf(m, [use('Bar', { variant: 'default' }, [{ element: 'Tooltip', holds: true } as any])], () => ({ page: true }), () => null, 10, 'Text');
    expect(r.cases).toHaveLength(0);
    expect(r.notDrawn).toBe(1);
  });
  it('a design prop computed draws as its default: one example with the use that leaves it out', () => {
    const r = examplesOf(m, [use('A', { size: 'sm' }, [{ text: 'Go' }]), use('B', { size: 'sm' }, [{ text: 'Go' }], ['variant'])], () => null, () => null, 10, 'Text');
    expect(r.cases).toHaveLength(1);
  });
  it('data the use computes gets a neutral value, never undefined and never the opened use\'s', () => {
    const opened: any = { props: { variant: 'ghost', href: '/settings/profile', name: 'Ana', count: 3, children: 'x' }, options: { variant: { values: ['default', 'ghost'] } } };
    const r = examplesOf(opened, [use('Nav', { variant: 'default' }, [{ text: 'Go' }], ['href', 'name', 'count'])], () => null, () => null, 10, 'Text');
    const out = sets(r.cases[0]);
    expect(out).toContainEqual(['href', 'Text']);
    expect(out).toContainEqual(['name', 'Text']);
    expect(out.some(([k]: any) => k === 'count')).toBe(false);
    // with no sample text to give, nothing, never the opened use's text
    const none = examplesOf(opened, [use('Nav', { variant: 'default' }, [{ text: 'Go' }], ['href'])], () => null, () => null, 10, null);
    expect(sets(none.cases[0])).toContainEqual(['href', undefined]);
  });
  it('an on/off the use computes keeps the captured value (a dialog stays open)', () => {
    const opened: any = { props: { tone: 'calm', open: true, children: 'x' }, options: { tone: { values: ['calm', 'loud'] }, open: { values: [false, true] } } };
    const r = examplesOf(opened, [use('Dlg', { tone: 'loud' }, [{ text: 'Go' }], ['open'])], () => null, () => null, 10, 'Text');
    expect(sets(r.cases[0]).some(([k]: any) => k === 'open')).toBe(false);
  });
  it('a computed on/off groups by the value it draws with, in either order of the uses', () => {
    const opened: any = { props: { tone: 'calm', open: true, children: 'x' }, options: { tone: { values: ['calm', 'loud'] }, open: { values: [false, true] } } };
    const a = use('A', { tone: 'loud' }, [{ text: 'Go' }], ['open']), b = { ...use('B', { tone: 'loud' }, [{ text: 'Go' }]), line: 7 };
    for (const order of [[a, b], [b, a]]) {
      const r = examplesOf(opened, order, () => null, () => null, 10, 'Text');
      // the one that computes open draws open (captured), the one that leaves it out draws closed: two examples
      expect(r.cases).toHaveLength(2);
    }
  });
  it('two uses on the same line with the same label are told apart', () => {
    const r = examplesOf(m, [use('List', { variant: 'default' }, [{ text: 'Go' }]), use('List', { variant: 'default', size: 'sm' }, [{ text: 'Go' }])], () => null, () => null, 10, 'Text');
    const labels = r.cases.map((c) => c.place.col.text);
    expect(new Set(labels).size).toBe(labels.length);
  });
  it('computed elements alone are not drawn as «Text»; beside written text, the text alone shows', () => {
    const alone = examplesOf(m, [use('Eye', { variant: 'default' }, [{ computed: true, code: 'on ? <Eye /> : <EyeOff />', jsx: true } as any])], () => null, () => null, 10, 'Text');
    expect(alone.cases).toHaveLength(0);
    expect(alone.notDrawn).toBe(1);
    const beside = examplesOf(m, [use('Go', { variant: 'default' }, [{ text: 'Continue' }, { computed: true, code: 'busy ? <Spin /> : null', jsx: true } as any])], () => null, () => null, 10, 'Text');
    expect(kids(beside.cases[0])).toBe('Continue');
    expect(beside.cases[0].place.col.text).toBe('Go');
  });
  it('two examples with the same label are told apart by their design values', () => {
    const r = examplesOf(m, [use('Drawer', { variant: 'ghost', size: 'icon' }, [{ element: 'i' }]), { ...use('Drawer', { variant: 'default' }, [{ text: 'Reset' }]), line: 9 }], () => null, (t) => ({ t }), 10, 'Text');
    const labels = r.cases.map((c) => c.place.col.text);
    expect(new Set(labels).size).toBe(labels.length);
  });
  it('a package\'s DefinitelyTyped types are that package', async () => {
    const { sameSource } = await import('../runtime/examples');
    expect(sameSource('/a/node_modules/.vite/deps/react-x.js', '/a/node_modules/@types/react-x/index.d.ts')).toBe(true);
    expect(sameSource('/a/node_modules/.vite/deps/@scope_name.js', '/a/node_modules/@types/scope__name/index.d.ts')).toBe(true);
  });
});

describe('a use that takes its content from the element whose prop it is', () => {
  const parent = (owner: string, parts: CodeUse['children']['parts']): CodeUse => ({ ...use(owner, { variant: 'ghost' }, parts), children: { text: null, elements: [], dynamic: false, parts, fromParent: true } });
  it('is drawn with that content when the component takes content', () => {
    const r = examplesOf({ ...m, props: { variant: 'default', children: 'x' } }, [parent('Header', [{ text: 'Close' }])], () => icon, (tag) => ({ tag }), 10, 'Text');
    const c = r.cases[0];
    expect([c.at!, ...(c.more || [])].find((x) => x.path[0] === 'children')!.fn(undefined)).toBe('Close');
  });
  it('is counted, not drawn empty, when that content is not read', () => {
    const r = examplesOf({ ...m, props: { variant: 'default', children: 'x' } }, [parent('Header', [{ element: 'span', holds: true }])], () => icon, (tag) => ({ tag }), 10, 'Text');
    expect(r.cases).toHaveLength(0);
    expect(r.notDrawn).toBe(1);
  });
  it('holds nothing for a component with no content of its own (an icon passed as a prop)', () => {
    const r = examplesOf({ ...m, props: { variant: 'default' } }, [parent('Header', [{ text: 'Search' }])], () => icon, (tag) => ({ tag }), 10, 'Text');
    expect([r.cases[0].at!, ...(r.cases[0].more || [])].some((x) => x.path[0] === 'children')).toBe(false);
  });
});

describe('which props of a use are its look, with no list of names', () => {
  it('a prop the page varies counts whatever its name; handlers, data-*, aria-* and as/asChild never do', async () => {
    const { looksBy } = await import('../runtime/examples');
    const looks = looksBy({ options: { labelAlign: { values: ['left', 'right'], from: 'type' }, asChild: { values: [false, true], from: 'type' } } as any, declared: undefined });
    expect(looks('labelAlign')).toBe(true);
    for (const k of ['asChild', 'as', 'onClick', 'data-state', 'aria-label']) expect(looks(k), k).toBe(false);
  });
});

describe('the uncontrolled form of a design prop in the Examples', () => {
  it('groups a use with `defaultChecked` with one passing `checked` the same value', () => {
    const sw: any = { props: { checked: false }, options: { checked: { values: [false, true], from: 'type' }, defaultChecked: { values: [false, true], from: 'type' } } };
    const a = use('A', { checked: true }, []), b = use('B', { defaultChecked: true }, []);
    const { cases } = examplesOf(sw, [a, b], () => null, () => null, 10, null);
    expect(cases).toHaveLength(1);
  });
});

describe('the uncontrolled form read as its prop, also with no `defaultChecked` in the options', () => {
  const sw: any = { props: { checked: false }, options: { checked: { values: [false, true], from: 'type' } } };
  it('a use with `defaultChecked` on is not the same example as one that leaves it out', () => {
    const { cases } = examplesOf(sw, [use('A', { defaultChecked: true }, []), use('B', {}, [])], () => null, () => null, 10, null);
    expect(cases.map((c) => c.where.map((w) => w.file))).toEqual([['src/A.tsx'], ['src/B.tsx']]);
  });
  it('the opened use started on with it is the main example, not repeated', () => {
    const opened: any = { ...sw, props: { defaultChecked: true } };
    const { cases, sameAsMain } = examplesOf(opened, [use('A', { checked: true }, [])], () => null, () => null, 10, null);
    expect(cases).toHaveLength(0);
    expect(sameAsMain).toBe(1);
  });
});

describe('computed content, shown with the text its code writes', () => {
  it('takes the first string that reads as text, never a key, a path or a template with code in it', () => {
    expect(textInCode("app.connected ? 'Connected' : 'Connect'")).toBe('Connected');
    expect(textInCode('loading ? "Saving…" : "Save"')).toBe('Saving…');
    expect(textInCode("t('apps.connect')")).toBeNull();
    expect(textInCode("t('common:save') || 'Save changes'")).toBe('Save changes');
    expect(textInCode('`${n} items`')).toBeNull();
    expect(textInCode("cancelText")).toBeNull();
    expect(textInCode("x ? '' : '42'")).toBeNull();
  });
  it('draws the example with it, and names it on the page by where it is used only', () => {
    const r = examplesOf(m, [use('Apps', { variant: 'default' }, [{ computed: true, code: "app.connected ? 'Connected' : 'Connect'" }])], () => null, () => null, 10, 'Text');
    expect(r.cases[0].place.col.text).toBe('Apps');
    expect([r.cases[0].at!, ...(r.cases[0].more || [])].find((c) => c.path[0] === 'children')!.fn(undefined)).toBe('Connected');
  });
});
