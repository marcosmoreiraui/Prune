// @vitest-environment jsdom
// A design prop whose values look the same until an on/off prop is on (`loadingPosition` needs `loading`):
// found by what is seen, never by name.
import React from 'react';
import ReactDOM from 'react-dom';
import * as ReactDOMClient from 'react-dom/client';
import { act } from 'react';
import { describe, expect, it } from 'vitest';
import { runtime } from '../runtime/index';
import { findComponentsByName } from '../runtime/react-internals';
import { getMoment } from '../runtime/capture';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
(window as any).__pruneBridge = { React: { ...React }, ReactDOM: { ...ReactDOM }, ReactDOMClient };
(globalThis as any).requestAnimationFrame ||= (f: FrameRequestCallback) => setTimeout(() => f(performance.now()), 4);

function Spin({ busy, pos, quiet }: { busy?: boolean; pos?: 'start' | 'end'; quiet?: boolean }) {
  // the spinner goes before or after the text, only while busy
  const spin = busy ? <i className="spinner" /> : null;
  return <button className="spin">{pos === 'end' ? null : spin}<b>{quiet ? '' : 'Go'}</b>{pos === 'end' ? spin : null}</button>;
}

function Tint({ tone, look }: { tone?: 'red' | 'blue'; look?: 'plain' | 'solid' }) {
  // the tone only colours a solid one
  return <button className="tint" style={{ background: look === 'solid' ? (tone === 'blue' ? 'rgb(0, 0, 255)' : 'rgb(255, 0, 0)') : 'transparent' }}>Go</button>;
}

function Hue({ tone, shade }: { tone?: 'red' | 'blue'; gap?: string; shade?: 'plain' | 'solid' }) {
  return <button className="hue" style={{ background: shade === 'solid' ? (tone === 'blue' ? 'rgb(0, 0, 255)' : 'rgb(255, 0, 0)') : 'transparent' }}>Go</button>;
}

function Brk({ pos, busy }: { pos?: 'start' | 'end'; busy?: boolean }) {
  // breaks only at one value with busy on: drawn, the two would differ by the error alone
  if (busy && pos === 'end') throw new Error('broken');
  return <button className="brk">Go</button>;
}

function Ico({ icon, at, busy }: { icon?: React.ReactNode; at?: 'start' | 'end'; busy?: boolean }) {
  // where the icon goes, only when there is one (a spinner while busy would show it too)
  const lead = busy ? <i className="spinner" /> : icon;
  return <button className="ico">{at === 'end' ? null : lead}<b>Go</b>{at === 'end' ? lead : null}</button>;
}

function Tri({ pos, busy }: { pos?: 'a' | 'b' | 'c'; busy?: boolean }) {
  // busy shows only at the third value (the first two look the same with it on too)
  return <button className="tri">{busy && pos === 'c' ? <i className="spinner" /> : null}<b>Go</b></button>;
}

function Part({ pos, kind, mode }: { pos?: 'a' | 'b' | 'c'; kind?: 'p' | 'q'; mode?: 'x' | 'y' }) {
  // kind q tells only the third value apart; mode y tells all three apart
  const mark = mode === 'y' ? <i>{pos}</i> : kind === 'q' && pos === 'c' ? <i className="q" /> : null;
  return <button className="part">{mark}<b>Go</b></button>;
}

function Paint({ tone, look }: { tone?: 'red' | 'blue'; look?: 'plain' | 'ghost' | 'line' | 'solid'; size?: 's' | 'm' | 'l' | 'xl' }) {
  // the tone colours nothing with `ghost` (as plain), only the text with `line`, the text and the whole box with
  // `solid`; size changes nothing
  const c = tone === 'blue' ? 'rgb(0, 0, 255)' : 'rgb(255, 0, 0)';
  return <button className="paint" style={{ background: look === 'solid' ? c : 'transparent' }}><b style={{ color: look === 'line' || look === 'solid' ? c : 'rgb(0, 0, 0)' }}>Go</b></button>;
}

describe('a prop that only shows with another on', () => {
  it('is found by drawing two of its values again with each on/off prop on', async () => {
    const el = document.createElement('div'); document.body.appendChild(el);
    await act(async () => { ReactDOMClient.createRoot(el).render(<Spin pos="start" />); });
    const m = runtime.capture(findComponentsByName('Spin')[0]);
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = false;
    const target: any = getMoment(m.id);
    target.options = { pos: { values: ['start', 'end'], from: 'type' }, busy: { values: [false, true], from: 'type' }, quiet: { values: [false, true], from: 'type' } };
    target.typed = true; target.branches = [];
    const box = document.createElement('div'); document.body.appendChild(box);
    const got = await runtime.revealWith(m.id, 'pos', ['opt-pos-start', 'opt-pos-end'], { container: box, viewport: { width: 400, height: 300 }, offset: { x: 0, y: 0 } } as any);
    expect(got).toEqual({ prop: 'busy', value: true });
    expect(target.silent).toBeUndefined();
    expect(target.needs).toEqual({ pos: { prop: 'busy', value: true } });
  });

  it('or with another design prop at one of its values, when no on/off prop does it', async () => {
    const el = document.createElement('div'); document.body.appendChild(el);
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    await act(async () => { ReactDOMClient.createRoot(el).render(<Tint tone="red" />); });
    const m = runtime.capture(findComponentsByName('Tint')[0]);
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = false;
    const target: any = getMoment(m.id);
    target.options = { tone: { values: ['red', 'blue'], from: 'type' }, look: { values: ['plain', 'solid'], from: 'type', def: 'plain' } };
    target.typed = true; target.branches = [];
    const box = document.createElement('div'); document.body.appendChild(box);
    const got = await runtime.revealWith(m.id, 'tone', ['opt-tone-red', 'opt-tone-blue'], { container: box, viewport: { width: 400, height: 300 }, offset: { x: 0, y: 0 } } as any);
    expect(got).toEqual({ prop: 'look', value: 'solid' });
    expect(target.needs).toEqual({ tone: { prop: 'look', value: 'solid' } });
  });

  it('draws all the values, not only two: a difference only the third shows is found', async () => {
    const el = document.createElement('div'); document.body.appendChild(el);
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    await act(async () => { ReactDOMClient.createRoot(el).render(<Tri pos="a" />); });
    const m = runtime.capture(findComponentsByName('Tri')[0]);
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = false;
    const target: any = getMoment(m.id);
    target.options = { pos: { values: ['a', 'b', 'c'], from: 'type' }, busy: { values: [false, true], from: 'type' } };
    target.typed = true; target.branches = [];
    const box = document.createElement('div'); document.body.appendChild(box);
    const got = await runtime.revealWith(m.id, 'pos', ['opt-pos-a', 'opt-pos-b', 'opt-pos-c'], { container: box, viewport: { width: 400, height: 300 }, offset: { x: 0, y: 0 } } as any);
    expect(got).toEqual({ prop: 'busy', value: true });
    expect(target.silent).toBeUndefined();
  });

  // the first prop that separates the values wins (no search; the playground shows the others)
  it('keeps to the first other prop that makes them differ, even when a later one would tell more apart', async () => {
    const el = document.createElement('div'); document.body.appendChild(el);
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    await act(async () => { ReactDOMClient.createRoot(el).render(<Part pos="a" />); });
    const m = runtime.capture(findComponentsByName('Part')[0]);
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = false;
    const target: any = getMoment(m.id);
    target.options = { pos: { values: ['a', 'b', 'c'], from: 'type' }, kind: { values: ['p', 'q'], from: 'type', def: 'p' }, mode: { values: ['x', 'y'], from: 'type', def: 'x' } };
    target.typed = true; target.branches = [];
    const box = document.createElement('div'); document.body.appendChild(box);
    const got = await runtime.revealWith(m.id, 'pos', ['opt-pos-a', 'opt-pos-b', 'opt-pos-c'], { container: box, viewport: { width: 400, height: 300 }, offset: { x: 0, y: 0 } } as any);
    expect(got).toEqual({ prop: 'kind', value: 'q' });
  });

  it('keeps the first trial that makes the values differ, not the one with which they show most', async () => {
    const el = document.createElement('div'); document.body.appendChild(el);
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    await act(async () => { ReactDOMClient.createRoot(el).render(<Paint tone="red" />); });
    const m = runtime.capture(findComponentsByName('Paint')[0]);
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = false;
    const target: any = getMoment(m.id);
    // `line` comes first and already makes them differ, in the text only; `solid`, later, would show more
    target.options = { tone: { values: ['red', 'blue'], from: 'type' }, size: { values: ['s', 'm', 'l', 'xl'], from: 'type', def: 's' }, look: { values: ['plain', 'ghost', 'line', 'solid'], from: 'type', def: 'plain' } };
    target.typed = true; target.branches = [];
    const box = document.createElement('div'); document.body.appendChild(box);
    // the trial chosen is kept only when a measurement asks for it
    (window as any).__prune = { revealScores: [] };
    const got = await runtime.revealWith(m.id, 'tone', ['opt-tone-red', 'opt-tone-blue'], { container: box, viewport: { width: 400, height: 300 }, offset: { x: 0, y: 0 } } as any);
    expect(got).toEqual({ prop: 'look', value: 'line' });
    expect(target.needs).toEqual({ tone: { prop: 'look', value: 'line' } });
    const [score] = (window as any).__prune.revealScores;
    expect(score.chose).toEqual({ prop: 'look', value: 'line' });
    expect(score.scored.map((x: any) => x.value)).toEqual(['line']);
    // rounds: size m, look ghost, size l, look line (it differs), size xl, look solid. The trials are drawn a few at
    // a time (12 cases at once), so all six are drawn together, and the
    // first in that order that differs is kept, not the one that shows most
    expect((window as any).__prune.revealTrials.values).toBe(6);
    delete (window as any).__prune;
  });

  it('tries the other props one value each first: a prop with many values that change nothing costs one trial', async () => {
    const el = document.createElement('div'); document.body.appendChild(el);
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    await act(async () => { ReactDOMClient.createRoot(el).render(<Hue tone="red" />); });
    const m = runtime.capture(findComponentsByName('Hue')[0]);
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = false;
    const target: any = getMoment(m.id);
    target.options = { tone: { values: ['red', 'blue'], from: 'type' }, gap: { values: ['a', 'b', 'c', 'd'], from: 'type', def: 'a' }, shade: { values: ['plain', 'solid'], from: 'type', def: 'plain' } };
    target.typed = true; target.branches = [];
    const box = document.createElement('div'); document.body.appendChild(box);
    (window as any).__prune = {};
    const got = await runtime.revealWith(m.id, 'tone', ['opt-tone-red', 'opt-tone-blue'], { container: box, viewport: { width: 400, height: 300 }, offset: { x: 0, y: 0 } } as any);
    expect(got).toEqual({ prop: 'shade', value: 'solid' });
    // gap b, shade solid, gap c, gap d: one value of each prop first, so shade is reached second and not after all
    // of gap's; drawn together (at most 6 trials of 2 values at once), the four are one round
    expect((window as any).__prune.revealTrials.values).toBe(4);
    delete (window as any).__prune;
  });

  it('or with a slot the use leaves out, filled with what another use passes, before any on/off prop (never made up)', async () => {
    const el = document.createElement('div'); document.body.appendChild(el);
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    await act(async () => { ReactDOMClient.createRoot(el).render(<Ico at="start" />); });
    const m = runtime.capture(findComponentsByName('Ico')[0]);
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = false;
    const target: any = getMoment(m.id);
    const sample = <svg className="glyph" />;
    target.options = { at: { values: ['start', 'end'], from: 'type' }, busy: { values: [false, true], from: 'type' }, icon: { values: [], from: 'type', node: true, sample } };
    target.typed = true; target.branches = [];
    const box = document.createElement('div'); document.body.appendChild(box);
    const got = await runtime.revealWith(m.id, 'at', ['opt-at-start', 'opt-at-end'], { container: box, viewport: { width: 400, height: 300 }, offset: { x: 0, y: 0 } } as any);
    expect(got).toEqual({ prop: 'icon', value: sample });
    // without a sample there is nothing to fill: the on/off prop it is
    target.needs = undefined; target.options.icon = { values: [], from: 'type', node: true };
    expect(await runtime.revealWith(m.id, 'at', ['opt-at-start', 'opt-at-end'], { container: box, viewport: { width: 400, height: 300 }, offset: { x: 0, y: 0 } } as any)).toEqual({ prop: 'busy', value: true });
  });

  it('marks a prop that nothing makes differ as silent', async () => {
    const el = document.createElement('div'); document.body.appendChild(el);
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    await act(async () => { ReactDOMClient.createRoot(el).render(<Hue tone="red" />); });
    const m = runtime.capture(findComponentsByName('Hue')[0]);
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = false;
    const target: any = getMoment(m.id);
    target.options = { gap: { values: ['a', 'b'], from: 'type', def: 'a' }, tone: { values: ['red', 'blue'], from: 'type' } };
    target.typed = true; target.branches = [];
    const box = document.createElement('div'); document.body.appendChild(box);
    const got = await runtime.revealWith(m.id, 'gap', ['opt-gap-a', 'opt-gap-b'], { container: box, viewport: { width: 400, height: 300 }, offset: { x: 0, y: 0 } } as any);
    expect(got).toBeNull();
    expect(target.silent).toEqual(['gap']);
  });
});

describe('the search for what a prop needs, around the page', () => {
  const place = () => { const box = document.createElement('div'); document.body.appendChild(box); return { container: box, viewport: { width: 400, height: 300 }, offset: { x: 0, y: 0 } } as any; };
  async function moment(node: React.ReactElement, name: string) {
    const el = document.createElement('div'); document.body.appendChild(el);
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    await act(async () => { ReactDOMClient.createRoot(el).render(node); });
    const m = runtime.capture(findComponentsByName(name)[0]);
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = false;
    return { id: m.id, target: getMoment(m.id) as any };
  }

  it('draws each trial from a copy: the moment the page reads keeps no trial while it searches', async () => {
    const { id, target } = await moment(<Spin pos="start" />, 'Spin');
    target.options = { pos: { values: ['start', 'end'], from: 'type' }, quiet: { values: [false, true], from: 'type' }, busy: { values: [false, true], from: 'type' } };
    target.typed = true; target.branches = [];
    const seen: unknown[] = [];
    const mount = runtime.mount;
    (runtime as any).mount = function (this: any, ...a: any[]) { seen.push(getMoment(id)!.needs); return (mount as any).apply(this, a); };
    try {
      expect(await runtime.revealWith(id, 'pos', ['opt-pos-start', 'opt-pos-end'], place())).toEqual({ prop: 'busy', value: true });
    } finally { (runtime as any).mount = mount; }
    expect(seen.length).toBeGreaterThan(2);
    expect(seen.every((x) => x === undefined)).toBe(true);
    expect(target.needs).toEqual({ pos: { prop: 'busy', value: true } });
  });

  it('stops when the page closes: no trial drawn, nothing marked', async () => {
    const { id, target } = await moment(<Spin pos="start" />, 'Spin');
    target.options = { pos: { values: ['start', 'end'], from: 'type' }, busy: { values: [false, true], from: 'type' } };
    target.typed = true; target.branches = []; target.silent = undefined; target.needs = undefined;
    let mounts = 0;
    const mount = runtime.mount;
    (runtime as any).mount = function (this: any, ...a: any[]) { mounts++; return (mount as any).apply(this, a); };
    try {
      expect(await runtime.revealWith(id, 'pos', ['opt-pos-start', 'opt-pos-end'], place(), () => true)).toBeNull();
    } finally { (runtime as any).mount = mount; }
    expect(mounts).toBe(0);
    expect(target.needs).toBeUndefined();
    expect(target.silent).toBeUndefined();
  });

  it('does not take a case that fails to draw with the trial on for a difference', async () => {
    const { id, target } = await moment(<Brk pos="start" />, 'Brk');
    target.options = { pos: { values: ['start', 'end'], from: 'type' }, busy: { values: [false, true], from: 'type' } };
    target.typed = true; target.branches = [];
    expect(await runtime.revealWith(id, 'pos', ['opt-pos-start', 'opt-pos-end'], place())).toBeNull();
    expect(target.needs).toBeUndefined();
  });
});
