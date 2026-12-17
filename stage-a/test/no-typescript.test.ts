// An app in JavaScript with no TypeScript of its own: prune reads the code with the
// app's, so its page has no examples and may miss variants. The server says why, for the page to say it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { afterAll, describe, expect, it } from 'vitest';
import { createPropsService } from '../server/props.mjs';

const dirs: string[] = [];
afterAll(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });
function app(typescript?: string, tsconfig = false) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'prune-js-'))); dirs.push(root);
  fs.writeFileSync(path.join(root, 'button.jsx'), 'export function Button({ loud = false, children, className }) {\n  return <button className={loud ? "a" : "b"}>x</button>;\n}\n');
  fs.writeFileSync(path.join(root, 'page.jsx'), 'import { Button } from "./button";\nexport const Page = () => <Button loud />;\n');
  if (tsconfig) fs.writeFileSync(path.join(root, 'tsconfig.json'), '{"compilerOptions":{"allowJs":true,"jsx":"preserve"}}');
  if (typescript) { const d = path.join(root, 'node_modules/typescript'); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'package.json'), '{"name":"typescript","main":"i.js"}'); fs.writeFileSync(path.join(d, 'i.js'), typescript); }
  return { root, file: path.join(root, 'button.jsx') };
}
const real = `module.exports = require(${JSON.stringify(createRequire(__filename).resolve('typescript5'))});`;

describe('an app prune can\'t read the code of', () => {
  it('says it has no TypeScript, for the examples and the props', () => {
    const { root, file } = app();
    const s: any = createPropsService({ root });
    expect(s.usages({ file, name: 'Button' })).toMatchObject({ why: 'notypescript' });
    expect(s.props({ file, line: 1, column: 18 })).toMatchObject({ why: 'notypescript' });
    expect(s.propsByName({ name: 'Button' })).toMatchObject({ why: 'notypescript' });
  });
  it('says its TypeScript can\'t be used when it has no API to read with', () => {
    const { root, file } = app('module.exports = { version: "7.0.2" };');
    expect((createPropsService({ root }) as any).usages({ file, name: 'Button' })).toMatchObject({ why: 'tsversion' });
  });
  it('with TypeScript and no tsconfig.json, reads the examples and says why the props are not', () => {
    const { root, file } = app(real);
    const s: any = createPropsService({ root });
    expect(s.usages({ file, name: 'Button' }).uses).toHaveLength(1);
    expect(s.props({ file, line: 1, column: 18 })).toMatchObject({ why: 'notsconfig' });
  });
  it('reads a .jsx when the tsconfig.json leaves JavaScript out', () => {
    const { root, file } = app(real, true);
    fs.writeFileSync(path.join(root, 'tsconfig.json'), '{"compilerOptions":{"jsx":"preserve"}}');
    expect(Object.keys((createPropsService({ root }) as any).props({ file, line: 1, column: 18 }).props)).toEqual(['loud']);
  });
  it('does not say the app has no tsconfig.json for a package of its monorepo that has none', () => {
    const { root } = app(real);
    fs.writeFileSync(path.join(root, 'pnpm-workspace.yaml'), 'packages: ["apps/*", "packages/*"]'); fs.writeFileSync(path.join(root, 'package.json'), '{"private":true,"workspaces":["apps/*","packages/*"]}');
    const web = path.join(root, 'apps/web'), ui = path.join(root, 'packages/ui');
    for (const d of [web, ui]) { fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'package.json'), `{"name":"${path.basename(d)}"}`); }
    fs.writeFileSync(path.join(web, 'tsconfig.json'), '{}'); fs.copyFileSync(path.join(root, 'button.jsx'), path.join(ui, 'button.jsx'));
    const r: any = (createPropsService({ root: web }) as any).props({ file: path.join(ui, 'button.jsx'), line: 1, column: 18 });
    expect(r.error).toBe('no tsconfig.json for this file');
    expect(r.why).toBeUndefined();
  });
  it('with both, reads the props of a .jsx, and a question that fails for a reason of its own has no reason of the app', () => {
    const { root, file } = app(real, true);
    const s: any = createPropsService({ root });
    expect(Object.keys(s.props({ file, line: 1, column: 18 }).props)).toEqual(['loud']);
    // what it holds and its class are said for what they are, not «too many props»
    expect(s.props({ file, line: 1, column: 18 }).left).toMatchObject({ children: 'content', className: 'styling' });
    expect(s.propsByName({ name: 'Nothing' }).why).toBeUndefined();
  });
});
