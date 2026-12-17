// @vitest-environment jsdom
// A missing variant's line asks the agent for it: the composer opens with the request written, and the request goes out like every other one to the .md.
import * as ReactDOMClient from 'react-dom/client';
import { act } from 'react';
import { describe, expect, it } from 'vitest';
import { BatteryScreen } from '../canvas/BatteryScreen';
import { commentsStore } from '../canvas/comments';

(globalThis as any).requestAnimationFrame = (f: FrameRequestCallback) => setTimeout(() => f(performance.now()), 4);
(globalThis as any).ResizeObserver ||= class { observe() {} unobserve() {} disconnect() {} };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function fakeRuntime(omitted: any[] = [{ prop: 'color', reason: 'limit', values: 1, missing: ['volcano'] }, { prop: 'onClick', reason: 'behaviour' }]) {
  let n = 0;
  const variants = [{ id: 'base', family: 'reference', label: 'base', width: null, ref: true, place: { section: 'reference', title: { key: 'battery.reference' }, col: {} } }];
  return {
    discover: async () => ({ pending: false }),
    propsInfo: () => ({ typed: true, unread: false, omitted }),
    variants: () => variants,
    playProps: () => [],
    tests: () => [],
    examples: async () => ({ examples: [], more: 0, notDrawn: 0 }),
    doc: async () => null,
    mount: async () => ({ cell: 'c' + ++n, region: { x: 0, y: 0, width: 100, height: 40 } }),
    unmount: () => {},
    cell: () => undefined,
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

describe('a missing variant\'s line', () => {
  it('has «Ask the agent», which opens the composer with the request written and sends it like any request', async () => {
    const host = fakeHost();
    const r = ReactDOMClient.createRoot(host.root);
    await act(async () => { r.render(<BatteryScreen host={host as any} runtime={fakeRuntime()} onClose={() => {}} input={{ momentId: 'ask1', name: 'Button', file: 'src/Button.tsx', defFile: 'src/Button.tsx', chain: ['Button'], viewport: { width: 800, height: 600 } }} />); });
    for (let i = 0; i < 50 && !host.root.querySelector('[data-ask]'); i++) await act(async () => { await wait(20); });
    const buttons = [...host.root.querySelectorAll('[data-ask]')] as HTMLButtonElement[];
    // one line, one button: the behaviour line has none
    expect(buttons).toHaveLength(1);
    expect(buttons[0].closest('[data-kind="footer"]')!.textContent).toContain('ColorNot shown: volcano');
    // beside the reason, not inside its clipped text
    expect(buttons[0].parentElement!.getAttribute('data-kind')).toBe('footer');
    await act(async () => { buttons[0].click(); await wait(10); });
    const box = host.root.querySelector('textarea') as HTMLTextAreaElement;
    expect(box.value).toBe('Add an example with color set to volcano');
    // a request, in a designer's words: «Ask», a placeholder that says what to write
    expect(box.placeholder).toBe('Describe the variant you need');
    expect([...host.root.querySelectorAll('button')].some((b) => b.textContent === 'Add comment')).toBe(false);
    const add = [...host.root.querySelectorAll('button')].find((b) => b.textContent === 'Ask')!;
    await act(async () => { add.click(); await wait(10); });
    const [c] = commentsStore.list('ask1');
    expect(c.text).toBe('Add an example with color set to volcano');
    // the page had no room for it: it is in the code, the agent only documents it
    expect(c.caseId).toBe('document');
    expect(c.caseLabel).toBe('Variant of Button to document');
    expect(c.defFile).toBe('src/Button.tsx');
    expect(c.change).toMatch(/already in the component's code/);
    expect(c.change).toMatch(/as a variant with its props/);
    expect(c.change).toMatch(/Do not add it to the code/);
    // which variant, from the line's data, for the agent
    expect(c.change).toMatch(/missing on the page: color = volcano/);
    r.unmount();
  });
  it('asks to add to the code a variant the app has no example of, «as a variant with its props»', async () => {
    const host = fakeHost();
    const r = ReactDOMClient.createRoot(host.root);
    await act(async () => { r.render(<BatteryScreen host={host as any} runtime={fakeRuntime([{ prop: 'startIcon', reason: 'no-sample' }])} onClose={() => {}} input={{ momentId: 'ask2', name: 'Button', file: 'src/Button.tsx', defFile: 'src/Button.tsx', chain: ['Button'], viewport: { width: 800, height: 600 } }} />); });
    for (let i = 0; i < 50 && !host.root.querySelector('[data-ask]'); i++) await act(async () => { await wait(20); });
    const ask = host.root.querySelector('[data-ask]') as HTMLButtonElement;
    // the line's name in words
    expect(ask.closest('[data-kind="footer"]')!.textContent).toMatch(/^Start icon/);
    await act(async () => { ask.click(); await wait(10); });
    const send = [...host.root.querySelectorAll('button')].find((b) => b.textContent === 'Ask')!;
    await act(async () => { send.click(); await wait(10); });
    const [c] = commentsStore.list('ask2');
    expect(c.caseId).toBe('variant');
    expect(c.change).toMatch(/Add this variant to the component's code, then document it in its \.md as a variant with its props/);
    expect(c.change).toMatch(/missing on the page: startIcon\./);
    r.unmount();
  });
});
