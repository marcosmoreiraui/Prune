// The same tests on React 18: every `react` and `react-dom` import of the
// tests, of prune's runtime and of the libraries they render goes to React 18.3.1, or 18.2.0 with
// PRUNE_REACT=18.2. Each version lives in its own folder (react-versions/, `npm ci` there), so react-dom's
// own `require('react')` finds the React next to it.
//   npx vitest run -c vitest.react18.config.ts
//   PRUNE_REACT=18.2 npx vitest run -c vitest.react18.config.ts
import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vitest/config';

const v = process.env.PRUNE_REACT === '18.2' ? '18.2' : '18.3';
const mods = path.resolve(__dirname, 'react-versions', v, 'node_modules');
if (!fs.existsSync(path.join(mods, 'react'))) throw new Error(`React ${v} for the tests is not installed. Run, from stage-a/: npm run setup:react18`);
// prune's own interface (ui/ and canvas/'s components; canvas/'s plain functions are fine) brings its own React 19 in the bundle, whatever the app runs: the
// tests that render it are not about the app's React and stay on the main config
const own = /from '\.\.\/(ui\/|canvas\/[A-Z])/;
const uiTests = fs.readdirSync(path.resolve(__dirname, 'test')).filter((f) => /\.test\.tsx?$/.test(f) && own.test(fs.readFileSync(path.resolve(__dirname, 'test', f), 'utf8'))).map((f) => 'test/' + f);
export default defineConfig({
  resolve: {
    alias: [
      // 18.2 has `act` in react-dom/test-utils, not in `react` yet
      ...(v === '18.2' ? [
        { find: /^react$/, replacement: path.resolve(__dirname, 'react-versions/18.2/with-act.mjs') },
        { find: /^react-real$/, replacement: path.join(mods, 'react') },
        { find: /^react-dom-real\/(.*)$/, replacement: path.join(mods, 'react-dom') + '/$1' },
      ] : []),
      { find: /^use-sync-external-store\/shim(\/index\.js)?$/, replacement: path.resolve(__dirname, 'react-versions/use-sync-external-store.mjs') },
      { find: /^react$/, replacement: path.join(mods, 'react') },
      { find: /^react\/(.*)$/, replacement: path.join(mods, 'react') + '/$1' },
      { find: /^react-dom$/, replacement: path.join(mods, 'react-dom') },
      { find: /^react-dom\/(.*)$/, replacement: path.join(mods, 'react-dom') + '/$1' },
    ],
  },
  test: {
    include: ['test/**/*.test.ts', 'test/**/*.test.tsx'], exclude: uiTests, environment: 'node',
    // the libraries the tests render (Radix, SWR) go through the aliases too, or they would bring React 19
    server: { deps: { inline: [/@radix-ui/, /use-sync-external-store/, /node_modules\/swr\//] } },
  },
});
