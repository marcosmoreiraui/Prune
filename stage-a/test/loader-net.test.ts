// prune's loader holds the page's network before the app's code runs:
// a fetch or sendBeacon the app keeps from then on calls the hub's current one, which prune's safety net
// replaces once its runtime loads. Vite inlines the loader: holdNetwork goes with it.
import { describe, expect, it } from 'vitest';
import { holdNetwork } from '../../package/loader-core.mjs';
import prune from '../../package/vite.mjs';

describe('the loader holds the network', () => {
  it('a fetch and a sendBeacon kept by the app follow the hub', async () => {
    const calls: string[] = [];
    const nav: any = { sendBeacon: (u: string) => { calls.push('native beacon ' + u); return true; } };
    const w: any = { fetch: (u: string) => { calls.push('native ' + u); return Promise.resolve('ok'); }, navigator: nav };
    holdNetwork(w);
    const kept = w.fetch, keptBeacon = w.navigator.sendBeacon;
    await kept('/a');
    w.__pruneNet.fetch = (u: string) => { calls.push('net ' + u); return Promise.resolve('held'); };
    w.__pruneNet.beacon = (u: string) => { calls.push('net beacon ' + u); return true; };
    expect(await kept('/b')).toBe('held');
    keptBeacon('/c');
    expect(calls).toEqual(['native /a', 'net /b', 'net beacon /c']);
    // a second loader leaves the first hub
    const hub = w.__pruneNet; holdNetwork(w); expect(w.__pruneNet).toBe(hub);
  });
  it('is inlined with the Vite loader', () => {
    const env = { ...process.env };
    delete process.env.VITEST;
    try {
      const serve = (prune() as any[]).find((p) => p.apply === 'serve');
      const code = serve.load('\0virtual:prune-dev-loader');
      expect(code).toContain('function holdNetwork');
      expect(code).toContain('holdNetwork(window)');
    } finally { Object.assign(process.env, env); }
  });
});
