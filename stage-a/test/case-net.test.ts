// @vitest-environment jsdom
// The network, the storage and the files of a case. That nothing leaves a real document is measured in a
// browser.
import { beforeEach, describe, expect, it } from 'vitest';
import { answerFor, installNet, matchKey, memoryStorage } from '../runtime/case-net';
import type { Responses } from '../runtime/case-net';
import { fileFor } from '../runtime/case-files';
import { inlineFiles } from '../runtime/case-doc';

const base = 'http://app.test/';
const url = (s: string) => new URL(s, base);

describe('which answer a request gets', () => {
  it('matches method, path, :names, * and the query it names', () => {
    expect(matchKey('GET /api/users/:id', 'GET', url('/api/users/a%20b?x=1'))).toEqual({ id: 'a b' });
    expect(matchKey('POST /api/users/:id', 'GET', url('/api/users/1'))).toBe(null);
    expect(matchKey('GET /api/users', 'GET', url('/api/users/1'))).toBe(null);
    expect(matchKey('GET /api/*', 'GET', url('/api/a/b'))).toEqual({});
    expect(matchKey('GET /api/list?tab=all', 'GET', url('/api/list?page=2&tab=all'))).toEqual({});
    expect(matchKey('GET /api/list?tab=all', 'GET', url('/api/list?tab=mine'))).toBe(null);
    expect(matchKey('GET https://api.test/x', 'GET', url('https://api.test/x'))).toEqual({});
    expect(matchKey('GET https://api.test/x', 'GET', url('/x'))).toBe(null);
    expect(matchKey('GET /a.b', 'GET', url('/aXb'))).toBe(null);
  });
  it('the most exact wins, whatever the order', () => {
    const r: Responses = { 'GET /api/*': { text: 'any' }, 'GET /api/users/:id': { text: 'one' }, 'GET /api/users/me': { text: 'me' }, 'GET /api/users/me?full=1': { text: 'full' } };
    const of = (s: string) => answerFor(r, 'get', url(s), null)?.text;
    expect([of('/api/users/me?full=1'), of('/api/users/me'), of('/api/users/7'), of('/api/x')]).toEqual(['full', 'me', 'one', 'any']);
  });
  it('an answer can be written from the request', () => {
    expect(answerFor({ 'POST /api/users/:id': (q) => ({ json: [q.params.id, q.query.a, q.body] }) }, 'POST', url('/api/users/7?a=1'), { n: 1 })!.json).toEqual(['7', '1', { n: 1 }]);
  });
});

describe('the network of a case', () => {
  let missing: string[]; let responses: Responses; let w: any;
  beforeEach(() => {
    missing = []; responses = {};
    w = { Promise, Response, TypeError, DOMException, EventTarget, Event, ProgressEvent, Blob, TextEncoder, JSON, setTimeout: setTimeout.bind(globalThis), clearTimeout: clearTimeout.bind(globalThis), navigator: {}, fetch: () => { throw new Error('went out'); } };
    installNet(w, { responses: () => responses, missing: (s) => missing.push(s), base });
  });
  const race = (p: Promise<unknown>) => Promise.race([p.then(() => 'answered', () => 'failed'), new Promise((r) => setTimeout(() => r('waits'), 40))]);

  it('fetch: answers what is written, status included', async () => {
    responses = { 'GET /api/a': { json: { n: 1 } }, 'GET /api/bad': { status: 500, json: { e: 1 } }, 'DELETE /api/a': { status: 204 } };
    const a = await w.fetch('/api/a'); expect(a.ok).toBe(true); expect(a.url).toBe(base + 'api/a'); expect(await a.json()).toEqual({ n: 1 });
    expect((await w.fetch('/api/bad')).status).toBe(500);
    expect((await w.fetch('/api/a', { method: 'DELETE' })).status).toBe(204);
    expect(missing).toEqual([]);
  });
  it('with no answer written it waits and says which, and never goes out', async () => {
    expect(await race(w.fetch('/api/none?token=x', { method: 'POST' }))).toBe('waits');
    expect(await race(w.fetch('https://other.test/x'))).toBe('waits');
    expect(missing).toEqual(['POST /api/none', 'GET https://other.test/x']);
  });
  it('says each time an answer of the case is asked for, and not for one it lacks', async () => {
    let n = 0; installNet(w, { responses: () => responses, missing: () => {}, answered: () => n++, base });
    responses = { 'GET /api/a': { json: 1 } };
    await w.fetch('/api/a'); void w.fetch('/api/b');
    expect(n).toBe(1);
  });

  it('pending waits without being missing; offline fails; an abort stops it', async () => {
    responses = { 'GET /slow': { pending: true }, 'GET /off': { offline: true } };
    expect(await race(w.fetch('/slow'))).toBe('waits');
    await expect(w.fetch('/off')).rejects.toThrow('Failed to fetch');
    const c = new AbortController(); const p = w.fetch('/slow', { signal: c.signal }); c.abort();
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
    expect(missing).toEqual([]);
  });
  it('XMLHttpRequest (axios): answers, fails and reports the same way', async () => {
    responses = { 'POST /api/x': (q) => ({ status: 201, json: q.body, headers: { 'X-Id': '9' } }), 'GET /off': { offline: true } };
    const send = (method: string, at: string, body?: string, type = '') => new Promise<any>((ok) => { const x = new w.XMLHttpRequest(); x.responseType = type; x.open(method, at); x.onloadend = () => ok(x); x.send(body); setTimeout(() => ok(null), 40); });
    const x = await send('POST', '/api/x', '{"a":1}');
    expect([x.status, x.responseText, x.getResponseHeader('x-id'), x.readyState]).toEqual([201, '{"a":1}', '9', 4]);
    expect((await send('POST', '/api/x', '{"a":1}', 'json')).response).toEqual({ a: 1 });
    expect((await send('GET', '/off')).status).toBe(0);
    expect(await send('GET', '/none')).toBe(null);
    expect(missing).toEqual(['GET /none']);
  });
  it('beacons and live connections are stopped and named; the bundler\'s own line is not the app\'s', () => {
    w.navigator.sendBeacon('/track', 'x'); new w.WebSocket('ws://app.test/live'); new w.EventSource('/events'); new w.WebSocket('ws://app.test/', 'vite-hmr');
    expect(missing).toEqual(['POST /track', 'WebSocket /live', 'EventSource /events']);
  });
});

describe('what else a case has of its own', () => {
  it('its storage', () => {
    const s: any = memoryStorage(); s.setItem('a', 1); s.b = 2;
    expect([s.getItem('a'), s.a, s.getItem('b'), s.length, Object.keys(s), s.getItem('c'), s.c]).toEqual(['1', '1', '2', 2, ['a', 'b'], null, undefined]);
    delete s.a; expect('a' in s).toBe(false); s.clear(); expect(s.length).toBe(0);
  });
  it('its files: the ones it wrote, next/image as the picture itself, and the rest as it is', () => {
    expect(fileFor({ '/avatars/*': 'photo' }, '/avatars/1.png?v=2', url)).toMatch(/^data:image\/svg/);
    expect(fileFor({ '/logo.svg': 'photo' }, '/_next/image?url=%2Flogo.svg&w=64&q=75', url)).toMatch(/^data:/);
    expect(fileFor({}, '/_next/image?url=%2Flogo.svg&w=64&q=75', url)).toBe('/logo.svg');
    expect(fileFor({}, '/api/avatar', url)).toBe(null);
    expect(fileFor({ '/x': 'https://cdn.test/x.png' }, '/x', url)).toBe(null);
  });
  it('the app\'s styles, with their files inside so it asks the app for nothing', async () => {
    const asked: string[] = [];
    const css = await inlineFiles("a{src:url('f.woff2')} b{background:url(/x.png),url(data:image/png;base64,AA),url(\"gone.png\")}", 'http://app.test/css/a.css', async (u) => { asked.push(u); return u.includes('gone') ? null : 'data:x'; });
    expect(css).toBe("a{src:url(\"data:x\")} b{background:url(\"data:x\"),url(data:image/png;base64,AA),url(\"gone.png\")}");
    expect(asked).toEqual(['http://app.test/css/f.woff2', 'http://app.test/x.png', 'http://app.test/css/gone.png']);
  });
});
