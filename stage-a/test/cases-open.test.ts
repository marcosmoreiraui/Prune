// @vitest-environment jsdom
// The cases take the app's styles once the app has them: opened by a link, prune is there before the app has
// loaded, and every case was drawn with no styles, with «Dark theme» off.
import { afterEach, expect, it, vi } from 'vitest';

const given: string[][] = [];
vi.mock('../runtime/case-doc', async (real) => ({ ...(await real<object>()), openCaseDoc: async (_: unknown, __: unknown, o: { look: { styles: string[] } }) => { given.push(o.look.styles); return { close() {}, stale: false, lost: false }; } }));
import { openCases } from '../runtime/cases';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); document.head.innerHTML = ''; });

it('waits for the app to load before it takes its styles', async () => {
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ files: [], scripts: [], broken: [], running: true })));
  let state: DocumentReadyState = 'interactive';
  vi.spyOn(document, 'readyState', 'get').mockImplementation(() => state);
  const s = await openCases('http://prune.test');
  const opened = s.open(document.createElement('div'), { width: 390, height: 800 });
  await new Promise((ok) => setTimeout(ok, 20));
  expect(given).toEqual([]);
  const late = document.createElement('style'); late.textContent = '.dark { color: white }'; document.head.append(late);
  state = 'complete'; window.dispatchEvent(new Event('load'));
  await opened;
  expect(given[0].join()).toContain('.dark');
  s.close();
});
