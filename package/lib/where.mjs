// Where an app's prune server lives: a port derived from the app's folder, so the dev server that starts it
// and the MCP that reads it find the same one without writing anything to disk.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const PKG = JSON.parse(fs.readFileSync(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8'));
/** the package's name: the one place it is set is package.json */
export const NAME = PKG.name;
export const VERSION = PKG.version;

export const BASE_PORT = 43000;
export const SPAN = 2000;
export const TRIES = 10;

/** a short id of the app's folder (its real path): /health answers it instead of the path itself */
export function rootId(root) {
  let real = path.resolve(root);
  try { real = fs.realpathSync(real); } catch { /* as given */ }
  return crypto.createHash('sha256').update(real).digest('hex').slice(0, 16);
}

/** the ports to try for this app: PRUNE_PORT alone when set, else ten from a number derived from the folder */
export function portsFor(root, env = process.env) {
  if (env.PRUNE_PORT) {
    const p = Number(env.PRUNE_PORT);
    if (!Number.isInteger(p) || p < 1 || p > 65535) throw new Error(`${NAME}: PRUNE_PORT must be a port number (got "${env.PRUNE_PORT}")`);
    return [p];
  }
  const first = BASE_PORT + (parseInt(rootId(root).slice(0, 8), 16) % SPAN);
  return Array.from({ length: TRIES }, (_, i) => first + i);
}

/** GET /health of a port on loopback: what it says, or null when nothing answers like prune */
export async function health(port, timeoutMs = 800) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(timeoutMs) });
    if (!r.ok) return null;
    const h = await r.json();
    return h && h.ok ? h : null;
  } catch { return null; }
}

const usesPrune = (dir) => {
  try {
    const p = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    return !!((p.devDependencies && p.devDependencies[NAME]) || (p.dependencies && p.dependencies[NAME]));
  } catch { return false; }
};

/** the app's folder from where an agent runs the MCP: the nearest folder up whose package.json has the package */
export function findRoot(from = process.cwd()) {
  for (let d = path.resolve(from); ; d = path.dirname(d)) {
    if (usesPrune(d)) return d;
    if (path.dirname(d) === d) return null;
  }
}

/** the folder of the package `from` is in: Vite may serve only a part of it (`root: 'src'`) */
export function packageDir(from) {
  for (let d = path.resolve(from); ; d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, 'package.json'))) return d;
    if (path.dirname(d) === d) return from;
  }
}

/** the URL of the prune server serving `root`, or null when none is up */
export async function findServer(root) {
  const id = rootId(root);
  for (const port of portsFor(root)) {
    const h = await health(port);
    if (h && h.root === id) return `http://127.0.0.1:${port}`;
  }
  return null;
}
