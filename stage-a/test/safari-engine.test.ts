// The Mac's own JavaScriptCore (Safari's engine), with React 19 in development: where prune finds a component's code
// when Safari's tail calls drop its line from the stacks. Only on a Mac; elsewhere it is skipped.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const jsc = '/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prune-jsc-'));
let out: Record<string, string[]> = {};

describe.skipIf(!fs.existsSync(jsc))('in Safari\'s engine', () => {
  beforeAll(async () => {
    const entry = path.join(dir, 'lib.ts');
    fs.writeFileSync(entry, `import * as React from 'react';\nexport { jsxDEV } from 'react/jsx-dev-runtime';\nexport { React };\nexport { definitionFramesOf } from ${JSON.stringify(path.resolve(__dirname, '../runtime/react-internals.ts'))};\n`);
    await build({ entryPoints: [entry], bundle: true, format: 'esm', outfile: path.join(dir, 'lib.mjs'), define: { 'process.env.NODE_ENV': '"development"' }, nodePaths: [path.resolve(__dirname, '../node_modules')], logLevel: 'error' });
    fs.writeFileSync(path.join(dir, 'parts.mjs'), [
      "import { React, jsxDEV } from './lib.mjs';",
      "export function Plain() { return jsxDEV('svg', {}); }",
      "export function Hook() { React.useId(); return jsxDEV('svg', {}); }",
      "export function Inside() { const b = jsxDEV('b', {}); globalThis.ranPast = true; return jsxDEV('div', { children: b }); }",
      "export const Arrow = () => jsxDEV('svg', {});",
    ].join('\n'));
    fs.writeFileSync(path.join(dir, 'main.mjs'), `globalThis.window = globalThis; globalThis.console ||= {};
      const { React, definitionFramesOf } = await import('./lib.mjs'); const parts = await import('./parts.mjs');
      globalThis.__pruneBridge = { React, ReactDOM: {}, ReactDOMClient: {}, version: React.version };
      const out = {};
      for (const k of Object.keys(parts)) out[k] = definitionFramesOf({ tag: 0, type: parts[k], child: null, sibling: null, return: null, _debugStack: null });
      out.ranPast = globalThis.ranPast ? ['yes'] : [];
      print(JSON.stringify(out));`);
    out = JSON.parse(execFileSync(jsc, ['-m', 'main.mjs'], { cwd: dir, encoding: 'utf8' }).trim().split('\n').pop()!);
  }, 60000);
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
  const place = (k: string) => out[k].map((l) => l.replace(/@.*\/(\w+\.mjs)/, '@$1').replace(/:\d+$/, ''));

  it('a component with no hooks that returns its element at once: by calling it as a constructor', () => { expect(place('Plain')).toEqual(['Plain@parts.mjs:2']); });
  it('a component with hooks: at its first one', () => { expect(place('Hook')).toEqual(['Hook@parts.mjs:3']); });
  it('the first element it writes stops it: the rest of its code does not run', () => {
    expect(place('Inside')).toEqual(['Inside@parts.mjs:4']);
    expect(out.ranPast).toEqual([]);
  });
  it('an arrow function that only returns an element says nothing, never the place of what it called', () => { expect(place('Arrow')).toEqual([]); });
});
