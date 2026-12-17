// Examples on the documentation page: where the app's code writes a component, read from the source
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { createPropsService } from '../server/props.mjs';

const root = path.resolve(__dirname, 'fixtures/usages');
const typescript = createRequire(__filename)('typescript5');
const svc = createPropsService({ root, typescript });

describe('the uses of a component in the app\'s code', () => {
  const r: any = svc.usages({ file: path.join(root, 'ui/button.tsx'), name: 'Button' });
  const at = (file: string, line: number) => r.uses.find((u: any) => u.file === file && u.line === line);
  it('follows an alias, a paths alias, a barrel (also a barrel of a barrel) and a namespace import, and nothing else of the file', () => {
    expect(r.error).toBeUndefined();
    expect(r.uses.map((u: any) => `${u.file}:${u.line}`).sort()).toEqual(['pages/deep.tsx:3', 'pages/list.tsx:3', 'pages/list.tsx:3', 'pages/local.tsx:4', 'pages/render.tsx:10', 'pages/render.tsx:14', 'pages/render.tsx:20', 'pages/render.tsx:21', 'pages/render.tsx:22', 'pages/render.tsx:23', 'pages/render.tsx:24', 'pages/render.tsx:25', 'pages/render.tsx:26', 'pages/render.tsx:6', 'pages/render.tsx:7', 'pages/render.tsx:8', 'pages/render.tsx:9', 'pages/settings.tsx:5', 'pages/settings.tsx:6', 'pages/settings.tsx:7']);
  });
  it('keeps literal values, names computed ones, and what each use holds in order', () => {
    expect(at('pages/settings.tsx', 5)).toMatchObject({ owner: 'Settings', props: { variant: 'ghost', size: 'icon' }, dynamic: ['onClick'], children: { parts: [{ element: 'Search' }] } });
    expect(at('pages/settings.tsx', 6).children.parts).toEqual([{ text: 'Save' }, { text: 'changes' }]);
    // an element it holds says where the file imports it from, so the page draws it with that same component
    const icon = at('pages/settings.tsx', 5).children.parts[0];
    expect(icon).toMatchObject({ element: 'Search', from: './icons' });
    expect(icon.fromFile).toMatch(/pages\/icons\.tsx$/);
    expect(icon.fromRel).toBe('pages/icons.tsx');
    expect(at('pages/settings.tsx', 7)).toMatchObject({ props: {}, dynamic: ['variant'], children: { dynamic: true } });
    // something computed comes with its code as written, for the page to show it as is
    expect(at('pages/settings.tsx', 7).children.parts.every((p: any) => typeof p.code === 'string' && p.code.length > 0)).toBe(true);
    expect(r.uses.find((u: any) => u.props.disabled === true)).toBeTruthy();
    expect(r.uses.find((u: any) => u.props.size === 'sm')!.children.parts).toEqual([{ text: 'More' }]);
  });
});

describe('what is not read for examples', () => {
  it('counts the uses in tests and stories (a story here) instead of dropping them in silence', () => {
    const r: any = svc.usages({ file: path.join(root, 'ui/button.tsx'), name: 'Button' });
    expect(r.uses.some((u: any) => /\.(test|stories)\./.test(u.file))).toBe(false);
    expect(r.unread).toMatchObject({ tests: 1, bigFiles: 0, failed: 0, truncated: false, pastCap: 0 });
  });
});

describe('a file that cannot be read', () => {
  it('is counted, not skipped in silence', async () => {
    const fs = await import('node:fs');
    const os = await import('node:os');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prune-usages-'));
    fs.cpSync(root, dir, { recursive: true });
    const locked = path.join(dir, 'pages/settings.tsx');
    fs.chmodSync(locked, 0o000);
    try {
      const own = createPropsService({ root: dir, typescript });
      const r: any = own.usages({ file: path.join(dir, 'ui/button.tsx'), name: 'Button' });
      // running as root reads it anyway: then nothing is unread
      let readable = true; try { fs.readFileSync(locked); } catch { readable = false; }
      expect(r.unread.failed).toBe(readable ? 0 : 1);
      own.dispose();
    } finally { fs.chmodSync(locked, 0o644); fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

describe('a barrel that hands on another component with the same name', () => {
  it('is not followed: the re-export is traced module by module to the opened file, not matched as text', () => {
    const r: any = svc.usages({ file: path.join(root, 'ui/button.tsx'), name: 'Button' });
    expect(r.uses.some((u: any) => u.file === 'pages/other.tsx')).toBe(false);
  });
});

describe('where the page says the component is', () => {
  it('takes a path from the app root, as Vite\'s source maps give it', () => {
    const r: any = svc.usages({ file: '/ui/button.tsx', name: 'Button' });
    expect(r.error).toBeUndefined();
    expect(r.total).toBe(20);
  });
});

describe('the code of something computed', () => {
  it('comes whole, on one line (the page cuts it where it does not fit and shows it whole on hover)', () => {
    const r: any = svc.usages({ file: path.join(root, 'ui/button.tsx'), name: 'Button' });
    const codes = r.uses.flatMap((u: any) => u.children.parts.filter((p: any) => p.computed).map((p: any) => p.code));
    expect(codes.length).toBeGreaterThan(0);
    expect(codes.every((c: string) => !c.includes('\n') && !c.endsWith('…'))).toBe(true);
  });
});

describe('a barrel that hands on a default export under a name', () => {
  it('is followed to the component: `export { default as Thing } from`', () => {
    const r: any = svc.usages({ file: path.join(root, 'ui/thing.tsx'), name: 'Thing' });
    expect(r.uses.map((u: any) => `${u.file}:${u.line}`)).toEqual(['pages/thing-use.tsx:3']);
  });
});

describe('an element declared in the same file', () => {
  it('comes from that file', () => {
    const r: any = svc.usages({ file: path.join(root, 'ui/button.tsx'), name: 'Button' });
    const local = r.uses.flatMap((u: any) => u.children.parts).find((p: any) => p.element === 'Local');
    expect(local).toMatchObject({ from: '.', fromRel: 'pages/local.tsx' });
  });
});

describe('`export *` and a default export', () => {
  it('`export *` hands on no default: a default re-exported from it is not the component', () => {
    const r: any = svc.usages({ file: path.join(root, 'ui/thing.tsx'), name: 'Thing' });
    expect(r.uses.some((u: any) => u.file === 'pages/other-default.tsx')).toBe(false);
  });
});

// A library component built by a factory in another package (`createGrid` in one package, `Grid =
// createGrid()` exported by the one the app imports): the definition's package is not the import's
describe('a component a factory of another package builds', () => {
  const pkgRoot = path.resolve(__dirname, 'fixtures/usages-pkg');
  const pkgSvc = createPropsService({ root: pkgRoot, typescript });
  it('counts the imports from a package that depends on the definition\'s package, not from one that does not', () => {
    const r: any = pkgSvc.usages({ file: path.join(pkgRoot, 'node_modules/sys/esm/Box/createBox.js'), name: 'Box' });
    expect(r.error).toBeUndefined();
    expect(r.uses.map((u: any) => `${u.file}:${u.line}`)).toEqual(['src/page.tsx:7']);
    expect(r.uses[0].props).toEqual({ gap: 2 });
  });
});

describe('a library component with a $ in its name', () => {
  it('is found when the app imports it as a file\'s default', () => {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'prune-dollar-')));
    try {
      fs.mkdirSync(path.join(dir, 'node_modules/kit'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'node_modules/kit/package.json'), '{"name":"kit"}');
      fs.writeFileSync(path.join(dir, 'node_modules/kit/Box$.js'), 'export default function Box$() { return null; }\n');
      fs.writeFileSync(path.join(dir, 'tsconfig.json'), '{"compilerOptions":{"allowJs":true,"jsx":"preserve","moduleResolution":"node"}}');
      fs.writeFileSync(path.join(dir, 'page.jsx'), 'import Box$ from "kit/Box$";\nexport const Page = () => <Box$ gap={2} />;\n');
      const r: any = createPropsService({ root: dir, typescript }).usages({ file: path.join(dir, 'node_modules/kit/Box$.js'), name: 'Box$' });
      expect(r.uses.map((u: any) => `${u.file}:${u.line}`)).toEqual(['page.jsx:2']);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

describe('a component written as the value of another element\'s prop', () => {
  const r: any = svc.usages({ file: path.join(root, 'ui/button.tsx'), name: 'Button' });
  const at = (line: number) => r.uses.find((u: any) => u.file === 'pages/render.tsx' && u.line === line);
  it('with nothing inside, holds what that element holds (`<Trigger render={<Button />}>…</Trigger>`), whatever the prop is called', () => {
    expect(at(6).children).toMatchObject({ fromParent: true, dynamic: true, parts: [{ element: 'Search', from: './icons' }, { computed: true, code: 'title' }] });
    expect(at(7).children).toMatchObject({ fromParent: true, parts: [{ text: 'Close' }] });
  });
  it('with nothing inside and props spread into that element, holds what comes through them', () => {
    expect(at(8).children).toMatchObject({ fromParent: true, dynamic: true, parts: [{ computed: true, code: '...rest' }] });
  });
  it('with nothing inside and one of its own props an element that takes props through a spread, holds what comes through it', () => {
    expect(at(14).children).toMatchObject({ fromParent: true, dynamic: true, parts: [{ computed: true, code: '...rest' }] });
  });
  it('in a slot (a prop that also takes text), or with no type to tell, holds nothing: the text around it is the other element\'s', () => {
    for (const line of [20, 21, 22, 23, 24, 25, 26]) expect(at(line).children, 'line ' + line).toEqual({ text: null, elements: [], dynamic: false, parts: [] });
  });
  it('keeps its own content when it has some, and holds nothing when that element holds nothing', () => {
    expect(at(10).children).toEqual({ text: 'Own', elements: [], dynamic: false, parts: [{ text: 'Own' }] });
    expect(at(9).children).toEqual({ text: null, elements: [], dynamic: false, parts: [] });
  });
});
