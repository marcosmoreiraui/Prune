// `prune-dev init`: one line in the app's Vite or Next config and the MCP entry for Claude Code, Cursor and
// Codex. It touches nothing else. Run twice, it changes nothing.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { NAME } from './where.mjs';

const SKILLS = fileURLToPath(new URL('../skills', import.meta.url));

// the text of every version of each skill prune has given, as a hash (package/skills/versions.json)
export const skillHash = (text) => createHash('sha256').update(text.replace(/\r\n/g, '\n')).digest('hex');

const VITE_FILES = ['vite.config.ts', 'vite.config.mts', 'vite.config.js', 'vite.config.mjs'];
const NEXT_FILES = ['next.config.ts', 'next.config.mjs', 'next.config.js', 'next.config.cjs'];
export const MCP_ARGS = ['--no-install', NAME, 'mcp'];

const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

/** which package manager the lockfile says */
export function packageManager(dir) {
  if (fs.existsSync(path.join(dir, 'pnpm-lock.yaml'))) return 'pnpm';
  if (fs.existsSync(path.join(dir, 'yarn.lock'))) return 'yarn';
  if (fs.existsSync(path.join(dir, 'bun.lock')) || fs.existsSync(path.join(dir, 'bun.lockb'))) return 'bun';
  return 'npm';
}
const ADD_DEV = { npm: ['npm', ['install', '--save-dev']], pnpm: ['pnpm', ['add', '--save-dev']], yarn: ['yarn', ['add', '--dev']], bun: ['bun', ['add', '--dev']] };

// the last top-level import (single or multi-line) ends where the next line starts
function afterImports(src) {
  const re = /^import[\s\S]*?(?:from\s*)?['"][^'"]+['"];?[^\n]*\n/gm;
  let end = 0;
  for (let m; (m = re.exec(src));) end = m.index + m[0].length;
  return end;
}
const insertAt = (src, at, text) => src.slice(0, at) + text + src.slice(at);
// the file's own style: a semicolon after an import only when its imports have one
const semi = (src) => (/^import\s[^\n]*['"];\s*$/m.test(src) || !/^import\s/m.test(src) ? ';' : '');

/** the Vite config with prune() added, or null when its shape is not one init can edit safely */
export function editVite(src) {
  if (src.includes(`${NAME}/vite`)) return { src, already: true };
  const plugins = src.match(/\bplugins\s*:\s*\[/g) || [];
  if (plugins.length !== 1 || !/^import\s/m.test(src)) return null;
  // the one `plugins` may be a bundler's, not Vite's (build.rollupOptions, worker, optimizeDeps): prune would never load
  if (/\b(rollupOptions|rolldownOptions|worker|optimizeDeps)\s*:/.test(src.slice(0, src.search(/\bplugins\s*:\s*\[/)))) return null;
  // `[react()]` -> `[prune(), react()]`; an array that opens a line keeps one plugin per line
  let out = src.replace(/\bplugins\s*:\s*\[(\s*)/, (m, ws) => (ws.includes('\n') ? `${m}prune(),${ws}` : `${m}prune(), `));
  out = insertAt(out, afterImports(out), `import prune from '${NAME}/vite'${semi(src)}\n`);
  return { src: out, already: false };
}

/** the Next config wrapped in withPrune, or null when its shape is not one init can edit safely */
export function editNext(src, file = 'next.config.mjs') {
  if (src.includes(`${NAME}/next`)) return { src, already: true };
  const esm = src.match(/^export\s+default\s+/gm) || [];
  const cjs = src.match(/^module\.exports\s*=\s*/gm) || [];
  if (esm.length + cjs.length !== 1) return null;
  // more written to module.exports after it would be lost
  if (cjs.length && /^(module\.)?exports\.[\w$]+\s*=/m.test(src)) return null;
  if (/^export\s+default\s+(class|interface)\b/m.test(src)) return null;
  const kw = esm.length ? /^export\s+default\s+/m : /^module\.exports\s*=\s*/m;
  const head = esm.length ? 'export default ' : 'module.exports = ';
  const at = src.search(kw);
  const rest = src.slice(at).replace(kw, '');
  const ident = rest.match(/^([A-Za-z_$][\w$]*)\s*;?\s*$/);
  let out;
  if (ident) {
    // `export default nextConfig;` -> `export default withPrune(nextConfig);`
    out = src.slice(0, at) + `${head}withPrune(${ident[1]});\n`;
  } else {
    // any other expression: named, then wrapped at the end
    out = src.slice(0, at) + 'const configWithoutPrune = ' + rest.replace(/\s*$/, '') + '\n\n' + `${head}withPrune(configWithoutPrune);\n`;
  }
  // prune-dev is a dev dependency, and next.config also runs in `next start`, where a production install may
  // not have it: there the config goes on as it is (in .ts the import stays plain, for its types)
  const isEsm = esm.length || /^import\s/m.test(src);
  const why = `// ${NAME} is a dev dependency: where it is not installed (next start after a production install) the config is used as is\n`;
  let line;
  if (isEsm && /\.(ts|mts)$/.test(file)) line = `import { withPrune } from '${NAME}/next'${semi(src)}\n`;
  else if (isEsm) line = `${why}const { withPrune } = await import('${NAME}/next').catch(() => ({ withPrune: (config) => config }))${semi(src)}\n`;
  else line = `${why}let withPrune = (config) => config;\ntry { ({ withPrune } = require('${NAME}/next')); } catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; }\n`;
  let pos = isEsm ? afterImports(out) : 0;
  // after a leading 'use strict', which must stay first
  const strict = !isEsm && out.match(/^\s*(['"])use strict\1;?[^\n]*\n/);
  if (strict) pos = strict[0].length;
  out = insertAt(out, pos, line);
  return { src: out, already: false };
}

/** .mcp.json / .cursor/mcp.json with prune's entry; null when the file is not JSON init can read */
export function editMcpJson(text, extraArgs = []) {
  let data = {};
  if (text && text.trim()) { try { data = JSON.parse(text); } catch { return null; } }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  if (data.mcpServers !== undefined && (!data.mcpServers || typeof data.mcpServers !== 'object' || Array.isArray(data.mcpServers))) return null;
  data.mcpServers = data.mcpServers || {};
  if (data.mcpServers[NAME]) return { text, already: true };
  data.mcpServers[NAME] = { command: 'npx', args: [...MCP_ARGS, ...extraArgs] };
  return { text: JSON.stringify(data, null, 2) + '\n', already: false };
}

/** .codex/config.toml with prune's block appended (the rest of the file left as it is) */
export function editCodexToml(text) {
  const header = `[mcp_servers.${NAME}]`;
  const forms = [header, `[mcp_servers."${NAME}"]`, `[mcp_servers.'${NAME}']`];
  if ((text || '').split('\n').some((l) => forms.includes(l.trim().replace(/\s+/g, '')))) return { text, already: true };
  const block = `${header}\ncommand = "npx"\nargs = [${MCP_ARGS.map((a) => JSON.stringify(a)).join(', ')}]\n`;
  const sep = !text ? '' : text.endsWith('\n\n') ? '' : text.endsWith('\n') ? '\n' : '\n\n';
  return { text: (text || '') + sep + block, already: false };
}

const configLines = (kind) => kind === 'vite'
  ? [`import prune from '${NAME}/vite';`, 'plugins: [prune(), /* your plugins */]']
  : [`import { withPrune } from '${NAME}/next';`, 'export default withPrune(nextConfig);'];

/**
 * @param {{ cwd?: string, install?: boolean, log?: (s: string) => void, run?: typeof spawnSync }} o
 * @returns {{ ok: boolean, changed: string[] }}
 */
export function init({ cwd = process.cwd(), install = true, log = console.log, run = spawnSync } = {}) {
  const say = (s) => log(`${NAME}: ${s}`);
  const pkgFile = path.join(cwd, 'package.json');
  if (!fs.existsSync(pkgFile)) { say('no package.json here. Run init in your app\'s folder.'); return { ok: false, changed: [] }; }
  if (fs.existsSync(path.join(cwd, '.pnp.cjs'))) { say('Yarn Plug\'n\'Play is not supported yet. Nothing changed.'); return { ok: false, changed: [] }; }
  let pkg;
  try { pkg = readJson(pkgFile); } catch { say('package.json is not valid JSON. Nothing changed.'); return { ok: false, changed: [] }; }
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  const kind = deps.next ? 'next' : deps.vite ? 'vite' : null;
  if (!kind) { say(`${NAME} supports Vite and Next. Found neither in package.json. Nothing changed.`); return { ok: false, changed: [] }; }
  if (!deps.react) { say(`${NAME} is for React apps; found no react in package.json. Nothing changed.`); return { ok: false, changed: [] }; }
  const changed = [];

  // 1. the dependency, through the app's own package manager
  if (deps[NAME]) say('already in devDependencies');
  else if (install) {
    const pm = packageManager(cwd);
    const [cmd, args] = ADD_DEV[pm];
    say(`adding to devDependencies (${cmd} ${args.join(' ')} ${NAME})`);
    const r = run(cmd, [...args, NAME], { cwd, stdio: 'inherit', shell: process.platform === 'win32' });
    if (r.status !== 0) { say(`could not install it. Run: ${cmd} ${args.join(' ')} ${NAME}, then init again.`); return { ok: false, changed }; }
    changed.push('package.json');
  }

  // 2. one line in the app's config
  const files = (kind === 'vite' ? VITE_FILES : NEXT_FILES).filter((f) => fs.existsSync(path.join(cwd, f)));
  let configOk = true;
  if (files.length !== 1) {
    configOk = false;
    say(files.length ? `found ${files.join(' and ')}; config not changed.` : `no ${kind === 'vite' ? 'vite.config' : 'next.config'} file found; config not changed.`);
  } else {
    const file = path.join(cwd, files[0]);
    const src = fs.readFileSync(file, 'utf8');
    const r = kind === 'vite' ? editVite(src) : editNext(src, files[0]);
    if (!r) { configOk = false; say(`${files[0]} has a shape init can't edit safely; config not changed.`); }
    else if (r.already) say(`${files[0]} already loads prune`);
    else { fs.writeFileSync(file, r.src); changed.push(files[0]); say(`${files[0]} -> ${kind === 'vite' ? 'prune() added to plugins' : 'wrapped in withPrune()'}`); }
  }
  if (!configOk) { say(`add these two lines to your ${kind === 'vite' ? 'vite.config' : 'next.config'} by hand:`); for (const l of configLines(kind)) log(`    ${l}`); }

  // 3. the MCP, for Claude Code, Cursor and Codex
  const mcp = [
    ['.mcp.json', 'Claude Code', (t) => editMcpJson(t)],
    // Cursor may start the server outside the project: it fills in its workspace folder
    [path.join('.cursor', 'mcp.json'), 'Cursor', (t) => editMcpJson(t, ['--root', '${workspaceFolder}'])],
    [path.join('.codex', 'config.toml'), 'Codex', (t) => editCodexToml(t)],
  ];
  const done = [];
  for (const [rel, who, edit] of mcp) {
    const file = path.join(cwd, rel);
    const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    const r = edit(text);
    if (!r) { say(`${rel} could not be read as JSON; not changed. Add this to its "mcpServers": "${NAME}": { "command": "npx", "args": ${JSON.stringify(MCP_ARGS)} }`); continue; }
    if (r.already) { done.push(`${rel} (${who}, already there)`); continue; }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, r.text);
    changed.push(rel);
    done.push(`${rel} (${who})`);
  }
  say(`MCP server "${NAME}" in ${done.join(', ')}`);
  // 4. the skills for Claude Code: /design-review and /reuse. One the app already has is
  // brought up to date when it is a version prune gave, untouched; with any other text it stays: it is the team's
  const skills = [], updated = [];
  let given = {};
  try { given = readJson(path.join(SKILLS, 'versions.json')); } catch { /* none known: nothing is replaced */ }
  for (const name of fs.existsSync(SKILLS) ? fs.readdirSync(SKILLS) : []) {
    const from = path.join(SKILLS, name, 'SKILL.md');
    if (!fs.existsSync(from)) continue;
    const rel = path.join('.claude', 'skills', name, 'SKILL.md');
    const to = path.join(cwd, rel);
    const text = fs.readFileSync(from, 'utf8');
    if (fs.existsSync(to)) {
      const had = skillHash(fs.readFileSync(to, 'utf8'));
      if (had === skillHash(text)) continue;
      if (!given[name]?.includes(had)) { say(`${rel} has text of your own; not changed. This version's is in ${path.relative(cwd, from)}`); continue; }
      fs.writeFileSync(to, text);
      changed.push(rel);
      updated.push('/' + name);
      continue;
    }
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, text);
    changed.push(rel);
    skills.push('/' + name);
  }
  if (skills.length) say(`skills ${skills.join(' and ')} for Claude Code in .claude/skills`);
  if (updated.length) say(`skills ${updated.join(' and ')} brought up to date in .claude/skills`);
  log(`Codex reads .codex/config.toml only in trusted projects: answer "trust" when Codex asks, or run: codex mcp add ${NAME} -- npx ${MCP_ARGS.join(' ')}`);
  log(`Next: run your dev command (npm run dev), open the app, click the arrow in prune's toolbar at the bottom right, then double-click a component to open its page. PRUNE=0 starts the app without prune.`);
  log('To remove prune: see "Uninstall" in the README.');
  return { ok: configOk, changed };
}
