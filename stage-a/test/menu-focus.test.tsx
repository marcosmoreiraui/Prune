// @vitest-environment jsdom
// A menu opened with a key starts on its first item that can be picked; opened with the pointer, on none.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { Menu } from '../ui/components/Menu';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as any).ResizeObserver ||= class { observe() {} unobserve() {} disconnect() {} };
let box: HTMLElement, root: Root;
beforeEach(async () => {
  box = document.createElement('div'); document.body.append(box); root = createRoot(box);
  await act(async () => { root.render(<Menu trigger={<button>Zoom</button>} items={[{ id: 'a', label: 'Off', disabled: true }, { id: 'b', label: 'Fit' }, { id: 'c', label: '100 %' }]} />); });
});
afterEach(async () => { await act(async () => { root.unmount(); }); box.remove(); });
const settle = () => act(async () => { await new Promise((ok) => setTimeout(ok, 60)); });

it('with a key, the first item that is not off', async () => {
  const b = box.querySelector('button')!; b.focus();
  await act(async () => { b.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); });
  await settle();
  expect(document.activeElement!.textContent).toBe('Fit');
});
it('with the pointer, none', async () => {
  const b = box.querySelector('button')!;
  await act(async () => { const e = new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 }); b.dispatchEvent(e); });
  await settle();
  expect(document.querySelector('[role="menu"]')).not.toBeNull();
  expect(document.activeElement!.getAttribute('role')).not.toBe('menuitem');
});
