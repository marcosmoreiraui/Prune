// @vitest-environment jsdom
// The reference case shows the moment as it was captured. If the focus was inside the component (a
// dialog focuses its first field), the capture keeps where, so the replica can show the focus look
// without taking the focus from the app.
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { atFocusPath, capture } from '../runtime/capture';
import { findComponentsByName } from '../runtime/react-internals';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

function Form() { return (<><label>Name</label><div><input id="a" /><input id="b" /></div></>); }
function Outside() { return <input id="out" />; }

describe('focus in a capture', () => {
  it('keeps the path of the focused element and finds it again in a copy', async () => {
    const el = document.createElement('div'); document.body.appendChild(el);
    await act(async () => { createRoot(el).render(<><Form /><Outside /></>); });
    (document.getElementById('b') as HTMLInputElement).focus();
    const m = capture(findComponentsByName('Form')[0]);
    expect(m.focus).toMatchObject({ host: 1, path: [1] });
    const copy = Array.from(el.cloneNode(true).childNodes).slice(0, 2);
    expect(atFocusPath(copy, m.focus!)?.id).toBe('b');
    (document.getElementById('out') as HTMLInputElement).focus();
    expect(capture(findComponentsByName('Form')[0]).focus).toBeNull();
  });
});

describe('focus look in the comparison', () => {
  // the browser's own :focus-visible rule sets a 1px outline width even where the app hides the outline;
  // a width with no outline paints nothing and is not a difference
  it('ignores outline width and color when there is no outline', async () => {
    const { signatureOfNodes } = await import('../runtime/compare');
    const el = (css: string) => { const d = document.createElement('div'); d.style.cssText = css; document.body.appendChild(d); return d; };
    const sig = (css: string) => signatureOfNodes([el(css)], { x: 0, y: 0 }).nodes[0].style;
    expect(sig('outline-style: none; outline-width: 1px')).toEqual(sig('outline-style: none; outline-width: 3px'));
    expect(sig('outline-style: solid; outline-width: 1px')).not.toEqual(sig('outline-style: solid; outline-width: 3px'));
  });
});
