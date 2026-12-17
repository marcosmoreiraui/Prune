// @vitest-environment jsdom
// A slot no use in the app fills gets the page's own sample, by what its type accepts.
import React from 'react';
import ReactDOM from 'react-dom';
import * as ReactDOMClient from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { stageA } from '../runtime/variants';

(window as any).__pruneBridge = { React: { ...React }, ReactDOM: { ...ReactDOM }, ReactDOMClient };

describe('a slot no use in the app fills', () => {
  const R = (window as any).__pruneBridge;
  const base = (accepts?: 'text' | 'element') => ({ props: {}, typed: true, interactive: false, branches: [], options: { icon: { values: [], node: true, from: 'type', ...(accepts ? { accepts } : {}) } } });
  it('takes the text sample when its type accepts text, said so on the case', () => {
    const c = stageA(base('text') as any).find((x) => x.id === 'node-icon')!;
    expect(c.at!.fn(undefined)).toBe('Sample');
    expect(c.place.col.key).toBe('battery.setSample');
  });
  it('takes a generic icon when it accepts only one element, the same for every slot', () => {
    const c = stageA(base('element') as any).find((x) => x.id === 'node-icon')!;
    const el = c.at!.fn(undefined) as any;
    expect(R.React.isValidElement(el)).toBe(true);
    expect(el.type).toBe('svg');
    expect(el.props['data-prune-sample']).toBe('');
  });
  it('is named at the end of the page only when its type accepts neither', () => {
    const m0: any = base();
    stageA(m0);
    expect(m0.omitted).toEqual([]);
    const m1: any = { ...base(), declared: { props: { icon: { own: true, node: true, fn: false, object: false, values: 0 } }, left: {} } };
    stageA(m1);
    expect(m1.omitted.map((x: any) => x.reason)).toEqual(['no-sample']);
  });
});

