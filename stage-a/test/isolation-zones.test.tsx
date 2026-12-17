// @vitest-environment jsdom
// A replica's code is the app's code, run in the app's window:
// - a write its effects make through a fetch the app kept before prune loaded, or through a timer, a listener or
//   a read they leave pending, must not reach the network, also after the replica closed;
// - what the app itself changes in its <body> while a replica settles must stay; what the replica changed there
//   is undone.
// Counted on the browser's own fetch (a spy): what reaches it is what would reach the app's server.
import * as React from 'react';
import * as ReactDOM from 'react-dom';
import * as ReactDOMClient from 'react-dom/client';
import { act, useEffect } from 'react';
import { afterAll, describe, expect, it } from 'vitest';
import { loadPrune } from '../../package/loader-core.mjs';
import { runtime } from '../runtime/index';
import { findComponentsByName } from '../runtime/react-internals';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as any).requestAnimationFrame ||= (f: FrameRequestCallback) => setTimeout(() => f(performance.now()), 4);

// the browser's fetch: every call is a request that left the page
const sent: string[] = [];
(window as any).fetch = (input: any, init?: any) => {
  sent.push(String((init && init.method) || 'GET').toUpperCase() + ' ' + String(input));
  // an answer comes after the replica closed (a replica mounts and closes in well under this)
  return new Promise((r) => setTimeout(() => r({ ok: true, json: async () => ({}) }), 150));
};
const writes = () => sent.filter((s) => !/^GET /.test(s));
// prune's loader runs before the app's code (its bridge is set as the loader sets it)
loadPrune('http://localhost:1', { version: React.version }, {}, {});
document.querySelectorAll('script[data-prune]').forEach((s) => s.remove());
(window as any).__pruneBridge = { React: { ...React }, ReactDOM: { ...ReactDOM }, ReactDOMClient, version: React.version };
// an app module that keeps fetch when it loads (a data library's client)
const appFetch = window.fetch;

// the app's components already ran their effects in the app; armed, the replica's run them again
let armed = false;
let ticks = 0;
const post = (path: string) => window.fetch(path, { method: 'POST' });
function Bound() { useEffect(() => { if (armed) void appFetch('/api/bound', { method: 'POST' }); }, []); return <b>bound</b>; }
function Late() { useEffect(() => { if (armed) setTimeout(() => void post('/api/late'), 150); }, []); return <b>late</b>; }
function ReadThenWrite() { useEffect(() => { if (armed) void window.fetch('/api/read').then(() => post('/api/after-read')); }, []); return <b>read</b>; }
function Listens() { useEffect(() => { if (armed) window.addEventListener('focus', () => void post('/api/focus')); }, []); return <b>listens</b>; }
function Ticks() { useEffect(() => { if (armed) setInterval(() => { ticks++; }, 5); }, []); return <b>ticks</b>; }
function Locks() {
  useEffect(() => {
    if (!armed) return;
    document.body.setAttribute('data-scroll-locked', '1');
    const guard = document.createElement('span'); guard.className = 'replica-guard'; document.body.appendChild(guard);
  }, []);
  return <b>locks</b>;
}
function App() { return <div><Bound /><Late /><ReadThenWrite /><Listens /><Ticks /><Locks /></div>; }

const el = document.createElement('div'); document.body.appendChild(el);
const root = ReactDOMClient.createRoot(el);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function openAndClose(name: string, during?: () => void, settle = 20): Promise<void> {
  const m = runtime.capture(findComponentsByName(name)[0]);
  const p = runtime.mount(m.id, 'base', { settle });
  if (during) { await wait(5); during(); }
  const r = await p;
  runtime.unmount(r.cell);
}

describe('a replica\'s writes never leave, also after it closed', () => {
  it('renders the app', async () => {
    await act(async () => { root.render(<App />); });
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = false;
    armed = true;
    sent.length = 0;
    runtime.resetLogs();
  });
  it('a fetch the app kept before prune loaded is blocked', async () => {
    await openAndClose('Bound');
    expect(writes()).toEqual([]);
    expect(runtime.writes().some((w) => w.kind === 'fetch' && /\/api\/bound/.test(w.label))).toBe(true);
  });
  it('a timer it left fires no write after it closed', async () => {
    await openAndClose('Late');
    await wait(250);
    expect(writes()).toEqual([]);
  });
  it('a read it asked does not go on to a write after it closed', async () => {
    await openAndClose('ReadThenWrite');
    await wait(250);
    expect(writes()).toEqual([]);
  });
  it('a listener it left on the window writes nothing after it closed', async () => {
    await openAndClose('Listens');
    window.dispatchEvent(new Event('focus'));
    await wait(10);
    expect(writes()).toEqual([]);
  });
  it('an interval it left stops when it closes', async () => {
    await openAndClose('Ticks', undefined, 40);
    const at = ticks;
    await wait(40);
    expect(ticks).toBe(at);
  });
  it('the app writes again once the replica closed', async () => {
    void post('/api/app-own');
    expect(writes()).toEqual(['POST /api/app-own']);
    sent.length = 0;
  });
});

// The page closed while its cases were still mounting: its iframes are gone, the mount fails and gives no id to close
// (on MUI every write of the app was stopped until a reload)
describe('a replica whose page closed while it was mounting', () => {
  it('is closed too, and the app writes again', async () => {
    const page = document.createElement('div'); document.body.appendChild(page);
    const m = runtime.capture(findComponentsByName('Ticks')[0]);
    const p = runtime.mount(m.id, 'base', { settle: 40, isolated: true, place: { container: page, viewport: { width: 800, height: 600 }, offset: { x: 0, y: 0 } } });
    const failed = p.then(() => false, () => true);
    await wait(15);
    expect(runtime.cellIds()).toHaveLength(1);
    // a browser leaves the document of a removed iframe with no window; jsdom keeps it
    Object.defineProperty(page.querySelector('iframe')!.contentDocument!, 'defaultView', { configurable: true, value: null });
    page.remove();
    expect(await failed).toBe(true);
    expect(runtime.cellIds()).toEqual([]);
    const at = ticks;
    sessionStorage.setItem('cart', '1');
    expect(sessionStorage.getItem('cart')).toBe('1');
    void post('/api/app-own');
    expect(writes()).toEqual(['POST /api/app-own']);
    await wait(40);
    expect(ticks).toBe(at);
    sessionStorage.clear();
    sent.length = 0;
  });
  const place = (page: Element) => ({ container: page, viewport: { width: 800, height: 600 }, offset: { x: 0, y: 0 } });
  const appWrites = () => { sessionStorage.setItem('cart', '1'); const ok = sessionStorage.getItem('cart') === '1'; sessionStorage.clear(); return ok; };
  it('is closed at once when the page says it closed, without waiting for its mount to end', async () => {
    const page = document.createElement('div'); document.body.appendChild(page);
    const m = runtime.capture(findComponentsByName('Ticks')[0]);
    const done = runtime.mount(m.id, 'base', { settle: 200, isolated: true, place: place(page) as any }).catch(() => null);
    await wait(40);
    expect(runtime.cellIds()).toHaveLength(1);
    expect(appWrites()).toBe(false);
    // one that is still in the page stays
    runtime.closeDetached();
    expect(runtime.cellIds()).toHaveLength(1);
    page.remove();
    runtime.closeDetached();
    expect(runtime.cellIds()).toEqual([]);
    expect(appWrites()).toBe(true);
    // its mount ends later: it takes nothing off the count twice, and the next replica is held as ever
    await done;
    const again = document.createElement('div'); document.body.appendChild(again);
    const r = await runtime.mount(m.id, 'base', { settle: 10, isolated: true, place: place(again) as any });
    expect(appWrites()).toBe(false);
    runtime.unmount(r.cell);
    again.remove();
    expect(appWrites()).toBe(true);
  });
  it('is closed when it is drawn but can\'t be read after', async () => {
    const page = document.createElement('div'); document.body.appendChild(page);
    const m = runtime.capture(findComponentsByName('Bound')[0]);
    const failed = runtime.mount(m.id, 'base', { settle: 60, isolated: true, theme: 'light', place: place(page) as any }).then(() => false, () => true);
    // the light theme case is drawn twice: the page closes while the second one mounts
    for (let i = 0; i < 100 && runtime.cellIds().length < 2; i++) await wait(5);
    expect(runtime.cellIds()).toHaveLength(2);
    for (const f of page.querySelectorAll('iframe')) Object.defineProperty(f.contentDocument!, 'defaultView', { configurable: true, value: null });
    page.remove();
    expect(await failed).toBe(true);
    expect(runtime.cellIds()).toEqual([]);
    expect(appWrites()).toBe(true);
  });
  it('is not counted for ever when React can\'t start its root', async () => {
    const page = document.createElement('div'); document.body.appendChild(page);
    const m = runtime.capture(findComponentsByName('Bound')[0]);
    const b = (window as any).__pruneBridge, real = b.ReactDOMClient;
    b.ReactDOMClient = { ...real, createRoot: () => { throw new Error('no root'); } };
    try { await expect(runtime.mount(m.id, 'base', { settle: 10, isolated: true, place: place(page) as any })).rejects.toThrow(); } finally { b.ReactDOMClient = real; page.remove(); }
    expect(runtime.cellIds()).toEqual([]);
    expect(appWrites()).toBe(true);
  });
});

describe('only what a replica changed in the app document is undone', () => {
  it('the app\'s own toast and attribute stay; the replica\'s are undone', async () => {
    document.body.removeAttribute('data-theme');
    await openAndClose('Locks', () => {
      // the app, while the replica settles
      document.body.setAttribute('data-theme', 'dark');
      const toast = document.createElement('div'); toast.className = 'app-toast'; document.body.appendChild(toast);
    }, 40);
    expect(document.body.getAttribute('data-theme')).toBe('dark');
    expect(document.querySelectorAll('body > .app-toast')).toHaveLength(1);
    expect(document.body.hasAttribute('data-scroll-locked')).toBe(false);
    expect(document.querySelectorAll('body > .replica-guard')).toHaveLength(0);
  });
});

afterAll(() => { root.unmount(); });
