// prune's comment routes.
import { describe, expect, it } from 'vitest';
import { commentRoutes } from '../server/server.mjs';

const call = async (route: any, body: unknown) => {
  const res: any = { status: 0, body: '', writeHead(s: number) { this.status = s; }, end(b: string) { this.body = b; } };
  await route.handle({ on(ev: string, f: any) { if (ev === 'data') f(JSON.stringify(body)); if (ev === 'end') f(); } }, res, new URL('http://x/'));
  return { status: res.status, json: res.body ? JSON.parse(res.body) : null };
};
const routes = (store: any[]) => Object.fromEntries(commentRoutes(store).map((r: any) => [r.method + ' ' + r.path, r]));

describe('comment routes', () => {
  it('keep each field only with its own shape: an object where a page shows text is dropped', async () => {
    const store: any[] = [];
    await call(routes(store)['POST /comments'], { text: 'ok', caseLabel: { $$typeof: 1 }, chain: ['A', 3, 'B'], n: 'x', component: ['C'] });
    expect(store[0]).toMatchObject({ text: 'ok', chain: ['A', 'B'] });
    expect(store[0]).not.toHaveProperty('caseLabel');
    expect(store[0]).not.toHaveProperty('n');
    expect(store[0]).not.toHaveProperty('component');
  });

  it('a long chain and a long selector keep the element that was clicked', async () => {
    const store: any[] = [];
    const chain = ['TasksTable', ...Array.from({ length: 14 }, (_, i) => 'C' + i), 'Button'], selector = 'table > ' + 'div:nth-of-type(2) > '.repeat(80) + 'button';
    for (const x of [{}, { kind: 'screen', route: '/' }]) await call(routes(store)['POST /comments'], { text: 'a', chain, selector, ...x });
    for (const c of store) {
      expect(c.chain).toEqual(['TasksTable', 'C7', 'C8', 'C9', 'C10', 'C11', 'C12', 'C13', 'Button'].filter((n) => n !== 'C7'));
      expect(c.selector.length).toBeLessThanOrEqual(1024);
      expect(c.selector).toMatch(/^div:nth-of-type\(2\) > .* > button$/);
    }
  });

  it('a page comment keeps the path of the screen its page was opened on, never its query, its hash or another site', async () => {
    const store: any[] = [];
    const r = routes(store);
    await call(r['POST /comments'], { text: 'a', place: 'src/Card.tsx#Card', route: '/cards/7?tab=2#x' });
    await call(r['POST /comments'], { text: 'b', place: 'src/Card.tsx#Card', route: '//evil.test/x' });
    await call(r['POST /comments'], { text: 'c', place: 'src/Card.tsx#Card', route: 42 });
    expect(store[0].route).toBe('/cards/7');
    expect(store[1]).not.toHaveProperty('route');
    expect(store[2]).not.toHaveProperty('route');
  });

  it('number screen comments from a counter: a deleted one does not give its number to the next', async () => {
    const store: any[] = [];
    const r = routes(store);
    const screen = (text: string) => call(r['POST /comments'], { kind: 'screen', route: '/', text });
    const a = (await screen('one')).json;
    await screen('two');
    await call(r['POST /comments/delete'], { id: a.id });
    expect((await screen('three')).json.n).toBe(3);
  });

  it('refuse a cut that arrives after the comment was resolved', async () => {
    const store: any[] = [];
    const r = routes(store);
    const c = (await call(r['POST /comments'], { kind: 'screen', route: '/', text: 'x' })).json;
    await call(r['POST /comments/done'], { id: c.id });
    const up = await call(r['POST /comments/image'], { id: c.id, image: 'data:image/jpeg;base64,AAAA' });
    expect(up.status).toBe(409);
    expect(store[0]).not.toHaveProperty('image');
  });
});
