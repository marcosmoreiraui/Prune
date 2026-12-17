import { describe, expect, it } from 'vitest';
import { BOX_PAD, breakLines, FOOT_MAX, layoutGrid, wrapLines, shiftAt, cutAt, outOfViewAt } from '../canvas/layout';
import type { GridItem } from '../canvas/layout';

const item = (id: string, section: string, row: string | null, col: string, w = 100, h = 40): GridItem => ({ id, size: { width: w, height: h }, section, sectionLabel: section, row, col, colLabel: col });

describe('layoutGrid', () => {
  it('stacks sections and puts a matrix in rows and columns', () => {
    const l = layoutGrid([
      item('base', 'reference', null, 'As in the app'),
      item('a-rest', 'variant', 'a', 'Rest'), item('a-hover', 'variant', 'a', 'Hover'),
      item('b-rest', 'variant', 'b', 'Rest'), item('b-hover', 'variant', 'b', 'Hover'),
    ], 2000);
    const at = (id: string) => l.frames.find((f) => f.id === id)!;
    expect(at('a-rest').y).toBeGreaterThan(at('base').y + 40);
    expect(at('a-rest').y).toBe(at('a-hover').y);
    expect(at('a-rest').x).toBe(at('b-rest').x);
    expect(at('b-rest').y).toBeGreaterThan(at('a-rest').y);
    expect(l.headers.filter((h) => h.kind === 'row').map((h) => h.text)).toEqual(['a', 'b']);
    expect(l.headers.filter((h) => h.kind === 'col').map((h) => h.text)).toEqual(['As in the app', 'Rest', 'Hover']);
  });
  it('wraps a row of values wider than the canvas, with headers on every line', () => {
    const l = layoutGrid(['xs', 'sm', 'md', 'lg', 'xl'].map((v) => item(v, 'size', null, v, 300)), 900);
    const ys = [...new Set(l.frames.map((f) => f.y))];
    expect(ys.length).toBeGreaterThan(1);
    expect(l.headers.filter((h) => h.kind === 'col')).toHaveLength(5);
  });
  it('leaves room for a note only in rows that have one', () => {
    const a = layoutGrid([item('x', 's', 'r1', 'c'), item('y', 's', 'r2', 'c')], 2000);
    const b = layoutGrid([{ ...item('x', 's', 'r1', 'c'), note: true }, item('y', 's', 'r2', 'c')], 2000);
    expect(b.frames[1].y - a.frames[1].y).toBeGreaterThan(0);
  });
});

describe('the notes at the end of the sheet', () => {
  const w = (s: string) => s.length * 10;
  it('wrap on words', () => {
    expect(wrapLines('aaaa bbbb', 100, w)).toBe(1);
    expect(wrapLines('aaaa bbbb cccc', 100, w)).toBe(2);
    expect(wrapLines('a ' + 'x'.repeat(30), 100, w)).toBe(2);
  });
  it('the sheet ends room for the dock below the last line (52 px, its 16 px margin and 32 more)', () => {
    const items = [{ id: 'a', size: { width: 100, height: 50 }, section: 's', sectionLabel: 'S', row: null, col: 'c', colLabel: 'c' }];
    const none = layoutGrid(items, 800, 1, w, []);
    const one = layoutGrid(items, 800, 1, w, ['note'], 'default', w);
    const last = one.headers.filter((h) => h.kind === 'footer').pop()!;
    expect(one.height).toBe(last.y + 20 + 100);
    expect(none.height).toBeLessThan(one.height);
  });
});

describe('the battery parts', () => {
  it('titles a part once, and a section with no title takes no room for one', async () => {
    const { layoutGrid } = await import('../canvas/layout');
    const it = (id: string, section: string, sectionLabel: string) => ({ id, size: { width: 40, height: 20 }, group: 'variants', groupLabel: 'Variants', section, sectionLabel, row: null, col: id, colLabel: id });
    const L = layoutGrid([it('a', 'reference', 'Reference'), it('b', 'uses', ''), it('c', 'prop:size', 'size')], 2000);
    expect(L.headers.filter((h) => h.kind === 'group').map((h) => h.text)).toEqual(['Variants']);
    expect(L.headers.filter((h) => h.kind === 'section').map((h) => h.text)).toEqual(['Reference', 'size']);
    const withTitle = layoutGrid([it('a', 'reference', 'Reference'), it('b', 'uses', 'Uses'), it('c', 'prop:size', 'size')], 2000);
    expect(L.height).toBeLessThan(withTitle.height);
  });
});

describe('the documentation page', () => {
  const it2 = (id: string, section: string, sectionLabel: string, colLabel = id, w = 40) => ({ id, size: { width: w, height: 20 }, section, sectionLabel, row: null, col: id, colLabel });
  it('puts the name on top, the main example under it with no title or label, and each section in a box as wide as the widest', () => {
    const L = layoutGrid([it2('base', 'reference', '', ''), it2('sm', 'prop:size', 'size'), it2('wide', 'prop:variant', 'variant', 'wide', 600)], 2000, 1, undefined, [], 'default', undefined, 'Button');
    expect(L.headers[0]).toMatchObject({ kind: 'title', text: 'Button' });
    expect(L.headers.filter((h) => h.kind === 'section').map((h) => h.text)).toEqual(['size', 'variant']);
    expect(L.headers.filter((h) => h.kind === 'col').map((h) => h.text)).toEqual(['sm', 'wide']);
    expect(L.boxes.map((b) => b.section)).toEqual(['reference', 'prop:size', 'prop:variant']);
    expect(new Set(L.boxes.map((b) => b.width)).size).toBe(1);
    for (const f of L.frames) {
      const b = L.boxes.find((x) => f.y >= x.y && f.y + f.height <= x.y + x.height)!;
      expect(f.x).toBeGreaterThanOrEqual(b.x);
      expect(f.x + f.width).toBeLessThanOrEqual(b.x + b.width);
    }
    const title = L.headers.find((h) => h.kind === 'section' && h.text === 'size')!;
    expect(title.y).toBeLessThan(L.boxes[1].y);
  });
  it('wraps the examples inside the box, not past it', () => {
    const L = layoutGrid(['a', 'b', 'c', 'd'].map((v) => it2(v, 's', 'S', v, 300)), 900);
    for (const f of L.frames) expect(f.x + f.width).toBeLessThanOrEqual(L.boxes[0].x + L.boxes[0].width);
    expect(L.boxes[0].x + L.boxes[0].width).toBeLessThanOrEqual(900);
  });
});

describe('the Propstar-like grid', () => {
  const it3 = (id: string, row: string | null, col: string, w = 40, h = 20) => ({ id, size: { width: w, height: h }, section: 's', sectionLabel: 'Size', row, col, colLabel: col });
  it('gives each example a dashed cell, the cells of a row touching, and centres the example in it', () => {
    const L = layoutGrid([it3('a', 'sm', 'Text', 40), it3('b', 'sm', 'Icon', 20), it3('c', 'lg', 'Text', 60, 30), it3('d', 'lg', 'Icon', 30, 30)], 2000);
    expect(L.cells).toHaveLength(4);
    const [c0, c1, c2] = L.cells;
    expect(c0.x + c0.width).toBe(c1.x);
    expect(c0.y + c0.height).toBe(c2.y);
    for (const f of L.frames) {
      const c = L.cells.find((x) => f.x >= x.x && f.x + f.width <= x.x + x.width && f.y >= x.y && f.y + f.height <= x.y + x.height)!;
      expect(Math.abs((f.x - c.x) - (c.x + c.width - f.x - f.width))).toBeLessThanOrEqual(1);
    }
  });
  it('puts a description block under the name and the add buttons at the end, as wide as the page', () => {
    const L = layoutGrid([it3('a', null, 'Text')], 2000, 1, undefined, [], 'default', undefined, 'Button', { description: true, add: true });
    const d = L.headers.find((h) => h.kind === 'description')!, a = L.headers.find((h) => h.kind === 'add')!;
    expect(d.y).toBeGreaterThan(L.headers.find((h) => h.kind === 'title')!.y);
    expect(d.y).toBeLessThan(L.boxes[0].y);
    expect(a.y).toBeGreaterThan(L.boxes[0].y + L.boxes[0].height);
    expect(d.width).toBe(L.boxes[0].width);
  });
  it('a grid wider than the column scrolls inside its section: the page stays in the column, no case is scaled', () => {
    const items = ['a', 'b', 'c'].flatMap((r) => ['rest', 'hover', 'pressed', 'focus', 'disabled'].map((c) => item(r + c, 'color', r, c, 260, 64)));
    const L = layoutGrid([item('base', 'reference', null, '', 260, 64), ...items], 1200);
    expect(L.width).toBeLessThanOrEqual(1200);
    for (const bx of L.boxes) expect(bx.x + bx.width).toBeLessThanOrEqual(1200);
    const band = L.bands.find((b) => b.section === 'color')!;
    expect(band.right).toBeGreaterThan(band.clip);
    // the scroll ends at the grid's last cell, not past it; the rail goes right under the grid
    const colorCells = L.cells.filter((c) => c.y >= band.top && c.y < band.bottom);
    expect(band.right).toBe(Math.max(...colorCells.map((c) => c.x + c.width)));
    expect(band.label).toBe('color');
    expect(band.gridBottom).toBe(Math.max(...colorCells.map((c) => c.y + c.height)));
    expect(band.clip).toBeLessThanOrEqual(1200);
    // rows stay whole: one line per row, every case at its own size
    expect(new Set(L.frames.filter((f) => f.id.startsWith('a')).map((f) => f.y)).size).toBe(1);
    for (const f of L.frames) expect([f.width, f.height]).toEqual([260, 64]);
    // the main example fits: its section does not scroll
    const ref = L.bands.find((b) => b.section === 'reference')!;
    expect(ref.right).toBeLessThanOrEqual(ref.clip);
  });
  it('the column has a fixed width whatever the component: a small one does not make a narrow page', () => {
    const L = layoutGrid([item('base', 'reference', null, '', 60, 20)], 1200, 1, undefined, [], 'default', undefined, 'DataTableColumnHeader');
    expect(L.width).toBe(1200);
    const t = L.headers.find((h) => h.kind === 'title')!;
    expect(L.width).toBeGreaterThanOrEqual(t.x + t.width);
  });
  it('a scrolled grid: its parts move together, are cut where the grid starts and at the column, pins out of view hide', () => {
    const items = ['a', 'b'].flatMap((r) => ['rest', 'hover', 'pressed', 'focus', 'disabled'].map((c) => item(r + c, 'color', r, c, 260, 64)));
    const L = layoutGrid([item('base', 'reference', null, '', 260, 64), ...items], 1200);
    const band = L.bands.find((b) => b.section === 'color')!;
    const y = band.top + 10;
    // the main example's section does not scroll
    expect(shiftAt(L.bands, { reference: 300 }, L.frames.find((f) => f.id === 'base')!.y)).toBe(0);
    // scrolled within its range
    expect(shiftAt(L.bands, { color: 100 }, y)).toBe(100);
    expect(shiftAt(L.bands, { color: 1e6 }, y)).toBe(band.right - band.clip);
    expect(shiftAt(L.bands, { color: -50 }, y)).toBe(0);
    // a case past the column's edge is cut there; one moved under the row names is cut where the grid starts
    expect(cutAt(L.bands, band.clip - 100, 260, y)).toEqual({ left: 0, right: 160 });
    expect(cutAt(L.bands, band.start - 60, 260, y)).toEqual({ left: 60, right: 0 });
    expect(cutAt(L.bands, band.start + 10, 100, y)).toBeNull();
    // a note wider than what is left: cut, never more than its width
    expect(cutAt(L.bands, band.clip + 50, 80, y)).toEqual({ left: 0, right: 80 });
    // comment pins: hidden out of the visible part, shown inside it, never hidden outside a scrolling grid
    expect(outOfViewAt(L.bands, band.clip + 5, y)).toBe(true);
    expect(outOfViewAt(L.bands, band.start - 5, y)).toBe(true);
    expect(outOfViewAt(L.bands, band.start + 5, y)).toBe(false);
    expect(outOfViewAt(L.bands, 5000, L.frames.find((f) => f.id === 'base')!.y)).toBe(false);
  });
});

describe('the order of the page', () => {
  it('name, description, main example, variants, Examples, add buttons, then the last lines', () => {
    const L = layoutGrid([
      { ...item('base', 'reference', null, 'r'), sectionLabel: '' },
      item('v1', 'prop:size', null, 'small'), item('v2', 'prop:size', null, 'large'),
      item('x1', 'cross:a:b', 'a1', 'b1'),
      { ...item('ex-01', 'examples', null, 'Bar'), sectionLabel: 'Examples' },
    ], 1200, 1, undefined, ['Behaviour: onClick'], 'default', undefined, 'Chip', { description: true, add: true });
    const y = (k: string) => L.headers.find((h) => h.kind === k)!.y;
    const f = (id: string) => L.frames.find((x) => x.id === id)!.y;
    const order = [y('title'), y('description'), f('base'), f('v1'), f('x1'), f('ex-01'), y('add'), y('footer')];
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(new Set(order).size).toBe(order.length);
  });
});

describe('the grid, its details', () => {
  const w = (s: string) => s.length * 7;
  it('a row of values with no row names: every cell as wide as the widest, lines with the same number of values', () => {
    const its = Array.from({ length: 6 }, (_, i) => item('v' + i, 'prop:x', null, 'value' + i, i === 2 ? 300 : 100));
    const L = layoutGrid(its, 900, 1, w);
    const widths = new Set(L.cells.map((c) => c.width));
    expect(widths.size).toBe(1);
    const ys = [...new Set(L.frames.map((f) => L.cells.find((c) => f.x >= c.x && f.x < c.x + c.width && f.y >= c.y && f.y < c.y + c.height)!.y))];
    const perLine = ys.map((y) => L.cells.filter((c) => c.y === y).length);
    expect(Math.max(...perLine) - Math.min(...perLine)).toBeLessThanOrEqual(1);
  });
  it('a grid starts where its section title does; the main example is centred in a box at least 160 tall', () => {
    const L = layoutGrid([{ ...item('base', 'reference', null, ''), colLabel: '', sectionLabel: '' }, item('a', 'prop:x', null, 'a'), item('b', 'prop:x', null, 'b')], 1000, 1, w);
    const title = L.headers.find((h) => h.kind === 'section')!;
    expect(Math.min(...L.cells.map((c) => c.x))).toBe(title.x);
    const box = L.boxes.find((b) => b.section === 'reference')!;
    expect(box.height).toBeGreaterThanOrEqual(160);
    const base = L.frames.find((f) => f.id === 'base')!;
    expect(Math.abs(base.x + base.width / 2 - (box.x + box.width / 2))).toBeLessThanOrEqual(BOX_PAD / 2 + 1);
  });

  it('seven values on three lines: 3, 2, 2 (none left alone)', () => {
    const its = Array.from({ length: 7 }, (_, i) => item('v' + i, 'prop:x', null, 'v' + i, 300));
    const L = layoutGrid(its, 1100, 1, (s: string) => s.length * 7);
    const rows = [...new Set(L.cells.map((c) => c.y))].map((y) => L.cells.filter((c) => c.y === y).length);
    expect(rows).toEqual([3, 2, 2]);
  });
});

describe('a long column label', () => {
  it('widens its column up to MAX_LABEL_W, not past it', async () => {
    const { layoutGrid, MAX_LABEL_W } = await import('../canvas/layout');
    const long = 'Owner · ' + 'x'.repeat(400);
    const g = layoutGrid([{ id: 'a', size: { width: 100, height: 40 }, section: 'examples', sectionLabel: 'Examples', row: null, col: 'a', colLabel: long }], 2000, 1, (s) => s.length * 7);
    const col = g.headers.find((h: any) => h.kind === 'col')!;
    expect(col.width).toBeLessThanOrEqual(MAX_LABEL_W + 1);
  });
});

describe('the last lines in two groups', () => {
  it('an empty line adds space and draws no header', async () => {
    const { layoutGrid } = await import('../canvas/layout');
    const it = [{ id: 'a', size: { width: 100, height: 40 }, section: 's', sectionLabel: 'S', row: null, col: 'a', colLabel: 'a' }];
    const one = layoutGrid(it, 1000, 1, (s) => s.length * 7, ['x', 'y']);
    const two = layoutGrid(it, 1000, 1, (s) => s.length * 7, ['x', '', 'y']);
    expect(two.headers.filter((h) => h.kind === 'footer').map((h) => h.text)).toEqual(['x', 'y']);
    const yOf = (g: any) => g.headers.find((h: any) => h.text === 'y').y;
    expect(yOf(two)).toBeGreaterThan(yOf(one));
  });
});

describe('a missing variant\'s line', () => {
  const it1 = [{ id: 'a', size: { width: 100, height: 40 }, section: 's', sectionLabel: 'S', row: null, col: 'a', colLabel: 'a' }];
  it('puts the names in one column, as wide as the widest, and the reason beside it', () => {
    const g = layoutGrid(it1, 1000, 1, (s) => s.length * 7, [{ name: 'color', text: 'x' }, { name: 'htmlType × kind', text: 'y' }, 'rest']);
    const f = g.headers.filter((h) => h.kind === 'footer');
    expect(f.map((h) => h.name)).toEqual(['color', 'htmlType × kind', undefined]);
    // the widest name, with room for its medium weight
    expect(f[0].nameWidth).toBe(Math.ceil('htmlType × kind'.length * 7 * 1.06));
    expect(f[1].nameWidth).toBe(f[0].nameWidth);
  });
  it('wraps the reason in the width beside the name, not the whole column', () => {
    const w = (s: string) => s.length * 7;
    const footW = layoutGrid(it1, 1000, 1, w, ['probe']).headers.find((h) => h.kind === 'footer')!.width;
    // a reason that fits the whole column on one line but not the room left beside a 10-letter name
    const text = Array.from({ length: Math.floor((footW - 20) / 7 / 5) }, () => 'abcd').join(' ');
    expect(w(text)).toBeLessThan(footW);
    const end = (g: ReturnType<typeof layoutGrid>) => g.headers.find((h) => h.text === 'end')!.y;
    const bare = layoutGrid(it1, 1000, 1, w, [{ text }, 'end']);
    const named = layoutGrid(it1, 1000, 1, w, [{ name: 'abcdefghij', text }, 'end']);
    expect(end(named) - end(bare)).toBe(20);
  });
  it('gives a name wider than its column the lines it breaks into', () => {
    const w = (s: string) => s.length * 7;
    const g = layoutGrid(it1, 1000, 1, w, [{ name: 'short', text: 'x' }, { name: 'a'.repeat(200), text: 'x' }, 'end']);
    const f = g.headers.filter((h) => h.kind === 'footer');
    // the long name is capped at a third of the column and breaks into lines: the next line starts below them all
    expect(f[1].nameWidth!).toBeLessThan(200 * 7);
    expect(f[2].y - f[1].y).toBeGreaterThanOrEqual(Math.ceil(200 * 7 / f[1].nameWidth!) * 20);
  });
  it('makes room for a reason that wraps beside its name', () => {
    const long = Array.from({ length: 60 }, () => 'word').join(' ');
    const short = layoutGrid(it1, 1000, 1, (s) => s.length * 7, [{ name: 'color', text: 'x' }, 'end']);
    const tall = layoutGrid(it1, 1000, 1, (s) => s.length * 7, [{ name: 'color', text: long }, 'end']);
    const yOf = (g: ReturnType<typeof layoutGrid>) => g.headers.find((h) => h.text === 'end')!.y;
    expect(yOf(tall)).toBeGreaterThan(yOf(short));
    expect(tall.height).toBeGreaterThan(short.height);
  });
  it('counts a long word cut where each line is full, not by total width', () => {
    // 57 characters of 13 px in 374 px: 28 per line, so three lines (total width / column says two)
    expect(breakLines('a'.repeat(57), 374, (s) => s.length * 13)).toBe(3);
    // a word that fits on its own goes to the next line whole
    expect(breakLines('ab cd', 2 * 13, (s) => s.length * 13)).toBe(2);
    // a word that doesn't starts a line of its own and breaks there
    expect(breakLines('ab ' + 'c'.repeat(5), 2 * 13, (s) => s.length * 13)).toBe(4);
  });
  it('keeps the last lines at most FOOT_MAX wide and their top on the 4 px grid', () => {
    const g = layoutGrid(it1, 1600, 1, (s) => s.length * 7, ['x']);
    const f = g.headers.find((h) => h.kind === 'footer')!;
    expect(f.width).toBe(FOOT_MAX);
    expect(f.y % 4).toBe(0);
  });
});

describe('a main example wider than its box', () => {
  it('starts at the box, so scrolling shows all of it from its start to its end', () => {
    const l = layoutGrid([{ ...item('base', 'reference', null, '', 1240, 80), sectionLabel: '' }], 800);
    const f = l.frames.find((x) => x.id === 'base')!;
    const bd = l.bands.find((b) => b.section === 'reference')!;
    expect(f.x).toBeGreaterThanOrEqual(bd.start);
    expect(bd.right).toBeGreaterThanOrEqual(f.x + f.width);
  });
});

describe('big cases shown smaller', () => {
  it('a section with a case taller than CASE_H is shown at one zoom: its tallest fits CASE_H and two fit side by side; never below SHRINK_MIN', async () => {
    const { sectionShrink, CASE_H, SHRINK_MIN } = await import('../canvas/layout');
    expect(sectionShrink([{ width: 300, height: 100 }, { width: 900, height: 300 }], 1100)).toBe(1);
    expect(sectionShrink([], 1100)).toBe(1);
    const s = sectionShrink([{ width: 552, height: 96 }, { width: 584, height: 520 }], 1080);
    expect(s).toBeLessThan(1);
    expect(520 * s).toBeLessThanOrEqual(CASE_H);
    expect(2 * (584 * s + 32)).toBeLessThanOrEqual(1080);
    expect(sectionShrink([{ width: 600, height: 5000 }], 1100)).toBe(SHRINK_MIN);
  });
  it('is not shown smaller when the zoom would be above SHRINK_MAX: a little smaller reads as the wrong size', async () => {
    const { sectionShrink, SHRINK_MAX } = await import('../canvas/layout');
    expect(SHRINK_MAX).toBe(0.75);
    // 320 / 420 = 76 %: shown whole; 320 / 430 = 74 %: shown smaller
    expect(sectionShrink([{ width: 552, height: 96 }, { width: 584, height: 420 }], 1080)).toBe(1);
    expect(sectionShrink([{ width: 552, height: 96 }, { width: 584, height: 430 }], 1080)).toBe(0.74);
    // shadcn-admin's four shrunk sections: 80 % and 88 % go back to 100 %, 51 % stays
    expect(sectionShrink([{ width: 400, height: 400 }], 1100)).toBe(1);
    expect(sectionShrink([{ width: 400, height: 627 }], 1100)).toBe(0.51);
  });
  it('says the note after its section\'s title', () => {
    const L = layoutGrid([{ id: 'a', size: { width: 100, height: 40 }, section: 's', sectionLabel: 'Open', sectionNote: '74 %', row: null, col: 'x', colLabel: 'x' }], 1000);
    expect(L.headers.find((h) => h.kind === 'section')!.note).toBe('74 %');
  });
});
