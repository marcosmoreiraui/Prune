// @vitest-environment jsdom
// A component keeps in its state the elements its children register from an effect (Radix's Select
// builds its hidden native <option>s this way). The replica mounts those children again and they
// register again: the captured registrations are left out of the seed so nothing is doubled.
import * as React from 'react';
import * as ReactDOM from 'react-dom';
import * as ReactDOMClient from 'react-dom/client';
import { act, createContext, useContext, useLayoutEffect, useMemo, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { capture } from '../runtime/capture';
import { findComponentsByName, withoutOwnRegistrations } from '../runtime/react-internals';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
(window as any).__pruneBridge = { React, ReactDOM, ReactDOMClient };

const Ctx = createContext<(e: ReactNode) => void>(() => {});
function Item({ value }: { value: string }) {
  const add = useContext(Ctx);
  const option = useMemo(() => <option value={value}>{value}</option>, [value]);
  useLayoutEffect(() => { add(option); }, [add, option]);
  return null;
}
function Picker({ extra }: { extra: ReactNode }) {
  const [options, setOptions] = useState<Set<ReactNode>>(() => new Set([extra]));
  const add = useMemo(() => (e: ReactNode) => setOptions((s) => new Set(s).add(e)), []);
  return <Ctx.Provider value={add}><Item value="a" /><Item value="b" /><select>{[...options]}</select></Ctx.Provider>;
}

describe('registrations in a seeded state', () => {
  it('leaves out the elements made inside the component and keeps the ones from outside', async () => {
    const el = document.createElement('div'); document.body.appendChild(el);
    function App() { return <Picker extra={<option value="x">x</option>} />; }
    await act(async () => { createRoot(el).render(<App />); });
    expect(el.querySelectorAll('option')).toHaveLength(3);
    const m = capture(findComponentsByName('Picker')[0]);
    const state = [...m.fibers.values()][0].hooks.find((h: any) => h.kind === 'state')!.value as Set<any>;
    expect(state.size).toBe(3);
    const seeded = withoutOwnRegistrations(state, m.fiber) as Set<any>;
    expect([...seeded].map((e) => e.props.value)).toEqual(['x']);
  });
});

describe('JSX a component keeps in its own state', () => {
  // a component that builds steps or tabs as elements and keeps them in state is not a registration:
  // its children do not make them again, so they stay in the seed
  it('stays: only elements made by the descendants of the state holder are left out', async () => {
    const el = document.createElement('div'); document.body.appendChild(el);
    function Steps() {
      const [steps] = useState(() => [<li key="a">a</li>, <li key="b">b</li>]);
      return <ul>{steps}</ul>;
    }
    await act(async () => { createRoot(el).render(<Steps />); });
    const m = capture(findComponentsByName('Steps')[0]);
    const state = [...m.fibers.values()][0].hooks.find((h: any) => h.kind === 'state')!.value as any[];
    expect(withoutOwnRegistrations(state, m.fiber)).toHaveLength(2);
  });
});


