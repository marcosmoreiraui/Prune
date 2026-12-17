// @vitest-environment jsdom
// The playground speaks to a designer: first the props the page
// saw change the drawing, the others under a folded «More»; names a designer reads («Text», «Off (default)»); a text slot
// starts with the app's own text, never by a prop's name.
import * as ReactDOMClient from 'react-dom/client';
import { act } from 'react';
import { describe, expect, it } from 'vitest';
import { BatteryScreen } from '../canvas/BatteryScreen';
import { contentDefault, contentNames, playOrder } from '../canvas/Playground';
import type { PlayControl } from '../canvas/Playground';
import { slotText } from '../runtime/variants';

(globalThis as any).requestAnimationFrame = (f: FrameRequestCallback) => setTimeout(() => f(performance.now()), 4);
(globalThis as any).ResizeObserver ||= class { observe() {} unobserve() {} disconnect() {} };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const ctl = (prop: string, kind: PlayControl['kind'], extra: Partial<PlayControl> = {}): PlayControl => ({ prop, kind, values: kind === 'flag' ? ['true', 'false'] : ['s', 'm'], current: 0, def: null, generic: false, ...extra });

describe('which controls come first', () => {
  const controls = [ctl('size', 'values'), ctl('ripple', 'flag'), ctl('children', 'content'), ctl('tone', 'values')];
  it('the slots\' content, then the props that change the drawing; the quiet ones under «More»', () => {
    const { first, more } = playOrder(controls, new Set(['ripple', 'tone']), new Set());
    expect(first.map((c) => c.prop)).toEqual(['children', 'size']);
    expect(more.map((c) => c.prop)).toEqual(['ripple', 'tone']);
  });
  it('keeps a prop the designer moved in view, quiet or not', () => {
    expect(playOrder(controls, new Set(['ripple']), new Set(['ripple'])).more).toEqual([]);
  });
  it('with nothing measured, shows them all', () => {
    expect(playOrder(controls, new Set(), new Set()).more).toEqual([]);
  });
});

describe('a text slot\'s fields', () => {
  it('React\'s own slot by what it holds; a prop of the component by its name', () => {
    expect(contentNames('children')).toEqual({ text: 'Text', mode: 'Content', icon: 'Icon' });
    expect(contentNames('label')).toEqual({ text: 'Label', mode: 'Label content', icon: 'Label icon' });
    // in words
    expect(contentNames('startContent')).toEqual({ text: 'Start content', mode: 'Start content content', icon: 'Start content icon' });
  });
  it('start with the app\'s own text there, not the page\'s word', () => {
    expect(contentDefault(ctl('children', 'content', { start: { mode: 'text', icon: 0, text: 'Download' } })).text).toBe('Download');
    // an icon-only slot has no text of the app's: the page's word, for when text is turned on
    expect(contentDefault(ctl('children', 'content', { start: { mode: 'icon', icon: 0, text: '' } })).text).toBe('Text');
    expect(slotText(['Delete ', 3, ' items', { type: 'svg' }])).toBe('Delete 3 items');
    expect(slotText('  Save   changes ')).toBe('Save changes');
  });
});

function fakeHost() {
  const element = document.createElement('div');
  document.body.appendChild(element);
  const shadow = element.attachShadow({ mode: 'open' });
  const root = document.createElement('div');
  const portal = document.createElement('div');
  shadow.append(root, portal);
  return { element, shadow, root, portal, setTheme() {}, theme: () => 'light' as const, raise() {}, destroy() {} };
}
describe('the page measures which props change the drawing', () => {
  it('an on/off case that looks like the component at its defaults goes under «More», one that differs stays', async () => run(true));
  it('with no default the type says, against any case of a block (one of them is at the default)', async () => run(false));
});
async function run(knownDefault: boolean) {
  {
    const v = (id: string, section: string, col: any, extra: any = {}) => ({ id, family: 'style', label: id, width: null, ref: false, place: { section, title: { text: section }, col, ...extra } });
    const variants = [{ id: 'base', family: 'reference', label: 'base', width: null, ref: true, place: { section: 'reference', title: { key: 'battery.reference' }, col: {} } },
      v('opt-size-m', 'prop:size', { text: 'm' }, knownDefault ? { isDefault: true } : {}), v('opt-size-s', 'prop:size', { text: 's' }),
      v('opt-tone-a', 'prop:tone', { text: 'a' }, knownDefault ? { isDefault: true } : {}), v('opt-tone-b', 'prop:tone', { text: 'b' }),
      v('prop-ripple', 'flags', { prop: 'ripple', key: 'battery.on' }), v('prop-outlined', 'flags', { prop: 'outlined', key: 'battery.on' })];
    // what looks the same: the tone block, and the ripple case against the size block's default (the component at its defaults)
    const same = [['opt-tone-a', 'opt-tone-b'], ['opt-size-m', 'prop-ripple']];
    const runtime: any = {
      discover: async () => ({ pending: false }),
      propsInfo: () => ({ typed: true, unread: false, omitted: [] }),
      variants: () => variants,
      playProps: () => [ctl('size', 'values'), ctl('tone', 'values'), ctl('ripple', 'flag'), ctl('outlined', 'flag')],
      tests: () => [], examples: async () => ({ examples: [], more: 0, notDrawn: 0 }), doc: async () => null,
      mount: async (_m: string, id: string, o: any) => (o && o.theme ? { cell: 'theme-' + o.theme, region: { x: 0, y: 0, width: 80, height: 30 } } : { cell: 'cell:' + id, region: { x: 0, y: 0, width: 80, height: 30 } }),
      unmount: () => {}, cell: () => undefined,
      compareCells: (a: string, b: string) => ({ equal: same.some(([x, y]) => (a === 'cell:' + x && b === 'cell:' + y) || (a === 'cell:' + y && b === 'cell:' + x)) }),
      componentAt: () => null, originalAt: () => null, revealWith: async () => null,
    };
    const host = fakeHost();
    const r = ReactDOMClient.createRoot(host.root);
    (window as any).__prune = {};
    await act(async () => { r.render(<BatteryScreen host={host as any} runtime={runtime} onClose={() => {}} input={{ momentId: 'pm' + knownDefault, name: 'Button', file: null, chain: [], viewport: { width: 800, height: 600 } }} />); });
    const labels = () => [...host.root.querySelectorAll('[data-playground] label > span')].map((s) => s.textContent);
    // before the page has judged them, every prop but the slots' content waits folded (it folded at once
    // when the page settled)
    for (let i = 0; i < 60 && !host.root.querySelector('[data-play-more]'); i++) await act(async () => { await wait(5); });
    if ((window as any).__prune.revealing !== false) {
      expect(labels()).toEqual([]);
      expect((host.root.querySelector('[data-play-more]') as HTMLElement).textContent).toBe('Show 4 more');
    }
    for (let i = 0; i < 100 && (window as any).__prune.revealing !== false; i++) await act(async () => { await wait(20); });
    await act(async () => { await wait(20); });
    expect(labels()).toEqual(['Size', 'Outlined']);
    const more = host.root.querySelector('[data-play-more]') as HTMLButtonElement;
    expect(more.textContent).toBe('Show 2 more');
    expect(more.getAttribute('aria-expanded')).toBe('false');
    await act(async () => { more.click(); await wait(10); });
    expect(labels()).toEqual(['Size', 'Outlined', 'Tone', 'Ripple']);
    // at the grid's end, after the controls it opened: Reset stays where it was
    const fewer = host.root.querySelector('[data-play-more]') as HTMLElement;
    expect(fewer.textContent).toBe('Show fewer');
    expect(fewer.closest('[data-playground] > div:last-child')).toBeTruthy();
    expect(host.root.querySelector('[data-play-reset]')!.parentElement!.querySelector('[data-play-more]')).toBeNull();
    r.unmount();
  }
}
