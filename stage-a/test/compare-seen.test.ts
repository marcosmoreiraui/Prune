// Whether two cases look different (the search for what a block needs), not whether they
// are built the same: a row reversed around its only child (Ant Design Button's iconPosition without an icon)
// looks the same, and a colour does not.
import { describe, expect, it } from 'vitest';
import { compareSignatures, seenChange, LAYOUT, COLOR, TYPE } from '../runtime/compare';
import type { Signature } from '../runtime/compare';

const PROPS = [...LAYOUT, ...COLOR, ...TYPE];
const sig = (set: Record<string, string>, childAt = 10): Signature => ({ origin: { x: 0, y: 0 }, nodes: [
  { path: '0', tag: 'BUTTON', rect: [0, 0, 100, 30], style: PROPS.map((p) => set[p] ?? ''), attrs: '' },
  { path: '0/0', tag: 'SPAN', rect: [childAt, 5, 60, 20], style: PROPS.map(() => ''), attrs: '' },
] });

describe('comparing two cases by what is seen', () => {
  it('leaves out how a box arranges its children when every child lands in the same place', () => {
    const a = sig({ 'flex-direction': 'row' }), b = sig({ 'flex-direction': 'row-reverse' });
    expect(compareSignatures(a, b).equal).toBe(false);
    expect(compareSignatures(a, b, 1, true).equal).toBe(true);
  });

  it('still sees the arrangement through a child that moves, and a colour', () => {
    expect(compareSignatures(sig({ 'flex-direction': 'row' }), sig({ 'flex-direction': 'row-reverse' }, 30), 1, true).equal).toBe(false);
    expect(compareSignatures(sig({ color: 'red' }), sig({ color: 'blue' }), 1, true).equal).toBe(false);
  });

  it('a box with a ::before or ::after is still compared by how it arranges (its pseudo-element has no box here)', () => {
    // a CSS-only switch: the knob is ::after and justify-content moves it
    const knob = (set: Record<string, string>): Signature => ({ origin: { x: 0, y: 0 }, nodes: [
      { path: '0', tag: 'SPAN', rect: [0, 0, 40, 20], style: PROPS.map((p) => set[p] ?? ''), attrs: '::after""', pseudo: true },
    ] });
    expect(compareSignatures(knob({ 'justify-content': 'normal' }), knob({ 'justify-content': 'flex-end' }), 1, true).equal).toBe(false);
  });

  it('an arrangement and a colour on the same box: still different', () => {
    expect(compareSignatures(sig({ 'flex-direction': 'row', color: 'red' }), sig({ 'flex-direction': 'row-reverse', color: 'blue' }), 1, true).equal).toBe(false);
  });
});

// how much of a drawing changes: what the search for what a
// block needs uses to keep, of the trials that make its values differ, the one with which they show most
describe('how much a drawing changes, by what is seen', () => {
  const box = (bg: string, fg: string): Signature => ({ origin: { x: 0, y: 0 }, nodes: [
    { path: '0', tag: 'BUTTON', rect: [0, 0, 100, 40], style: PROPS.map((p) => (p === 'background-color' ? bg : p === 'color' ? fg : '')), attrs: '' },
    { path: '0/0', tag: '#text', text: 'Go', rect: [40, 15, 20, 10] },
  ] });

  it('is nothing when they look the same', () => {
    expect(seenChange(box('rgb(255, 0, 0)', 'rgb(0, 0, 0)'), box('rgb(255, 0, 0)', 'rgb(0, 0, 0)'))).toBe(0);
  });

  it('a background swap changes the whole box; a text colour only the text', () => {
    const ground = seenChange(box('rgb(255, 0, 0)', 'rgb(0, 0, 0)'), box('rgb(0, 0, 255)', 'rgb(0, 0, 0)'));
    const text = seenChange(box('rgba(0, 0, 0, 0)', 'rgb(255, 0, 0)'), box('rgba(0, 0, 0, 0)', 'rgb(0, 0, 255)'));
    expect(ground).toBeGreaterThan(0.9);
    expect(text).toBeGreaterThan(0);
    expect(text).toBeLessThan(0.1);
  });

  it('weighs how far apart the colours look: red to blue more than light pink to light blue', () => {
    const strong = seenChange(box('rgb(255, 0, 0)', 'rgb(0, 0, 0)'), box('rgb(0, 0, 255)', 'rgb(0, 0, 0)'));
    const faint = seenChange(box('rgb(255, 235, 235)', 'rgb(0, 0, 0)'), box('rgb(235, 235, 255)', 'rgb(0, 0, 0)'));
    expect(faint).toBeGreaterThan(0);
    expect(faint).toBeLessThan(strong / 4);
  });

  it('a border colour counts only the border it paints (an outlined button against a filled one)', () => {
    const edge = (bc: string): Signature => ({ origin: { x: 0, y: 0 }, nodes: [
      { path: '0', tag: 'BUTTON', rect: [0, 0, 100, 40], style: PROPS.map((p) => (/^border-.*-color$/.test(p) ? bc : /^border-.*-width$/.test(p) ? '1px' : '')), attrs: '' },
    ] });
    const border = seenChange(edge('rgb(255, 0, 0)'), edge('rgb(0, 0, 255)'));
    expect(border).toBeGreaterThan(0);
    expect(border).toBeLessThan(0.1);
    // with no border width it paints nothing
    const none = (bc: string): Signature => ({ origin: { x: 0, y: 0 }, nodes: [{ ...edge(bc).nodes[0], style: PROPS.map((p) => (/^border-.*-color$/.test(p) ? bc : '')) }] });
    expect(seenChange(none('rgb(255, 0, 0)'), none('rgb(0, 0, 255)'))).toBe(0);
  });

  it('a faint shadow that changes its tint counts little, not the whole box (Ant Design Button: 0 2px 0 at 6 %)', () => {
    const shade = (s: string): Signature => ({ origin: { x: 0, y: 0 }, nodes: [
      { path: '0', tag: 'BUTTON', rect: [0, 0, 100, 40], style: PROPS.map((p) => (p === 'box-shadow' ? s : '')), attrs: '' },
    ] });
    const faint = seenChange(shade('rgba(255, 38, 5, 0.06) 0px 2px 0px 0px'), shade('rgba(5, 145, 255, 0.06) 0px 2px 0px 0px'));
    expect(faint).toBeGreaterThan(0);
    expect(faint).toBeLessThan(0.02);
    expect(seenChange(shade('none'), shade('rgb(0, 0, 0) 0px 0px 0px 2px'))).toBeGreaterThan(faint);
  });

  it('reads the colours the browser keeps as written (oklch, oklab, color(srgb)): close ones weigh little', () => {
    const strong = seenChange(box('rgb(255, 0, 0)', 'rgb(0, 0, 0)'), box('rgb(0, 0, 255)', 'rgb(0, 0, 0)'));
    const close = seenChange(box('oklch(0.9 0.02 20)', 'rgb(0, 0, 0)'), box('oklch(0.9 0.02 250)', 'rgb(0, 0, 0)'));
    expect(close).toBeGreaterThan(0);
    expect(close).toBeLessThan(strong / 4);
    expect(seenChange(box('oklab(0.63 0.22 0.13)', 'rgb(0, 0, 0)'), box('rgb(255, 0, 0)', 'rgb(0, 0, 0)'))).toBeLessThan(0.1);
    expect(seenChange(box('color(srgb 1 0 0)', 'rgb(0, 0, 0)'), box('rgb(255, 0, 0)', 'rgb(0, 0, 0)'))).toBeLessThan(0.01);
    // a faint shadow written in oklch is still faint
    const shade = (s: string): Signature => ({ origin: { x: 0, y: 0 }, nodes: [
      { path: '0', tag: 'BUTTON', rect: [0, 0, 100, 40], style: PROPS.map((p) => (p === 'box-shadow' ? s : '')), attrs: '' },
    ] });
    expect(seenChange(shade('oklch(0.6 0.2 30 / 0.06) 0px 2px 0px 0px'), shade('oklch(0.6 0.2 250 / 0.06) 0px 2px 0px 0px'))).toBeLessThan(0.02);
  });

  it('a shadow that moves or grows, or a second layer, counts; a border that widens counts its side only', () => {
    const one = (set: Record<string, string>): Signature => ({ origin: { x: 0, y: 0 }, nodes: [
      { path: '0', tag: 'BUTTON', rect: [0, 0, 100, 40], style: PROPS.map((p) => set[p] ?? ''), attrs: '' },
    ] });
    expect(seenChange(one({ 'box-shadow': 'rgb(0, 0, 0) 0px 2px 0px 0px' }), one({ 'box-shadow': 'rgb(0, 0, 0) 0px 20px 0px 0px' }))).toBeGreaterThan(0.1);
    expect(seenChange(one({ 'box-shadow': 'rgb(0, 0, 0) 0px 2px 0px 0px, rgb(255, 0, 0) 0px 0px 0px 8px' }), one({ 'box-shadow': 'rgb(0, 0, 0) 0px 2px 0px 0px, rgb(0, 0, 255) 0px 0px 0px 8px' }))).toBeGreaterThan(0.1);
    const wide = seenChange(one({ 'border-top-width': '1px' }), one({ 'border-top-width': '2px' }));
    expect(wide).toBeGreaterThan(0);
    expect(wide).toBeLessThan(0.1);
  });

  it('counts a box and its text once where they overlap', () => {
    expect(seenChange(box('rgb(255, 0, 0)', 'rgb(255, 255, 255)'), box('rgb(0, 0, 255)', 'rgb(0, 0, 0)'))).toBeLessThanOrEqual(1);
  });

  it('in a document that gives no boxes, each node is one part', () => {
    const flat = (bg: string, fg: string): Signature => ({ origin: { x: 0, y: 0 }, nodes: box(bg, fg).nodes.map((n) => ({ ...n, rect: [0, 0, 0, 0] as [number, number, number, number] })) });
    expect(seenChange(flat('rgb(255, 0, 0)', 'rgb(0, 0, 0)'), flat('rgb(0, 0, 255)', 'rgb(0, 0, 0)'))).toBeCloseTo(0.5);
  });
});
