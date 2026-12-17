// @vitest-environment jsdom
// The page's names in a designer's words: a section's title is the prop alone and what its cases
// have on is said small beside it; the on/off props' section is «Options»; a value written as an empty string reads
// «not set», as in the playground; a case prune couldn't draw shows its message alone.
import * as ReactDOMClient from 'react-dom/client';
import { act } from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BatteryScreen } from '../canvas/BatteryScreen';
import { layoutGrid } from '../canvas/layout';

(globalThis as any).requestAnimationFrame = (f: FrameRequestCallback) => setTimeout(() => f(performance.now()), 4);
(globalThis as any).ResizeObserver ||= class { observe() {} unobserve() {} disconnect() {} };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
function fakeHost() {
  const element = document.createElement('div');
  document.body.appendChild(element);
  const shadow = element.attachShadow({ mode: 'open' });
  const root = document.createElement('div');
  const portal = document.createElement('div');
  shadow.append(root, portal);
  return { element, shadow, root, portal, setTheme() {}, theme: () => 'light' as const, raise() {}, destroy() {} };
}

describe('section names', () => {
  it('lays out what a section\'s cases have on beside its title, with room for it', () => {
    const it0 = { id: 'a', size: { width: 100, height: 40 }, section: 's', sectionLabel: 'Color', row: null, col: 'x', colLabel: 'x' };
    const plain = layoutGrid([it0], 1000).headers.find((h) => h.kind === 'section')!;
    const withAside = layoutGrid([{ ...it0, sectionAside: 'with focused' }], 1000).headers.find((h) => h.kind === 'section')!;
    expect(withAside.text).toBe('Color');
    expect(withAside.aside).toBe('with focused');
    expect(withAside.width).toBeGreaterThan(plain.width);
  });
  it('on the page: the prop as the title, its need beside it, «Options», and «not set» for an empty value', async () => {
    const v = (id: string, place: any) => ({ id, family: 'style', label: id, width: null, ref: false, place });
    const variants = [{ id: 'base', family: 'reference', label: 'base', width: null, ref: true, place: { section: 'reference', title: { key: 'battery.reference' }, col: {} } },
      v('c1', { section: 'prop:color', title: { text: 'color' }, aside: { key: 'battery.withNeed', vars: { need: 'focused' } }, col: { text: 'primary' } }),
      v('c2', { section: 'prop:color', title: { text: 'color' }, aside: { key: 'battery.withNeed', vars: { need: 'focused' } }, col: { text: 'secondary' } }),
      v('x1', { section: 'cross:size:status', title: { key: 'battery.titleCross', vars: { rows: 'size', cols: 'status' } }, row: 'small', col: { text: '' } }),
      v('x2', { section: 'cross:size:status', title: { key: 'battery.titleCross', vars: { rows: 'size', cols: 'status' } }, row: 'small', col: { text: 'error' } }),
      v('f1', { section: 'flags', title: { key: 'battery.flags' }, col: { prop: 'disabled', key: 'battery.on' } })];
    const runtime: any = {
      discover: async () => ({ pending: false }), propsInfo: () => ({ typed: true, unread: false, omitted: [] }), variants: () => variants, playProps: () => [],
      tests: () => [], examples: async () => ({ examples: [], more: 0, notDrawn: 0 }), doc: async () => null,
      mount: async (_m: string, id: string) => (id === 'f1' ? { cell: 'cf', errors: [{ kind: 'render', msg: 'x' }], region: { x: 0, y: 0, width: 80, height: 30 } } : { cell: 'c' + id, region: { x: 0, y: 0, width: 80, height: 30 } }),
      unmount: () => {}, cell: () => undefined, compareCells: () => ({ equal: false }), componentAt: () => null, originalAt: () => null,
    };
    const host = fakeHost();
    const r = ReactDOMClient.createRoot(host.root);
    await act(async () => { r.render(<BatteryScreen host={host as any} runtime={runtime} onClose={() => {}} input={{ momentId: 'pn1', name: 'Input', file: null, chain: [], viewport: { width: 800, height: 600 } }} />); });
    for (let i = 0; i < 60 && host.root.querySelectorAll('[data-state="building"]').length; i++) await act(async () => { await wait(20); });
    await act(async () => { await wait(50); });
    const sections = [...host.root.querySelectorAll('[data-kind="section"]')];
    const color = sections.find((s) => s.firstElementChild!.textContent === 'Color')!;
    expect(color.textContent).toBe('Colorwith focused');
    expect(sections.some((s) => s.textContent === 'Options')).toBe(true);
    expect(sections.some((s) => /\(with/.test(s.textContent!))).toBe(false);
    const cols = [...host.root.querySelectorAll('[data-kind="col"]')].map((c) => c.textContent);
    expect(cols).toContain('not set');
    expect(cols).not.toContain('');
    // a case prune couldn't draw: its state is unavailable, and the stylesheet hides what was left of it
    expect(host.root.querySelector('[data-frame="f1"]')!.getAttribute('data-state')).toBe('unavailable');
    const css = fs.readFileSync(path.resolve(__dirname, '../ui/components/battery.module.css'), 'utf8');
    expect(css).toMatch(/\.frame\[data-state="unavailable"\] \.frameBody \{ opacity: 0; \}/);
    r.unmount();
  });
});
