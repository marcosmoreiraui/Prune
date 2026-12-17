// @vitest-environment jsdom
// A library component that draws an element it got through a prop other than `children` (Base UI's
// `render={<a/>}`, cloned with a ref by its useRender): the clone keeps the stack (React 19) or `_source`
// (React 18) of the app line that wrote the `<a>`, so it says nothing of where the library component is.
// Before, the gate took Base UI's Button for the app's (its file was the app's line) and opened it instead of
// the design system's Button: every variant drew the same. And with `render={<Link/>}` the gate must still
// pick the design system's Button, not the page (passesAlong keeps reading `children` only).
import * as React from 'react';
import { act, cloneElement, useRef } from 'react';
import * as ReactDOM from 'react-dom';
import * as ReactDOMClient from 'react-dom/client';
import { createRoot } from 'react-dom/client';
import { beforeAll, describe, expect, it } from 'vitest';
import { definitionFramesOf, findComponentsByName } from '../runtime/react-internals';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// like Base UI's Button: reads its props, clones `render` with a ref
function LibButton(props: { render?: React.ReactElement; className?: string; children?: React.ReactNode }) {
  const ref = useRef(null);
  const { render, className, children } = props;
  return cloneElement(render || <button />, { ref, className, 'data-lib': '' } as any, children);
}
function DsButton({ variant = 'default', render, children }: { variant?: string; render?: React.ReactElement; children?: React.ReactNode }) {
  return <LibButton className={`btn-${variant}`} render={render}>{children}</LibButton>;
}
function LinkLike(props: any) { return <a {...props} />; }
function AppUse() {
  return (
    <div>
      <DsButton render={<a href="#">go</a>} variant="secondary">Go</DsButton>
      <DsButton render={<LinkLike href="#" />} variant="ghost">Next</DsButton>
    </div>
  );
}

beforeAll(async () => {
  (window as any).__pruneBridge = { React, ReactDOM, ReactDOMClient, version: React.version };
  const el = document.createElement('div'); document.body.appendChild(el);
  await act(async () => { createRoot(el).render(<AppUse />); });
});

describe('an element got through a prop other than children, cloned', () => {
  it('does not give the library component the app\'s line: its own function does', () => {
    const frames = definitionFramesOf(findComponentsByName('LibButton')[0]);
    expect(frames.some((l) => /\bAppUse\b/.test(l))).toBe(false);
    expect(frames[0]).toMatch(/at (\S+\.)?LibButton /);
    // React 18 names the frame after the component but takes the line from the `<a>`'s source: not that line
    const src = require('node:fs').readFileSync(__filename, 'utf8').split('\n');
    const aLine = src.findIndex((l: string) => l.includes('render={<a href="#">go</a>}')) + 1;
    expect(frames[0]).not.toMatch(new RegExp(`:${aLine}:\\d+\\)?$`));
  });

  it('with render={<Link/>}, the gate picks the design system\'s Button, not the page', async () => {
    const { defaultIndex } = await import('../runtime/gate');
    const link = findComponentsByName('LinkLike')[0];
    const lib = (n: string) => ({ file: `/a/node_modules/@base-ui/react/${n}.js`, absFile: `/a/node_modules/@base-ui/react/${n}.js`, line: 1, column: 1, library: true });
    const app = (f: string) => ({ file: f, absFile: f, line: 1, column: 1, library: false });
    const libButton = findComponentsByName('LibButton').find((f) => f.memoizedProps.render && f.memoizedProps.render.type === LinkLike)!;
    const ds = findComponentsByName('DsButton').find((f) => f.memoizedProps.variant === 'ghost')!;
    const page = findComponentsByName('AppUse')[0];
    const chain = [
      { id: 'l', name: 'LinkLike', fiber: link, file: app('/a/src/LinkLike.tsx') as any, wrote: 0 },
      { id: 'b', name: 'LibButton', fiber: libButton, file: lib('button') as any, wrote: 1 },
      { id: 'd', name: 'DsButton', fiber: ds, file: app('/a/packages/ds/button.tsx') as any, wrote: 2 },
      { id: 'p', name: 'AppUse', fiber: page, file: app('/a/src/AppUse.tsx') as any, wrote: 3 },
    ];
    // LinkLike is the app's here (next/link would be a library's): the case that matters is the library one
    chain[0].file = lib('link') as any;
    expect(chain[await defaultIndex(chain)].name).toBe('DsButton');
  });
});
