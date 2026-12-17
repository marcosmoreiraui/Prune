// The .md's text on the page: its blocks, how tall it is, and where its sections go in the layout
import { describe, expect, it } from 'vitest';
import { blocksOf, docTextHeight, LINE, GAP } from '../canvas/DocText';
import { layoutGrid } from '../canvas/layout';

describe('the .md text on the page', () => {
  it('splits paragraphs and lists, and measures them at a width', () => {
    expect(blocksOf('One\ntwo.\n\n- a\n- b')).toEqual([{ list: false, text: 'One two.' }, { list: true, items: ['a', 'b'] }]);
    const w = (s: string) => s.length * 10;
    expect(docTextHeight('One two.\n\n- a\n- b', 1000, w)).toBe(3 * LINE + GAP);
    expect(docTextHeight('', 1000, w)).toBe(0);
    // a long link breaks where the line is full (.docText, overflow-wrap): its lines count, so nothing under it is touched
    expect(docTextHeight('See ' + 'x'.repeat(250), 700, (t) => t.length * 7)).toBe(4 * LINE);
  });
  it('reads unclosed links fast', () => {
    const t0 = Date.now();
    blocksOf('[a]('.repeat(40000));
    docTextHeight('[a]('.repeat(40000), 800, (s) => s.length * 7);
    expect(Date.now() - t0).toBeLessThan(2000);
  });
  it('places the .md sections after the page\'s own, with their text, also those with no variants', () => {
    const item = (id: string, section: string, label: string) => ({ id, size: { width: 100, height: 40 }, section, sectionLabel: label, row: null, col: id, colLabel: id });
    const L = layoutGrid([item('md-01', 'doc:1', 'Dark'), item('a', 'prop:size', 'Size')], 1200, 1, undefined, [], 'default', undefined, 'Button',
      { description: true, descriptionHeight: 44, doc: [{ id: 'doc:0', title: 'When to use', height: () => 66 }, { id: 'doc:1', title: 'Dark', height: () => 0 }] });
    const titles = L.headers.filter((h) => h.kind === 'section').map((h) => h.text);
    expect(titles).toEqual(['Size', 'When to use', 'Dark']);
    const prose = L.headers.filter((h) => h.kind === 'prose');
    expect(prose.map((h) => h.text)).toEqual(['doc:0']);
    const dark = L.headers.find((h) => h.text === 'Dark')!;
    expect(prose[0].y).toBeLessThan(dark.y);
    expect(L.frames.find((f) => f.id === 'md-01')!.y).toBeGreaterThan(dark.y);
    expect(L.cells.find((c) => c.id === 'md-01')).toBeTruthy();
  });
});
