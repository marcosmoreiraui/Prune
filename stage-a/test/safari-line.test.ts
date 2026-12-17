// @vitest-environment jsdom
// Safari: from a comment on the element a component returns to its line, through the map and prune's server.
import { SourceMapGenerator } from 'source-map-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { lineThatWrote } from '../runtime/gate';
import { setPropsServer } from '../runtime/index';
import { resolveFrame } from '../runtime/source';

const URL_ = 'http://app.test/src/button.tsx', SOURCE = '/app/src/button.tsx';
const map = new SourceMapGenerator({ file: 'button.tsx' });
// line 4 of the chunk starts at column 20 for the map; line 8 is the build's own, with nothing until line 9
map.addMapping({ generated: { line: 4, column: 20 }, original: { line: 3, column: 16 }, source: SOURCE });
map.addMapping({ generated: { line: 9, column: 2 }, original: { line: 6, column: 2 }, source: SOURCE });
const asked: string[] = [];
let returned: any = { line: 12, column: 5 };
vi.stubGlobal('fetch', async (u: any) => {
  const url = String(u); asked.push(url);
  const body = /\.map$/.test(url) ? map.toString() : /\/returned\?/.test(url) ? JSON.stringify(returned) : 'x';
  return new Response(body, { status: 200 });
});
afterEach(() => { asked.length = 0; setPropsServer(''); });

describe('a place Safari gives', () => {
  it('before the first one the map keeps for its line, or on a line the build added, is the next one kept', async () => {
    expect(await resolveFrame({ url: URL_, line: 4, column: 5 })).toMatchObject({ absFile: SOURCE, line: 3, column: 17 });
    expect(await resolveFrame({ url: URL_, line: 8, column: 3 })).toMatchObject({ absFile: SOURCE, line: 6, column: 3 });
    expect(await resolveFrame({ url: URL_, line: 4, column: 30 })).toMatchObject({ line: 3 });
    // nothing near: nothing said
    expect(await resolveFrame({ url: URL_, line: 40, column: 1 })).toBeNull();
  });
});

describe('a comment on the element a component returns', () => {
  const jsx = 'jsxDEV@http://app.test/node_modules/react.js:1:1', react = 'react_stack_bottom_frame@http://app.test/node_modules/dom.js:1:1';
  const tag = Symbol.for('react.transitional.element');
  function page() {
    const node = document.createElement('div');
    const component: any = { tag: 0, type: function Button() {}, child: null, sibling: null, return: null, _debugStack: null };
    const inner = { $$typeof: tag, type: 'b', props: {}, _owner: component, _debugStack: { stack: [jsx, `Button@${URL_}:9:4`, react].join('\n') } };
    const el: any = { tag: 5, type: 'div', memoizedProps: { children: inner }, _debugOwner: component, _debugStack: { stack: [jsx, react].join('\n') }, child: null, sibling: null, return: component };
    component.child = el; (node as any).__reactFiber$x = el;
    return { node, writer: { id: 'c1', name: 'Button', fiber: component } };
  }
  it('asks prune\'s server for its line', async () => {
    setPropsServer('http://prune.test');
    const { node, writer } = page();
    expect(await lineThatWrote(node, writer)).toMatchObject({ absFile: SOURCE, line: 12, column: 5 });
    const q = new URL(asked.find((u) => /returned/.test(u))!).searchParams;
    expect(Object.fromEntries(q)).toEqual({ file: SOURCE, line: '6', column: '3', name: 'Button', tag: 'div' });
  });
  it('says no line when the server cannot tell it, or there is none', async () => {
    setPropsServer('http://prune.test'); returned = { error: 'several returned elements' };
    let p = page();
    expect(await lineThatWrote(p.node, p.writer)).toBeNull();
    setPropsServer(''); p = page();
    expect(await lineThatWrote(p.node, p.writer)).toBeNull();
  });
});
