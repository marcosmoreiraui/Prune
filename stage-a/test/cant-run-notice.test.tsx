// @vitest-environment jsdom
// When prune can't run on the page (the app's React, Next or Vite is one it does not support), the page says so,
// not only the console: a note at the bottom right from the loader (React
// before 18), from withPrune (Next before 14, with webpack) or from the Vite plugin (Vite before 5: both in
// cant-run-package.test.ts); and, for a React
// 18 or 19 prune has not verified, the toolbar says it in words. The loader's texts are the locales' (notice.*).
import { act } from 'react';
import { describe, expect, it } from 'vitest';
import en from '../../locales/en.json';
import es from '../../locales/es-AR.json';
import { loadPrune, noticeText, showNotice } from '../../package/loader-core.mjs';
import { createHost } from '../ui/host';
import { mountUi } from '../ui/mount';
import { App } from '../ui/App';

const fill = (s: string, found: string, needed: string) => s.replace('{found}', found).replace('{needed}', needed);
const noteText = () => document.querySelector('prune-notice')?.shadowRoot?.textContent || '';

describe('prune can\'t run here: said on the page', () => {
  it('React before 18: the loader leaves a note with the version and what it needs, which can be closed', () => {
    document.body.innerHTML = '';
    const warn = console.warn; console.warn = () => {};
    try { loadPrune('http://localhost:1', { version: '17.0.2' }, {}, {}); } finally { console.warn = warn; }
    expect(noteText()).toContain(fill(en['notice.react'], '17.0.2', '18 or 19'));
    expect(noteText()).toContain('prune works with React 18 or 19. This app has React 17.0.2.');
    expect(document.querySelector('prune-notice')!.shadowRoot!.querySelector('button')!.getAttribute('aria-label')).toBe(en['notice.close']);
    expect((window as any).__pruneBridge).toBeUndefined();
    expect(document.querySelector('script[data-prune]')).toBeNull();
    (document.querySelector('prune-notice')!.shadowRoot!.querySelector('button') as HTMLButtonElement).click();
    expect(document.querySelector('prune-notice')).toBeNull();
  });
  it('in Spanish when the page is', () => {
    const lang = Object.getOwnPropertyDescriptor(Navigator.prototype, 'language')!;
    Object.defineProperty(navigator, 'language', { configurable: true, get: () => 'es-AR' });
    try { showNotice(noticeText('react', '17.0.2')); } finally { delete (navigator as any).language; Object.defineProperty(Navigator.prototype, 'language', lang); }
    expect(noteText()).toContain(fill(es['notice.react'], '17.0.2', '18 o 19'));
    expect(document.querySelector('prune-notice')!.shadowRoot!.querySelector('button')!.getAttribute('aria-label')).toBe(es['notice.close']);
    document.querySelector('prune-notice')!.remove();
  });
  it('a React 18 or 19 prune has not verified: the toolbar says it in words', async () => {
    document.body.innerHTML = '';
    (window as any).__pruneBridge = { React: {}, ReactDOM: {}, ReactDOMClient: {}, version: '19.9.0' };
    const host = createHost('');
    const ui = mountUi(host);
    await act(async () => { ui.render(<App host={host} supported={false} battery={null} register={() => {}} onOpen={() => {}} />); });
    expect(host.shadow.querySelector('[data-prune-cant-run]')!.textContent).toBe(fill(en['gate.cantRun'], '19.9.0', '18.2 to 19.3'));
    ui.unmount(); host.destroy();
    delete (window as any).__pruneBridge;
  });
});
