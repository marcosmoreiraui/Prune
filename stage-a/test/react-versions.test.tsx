// @vitest-environment jsdom
// What prune reads of a component in either React it runs on:
// where the component is defined, where it was written, which elements a clone came from, the hooks
// dispatcher and the owner, and an error in a replica. The same file runs on React 19 (vitest.config.ts) and
// on React 18.3 and 18.2 (vitest.react18.config.ts).
import * as React from 'react';
import * as ReactDOM from 'react-dom';
import * as ReactDOMClient from 'react-dom/client';
import { act, cloneElement, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { callerFramesOf, cameFrom, definitionFramesOf, findComponentsByName, frameBelow, installInterceptor, missingFor, passedChildrenOf, sourceFrame } from '../runtime/react-internals';
import { parseFrame, resolveFrame } from '../runtime/source';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const v18 = /^18\./.test(React.version);
const bridge = { React, ReactDOM, ReactDOMClient, version: React.version };

function Badge({ tone = 'plain', children }: { tone?: string; children?: React.ReactNode }) { return <span data-tone={tone}>{children}</span>; }
function Counted() { const [n] = useState(1); return <b>{n}</b>; }
const Fwd = React.forwardRef<HTMLElement, { label: string }>(function FwdLabel({ label }, ref) { return <i ref={ref as any}>{label}</i>; });
const Memo = React.memo(function MemoTag({ t }: { t: string }) { return <u>{t}</u>; });
// like Radix's Slot: the clone gets a ref, so React 18 makes the cloner its owner
function Slot({ children }: { children: React.ReactElement }) { const ref = React.useRef(null); return cloneElement(children, { 'data-slot': '', ref } as any); }
function Page() {
  return <main><Badge tone="ok">x</Badge><Counted /><Fwd label="f" /><Memo t="m" /><Slot><a href="#">link</a></Slot></main>;
}

let root: ReturnType<typeof createRoot>;
beforeAll(async () => {
  (window as any).__pruneBridge = bridge;
  const el = document.createElement('div'); document.body.appendChild(el);
  root = createRoot(el);
  await act(async () => { root.render(<Page />); });
});
afterAll(async () => { await act(async () => root.unmount()); delete (window as any).__pruneBridge; });

describe('the React prune runs on', () => {
  it('has the internals prune needs', () => {
    expect(missingFor(bridge)).toEqual([]);
  });
});

describe('where a component is defined', () => {
  it('a frame inside its own function, for a plain function, forwardRef and memo', () => {
    for (const [name, fn] of [['Badge', 'Badge'], ['Counted', 'Counted'], ['FwdLabel', 'FwdLabel'], ['MemoTag', 'MemoTag']] as const) {
      const f = findComponentsByName(name)[0];
      expect(f, name).toBeTruthy();
      const frames = definitionFramesOf(f);
      expect(frames.length, name).toBeGreaterThan(0);
      expect(frames[0], name).toMatch(new RegExp(`at (\\S+\\.)?${fn} `));
      expect(frames[0], name).toMatch(/react-versions\.test\.tsx/);
    }
  });
  it.runIf(v18)('React 18: not where an element it got and cloned was written (the clone keeps that `_source`)', () => {
    const frames = definitionFramesOf(findComponentsByName('Slot')[0]);
    expect(frames[0]).toMatch(/at (\S+\.)?Slot /);
    // the <a> it clones was written by Page: no frame of the clone's source
    expect(frames.some((l) => /at Slot \(file:/.test(l))).toBe(false);
  });
  it.skipIf(v18)("Safari: a component whose own frame the engine dropped (a tail call) is found by calling it", () => {
    const f = findComponentsByName('Badge')[0];
    const span = f.child;
    const saved = span._debugStack;
    // Safari's stack for `return <span …/>` in a module: the JSX factory, then React's bottom frame, no Badge
    span._debugStack = { stack: '@http://localhost:3801/node_modules/.vite/deps/react_jsx-dev-runtime.js:193:88\nreact_stack_bottom_frame@http://localhost:3801/node_modules/.vite/deps/client.js:12868:21\nrenderWithHooks@http://localhost:3801/node_modules/.vite/deps/client.js:4219:37' };
    try {
      const frames = definitionFramesOf(f);
      expect(frames.length).toBe(1);
      expect(frames[0]).toMatch(/at (\S+\.)?Badge /);
      expect(frames[0]).toMatch(/react-versions\.test\.tsx/);
    } finally { span._debugStack = saved; }
  });
  it('leaves the dispatcher and the stack limit as they were', () => {
    const I = v18 ? (React as any).__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED.ReactCurrentDispatcher : (React as any).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
    const key = v18 ? 'current' : 'H';
    const before = I[key], limit = Error.stackTraceLimit;
    // Slot writes nothing with a source of its own: its function is called
    const f = findComponentsByName('Slot')[0];
    definitionFramesOf(f);
    expect(I[key]).toBe(before);
    expect(Error.stackTraceLimit).toBe(limit);
  });
});

describe('where a component was written', () => {
  it('the line of its owner that wrote `<Badge …>`', () => {
    const f = findComponentsByName('Badge')[0];
    const frames = callerFramesOf(f);
    expect(frames.length).toBeGreaterThan(0);
    expect(frames[0]).toMatch(/react-versions\.test\.tsx/);
    if (v18) expect(frames[0]).toMatch(/^\s*at Page \(file:\/\//);
  });
  it('React 18: a source on disk is its own location, with no map to ask', async () => {
    const frame = sourceFrame({ fileName: '/work/shop/src/components/Badge.tsx', lineNumber: 12, columnNumber: 5 }, 'Page')!;
    expect(frame).toBe('    at Page (file:///work/shop/src/components/Badge.tsx:12:5)');
    const loc = await resolveFrame(parseFrame(frame)!);
    expect(loc).toMatchObject({ absFile: '/work/shop/src/components/Badge.tsx', file: 'src/components/Badge.tsx', line: 12, column: 5, library: false });
    expect((await resolveFrame(parseFrame(sourceFrame({ fileName: '/work/shop/node_modules/kit/x.js', lineNumber: 1, columnNumber: 1 }, 'X')!)!))!.library).toBe(true);
    // a folder with a space and a `%` in its name
    const spaced = sourceFrame({ fileName: '/work/My App/100%/src/Card.tsx', lineNumber: 3, columnNumber: 2 }, 'Page')!;
    expect(await resolveFrame(parseFrame(spaced)!)).toMatchObject({ absFile: '/work/My App/100%/src/Card.tsx', line: 3, column: 2 });
    expect(sourceFrame(null, 'X')).toBe(null);
    expect(sourceFrame({ fileName: '', lineNumber: 0 }, 'X')).toBe(null);
  });
  it('a frame of a module webpack eval\'d has no map to fetch: its path says whose file it is, not where in it', async () => {
    const lib = parseFrame('    at SlotClone (webpack-internal:///./node_modules/@radix-ui/react-slot/dist/index.mjs:52:11)');
    expect(lib).toMatchObject({ fn: 'SlotClone', url: 'webpack-internal:///./node_modules/@radix-ui/react-slot/dist/index.mjs', line: 52, column: 11 });
    const calls: string[] = [];
    const before = globalThis.fetch;
    globalThis.fetch = (async (u: string) => { calls.push(String(u)); return new Response('', { status: 404 }); }) as any;
    try {
      expect(await resolveFrame(lib!)).toMatchObject({ absFile: 'node_modules/@radix-ui/react-slot/dist/index.mjs', line: 0, library: true });
      const app = parseFrame('    at Chip (webpack-internal:///(pages-dir-browser)/./components/Probe.tsx:12:9)')!;
      expect(await resolveFrame(app)).toMatchObject({ absFile: 'components/Probe.tsx', file: 'components/Probe.tsx', line: 0, column: 0, library: false });
    } finally { globalThis.fetch = before; }
    expect(calls).toEqual([]);
    const { fileOf } = await import('../runtime/gate');
    const fake = { tag: 0, type: function SlotClone() {}, _debugStack: { stack: 'Error\n    at jsxDEV (x)\n    at SlotClone (webpack-internal:///./node_modules/@radix-ui/react-slot/dist/index.mjs:52:11)' } } as any;
    fake.child = { tag: 5, type: 'a', _debugOwner: fake, _debugStack: fake._debugStack, sibling: null, child: null };
    expect(await fileOf(fake)).toMatchObject({ library: true });
  });
});

describe('a clone', () => {
  it('is matched to the very element it came from, not to another of its type', () => {
    const slot = findComponentsByName('Slot')[0];
    const passed = passedChildrenOf(slot);
    // the fiber of the cloned <a>
    const a = slot.child;
    expect(a.type).toBe('a');
    expect(cameFrom(a, passed)).toBe(true);
    // in both versions the element is known by what React keeps on it, not by its type
    expect(passed.stacks.size).toBe(1);
    expect(passed.types.size).toBe(0);
    const other = findComponentsByName('Badge')[0].child;
    expect(cameFrom(other, passed)).toBe(false);
  });
});

describe('calling a component to find where it is defined (React 18)', () => {
  it.runIf(v18)('happens only for one that wrote nothing with a source, with the safety net on and the console quiet', async () => {
    const { runtime } = await import('../runtime/index');
    const { readLog, writeLog } = await import('../runtime/isolation');
    void readLog;
    let calls = 0;
    const realFetch = window.fetch;
    (window as any).fetch = async () => { calls++; return new Response(''); };
    const warn = vi.spyOn(console, 'warn');
    // a function that writes before its first hook (it only passes its children on: no source of its own)
    function Sneaky(p: { children: React.ReactNode }) { void window.fetch('/track', { method: 'POST' }); console.warn('sneaky'); return <>{p.children}</>; }
    const el = document.createElement('div'); document.body.appendChild(el);
    const r = createRoot(el);
    await act(async () => { r.render(<Sneaky><a href="#">x</a></Sneaky>); });
    const before = calls, logged = writeLog().length;
    warn.mockClear();
    void runtime;
    definitionFramesOf(findComponentsByName('Sneaky')[0]);
    expect(calls).toBe(before);
    expect(writeLog().length).toBe(logged + 1);
    expect(warn).not.toHaveBeenCalled();
    // a component whose JSX has a source is not called at all
    const badgeCalls = { n: 0 };
    function Counted2() { badgeCalls.n++; return <i>c</i>; }
    await act(async () => { r.render(<><Sneaky><a href="#">x</a></Sneaky><Counted2 /></>); });
    const n = badgeCalls.n;
    definitionFramesOf(findComponentsByName('Counted2')[0]);
    expect(badgeCalls.n).toBe(n);
    await act(async () => r.unmount());
    (window as any).fetch = realFetch;
    warn.mockRestore();
  });
});

describe('the frame of a call', () => {
  it('is the one right above the caller, past what the two stacks share', () => {
    const control = 'Error\n    at frameOfCall (prune.js:10:5)\n    at fileOf (prune.js:40:1)\n    at async x (prune.js:50:1)';
    const sample = 'Error\n    at Object.get (prune.js:3:1)\n    at useState (react.js:1:1)\n    at Badge (app.js:7:3)\n    at frameOfCall (prune.js:12:9)\n    at fileOf (prune.js:40:1)\n    at async x (prune.js:50:1)';
    expect(frameBelow(sample, control)).toBe('    at Badge (app.js:7:3)');
    expect(frameBelow('', control)).toBe(null);
    // a sample cut at the stack limit shares no frame with the control: nothing can be told
    expect(frameBelow('Error\n    at a (x.js:1:1)\n    at b (x.js:2:1)\n    at c (x.js:3:1)', control)).toBe(null);
  });
});

describe('the interceptor', () => {
  it('seeds a replica through the dispatcher and gives it back on dispose', async () => {
    const I = installInterceptor({ ...bridge, ReactDOM: { ...ReactDOM } } as any);
    const source = { seedFor: (_p: string, i: number, kind: string) => (kind === 'state' && i === 0 ? { value: 7 } : null), portalHost: () => null, liveStore: (g: any) => g };
    const el = document.createElement('div'); document.body.appendChild(el);
    const r = createRoot(el);
    I.setActive(1);
    await act(async () => { r.render(<I.Marker source={source}><Counted /></I.Marker>); });
    I.setActive(0);
    expect(el.textContent).toBe('7');
    await act(async () => r.unmount());
    I.dispose();
    // after dispose the app renders as before
    const el2 = document.createElement('div'); document.body.appendChild(el2);
    const r2 = createRoot(el2);
    await act(async () => { r2.render(<Counted />); });
    expect(el2.textContent).toBe('1');
    await act(async () => r2.unmount());
  });
});
