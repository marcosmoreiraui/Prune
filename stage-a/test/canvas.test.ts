import { describe, expect, it } from 'vitest';
import { layoutRows } from '../canvas/layout';

describe('canvas layout', () => {
  it('lays families in rows on the 4 px grid', () => {
    const l = layoutRows([
      { id: 'reference', frames: [{ id: 'base', size: { width: 400, height: 100 } }], hidden: 0 },
      { id: 'text', frames: [{ id: 'a', size: { width: 400, height: 120 } }, { id: 'b', size: { width: 375, height: 140 } }], hidden: 1 },
    ]);
    expect(l.rows[1].frames[1].x).toBe(40 + 400 + 32);
    expect(l.rows[1].identicalAt).toBeTruthy();
    for (const r of l.rows) for (const f of r.frames) { expect(f.x % 4).toBe(0); expect(f.y % 4).toBe(0); }
  });
});
