// @vitest-environment jsdom
// A case that fails while drawing stays a case with its error, in React 18 and 19 alike: an error in its
// render or in one of its effects is kept in the cell, the cell can be closed, and the app goes on. React 18
// has no onUncaughtError for its roots, so what no boundary catches would be thrown out of its scheduler;
// prune's own boundary around the providers keeps it in the cell.
import * as React from 'react';
import * as ReactDOM from 'react-dom';
import * as ReactDOMClient from 'react-dom/client';
import { act, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { describe, expect, it } from 'vitest';
import { runtime } from '../runtime/index';
import { findComponentsByName } from '../runtime/react-internals';
import { getCell } from '../runtime/replica';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
(window as any).__pruneBridge = { React: { ...React }, ReactDOM: { ...ReactDOM }, ReactDOMClient, version: React.version };
(globalThis as any).requestAnimationFrame ||= (f: FrameRequestCallback) => setTimeout(() => f(performance.now()), 4);

let breakRender = false, breakEffect = false;
function Fragile({ label }: { label: string }) {
  if (breakRender) throw new Error('render broke');
  return <span className="fragile">{label}</span>;
}
function Late({ label }: { label: string }) {
  useEffect(() => { if (breakEffect) throw new Error('effect broke'); }, []);
  return <em>{label}</em>;
}
// a portal prune does not see (createPortal bound before prune patched ReactDOM): it lands in the app's body,
// prune takes it back after the case mounts, and React 18 fails to remove it when the case closes
function Corner({ label }: { label: string }) {
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => { setHost(document.body); }, []);
  return <i>{label}{host && createPortal(<span className="corner-note">{label}</span>, host)}</i>;
}
function Page() { return <div><Fragile label="a" /><Late label="b" /><Corner label="c" /></div>; }

describe('a case that fails while drawing', () => {
  it('keeps its error, is closed clean, and the app goes on', async () => {
    const el = document.createElement('div'); document.body.appendChild(el);
    const root = ReactDOMClient.createRoot(el);
    await act(async () => { root.render(<Page />); });
    const unhandled: unknown[] = [];
    const onError = (e: ErrorEvent) => { unhandled.push(e.error); e.preventDefault(); };
    window.addEventListener('error', onError);
    const quiet = console.error; console.error = () => {};
    try {
      (globalThis as any).IS_REACT_ACT_ENVIRONMENT = false;
      for (const [name, set, msg] of [['Fragile', () => { breakRender = true; }, 'render broke'], ['Late', () => { breakEffect = true; }, 'effect broke']] as const) {
        const m = runtime.capture(findComponentsByName(name)[0]);
        set();
        const r = await runtime.mount(m.id, 'base', { settle: 0 });
        const cell = getCell(r.cell)!;
        expect(cell.errors.map((e) => e.msg), name).toContain(msg);
        expect(cell.content.querySelector('[data-prune-render-error]'), name).not.toBeNull();
        runtime.unmount(r.cell);
        expect(getCell(r.cell), name).toBeFalsy();
      }
      // the portal prune does not see: whatever React reports when the case closes stays prune's
      const corner = await runtime.mount(runtime.capture(findComponentsByName('Corner')[0]).id, 'base', { settle: 20 });
      runtime.unmount(corner.cell);
      expect(document.querySelectorAll('body > .corner-note').length).toBe(1);
      await new Promise((r) => setTimeout(r, 20));
      expect(unhandled).toEqual([]);
      // while a replica is open, an error of the app itself still reaches the app's listeners as before (React
      // 18 reports one a boundary of the app caught; React 19 does not report those)
      const open = await runtime.mount(runtime.capture(findComponentsByName('Fragile')[0]).id, 'base', { settle: 0 });
      function Boom() { useEffect(() => { throw new Error('app broke'); }, []); return null; }
      class Catch extends React.Component<{ children: React.ReactNode }, { err: boolean }> {
        state = { err: false };
        static getDerivedStateFromError() { return { err: true }; }
        render() { return this.state.err ? null : this.props.children; }
      }
      const other = document.createElement('div'); document.body.appendChild(other);
      const appRoot = ReactDOMClient.createRoot(other);
      appRoot.render(<Catch><Boom /></Catch>);
      await new Promise((r) => setTimeout(r, 50));
      expect(unhandled.map((e: any) => e && e.message).includes('app broke')).toBe(/^18\./.test(React.version));
      runtime.unmount(open.cell);
      appRoot.unmount();
    } finally {
      breakRender = false; breakEffect = false;
      console.error = quiet;
      window.removeEventListener('error', onError);
      (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    }
    // the app was not touched and still renders
    await act(async () => { root.render(<Page />); });
    expect(el.querySelector('.fragile')!.textContent).toBe('a');
    await act(async () => root.unmount());
  });
  // what a replica's effect tells the app (an event) can break a listener of the app's: that error is the app's, and its
  // own error tracker must see it
  it('an error of an app listener that a replica\'s event ran reaches the app; one of the replica\'s listener does not', async () => {
    let armed = false;
    function Tells() {
      useEffect(() => {
        if (!armed) return;
        const mine = () => { throw new Error('replica listener broke'); };
        window.addEventListener('filters', mine);
        window.dispatchEvent(new Event('filters'));
        document.body.dispatchEvent(new Event('opened', { bubbles: true }));
        return () => window.removeEventListener('filters', mine);
      }, []);
      return <b>tells</b>;
    }
    const el = document.createElement('div'); document.body.appendChild(el);
    const root = ReactDOMClient.createRoot(el);
    await act(async () => { root.render(<Tells />); });
    const seen: string[] = [];
    const onError = (e: ErrorEvent) => { seen.push(e.error.message); e.preventDefault(); };
    const broken = (e: Event) => { throw new Error('app listener broke: ' + e.type); };
    window.addEventListener('error', onError);
    window.addEventListener('filters', broken); document.addEventListener('opened', broken);
    const quiet = console.error; console.error = () => {};
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = false;
    const before = EventTarget.prototype.dispatchEvent;
    try {
      armed = true;
      const r = await runtime.mount(runtime.capture(findComponentsByName('Tells')[0]).id, 'base', { settle: 10 });
      expect(r.errors).toEqual([]);
      runtime.unmount(r.cell);
      expect(seen).toEqual(['app listener broke: filters', 'app listener broke: opened']);
    } finally {
      window.removeEventListener('error', onError);
      window.removeEventListener('filters', broken); document.removeEventListener('opened', broken);
      console.error = quiet;
      (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    }
    expect(EventTarget.prototype.dispatchEvent).toBe(before);
    await act(async () => root.unmount());
  });
});
