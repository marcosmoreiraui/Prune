// @vitest-environment jsdom
// Safari and Firefox write stack frames as `fn@url:line:column`, not Chrome's `at fn (url:line:column)`:
// the component's file has to come out of them all the same.
import { describe, expect, it } from 'vitest';
import { parseFrame } from '../runtime/source';
import { callerFramesOf, definitionFramesOf, isFrameLine, returnedWithoutLine, writesWithoutSource } from '../runtime/react-internals';

const safari = [
  'jsxDEV@http://localhost:3801/node_modules/.vite/deps/react_jsx-dev-runtime.js?v=2c82d606:193:83',
  'Button@http://localhost:3801/src/components/ui/button.tsx:31:25',
  'react_stack_bottom_frame@http://localhost:3801/node_modules/.vite/deps/client-LNhWYhdo.js?v=2c82d606:12868:12',
  'renderWithHooks@http://localhost:3801/node_modules/.vite/deps/client-LNhWYhdo.js?v=2c82d606:3451:31',
].join('\n');
const firefox = safari.replace('Button@', 'async*Button@');
const chrome = 'Error: react-stack-top-frame\n' + safari.split('\n').map((l) => { const [fn, url] = l.split('@'); return `    at ${fn} (${url})`; }).join('\n');

describe('stack frames from Safari and Firefox', () => {
  it('parses `fn@url:line:column`', () => {
    expect(parseFrame('Button@http://localhost:3801/src/components/ui/button.tsx:31:25')).toEqual({ fn: 'Button', url: 'http://localhost:3801/src/components/ui/button.tsx', line: 31, column: 25 });
    expect(parseFrame('async*Button@https://x.dev/src/b.tsx:3:4')).toEqual({ fn: 'Button', url: 'https://x.dev/src/b.tsx', line: 3, column: 4 });
    expect(parseFrame('@https://x.dev/src/b.tsx:3:4')).toEqual({ fn: '', url: 'https://x.dev/src/b.tsx', line: 3, column: 4 });
    expect(parseFrame('[native code]')).toBeNull();
  });
  it('tells frames from the message and native lines', () => {
    expect(isFrameLine('Error: react-stack-top-frame')).toBe(false);
    expect(isFrameLine('forEach@[native code]')).toBe(false);
    expect(isFrameLine('    at Button (http://x/b.tsx:1:2)')).toBe(true);
    expect(isFrameLine('Button@http://x/b.tsx:1:2')).toBe(true);
  });
  it("finds the component's own frame the same way in the three browsers", () => {
    for (const stack of [chrome, safari, firefox]) {
      const component: any = { tag: 0, type: function Button() {}, child: null, sibling: null, return: null };
      const el: any = { tag: 5, type: 'button', _debugOwner: component, _debugStack: { stack }, child: null, sibling: null, return: component };
      component.child = el;
      const def = definitionFramesOf(component);
      expect(def.length).toBe(1);
      expect(parseFrame(def[0])!.url).toBe('http://localhost:3801/src/components/ui/button.tsx');
      expect(callerFramesOf(el).map((l) => parseFrame(l)!.fn)).toEqual(['Button']);
    }
  });
  // Safari runs `return <div>…</div>` as a tail call: the component's own line is not in the stack of the element it
  // returns, and is in the ones it wrote inside it (10 of the app's components with no file)
  it('finds the component by an element written inside the one it returns, when that one lost its line', () => {
    const [factory, , ...react] = safari.split('\n');
    const node = document.createElement('div');
    const component: any = { tag: 0, type: function Button() {}, child: null, sibling: null, return: null, _debugStack: null };
    const tag = Symbol.for('react.transitional.element');
    const inner = { $$typeof: tag, type: 'b', props: {}, _owner: component, _debugStack: { stack: safari } };
    const theirs = { $$typeof: tag, type: 'i', props: {}, _owner: {}, _debugStack: { stack: safari.replace('button.tsx', 'page.tsx') } };
    const el: any = { tag: 5, type: 'div', memoizedProps: { children: [theirs, [inner]] }, _debugOwner: component, _debugStack: { stack: [factory, ...react].join('\n') }, child: null, sibling: null, return: component };
    component.child = el; (node as any).__reactFiber$x = el;
    expect(definitionFramesOf(component).map((l) => parseFrame(l)!.url)).toEqual(['http://localhost:3801/src/components/ui/button.tsx']);
    // and a comment on it knows it is the returned element, whose line has to be read in the code
    expect(returnedWithoutLine(node, component)).toBe('div');
    el._debugStack = { stack: safari };
    expect(returnedWithoutLine(node, component)).toBeNull();
  });
  // React 18 in Safari: webpack's eval'd modules have no URL in `Error.stack` (`Button@`), so a library's Button
  // (Base UI) under the app's own Button of the same name says no file; that it was built without the app's JSX
  // transform (none of its elements has a `_debugSource`) tells it is a library's
  it('a React 18 component whose elements carry no source, in an app whose JSX does record it, is library code', () => {
    const fiber = (o: any) => ({ child: null, sibling: null, return: null, ...o });
    const app: any = fiber({ tag: 11, type: { render: function Button() {} }, _debugSource: { fileName: '/app/login.tsx', lineNumber: 3 } });
    const lib: any = fiber({ tag: 11, type: { render: function Button() {} }, return: app, _debugOwner: app, _debugSource: { fileName: '/app/button.tsx', lineNumber: 15 } });
    const dom: any = fiber({ tag: 5, type: 'button', return: lib, _debugOwner: lib, _debugSource: null });
    app.child = lib; lib.child = dom;
    expect(writesWithoutSource(lib)).toBe(true);
    // the app's own Button wrote the library's with a source: not a library's
    expect(writesWithoutSource(app)).toBe(false);
    // no element above records a source (an app built without it): nothing can be told
    const bare: any = fiber({ tag: 0, type: function X() {} });
    bare.child = fiber({ tag: 5, type: 'div', return: bare, _debugOwner: bare });
    expect(writesWithoutSource(bare)).toBe(false);
    // React 19 (fibers with `_debugStack`) goes by its stacks
    expect(writesWithoutSource({ ...lib, _debugStack: null })).toBe(false);
  });
});
