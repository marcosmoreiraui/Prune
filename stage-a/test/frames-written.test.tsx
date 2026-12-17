// @vitest-environment jsdom
// The line of a component's code that wrote what a spot on the screen belongs to, on
// React 19 (`_debugStack`) and React 18 (`_debugSource`): this file imports nothing of prune's interface,
// so the React 18 run (vitest.react18.config.ts) takes it too.
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { findComponentsByName, framesWrittenBy } from '../runtime/react-internals';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
function Toolbar() { return <section><button data-testid="save">Save</button></section>; }
function Page() { return <main><h1>Invoices</h1><Toolbar /></main>; }

describe('the spot under the pointer, in any React prune runs on', () => {
  it("the line that wrote it: the element's own, in the component that wrote it", async () => {
    const el = document.createElement('div'); document.body.appendChild(el);
    await act(async () => { createRoot(el).render(<Page />); });
    const toolbar = findComponentsByName('Toolbar')[0];
    expect(framesWrittenBy(el.querySelector('[data-testid="save"]')!, toolbar)[0]).toMatch(/Toolbar|frames-written/);
    expect(framesWrittenBy(el.querySelector('h1')!, toolbar)).toEqual([]);
    expect(framesWrittenBy(el.querySelector('h1')!, findComponentsByName('Page')[0]).length).toBe(1);
  });
});
