// A grid wider than the column scrolls sideways; where it goes on, its cases fade at the edge.
// The fade was one strip in prune's dark canvas colour, from the grid's top to its
// bottom: over the app's white cases it read as a black smear, and it covered the playground under the main example.
// Now one fade per case the edge cuts, as tall as that case and in its own background.
import { describe, expect, it } from 'vitest';
import { edgeFades } from '../canvas/layout';

const band = { section: 'states', top: 100, bottom: 700, left: 40, right: 1600, clip: 1000, start: 60, gridBottom: 650 };
// three rows of one wide case each, with the page between them
const rows = [100, 300, 500].map((y) => ({ x: 60, y, width: 1540, height: 150, bg: '#fff' }));

describe('the fades of a scrolled grid', () => {
  it('scrolled to the middle: one per case on each side, as tall as the case, in its background, never between rows', () => {
    const f = edgeFades(band, 200, rows);
    expect(f).toHaveLength(6);
    expect(f.filter((x) => x.side === 'start').map((x) => [x.x, x.y, x.height, x.bg])).toEqual([[60, 100, 150, '#fff'], [60, 300, 150, '#fff'], [60, 500, 150, '#fff']]);
    expect(f.filter((x) => x.side === 'end').every((x) => x.x === 1000 - 32)).toBe(true);
  });

  it('at the start only the end fades, at the end only the start', () => {
    expect(edgeFades(band, 0, rows).every((x) => x.side === 'end')).toBe(true);
    expect(edgeFades(band, 600, rows).every((x) => x.side === 'start')).toBe(true);
  });

  it('nothing over what lies outside the grid (the playground under the main example) or a case the edge does not cut', () => {
    const playground = { x: 60, y: 660, width: 1540, height: 120 };
    const narrow = { x: 400, y: 100, width: 300, height: 150 };
    expect(edgeFades(band, 200, [playground, narrow])).toEqual([]);
  });
});
