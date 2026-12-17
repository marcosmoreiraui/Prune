// @vitest-environment jsdom
// What the theme note compares: the root background a case's document takes from the app's styles, with
// and without the theme prune turns on (the .dark class on the case's <html>).
import React from 'react';
import ReactDOM from 'react-dom';
import * as ReactDOMClient from 'react-dom/client';
import { act } from 'react';
import { describe, expect, it } from 'vitest';
import { runtime } from '../runtime/index';
import { findComponentsByName } from '../runtime/react-internals';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
(window as any).__pruneBridge = { React: { ...React }, ReactDOM: { ...ReactDOM }, ReactDOMClient };
(globalThis as any).requestAnimationFrame ||= (f: FrameRequestCallback) => setTimeout(() => f(performance.now()), 4);

function Tile() { return <div className="tile">Go</div>; }

async function colors(css: string) {
  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);
  const el = document.createElement('div'); document.body.appendChild(el);
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  await act(async () => { ReactDOMClient.createRoot(el).render(<Tile />); });
  const m = runtime.capture(findComponentsByName('Tile').at(-1));
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = false;
  const box = document.createElement('div'); document.body.appendChild(box);
  const place = { container: box, viewport: { width: 400, height: 300 }, offset: { x: 0, y: 0 } } as any;
  const a = await runtime.mount(m.id, 'base', { settle: 20, isolated: true, place, theme: 'light' });
  const b = await runtime.mount(m.id, 'base', { settle: 20, isolated: true, place, theme: 'dark' });
  const out = [runtime.docColors(a.cell), runtime.docColors(b.cell)];
  runtime.unmount(a.cell); runtime.unmount(b.cell); style.remove();
  return out;
}

describe('the colours the theme note compares', () => {
  it('differ when the app styles a dark root', async () => {
    const [light, dark] = await colors('html { background-color: rgb(255, 255, 255); } html.dark { background-color: rgb(10, 10, 10); }');
    expect(light).not.toEqual(dark);
  });
  it('are the same when the app has no dark root', async () => {
    const [light, dark] = await colors('html { background-color: rgb(255, 255, 255); }');
    expect(light).toEqual(dark);
  });
});
