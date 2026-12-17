// The page's last lines (no lines with nothing to do): one line per missing variant, its name first and
// its reason after, the values it misses named; then the data states prune can't show.
import { describe, expect, it } from 'vitest';
import { NAMED_VALUES, askText, pageFooter } from '../canvas/notes';
import type { LeftOut } from '../runtime/variants';

const left: LeftOut[] = [
  { prop: 'onClick', reason: 'behaviour' },
  { prop: 'startIcon', reason: 'no-sample' },
  { prop: 'endIcon', reason: 'no-sample' },
  { prop: 'color', reason: 'limit', values: 2, missing: ['pink', 'red'] },
  { prop: 'icon', reason: 'limit' },
  { prop: 'type', reason: 'sample', values: 16 },
  { prop: 'htmlType', other: 'kind', reason: 'cross-full' },
  { prop: 'variant', reason: 'crossed', partners: ['htmlType', 'kind'], full: true },
  { prop: 'color', reason: 'crossed', partners: ['htmlType', 'kind', 'variant'], full: true },
  { prop: 'look', other: 'tone', reason: 'cross-none' },
  { prop: 'mode', other: 'tint', reason: 'cross-none', values: 1 },
  { prop: 'onChange', reason: 'behaviour' },
  { prop: 'value', reason: 'unvaried' },
  { prop: 'id', reason: 'standard' },
];

describe('page footer', () => {
  const lines = pageFooter(left);
  const named = lines.filter((l) => l.name);
  const of = (n: string) => named.find((l) => l.name === n)!.text;

  it('gives every missing variant a line of its own, named first, one line per prop', () => {
    expect(named.map((l) => l.name)).toEqual(['htmlType × kind', 'look × tone', 'mode × tint', 'variant', 'color', 'icon', 'type', 'startIcon', 'endIcon']);
    expect(new Set(named.map((l) => l.name)).size).toBe(named.length);
    for (const l of named) expect(l.text.length).toBeGreaterThan(0);
  });

  it('says why on each line, and names the values missing on their prop\'s line', () => {
    // not crossed and two values the page has no room for: both on color's line, its values named
    expect(of('color')).toMatch(/crossed/);
    expect(of('color')).toMatch(/Not shown: pink and red$/);
    expect(of('type')).toMatch(/16/);
    expect(of('startIcon')).toBe(of('endIcon'));
    // the first pair left out because the page is full: the props after it say the same, not «only the first two»
    expect(of('variant')).toBe(of('htmlType × kind'));
    // no pair allowed together, or only one combination: two different reasons
    expect(of('look × tone')).not.toBe(of('mode × tint'));
    expect(of('look × tone')).not.toBe(of('htmlType × kind'));
  });

  it('says «only the first two» when the first pair was crossed', () => {
    const [l] = pageFooter([{ prop: 'size', reason: 'crossed', partners: ['color', 'variant'] }]);
    expect(l).toEqual({ name: 'size', label: 'Size', text: expect.stringMatching(/first two/), ask: { prop: 'size', inCode: true } });
  });

  it('has no line with nothing to do: behaviour, data, styling, React\'s and HTML\'s own props, starting values', () => {
    expect(lines.some((l) => !l.name && l.text)).toBe(false);
    expect(lines.some((l) => l.text === '')).toBe(false);
    expect(pageFooter([{ prop: 'onClick', reason: 'behaviour' }, { prop: 'value', reason: 'unvaried' }, { prop: 'id', reason: 'standard' }, { prop: 'defaultChecked', other: 'checked', reason: 'starting' }])).toEqual([]);
    expect(pageFooter([{ prop: 'icon', reason: 'limit' }])).toHaveLength(1);
    expect(pageFooter([])).toEqual([]);
  });
});

describe('the whole footer, every kind of line together', () => {
  it('variants first, a gap, then the data states', () => {
    const lines = pageFooter([
      { prop: 'state', reason: 'data', why: 'suspense', state: 'loading' },
      { prop: 'onClick', reason: 'behaviour' },
      { prop: 'defaultChecked', other: 'checked', reason: 'starting' },
      { prop: 'size', reason: 'limit', values: 2, missing: ['xl', 'xxl'] },
    ] as any);
    expect(lines.map((l) => l.name)).toEqual(['size', undefined, undefined]);
    expect(lines[1].text).toBe('');
    expect(lines[2].text).toMatch(/Suspense/);
    expect(lines.some((l) => /onClick|defaultChecked/.test(l.text))).toBe(false);
  });
});

describe('the last lines with the playground', () => {
  it('has no line for a cross whose props all have a control: the playground shows any combination', () => {
    const played = new Set(['htmlType', 'kind', 'variant', 'color', 'look', 'tone', 'mode', 'tint']);
    const lines = pageFooter(left, played);
    expect(lines.some((l) => /crossed/i.test(l.text))).toBe(false);
    // the values still missing from the page stay, on their prop's line
    expect(lines.find((l) => l.name === 'color')!.text).toBe('Not shown: pink and red');
    // a cross with a prop the playground lacks stays
    expect(pageFooter([{ prop: 'look', other: 'tone', reason: 'cross-none' }], new Set(['look'])).length).toBe(1);
  });
  it('names the values a sampled list leaves out, the first few, and counts the rest', () => {
    const [l] = pageFooter([{ prop: 'type', reason: 'sample', values: 16, missing: ['tel', 'url', 'hidden', 'week', 'month', 'time', 'color', 'range'] }]);
    expect(l.name).toBe('type');
    // the language's list (Intl.ListFormat), the count last
    expect(l.text).toBe(`Not shown: tel, url, hidden, week, month, time, and 10 more`);
    expect(NAMED_VALUES).toBe(6);
    // one request for every value it named; those past what the reader read are not named, so not asked for by name
    expect(l.ask).toEqual({ prop: 'type', values: ['tel', 'url', 'hidden', 'week', 'month', 'time', 'color', 'range'], inCode: true });
    // an empty-string value reads «not set», as in the playground
    expect(pageFooter([{ prop: 'status', reason: 'limit', values: 1, missing: [''] }])[0].text).toBe('Not shown: not set');
  });
  it('never says the page shows a sample and also that it is not shown', () => {
    const [l] = pageFooter([{ prop: 'type', reason: 'sample', values: 3 }]);
    expect(l.text).not.toMatch(/sample/);
  });
  it('gives every missing variant\'s line, and only those, what to ask the agent, from its data', () => {
    const lines = pageFooter([...left, { prop: 'state', reason: 'data', why: 'suspense', state: 'loading' } as any]);
    const variants = lines.slice(0, lines.findIndex((l) => l.text === ''));
    expect(variants.every((l) => l.ask)).toBe(true);
    expect(lines.slice(variants.length).every((l) => !l.ask)).toBe(true);
    expect(lines.find((l) => l.name === 'color')!.ask).toEqual({ prop: 'color', values: ['pink', 'red'], inCode: true });
    expect(askText({ prop: 'color', values: ['pink'] })).toBe('Add an example with color set to pink');
    expect(askText({ prop: 'color', values: ['pink', 'red'] })).toBe('Add examples with color set to pink and red');
    expect(askText({ prop: 'icon' })).toBe('Add the icon variants');
  });
});
