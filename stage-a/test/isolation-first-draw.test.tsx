// @vitest-environment jsdom
// What a replica changes in the app's document while it is first drawn is the replica's:
// createRoot's render alone only schedules the work, and it ran after the zone had closed, so a ref that writes on
// <body>, a class component's componentDidMount, or the <style> a CSS-in-JS library inserts while it renders
// (styled-components v5, JSS) were taken for the app's: not undone, and the style not kept for the cases. The first
// draw runs inside the zone now. No `act` here: the replica draws as it does in the browser.
import * as React from 'react';
import * as ReactDOM from 'react-dom';
import * as ReactDOMClient from 'react-dom/client';
import { act } from 'react';
import { afterAll, describe, expect, it } from 'vitest';
import { loadPrune } from '../../package/loader-core.mjs';
import { runtime } from '../runtime/index';
import { keptStyles } from '../runtime/isolation';
import { findComponentsByName } from '../runtime/react-internals';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as any).requestAnimationFrame ||= (f: FrameRequestCallback) => setTimeout(() => f(performance.now()), 4);
loadPrune('http://localhost:1', { version: React.version }, {}, {});
document.querySelectorAll('script[data-prune]').forEach((s) => s.remove());
(window as any).__pruneBridge = { React: { ...React }, ReactDOM: { ...ReactDOM }, ReactDOMClient, version: React.version };

// the app's components already drew in the app; armed, the replica's draw them again
let armed = false;
const CSS = '.sc-first-draw { color: rebeccapurple; }';
function RefWrites() {
  return <b ref={(n) => { if (armed && n) document.body.setAttribute('data-ref-wrote', '1'); }}>ref</b>;
}
class DidMount extends React.Component {
  componentDidMount() { if (armed) document.body.classList.add('did-mount'); }
  render() { return <b>class</b>; }
}
// a CSS-in-JS library that inserts its rule while the component renders
function Styled() {
  if (armed && !document.querySelector('style[data-sc-first-draw]')) {
    const s = document.createElement('style'); s.setAttribute('data-sc-first-draw', ''); s.textContent = CSS; document.head.appendChild(s);
  }
  return <b className="sc-first-draw">styled</b>;
}
function App() { return <div><RefWrites /><DidMount /><Styled /></div>; }

const el = document.createElement('div'); document.body.appendChild(el);
const root = ReactDOMClient.createRoot(el);
async function openAndClose(name: string): Promise<void> {
  const m = runtime.capture(findComponentsByName(name)[0]);
  const r = await runtime.mount(m.id, 'base', { settle: 20 });
  runtime.unmount(r.cell);
}

describe('a replica\'s first draw is in its zone', () => {
  it('renders the app', async () => {
    await act(async () => { root.render(<App />); });
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = false;
    armed = true;
  });
  it('a ref that writes on the app\'s <body> is undone', async () => {
    await openAndClose('RefWrites');
    expect(document.body.hasAttribute('data-ref-wrote')).toBe(false);
  });
  it('a class component\'s componentDidMount is undone', async () => {
    await openAndClose('DidMount');
    expect(document.body.classList.contains('did-mount')).toBe(false);
  });
  it('a style inserted while rendering is taken out of the app and kept for the cases', async () => {
    await openAndClose('Styled');
    expect(document.querySelector('style[data-sc-first-draw]')).toBeNull();
    expect([...keptStyles]).toContain(CSS);
  });
});

afterAll(() => { root.unmount(); });
