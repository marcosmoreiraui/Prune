// prune-dev linked rather than installed (node_modules/prune-dev a symlink to a checkout of prune): webpack follows
// the link, so the loader's `react` must resolve to the app's copy. withPrune adds a rule, for the loader file only.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const nextCjs = createRequire(__filename)('../../package/next.cjs');

const app = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prune-linked-'));
  for (const name of ['react', 'react-dom']) {
    fs.mkdirSync(path.join(dir, 'node_modules', name), { recursive: true });
    fs.writeFileSync(path.join(dir, 'node_modules', name, 'package.json'), JSON.stringify({ name, version: '18.3.1', main: 'index.js' }));
    fs.writeFileSync(path.join(dir, 'node_modules', name, 'index.js'), '');
  }
  return dir;
};

describe('the loader with prune-dev linked', () => {
  it('resolves the loader\'s react and react-dom to the app\'s, and touches no other module', () => {
    const dir = app();
    const config: any = { module: { rules: [{ test: /x/ }] } };
    nextCjs.loaderResolvesFromApp(config, dir);
    expect(config.module.rules).toHaveLength(2);
    const rule = config.module.rules[1];
    const real = (p: string) => fs.realpathSync(p);
    expect(real(rule.resolve.alias.react)).toBe(real(path.join(dir, 'node_modules', 'react')));
    expect(real(rule.resolve.alias['react-dom'])).toBe(real(path.join(dir, 'node_modules', 'react-dom')));
    const loader = path.resolve(__dirname, '../../package/loader.mjs');
    expect(rule.test(loader)).toBe(true);
    expect(rule.test(path.join(dir, 'pages', 'index.tsx'))).toBe(false);
  });

  it('adds nothing when the app has no React to point at', () => {
    const config: any = {};
    nextCjs.loaderResolvesFromApp(config, fs.mkdtempSync(path.join(os.tmpdir(), 'prune-linked-none-')));
    expect(config.module).toBeUndefined();
  });
});
