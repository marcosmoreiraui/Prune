// @vitest-environment jsdom
// Clicking «Add comment» on the component page leaves the comment.
import * as ReactDOMClient from 'react-dom/client';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BatteryScreen } from '../canvas/BatteryScreen';
import { commentsStore } from '../canvas/comments';
import { drafts } from '../ui/drafts';

afterEach(() => drafts.reset());

(globalThis as any).requestAnimationFrame = (f: FrameRequestCallback) => setTimeout(() => f(performance.now()), 4);
(globalThis as any).ResizeObserver ||= class { observe() {} unobserve() {} disconnect() {} };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function fakeRuntime(extra: any[] = []) {
  let n = 0;
  const variants = [{ id: 'base', family: 'reference', label: 'base', width: null, ref: true, place: { section: 'reference', title: { key: 'battery.reference' }, col: {} } }, ...extra];
  return {
    discover: async () => ({ pending: false }),
    propsInfo: () => ({ typed: true, unread: false, omitted: [] }),
    variants: () => variants,
    playProps: () => [],
    tests: () => [],
    examples: async () => ({ examples: [], more: 0, notDrawn: 0 }),
    doc: async () => null,
    mount: async () => ({ cell: 'c' + ++n, region: { x: 0, y: 0, width: 100, height: 40 } }),
    unmount: () => {},
    cell: () => ({ doc: { elementFromPoint: () => null }, content: document.createElement('div') }),
    compareCells: () => ({ equal: false }),
    componentAt: () => null,
    originalAt: () => null,
  };
}
function fakeHost() {
  const element = document.createElement('div');
  document.body.appendChild(element);
  const shadow = element.attachShadow({ mode: 'open' });
  const root = document.createElement('div');
  const portal = document.createElement('div');
  shadow.append(root, portal);
  return { element, shadow, root, portal, setTheme() {}, theme: () => 'light' as const, raise() {}, destroy() {} };
}

describe('a comment on a case', () => {
  it('is added with a mouse press and click on «Add comment»: the press inside the composer does not close it', async () => {
    const host = fakeHost();
    const r = ReactDOMClient.createRoot(host.root);
    await act(async () => { r.render(<BatteryScreen host={host as any} runtime={fakeRuntime()} onClose={() => {}} input={{ momentId: 'press1', name: 'Button', file: 'src/Button.tsx', chain: ['Button'], viewport: { width: 800, height: 600 } }} />); });
    for (let i = 0; i < 50 && !host.root.querySelector('[data-frame][data-state=ready]'); i++) await act(async () => { await wait(20); });
    const comment = [...host.root.querySelectorAll('button')].find((b) => b.getAttribute('aria-label')?.startsWith('Comment'))!;
    await act(async () => { comment.click(); await wait(10); });
    const frame = host.root.querySelector('[data-frame][data-state=ready]') as HTMLElement;
    await act(async () => { frame.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 10, clientY: 10 })); await wait(10); });
    const box = host.root.querySelector('textarea') as HTMLTextAreaElement;
    const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
    await act(async () => { setValue.call(box, 'Make it bigger'); box.dispatchEvent(new Event('input', { bubbles: true })); });
    const add = [...host.root.querySelectorAll('button')].find((b) => b.textContent === 'Add comment')!;
    // a mouse sends the press before the click: the page must not take the press as one outside the composer
    await act(async () => { add.dispatchEvent(new Event('pointerdown', { bubbles: true })); await wait(10); });
    await act(async () => { add.click(); await wait(10); });
    const [c] = commentsStore.list('press1');
    expect(c && c.text).toBe('Make it bigger');
    r.unmount();
  });

  it('on a case with no name of its own (a .md variant) says where the page shows it, and its .md', async () => {
    const host = fakeHost();
    const r = ReactDOMClient.createRoot(host.root);
    const md = { id: 'md-01', family: 'other', label: 'from the .md: Big', width: null, ref: false, place: { section: 'doc:0', title: { text: 'Sizes' }, col: { text: 'Big', id: 'md-01' } } };
    await act(async () => { r.render(<BatteryScreen host={host as any} runtime={fakeRuntime([md])} onClose={() => {}} input={{ momentId: 'press2', name: 'Avatar', file: 'src/Avatar.tsx', defFile: '/app/src/Avatar.tsx', chain: ['Avatar'], viewport: { width: 800, height: 600 } }} />); });
    for (let i = 0; i < 50 && host.root.querySelectorAll('[data-frame][data-state=ready]').length < 2; i++) await act(async () => { await wait(20); });
    const comment = [...host.root.querySelectorAll('button')].find((b) => b.getAttribute('aria-label')?.startsWith('Comment'))!;
    await act(async () => { comment.click(); await wait(10); });
    const frame = host.root.querySelectorAll('[data-frame][data-state=ready]')[1] as HTMLElement;
    await act(async () => { frame.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 10, clientY: 10 })); await wait(10); });
    const box = host.root.querySelector('textarea') as HTMLTextAreaElement;
    const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
    await act(async () => { setValue.call(box, '48 px'); box.dispatchEvent(new Event('input', { bubbles: true })); });
    const add = [...host.root.querySelectorAll('button')].find((b) => b.textContent === 'Add comment')!;
    await act(async () => { add.click(); await wait(10); });
    const [c] = commentsStore.list('press2');
    expect(c).toMatchObject({ caseId: 'md-01', caseLabel: 'Sizes · Big', defFile: '/app/src/Avatar.tsx' });
    r.unmount();
  });
});

describe('one step back at a time on the page', () => {
  async function open(name: string, extra: any[] = []) {
    const host = fakeHost(), onClose = vi.fn();
    const r = ReactDOMClient.createRoot(host.root);
    await act(async () => { r.render(<BatteryScreen host={host as any} runtime={fakeRuntime(extra)} onClose={onClose} input={{ momentId: name, name, file: `src/${name}.tsx`, chain: [name], viewport: { width: 800, height: 600 } }} />); });
    for (let i = 0; i < 50 && !host.root.querySelector('[data-frame][data-state=ready]'); i++) await act(async () => { await wait(20); });
    const q = (s: string) => host.root.querySelector(s) as HTMLElement | null;
    const comment = () => [...host.root.querySelectorAll('button')].find((b) => b.getAttribute('aria-label')?.startsWith('Comment'))!;
    const press = (el: Element) => act(async () => { el.dispatchEvent(new Event('pointerdown', { bubbles: true })); el.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 10, clientY: 10 })); await wait(10); });
    const type = (text: string) => act(async () => { const box = q('textarea') as HTMLTextAreaElement; Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(box, text); box.dispatchEvent(new Event('input', { bubbles: true })); });
    const esc = (el: Element) => act(async () => { el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true, composed: true })); await wait(10); });
    return { host, r, onClose, q, comment, press, type, esc, frame: () => q('[data-frame][data-state=ready]')!, backdrop: () => q('[data-prune-backdrop]')! };
  }
  it('Esc: the box, then Comment, then the page', async () => {
    const p = await open('Steps');
    await p.press(p.comment()); await p.press(p.frame()); expect(p.q('textarea')).toBeTruthy();
    await p.esc(p.q('textarea')!); expect(p.q('textarea')).toBeNull(); expect(p.comment().getAttribute('aria-pressed')).toBe('true');
    await p.esc(p.frame()); expect(p.comment().getAttribute('aria-pressed')).toBe('false'); expect(p.onClose).not.toHaveBeenCalled();
    await p.esc(p.frame()); expect(p.onClose).toHaveBeenCalledTimes(1);
    p.r.unmount();
  });
  it('what was written for one variant comes selected on another one', async () => {
    const p = await open('Moved', [{ id: 'md-01', family: 'other', label: 'Big', width: null, ref: false, place: { section: 'doc:0', title: { text: 'Sizes' }, col: { text: 'Big', id: 'md-01' } } }]);
    const frames = () => [...p.host.root.querySelectorAll('[data-frame][data-state=ready]')];
    for (let i = 0; i < 50 && frames().length < 2; i++) await act(async () => { await wait(20); });
    const at = () => { const x = p.q('textarea') as HTMLTextAreaElement; return [x.value, x.selectionStart, x.selectionEnd]; };
    await p.press(p.comment()); await p.press(frames()[0]); await p.type('Bigger');
    (p.q('textarea') as HTMLTextAreaElement).setSelectionRange(6, 6);
    await p.press(frames()[1]); expect(at()).toEqual(['Bigger', 0, 6]);
    p.r.unmount();
  });
  it('a click outside keeps what is written, in the page and over the app; with nothing written it goes one step back', async () => {
    const p = await open('Outside');
    await p.press(p.comment()); await p.press(p.frame()); await p.type('Too close');
    await p.press(p.backdrop()); await p.press(p.q('[data-prune-scrolls]') || p.q('header')!);
    expect((p.q('textarea') as HTMLTextAreaElement).value).toBe('Too close'); expect(p.onClose).not.toHaveBeenCalled();
    // and the focus stays in the box: the next letters are not the page's keys
    for (const el of [p.backdrop(), p.frame()]) { (p.q('textarea') as HTMLElement).focus(); let kept = false; await act(async () => { kept = !el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })); el.dispatchEvent(new Event('pointerdown', { bubbles: true })); }); expect(kept).toBe(true); expect(p.host.shadow.activeElement).toBe(p.q('textarea')); }
    // the page closed and opened again: it is there
    p.r.unmount();
    const again = await open('Outside');
    await again.press(again.comment()); await again.press(again.frame()); expect((again.q('textarea') as HTMLTextAreaElement).value).toBe('Too close');
    await again.esc(again.q('textarea')!); await again.press(again.frame()); expect((again.q('textarea') as HTMLTextAreaElement).value).toBe('');
    await again.press(again.backdrop()); expect(again.q('textarea')).toBeNull();
    await again.press(again.backdrop()); expect(again.comment().getAttribute('aria-pressed')).toBe('false');
    await again.press(again.backdrop()); expect(again.onClose).toHaveBeenCalledTimes(1);
    again.r.unmount();
  });
});
