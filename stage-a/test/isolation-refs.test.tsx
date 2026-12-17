// @vitest-environment jsdom
// What a replica is handed never reaches the app: an app's ref on a
// child element (outside props on React 18, in props on React 19), the elements a render function returns, and a
// POST whose URL only names Next's dev routes. Runs on React 19 and 18 (vitest.react18.config.ts).
import * as React from 'react';
import * as ReactDOM from 'react-dom';
import * as ReactDOMClient from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { guardDeep, installCellNet, resetLogs, setRenderProbe, uninstallSafetyNet, writeLog } from '../runtime/isolation';
import { elementRefOutsideProps } from '../runtime/react-internals';

(window as any).__pruneBridge = { React, ReactDOM, ReactDOMClient };
afterEach(() => { uninstallSafetyNet(); resetLogs(); setRenderProbe(() => false); });

const refOf = (el: any) => elementRefOutsideProps(el) ?? el.props.ref;

describe('a replica gets its own refs', () => {
  it('on a child element the app wrote with its ref', () => {
    const appRef = React.createRef<HTMLInputElement>();
    const out = guardDeep(<div><input ref={appRef} /></div>, 'children');
    const child = (out as any).props.children;
    expect(refOf(child)).not.toBe(appRef);
    expect(refOf(child)).toEqual({ current: null });
  });

  it('in what a render function returns', () => {
    const appRef = React.createRef<HTMLInputElement>();
    setRenderProbe(() => true);
    const render = guardDeep(() => <input ref={appRef} />, 'render') as () => any;
    expect(refOf(render())).not.toBe(appRef);
  });
});

it("blocks a POST whose URL only names Next's dev routes", () => {
  const iframe = document.createElement('iframe');
  document.body.appendChild(iframe);
  const win = iframe.contentWindow as Window & typeof globalThis;
  const real = vi.fn(async () => ({ ok: true }));
  (win as any).fetch = real;
  installCellNet(win, 'c1');
  win.fetch('/api/save?next=/__nextjs', { method: 'POST' });
  expect(real).not.toHaveBeenCalled();
  expect(writeLog().map((w) => w.kind)).toEqual(['fetch']);
  win.fetch('/__nextjs_original-stack-frames', { method: 'POST' });
  expect(real).toHaveBeenCalledTimes(1);
});
