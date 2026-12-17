// @vitest-environment jsdom
// Whether the app has another theme is read again when its styles get to a case late: read once, before them, the
// button for the dark theme stayed off.
import { expect, it, vi } from 'vitest';

(globalThis as any).ResizeObserver ||= class { observe() {} unobserve() {} disconnect() {} };

it('sees the app\'s other theme when its styles come after the case is drawn', async () => {
  vi.stubGlobal('fetch', async () => new Response('{}'));
  const post = vi.spyOn(window, 'postMessage').mockImplementation(() => {});
  await import('../runtime/case-frame');
  const { port1, port2 } = new MessageChannel();
  const look = { html: [], body: [], styles: [] };
  window.dispatchEvent(new MessageEvent('message', { source: window, ports: [port2 as any], data: { prune: 'case-start', start: { src: { files: [], scripts: [], broken: [] }, look, app: 'http://app.test' } } }));
  const said: any[] = [];
  const answer = new Promise<any>((ok) => { port1.onmessage = (m) => { if (m.data.type === 'answer') { said.push(m.data); ok(m.data); } }; });
  port1.postMessage({ type: 'themes', id: 1 });
  await new Promise((ok) => setTimeout(ok, 60));
  expect(said).toEqual([]);
  const late = document.createElement('style'); late.textContent = 'body { color: rgb(0, 0, 0) } .dark body { color: rgb(255, 255, 255) }'; document.head.append(late);
  expect(await answer).toMatchObject({ dark: false, both: true });
  port1.close(); port2.close(); post.mockRestore(); vi.unstubAllGlobals();
});
