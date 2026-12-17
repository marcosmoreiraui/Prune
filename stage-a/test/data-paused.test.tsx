// @vitest-environment jsdom
// A replica of a component that reads SWR never fetches: SWR asks its config `isPaused()` before every
// request, and the config the replica's hook keeps in a ref answers yes, also after the hook writes the ref
// again (SWR does on every render). Without it, the replica's request answers into the app's live cache.
// The hook here does what SWR's does with its config.
import * as React from 'react';
import * as ReactDOM from 'react-dom';
import * as ReactDOMClient from 'react-dom/client';
import { act, useDebugValue, useEffect, useLayoutEffect, useRef } from 'react';
import { describe, expect, it } from 'vitest';
import { runtime } from '../runtime/index';
import { findComponentsByName } from '../runtime/react-internals';
import { pausedDataConfig } from '../runtime/isolation';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
(window as any).__pruneBridge = { React: { ...React }, ReactDOM: { ...ReactDOM }, ReactDOMClient, version: React.version };
(globalThis as any).requestAnimationFrame ||= (f: FrameRequestCallback) => setTimeout(() => f(performance.now()), 4);

const cache = new Map<string, unknown>();
const config = { cache, isPaused: () => false, dedupingInterval: 2000, revalidateOnFocus: true };
let fetches = 0;
function useData(key: string) {
  const configRef = useRef(config);
  // SWR calls it last: what comes after is not the library's hook any more, so these effects run in the replica and
  // the pause alone stops them (the library itself: test/swr-real.test.tsx)
  useDebugValue(null);
  useLayoutEffect(() => { configRef.current = config; });
  useEffect(() => {
    if (configRef.current.isPaused()) return;
    fetches++;
    cache.set(key, 'from a request');
  }, [key]);
  return cache.get(key);
}
function Card() { const d = useData('/api/user'); return <div className="card">{String(d ?? 'none')}</div>; }

describe('a data library config held in a ref', () => {
  it('is paused in a replica, kept paused when written again, and left alone in the app', async () => {
    const el = document.createElement('div'); document.body.appendChild(el);
    const root = ReactDOMClient.createRoot(el);
    await act(async () => { root.render(<Card />); });
    expect(fetches).toBe(1);
    cache.set('/api/user', 'the app\'s');
    const m = runtime.capture(findComponentsByName('Card')[0]);
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = false;
    for (const isolated of [false, true]) {
      const r = await runtime.mount(m.id, 'base', { settle: 0, isolated });
      await new Promise((ok) => setTimeout(ok, 30));
      expect(fetches, `isolated: ${isolated}`).toBe(1);
      expect(cache.get('/api/user')).toBe('the app\'s');
      runtime.unmount(r.cell);
    }
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    // the app's own config is the same object as before, not paused
    expect(config.isPaused()).toBe(false);
    await act(async () => root.unmount());
  });
  it('is recognized by its shape, and anything else is left as it is', () => {
    const paused = pausedDataConfig(config);
    expect(paused).not.toBe(config);
    expect(paused.isPaused()).toBe(true);
    expect(paused.cache).toBe(cache);
    expect(pausedDataConfig(paused)).toBe(paused);
    expect(pausedDataConfig(config)).toBe(paused);
    for (const other of [null, 1, { current: 1 }, { isPaused: () => false }, { cache: new Map(), dedupingInterval: 1 }]) expect(pausedDataConfig(other)).toBe(other);
  });
});
