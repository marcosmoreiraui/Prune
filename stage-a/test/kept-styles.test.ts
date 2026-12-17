// @vitest-environment jsdom
// The styles a replica's library adds to the app's <head> are taken out of the app and kept for the replicas,
// in the order the library added them: two rules of the same weight are settled by that order (MUI's
// `.x.Mui-disabled` before `.x.MuiButton-loading`, so a loading button's label is transparent).
import { describe, expect, it } from 'vitest';
import { inZone, keptStyles, openZone, watchAppDom } from '../runtime/isolation';

// what a replica runs is in its zone (its effects, as a library's insertion effect)
openZone('k');
const asReplica = (fn: () => void) => inZone('k', fn);

describe('styles a replica added to the app', () => {
  it('are kept in the order they were added, and taken out of the app', async () => {
    const undo = watchAppDom();
    const a = document.createElement('style'); a.textContent = '.x.d { color: grey; }';
    const b = document.createElement('style'); b.textContent = '.x.l { color: transparent; }';
    // one after the other, as a library inserts them
    asReplica(() => { document.head.appendChild(a); document.head.appendChild(b); });
    await new Promise((r) => setTimeout(r, 0));
    undo();
    const kept = [...keptStyles];
    expect(kept.indexOf('.x.d { color: grey; }')).toBeGreaterThanOrEqual(0);
    expect(kept.indexOf('.x.d { color: grey; }')).toBeLessThan(kept.indexOf('.x.l { color: transparent; }'));
    expect(a.isConnected || b.isConnected).toBe(false);
  });
  it('a style the library took out again is not kept', async () => {
    const undo = watchAppDom();
    const c = document.createElement('style'); c.textContent = '.gone { color: red; }';
    asReplica(() => { document.head.appendChild(c); c.remove(); });
    await new Promise((r) => setTimeout(r, 0));
    undo();
    expect([...keptStyles]).not.toContain('.gone { color: red; }');
  });
});
