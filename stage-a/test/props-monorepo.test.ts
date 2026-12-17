// A component from a shared package of the app's monorepo (a design system in packages/, outside the app's
// folder): the type reader reads it too, by the path the page gives (from the monorepo's root, absolute, or as
// a bundler writes it). Before, it answered «no declaration of Button» and the page showed only the props the
// use wrote. Only the monorepo's packages open, never the rest of its folder, what a package publishes
// (dist, .d.ts) or node_modules; a folder whose workspaces do not name the app is not its monorepo.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { afterAll, describe, expect, it } from 'vitest';
import { createPropsService, workspaceRootOf } from '../server/props.mjs';

const typescript = createRequire(__filename)('typescript5');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'prune-mono-'));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
const mono = path.join(tmp, 'mono');
const write = (rel: string, text: string) => { fs.mkdirSync(path.dirname(path.join(tmp, rel)), { recursive: true }); fs.writeFileSync(path.join(tmp, rel), text); };
const button = `export function Button(props: { variant?: 'default' | 'ghost'; size?: 'sm' | 'lg'; children?: string }) { return null; }\n`;
write('mono/package.json', JSON.stringify({ name: 'mono', private: true, workspaces: ['apps/*', 'packages/*'] }));
write('mono/packages/ds/package.json', JSON.stringify({ name: '@x/ds' }));
write('mono/packages/ds/tsconfig.json', JSON.stringify({ compilerOptions: { jsx: 'react-jsx', strict: true, skipLibCheck: true }, include: ['**/*.tsx'] }));
write('mono/packages/ds/button.tsx', button);
write('mono/packages/ds/badge.tsx', `const BadgeRoot = (props: { tone?: 'info' | 'warn' }) => null;\nBadgeRoot.displayName = 'Badge';\nexport { BadgeRoot };\n`);
write('mono/packages/ds/dist/index.d.ts', `export declare function Built(props: { a?: 'x' }): null;\n`);
write('mono/packages/ds/node_modules/foo/x.tsx', `export function Foo(props: { a?: 'x' }) { return null; }\n`);
write('mono/scripts/tool.tsx', `export function Tool(props: { secret?: 'x' }) { return null; }\n`);
write('mono/apps/web/package.json', JSON.stringify({ name: 'web', devDependencies: { 'prune-dev': '*' } }));
write('mono/apps/web/tsconfig.json', JSON.stringify({ compilerOptions: { jsx: 'react-jsx' }, include: ['src'] }));
write('mono/apps/web/src/App.tsx', `export function App() { return null; }\n`);
// a folder whose workspaces do not name the app above it: not its monorepo
write('loose/package.json', JSON.stringify({ name: 'loose', workspaces: ['libs/*'] }));
write('loose/app/package.json', JSON.stringify({ name: 'app' }));
write('loose/app/src/App.tsx', `export function App() { return null; }\n`);
write('loose/libs/ui/package.json', JSON.stringify({ name: 'ui' }));
write('loose/libs/ui/button.tsx', button);
// a pattern that names the root itself, or a folder outside it: opens nothing
write('wide/package.json', JSON.stringify({ name: 'wide', workspaces: ['.', '../outside', 'apps/*'] }));
write('wide/apps/a/package.json', JSON.stringify({ name: 'a' }));
write('wide/apps/a/src/App.tsx', `export function App() { return null; }\n`);
write('wide/tool.tsx', button);
const svc = createPropsService({ root: path.join(mono, 'apps/web'), typescript });
const err = (q: any) => (svc.propsByName(q) as any).error;

describe('a component from a shared package of the monorepo', () => {
  it('finds the monorepo only when its workspaces name the app', () => {
    expect(fs.realpathSync(workspaceRootOf(path.join(mono, 'apps/web'))!)).toBe(fs.realpathSync(mono));
    expect(workspaceRootOf(path.join(tmp, 'loose/app'))).toBeNull();
    expect(createPropsService({ root: path.join(tmp, 'loose/app'), typescript }).propsByName({ name: 'Button', file: path.join(tmp, 'loose/libs/ui/button.tsx') }).error).toBeTruthy();
  });
  it('a pattern naming the monorepo\'s root or a folder outside it opens nothing', () => {
    expect(createPropsService({ root: path.join(tmp, 'wide/apps/a'), typescript }).propsByName({ name: 'Button', file: path.join(tmp, 'wide/tool.tsx') }).error).toBeTruthy();
  });
  for (const file of ['packages/ds/button.tsx', path.join(mono, 'packages/ds/button.tsx'), 'turbopack:///[project]/packages/ds/button.tsx', 'packages/ds/button.tsx?v=1']) {
    it(`reads its props by the path ${file}`, () => {
      const r = svc.propsByName({ name: 'Button', file }) as any;
      expect(r.error).toBeUndefined();
      expect(r.props.variant.values).toEqual(expect.arrayContaining(['default', 'ghost']));
      expect(r.props.size.values).toEqual(expect.arrayContaining(['sm', 'lg']));
    });
  }
  it('finds a component a package names by its displayName', () => {
    const r = svc.propsByName({ name: 'Badge', file: 'packages/ds/badge.tsx' }) as any;
    expect(r.error).toBeUndefined();
    expect(r.props.tone.values).toEqual(expect.arrayContaining(['info', 'warn']));
  });
  it('reads nothing of the monorepo\'s folder that is not a package, nor what a package publishes or installs', () => {
    expect(err({ name: 'Tool', file: 'scripts/tool.tsx' })).toBeTruthy();
    expect(err({ name: 'Built', file: 'packages/ds/dist/index.d.ts' })).toBeTruthy();
    expect(err({ name: 'Foo', file: 'packages/ds/node_modules/foo/x.tsx' })).toBeTruthy();
    expect(err({ name: 'Button', file: path.join(os.tmpdir(), 'elsewhere/button.tsx') })).toBeTruthy();
  });
});

describe('finding a component of a package by where the page saw it', () => {
  it('from the app file that imports and renders it', () => {
    write('mono/apps/web/src/Actions.tsx', `import { Button } from '../../../packages/ds/button';\nexport function Actions() { return <Button variant="ghost">Go</Button>; }\n`);
    const r = svc.propsByName({ name: 'Button', file: path.join(mono, 'apps/web/src/Actions.tsx') }) as any;
    expect(r.error).toBeUndefined();
    expect(r.props.variant.values).toEqual(expect.arrayContaining(['default', 'ghost']));
  });
  it('from a file of the package near it that declares it', () => {
    const r = svc.propsByName({ name: 'Button', near: path.join(mono, 'packages/ds/button.tsx'), owner: 'Button' }) as any;
    expect(r.error).toBeUndefined();
    expect(r.props.size.values).toEqual(expect.arrayContaining(['sm', 'lg']));
  });
});
