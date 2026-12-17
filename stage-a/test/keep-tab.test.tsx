// @vitest-environment jsdom
// Tab with a component's page open stays in prune (the page says it is modal): past its last control it goes on from
// the first, and a key that finds the focus in the app behind is prune's, never pressed there.
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { BatteryScreen } from '../canvas/BatteryScreen';
import { createHost } from '../ui/host';

(globalThis as any).requestAnimationFrame = (f: FrameRequestCallback) => setTimeout(() => f(performance.now()), 4);
(globalThis as any).ResizeObserver ||= class { observe() {} unobserve() {} disconnect() {} };
(globalThis as any).CSSStyleSheet = class { replaceSync() {} };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const key = (at: EventTarget, k: string, shiftKey = false) => { const e = new KeyboardEvent('keydown', { key: k, shiftKey, bubbles: true, cancelable: true, composed: true }); at.dispatchEvent(e); return e; };

describe('Tab with the page open', () => {
  it('goes round its own controls, and takes the key back from the app', async () => {
    let pressed = 0;
    const behind = document.createElement('button'); behind.addEventListener('keydown', () => { pressed++; }); document.body.append(behind);
    Object.defineProperty(Document.prototype, 'adoptedStyleSheets', { configurable: true, value: [], writable: true });
    const host = createHost(''), r = createRoot(host.root);
    let closed = 0;
    const runtime: any = { doc: async () => null, examples: async () => null, discover: async () => ({ pending: false }), propsInfo: () => null, variants: () => [{ id: 'base', family: 'style', label: 'base', width: null, ref: true, place: { section: 'reference', title: { key: 'battery.reference' }, col: {} } }],
      tests: () => [], mount: () => new Promise(() => {}), unmount() {}, cell: () => undefined, typedLater: async () => null };
    r.render(<BatteryScreen host={host as any} runtime={runtime} onClose={() => { closed++; }} input={{ momentId: 'm', name: 'Chip', file: null, chain: [], viewport: { width: 800, height: 600 } }} />);
    await wait(100);
    const stops = [...host.root.querySelectorAll('button')].filter((x) => x.tabIndex >= 0 && !x.disabled);
    expect(stops.length).toBeGreaterThan(1);
    const first = stops[0], last = stops[stops.length - 1];
    last.focus();
    expect(key(last, 'Tab').defaultPrevented).toBe(true);
    expect(host.shadow.activeElement).toBe(first);
    expect(key(first, 'Tab', true).defaultPrevented).toBe(true);
    expect(host.shadow.activeElement).toBe(last);
    // in between too: Safari's own Tab skips buttons
    first.focus(); key(first, 'Tab');
    expect(host.shadow.activeElement).toBe(stops[1]);
    // the app took the focus: Enter is not pressed there, and Esc closes the page
    behind.focus();
    expect(key(behind, 'Enter').defaultPrevented).toBe(true);
    expect(pressed).toBe(0);
    expect(document.activeElement).toBe(host.element);
    behind.focus(); key(behind, 'Escape');
    expect(closed).toBe(1);
    // a text field of the app's is no different
    const field = document.createElement('input'); document.body.append(field);
    field.focus(); key(field, 'Escape');
    expect(closed).toBe(2);
    r.unmount();
    // with the page closed the app has its keys
    behind.focus(); key(behind, 'Enter');
    expect(pressed).toBe(1);
    host.destroy();
  });
});
