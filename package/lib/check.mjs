// The production check: a build must carry nothing of prune. These strings are in prune's loader and bundle
// and nowhere an app would write them.
import fs from 'node:fs';
import path from 'node:path';
import { NAME } from './where.mjs';

// (the same list is in next.cjs, which has to load with require())
export const MARKERS = ['__pruneBridge', '__pruneCase', 'PRUNE_SENTINEL_9c41', 'PRUNE_DEV_URL', `${NAME}/loader`];

/** the markers in a piece of emitted code */
export const markersIn = (text) => MARKERS.filter((m) => text.includes(m));

// a bundler's caches and Next's own dev output, at the top of the build folder, are not the build
const SKIP_TOP = new Set(['cache', '.cache', 'dev']);

/** every emitted file under `dir` that carries a marker, as [relative path, markers] */
export function scanBuild(dir) {
  // no folder is no build: never «no trace of prune» for something that was not looked at
  let st = null;
  try { st = fs.statSync(dir); } catch { /* below */ }
  if (!st || !st.isDirectory()) throw new Error(`${NAME}: no build folder at ${dir}. Build the app first, or pass the folder it builds into.`);
  const hits = [];
  const walk = (d, top) => {
    let list = [];
    try { list = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of list) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { if (e.name !== 'node_modules' && !(top && SKIP_TOP.has(e.name))) walk(p, false); continue; }
      if (!e.isFile()) continue;
      let text = '';
      try { if (fs.statSync(p).size > 50 * 1024 * 1024) continue; text = fs.readFileSync(p, 'latin1'); } catch { continue; }
      const m = markersIn(text);
      if (m.length) hits.push([path.relative(dir, p), m]);
    }
  };
  walk(dir, true);
  return hits;
}

export function buildError(name, hits) {
  return `${name}: this production build carries prune (${hits.slice(0, 5).map(([f, m]) => `${f}: ${m.join(', ')}`).join('; ')}). prune must only run in development: check that nothing imports ${name} outside the dev server's config.`;
}
