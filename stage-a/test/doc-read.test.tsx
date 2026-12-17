// @vitest-environment jsdom
// What the runtime says of the component's .md when it can't be read, and which read counts when there are two.
import * as React from 'react';
import * as ReactDOM from 'react-dom';
import * as ReactDOMClient from 'react-dom/client';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { getMoment } from '../runtime/capture';
import { runtime, setPropsServer } from '../runtime/index';
import { findComponentsByName } from '../runtime/react-internals';

(window as any).__pruneBridge = { React: { ...React }, ReactDOM: { ...ReactDOM }, ReactDOMClient, version: React.version };
function Chip({ tone }: { tone?: string }) { return <span className={tone}>chip</span>; }
let answer: () => Promise<Response> = async () => new Response('{}');
let id = '', root: ReactDOMClient.Root;
beforeAll(async () => {
  vi.stubGlobal('fetch', () => answer());
  setPropsServer('http://prune.test');
  const el = document.createElement('div'); document.body.append(el);
  root = ReactDOMClient.createRoot(el); root.render(<Chip tone="a" />);
  await new Promise((r) => setTimeout(r, 40));
  id = runtime.capture(findComponentsByName('Chip')[0]).id;
});
afterAll(() => { root.unmount(); setPropsServer(''); vi.unstubAllGlobals(); });
const says = (status: number, body: any) => async () => new Response(JSON.stringify(body), { status });
const fails = (e: any) => async () => { throw e; };
const read = () => runtime.doc(id, '/app/chip.tsx');

it('why it was not read', async () => {
  answer = fails(new DOMException('late', 'TimeoutError')); expect((await read())!.failed).toBe('timeout');
  answer = fails(new TypeError('Failed to fetch')); expect((await read())!.failed).toBe('noserver');
  answer = says(200, { error: 'the .md is too large' }); expect((await read())!.failed).toBe('large');
  answer = says(200, { error: 'the .md could not be read' }); expect((await read())!.failed).toBe('error');
  answer = says(500, {}); expect((await read())!.failed).toBe('error');
});
it('nothing to say with no .md, or a server that reads none', async () => {
  answer = says(200, { path: 'chip.md', exists: false }); expect((await read())!.failed).toBeNull();
  answer = says(404, {}); expect(await read()).toBeNull();
});
it('a read that fails late does not take away what a newer one brought', async () => {
  let late: (e: any) => void = () => {};
  answer = () => new Promise((_, no) => { late = no; });
  const first = read();
  answer = says(200, { path: 'chip.md', exists: true, text: '# Chip\n\n## Tones\n\n```jsx prune\n<Chip tone="b" />\n```\n' });
  const second = (await read())!;
  const held = getMoment(id)!.docCases!.length;
  expect(second.cases.length).toBeGreaterThan(0);
  expect(held).toBe(second.cases.length);
  late(new DOMException('late', 'TimeoutError')); await first;
  expect(getMoment(id)!.docCases!.length).toBe(held);
});
