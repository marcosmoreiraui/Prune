// Builds the package from this repo: prune's bundle (stage-a), its server, and `npm pack` into package/out/.
//   node package/scripts/pack.mjs      -> package/out/<name>-<version>.tgz (nothing is published)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

const PKG = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STAGE = path.resolve(PKG, '../stage-a');
const pkg = JSON.parse(fs.readFileSync(path.join(PKG, 'package.json'), 'utf8'));
const die = (s) => { console.error(`pack: ${s}`); process.exit(1); };

// the bin is the package's name: `npx <name>` can never fetch some other package
if (Object.keys(pkg.bin || {}).join() !== pkg.name) die(`bin must be named like the package (${pkg.name})`);
if (!fs.existsSync(path.join(STAGE, 'node_modules'))) die('stage-a has no dependencies. Run: (cd stage-a && npm ci)');

execFileSync('npm', ['run', '--silent', 'build'], { cwd: STAGE, stdio: 'inherit' });
for (const d of ['dist', 'server']) fs.rmSync(path.join(PKG, d), { recursive: true, force: true });
fs.cpSync(path.join(STAGE, 'dist'), path.join(PKG, 'dist'), { recursive: true });
fs.mkdirSync(path.join(PKG, 'server'));
for (const f of fs.readdirSync(path.join(STAGE, 'server'))) if (f.endsWith('.mjs')) fs.copyFileSync(path.join(STAGE, 'server', f), path.join(PKG, 'server', f));
// the MCP with its dependencies inside (the SDK and zod): the package has none, so an app's own copies of them
// (an older zod hoisted to the top, seen in the app not looked at before) can't break it
{
  const { build } = await import(pathToFileURL(path.join(STAGE, 'node_modules', 'vite', 'dist', 'node', 'index.js')).href);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'prune-mcp-'));
  await build({
    configFile: false, logLevel: 'warn', root: STAGE,
    ssr: { noExternal: true, target: 'node' },
    build: { ssr: path.join(STAGE, 'server', 'mcp.mjs'), outDir: tmp, emptyOutDir: true, minify: false, target: 'node20', rollupOptions: { output: { format: 'es', entryFileNames: 'mcp.mjs' } } },
  });
  fs.copyFileSync(path.join(tmp, 'mcp.mjs'), path.join(PKG, 'server', 'mcp.mjs'));
  fs.rmSync(tmp, { recursive: true, force: true });
}
// what reads the app's files for a case (cases/kit/loader.cjs), as one file with its license
{
  const from = path.join(STAGE, 'node_modules/@babel/parser');
  const { version } = JSON.parse(fs.readFileSync(path.join(from, 'package.json'), 'utf8'));
  fs.writeFileSync(path.join(PKG, 'cases/kit/parser.cjs'), `/* @babel/parser ${version}\n${fs.readFileSync(path.join(from, 'LICENSE'), 'utf8')}*/\n${fs.readFileSync(path.join(from, 'lib/index.js'), 'utf8').replace(/\n\/\/# sourceMappingURL=.*/, '')}`);
}
if (pkg.dependencies && Object.keys(pkg.dependencies).length) die('the package must have no dependencies (the MCP is bundled)');
// the licenses of what goes inside the bundles: prune's own dependencies and theirs, and Arc's components
const lock = JSON.parse(fs.readFileSync(path.join(STAGE, 'package-lock.json'), 'utf8')).packages;
const inside = Object.keys(lock).filter((k) => k && (!lock[k].dev || /\/(modern-screenshot|@babel\/parser)$/.test(k)) && fs.existsSync(path.join(STAGE, k)));
const notices = [['Arc (https://uiarc.dev)', fs.readFileSync(path.join(STAGE, 'ui/arc/LICENSE'), 'utf8')]];
for (const k of inside.sort()) {
  const dir = path.join(STAGE, k), file = fs.readdirSync(dir).find((f) => /^licen[cs]e/i.test(f));
  notices.push([`${k.split('node_modules/').pop()} ${lock[k].version}`, file ? fs.readFileSync(path.join(dir, file), 'utf8') : `License: ${lock[k].license || 'see the package'}`]);
}
fs.writeFileSync(path.join(PKG, 'THIRD-PARTY-LICENSES.md'), `# Third-party licenses\n\n${notices.map(([n, t]) => `## ${n}\n\n${t.trim()}\n`).join('\n')}`);
fs.mkdirSync(path.join(PKG, 'out'), { recursive: true });
const out = execFileSync('npm', ['pack', '--pack-destination', path.join(PKG, 'out')], { cwd: PKG, encoding: 'utf8' }).trim().split('\n').pop();
console.log(path.join(PKG, 'out', out));
