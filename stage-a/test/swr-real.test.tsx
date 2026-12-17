// @vitest-environment jsdom
// The app's SWR (the library itself, not a stand-in) stays the app's while a replica is open: a replica is never one
// of a key's readers, so the app's `mutate(key)` asks again as ever, and nothing the replica does writes the app's cache.
import * as React from 'react';
import * as ReactDOM from 'react-dom';
import * as ReactDOMClient from 'react-dom/client';
import { act, useCallback, useDebugValue, useEffect, useRef, useSyncExternalStore } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import useSWR, { SWRConfig, mutate, useSWRConfig } from 'swr';
import useSWRMutation from 'swr/mutation';
import useSWRInfinite, { unstable_serialize as infiniteKey } from 'swr/infinite';
import { runtime } from '../runtime/index';
import { findComponentsByName } from '../runtime/react-internals';

(window as any).__pruneBridge = { React: { ...React }, ReactDOM: { ...ReactDOM }, ReactDOMClient, version: React.version };
(globalThis as any).requestAnimationFrame ||= (f: FrameRequestCallback) => setTimeout(() => f(performance.now()), 4);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

let asked: string[] = [];
let answer = 0;
const fetcher = async (k: string) => { asked.push(k); return 'answer ' + ++answer; };
// the app's components ran their effects in the app already; armed, the replica's run them again
let armed = false;
const OPTS = { dedupingInterval: 0, revalidateOnFocus: false };
function Card({ k }: { k: string }) { const { data } = useSWR(k, fetcher, OPTS); return <div className="card">{data ?? 'none'}</div>; }
function Other({ k }: { k: string }) { const { data } = useSWR(k, fetcher, { ...OPTS, revalidateOnMount: false }); return <p className="other">{data ?? 'none'}</p>; }
function Bound({ k }: { k: string }) { const s = useSWR(k, fetcher, OPTS); useEffect(() => { if (armed) void s.mutate('from a replica', { revalidate: false }); }, []); return <i>{s.data}</i>; }
function Clears({ k }: { k: string }) { const { data } = useSWR(k, fetcher, OPTS); const { cache } = useSWRConfig(); useEffect(() => { if (armed) (cache as any).clear(); }, []); return <i>{data}</i>; }
function Global({ k }: { k: string }) { const { data } = useSWR(k, fetcher, OPTS); useEffect(() => { if (armed) void mutate(k, 'from a replica', { revalidate: false }); }, []); return <i>{data}</i>; }
function Pages({ k }: { k: string }) { const s = useSWRInfinite((i: number) => k + '?page=' + i, fetcher, OPTS); useEffect(() => { if (armed) void s.setSize(3); }, []); return <i>{String(s.data?.length)}</i>; }
/** a component's own effects, written after its useSWR: not SWR's, they run in the replica */
let ownEffects = 0;
function Own({ k }: { k: string }) { const { data } = useSWR(k, fetcher, OPTS); useEffect(() => { if (armed) ownEffects++; }, []); return <i>{data}</i>; }
// what keeps SWR's config in a ref and is not useSWR, and what the component writes around them: its own, all of it
const own = () => { if (armed) ownEffects++; };
const send = async () => 'sent';
const noStore = () => () => {};
let broken = 0, soon: Promise<number> | null = null;
const OWN: Record<string, React.FC<{ k: string }>> = {
  Mutation({ k }) { useSWRMutation(k, send); const fmt = useCallback((n: number) => 'n' + n, []); useEffect(own, []); return <i>{fmt(1)}</i>; },
  Both({ k }) { const { data } = useSWR(k, fetcher, OPTS); useSWRMutation(k, send); const fmt = useCallback(() => 'n1', []); useEffect(own, []); return <i title={data}>{fmt()}</i>; },
  Between({ k }) { useSWRMutation(k, send); useEffect(own, []); const { data } = useSWR(k, fetcher, OPTS); return <i title={data}>n1</i>; },
  Config({ k }) { const c = useRef(useSWRConfig()); const fmt = useCallback(() => 'n1', []); useEffect(own, []); return <i title={k + typeof c.current}>{fmt()}</i>; },
  ConfigAndStore({ k }) { const c = useRef(useSWRConfig()); const s = useSyncExternalStore(noStore, () => 'n1', () => 'n1'); const fmt = useCallback(() => s, []); useEffect(own, []); return <i title={k + typeof c.current}>{fmt()}</i>; },
  // a render that stops halfway (React 19 waits for `use` and goes on with the same component), the hook left open
  Waits({ k }) { useEffect(own, []); useDebugValue('own'); const c = useRef(useSWRConfig()); const s = useSyncExternalStore(noStore, () => 'n1', () => 'n1'); if (armed && (React as any).use) { broken++; (React as any).use(soon ||= Promise.resolve(1)); } return <i title={k + typeof c.current}>{s}</i>; },
};
let live: Map<string, any>;

const roots: ReactDOMClient.Root[] = [];
async function app(node: React.ReactNode) {
  const el = document.createElement('div'); document.body.appendChild(el);
  const root = ReactDOMClient.createRoot(el); roots.push(root);
  // until the app's effects ran (they go together, this one last), however busy the machine, and its data came
  const render = async (n: React.ReactNode) => {
    await new Promise<void>((done) => { const Drawn = () => { useEffect(() => { done(); }); return null; }; root.render(<>{n}<Drawn /></>); });
    await wait(40);
  };
  await render(node);
  return { el, render };
}
const open = (name: string) => runtime.mount(runtime.capture(findComponentsByName(name)[0]).id, 'base', { settle: 10, isolated: true });
afterEach(() => { runtime.clear(); for (const r of roots.splice(0)) r.unmount(); armed = false; asked = []; document.body.innerHTML = ''; });

describe.each([['the default cache', false], ['a cache of the app\'s own (SWRConfig)', true]])('SWR with %s', (_n, own) => {
  const provider = new Map();
  const Wrap = ({ children }: { children: React.ReactNode }) => (own ? <SWRConfig value={{ provider: () => provider }}>{children}</SWRConfig> : <>{children}</>);
  let seq = 0;
  const key = () => `/api/${own ? 'own' : 'default'}/${++seq}`;
  let appMutate: typeof mutate;
  function Mutate() { appMutate = useSWRConfig().mutate as any; live = useSWRConfig().cache as any; return null; }
  const tree = (n: React.ReactNode) => <Wrap>{n}<Mutate /></Wrap>;

  it('the app\'s mutate(key) still asks when the reader that was there first is gone', async () => {
    const k = key();
    const a = await app(tree(<Card key="c" k={k} />));
    const r = await open('Card');
    expect(r.errors).toEqual([]);
    await a.render(tree([<Card key="c" k={k} />, <Other key="o" k={k} />]));
    await a.render(tree([<Other key="o" k={k} />]));
    asked = [];
    await appMutate(k);
    await wait(20);
    expect(asked).toEqual([k]);
    expect(a.el.querySelector('.other')!.textContent).toBe('answer ' + answer);
  });

  it.each([['Bound', Bound], ['Global', Global], ['Clears', Clears]])('what a replica\'s effect mutates (%s) does not reach the app', async (name, C) => {
    if (own && name === 'Global') return; // the imported mutate writes the default cache only
    const k = key();
    await app(tree(<C k={k} />));
    const before = live.get(k)?.data;
    armed = true;
    await open(name);
    await wait(30);
    expect(before).toMatch(/^answer/);
    expect(live.get(k)?.data).toBe(before);
    expect(runtime.writes().some((w) => w.kind === 'cache')).toBe(true);
  });

  it('SWR Infinite: the page count a replica sets does not reach the app', async () => {
    const k = key();
    await app(tree(<Pages k={k} />));
    const ik = infiniteKey((i: number) => k + '?page=' + i);
    const before = live.get(ik)._l;
    armed = true; asked = [];
    await open('Pages');
    await wait(30);
    expect(live.get(ik)._l).toBe(before);
    expect(asked).toEqual([]);
  });

  it.each(Object.keys(OWN))('only useSWR\'s own hooks are touched, never the component\'s: %s', async (name) => {
    const k = key(), C = OWN[name]; C.displayName = name;
    await app(tree(<C k={k} />));
    armed = true; ownEffects = 0; broken = 0; soon = null;
    const r = await open(name);
    expect(r.errors).toEqual([]);
    expect(ownEffects).toBe(1);
    if (name === 'Waits' && (React as any).use) expect(broken).toBeGreaterThan(1);
    expect(runtime.visibleText(r.cell, 'cell')).toBe('n1');
  });

  it('the component\'s own effects still run, and the app writes its cache as before', async () => {
    const k = key();
    await app(tree(<Own k={k} />));
    armed = true; ownEffects = 0;
    const r = await open('Own');
    expect(ownEffects).toBe(1);
    await appMutate(k, 'from the app', { revalidate: false });
    expect(live.get(k).data).toBe('from the app');
    runtime.unmount(r.cell);
    expect(Object.prototype.hasOwnProperty.call(live, 'set')).toBe(false);
  });
});
