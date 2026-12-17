// @vitest-environment jsdom
// The Examples are read from the app's code once; when the types arrive after (a design prop known only then),
// they are grouped again from the same uses, without reading the code again.
import React from 'react';
import ReactDOM from 'react-dom';
import * as ReactDOMClient from 'react-dom/client';
import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { runtime, setPropsServer } from '../runtime/index';
import { findComponentsByName } from '../runtime/react-internals';
import { getMoment } from '../runtime/capture';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
(window as any).__pruneBridge = { React: { ...React }, ReactDOM: { ...ReactDOM }, ReactDOMClient };

function Pill({ tone, children }: { tone?: 'calm' | 'loud'; children?: React.ReactNode }) { return <b className={'pill ' + (tone || 'calm')}>{children}</b>; }

describe('the Examples when the types arrive late', () => {
  it('are grouped again from the uses already read', async () => {
    const el = document.createElement('div'); document.body.appendChild(el);
    await act(async () => { ReactDOMClient.createRoot(el).render(<Pill tone="loud">Hi</Pill>); });
    const m = runtime.capture(findComponentsByName('Pill')[0]);
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = false;
    const use = (file: string, props: Record<string, string>) => ({ file, line: 1, owner: file, props, dynamic: [], spread: false, children: { text: 'Hi', elements: [], dynamic: false, parts: [{ text: 'Hi' }] } });
    const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ total: 2, uses: [use('A', { tone: 'calm' }), use('B', {})] }) }));
    vi.stubGlobal('fetch', fetch);
    setPropsServer('http://prune.test');
    const target: any = getMoment(m.id);
    // before the types: tone is not known as design, the two uses look like the opened one
    target.options = {}; target.declared = undefined;
    const first = await runtime.examples(m.id, '/src/Pill.tsx');
    expect(first!.examples).toHaveLength(0);
    // the types arrive: tone is a design prop, so each use is its own example
    target.options = { tone: { values: ['calm', 'loud'], from: 'type', def: 'calm' } }; target.declared = { props: { tone: { own: true } }, left: {} };
    const again = await runtime.examples(m.id, '/src/Pill.tsx');
    expect(again!.examples.map((e: any) => e.place.col.text)).toEqual(['A', 'B']);
    expect(fetch).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });
});
