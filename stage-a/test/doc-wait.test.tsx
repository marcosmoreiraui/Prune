// @vitest-environment jsdom
// The component's .md never holds the page: its cases are drawn while the server reads it, the .md's come when it
// answers, and when it could not be read the page says so.
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { BatteryScreen } from '../canvas/BatteryScreen';
import { docNote } from '../canvas/notes';
import { line } from '../server/mcp.mjs';

(globalThis as any).requestAnimationFrame = (f: FrameRequestCallback) => setTimeout(() => f(performance.now()), 4);
(globalThis as any).ResizeObserver ||= class { observe() {} unobserve() {} disconnect() {} };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const variant = (id: string, section: string) => ({ id, family: 'style', label: id, width: null, ref: id === 'base', place: id === 'base' ? { section: 'reference', title: { key: 'battery.reference' }, col: {} } : { section, title: { text: section }, col: { text: id } } });
function fakeRuntime(doc: () => Promise<any>) {
  let n = 0;
  const live = new Map<string, string>();
  return {
    live, doc,
    examples: async () => ({ examples: [], more: 0, notDrawn: 0, failed: null }),
    discover: async () => ({ pending: false }),
    propsInfo: () => ({ typed: false, unread: false, omitted: [] }),
    variants: () => [variant('base', ''), variant('a', 'prop:tone')],
    tests: () => [],
    mount: async (_m: string, id: string) => { const cell = 'c' + ++n; await wait(5); live.set(cell, id); return { cell, region: { x: 0, y: 0, width: 100, height: 40 } }; },
    unmount: (cell: string) => { live.delete(cell); },
    cell: () => undefined, signature: () => ({}), compareToSignature: () => ({ equal: false }), compareCells: () => ({ equal: false }),
    typedLater: async () => null, componentAt: () => null, originalAt: () => null,
  };
}
function fakeHost() {
  const element = document.createElement('div'); document.body.appendChild(element);
  const shadow = element.attachShadow({ mode: 'open' });
  const root = document.createElement('div'), portal = document.createElement('div');
  shadow.append(root, portal);
  return { element, shadow, root, portal, setTheme() {}, theme: () => 'light' as const, raise() {}, destroy() {} };
}
async function page(doc: () => Promise<any>) {
  const runtime = fakeRuntime(doc), host = fakeHost();
  const r = createRoot(host.root);
  r.render(<BatteryScreen host={host as any} runtime={runtime as any} onClose={() => {}} input={{ momentId: 'm', name: 'Chip', file: null, chain: [], viewport: { width: 800, height: 600 } }} />);
  const ids = () => [...runtime.live.values()].sort();
  const until = async (f: () => boolean, ms = 4000) => { for (let i = 0; i < ms / 20 && !f(); i++) await wait(20); return f(); };
  return { host, ids, until, close: () => r.unmount() };
}

describe('the component\'s .md', () => {
  it('read late: the cases are there before it, and its own come when it answers', async () => {
    let answer: (v: any) => void = () => {};
    const p = await page(() => new Promise((ok) => { answer = ok; }));
    expect(await p.until(() => p.ids().length === 2)).toBe(true);
    expect(p.ids()).toEqual(['a', 'base']);
    answer({ description: 'A chip for filters', sections: [], cases: [variant('md-1', 'doc:1')] });
    expect(await p.until(() => p.ids().includes('md-1'))).toBe(true);
    expect(p.ids()).toEqual(['a', 'base', 'md-1']);
    expect(p.host.root.textContent).toContain('A chip for filters');
    p.close();
  });
  it('not read: the page says so, and no .md at all says nothing', async () => {
    const p = await page(async () => ({ description: '', sections: [], cases: [], failed: 'large' }));
    expect(await p.until(() => /the component's \.md file is too large/.test(p.host.root.textContent || ''))).toBe(true);
    p.close();
    expect(docNote(null, null)).toEqual([]);
    expect(docNote('timeout', null)).toEqual(["Documentation not shown: prune's server took too long to answer"]);
    // the server's line once, not twice
    expect(docNote('noserver', { more: 0, notDrawn: 0, failed: 'noserver' })).toEqual([]);
  });
  it('a request for it with no place to write it says so to the agent', () => {
    const c = { n: 1, id: 'x', component: 'Chip', caseLabel: 'Chip', text: 'A red one', caseId: 'variant' };
    expect(line(c)).toContain("doesn't know where this component's .md goes");
    expect(line({ ...c, caseId: 'base' })).not.toContain('.md');
  });
});
