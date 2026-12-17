#!/usr/bin/env node
// prune-dev init | mcp [--root <folder>] | check-build <folder> | share <app port> --host <tunnel host> [--port <port>]
import path from 'node:path';
import { NAME, VERSION, findRoot, findServer } from '../lib/where.mjs';

const [cmd, ...rest] = process.argv.slice(2);
const opt = (name) => { const i = rest.indexOf(name); return i >= 0 ? rest[i + 1] : undefined; };

if (cmd === 'init') {
  const { init } = await import('../lib/init.mjs');
  const r = init({});
  process.exitCode = r.ok ? 0 : 1;
} else if (cmd === 'mcp') {
  // an unfilled ${...} (a client that does not expand its variables) counts as not given
  const given = opt('--root');
  const root = given && !given.includes('${') ? path.resolve(given) : findRoot(process.cwd());
  globalThis.__pruneVersion = VERSION;
  globalThis.__pruneMcpBase = async () => {
    if (!root) throw new Error(`${NAME} is not installed in ${process.cwd()} or above. Run the agent in the app's folder, or pass --root <app folder>.`);
    const url = await findServer(root);
    if (!url) throw new Error(`prune isn't running for ${path.basename(root)}. Start the app with its dev command (npm run dev) and try again. If the dev server was started with PRUNE_PORT, give the MCP the same PRUNE_PORT (the "env" of its entry in your agent's MCP config).`);
    return url;
  };
  // the module serves on its own only when it is the program; from here it is started explicitly
  const { start } = await import('../server/mcp.mjs');
  await start();
} else if (cmd === 'check-build') {
  const { scanBuild, buildError } = await import('../lib/check.mjs');
  const dir = path.resolve(rest[0] || '.');
  let hits;
  try { hits = scanBuild(dir); } catch (e) { console.error(e.message); process.exit(1); }
  if (hits.length) { console.error(buildError(NAME, hits)); process.exitCode = 1; }
  else console.log(`${NAME}: no trace of prune in ${dir}`);
} else if (cmd === 'share') {
  const appPort = Number(rest[0]);
  const want = opt('--port') ? Number(opt('--port')) : 0;
  // the tunnel's host, as given or as its URL: only it (and loopback) is served, so no other site can rebind to it
  const hosts = String(opt('--host') || '').split(',').map((h) => h.trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '')).filter(Boolean);
  if (!Number.isInteger(appPort) || appPort < 1 || appPort > 65535 || !Number.isInteger(want) || want < 0 || want > 65535 || !hosts.length) {
    console.error(`usage: npx --no-install ${NAME} share <app port> --host <tunnel host> [--port <port>]
  <app port>  the port your app's dev server is on, e.g. 3000
  --host      the tunnel's host, e.g. abc.trycloudflare.com (start the tunnel on --port first, then this)
  --port      the port this listens on, for the tunnel`);
    process.exit(2);
  }
  const root = findRoot(process.cwd());
  if (!root) { console.error(`${NAME} is not installed in ${process.cwd()} or above. Run this in the app's folder.`); process.exit(1); }
  const { createShare } = await import('../lib/share.mjs');
  const prunePort = async () => { const url = await findServer(root); return url ? Number(new URL(url).port) : null; };
  const server = createShare({ appPort, hosts, prunePort });
  server.on('error', (e) => { console.error(`${NAME}: could not listen on port ${want}: ${e.code || e.message}`); process.exit(1); });
  server.listen(want, '127.0.0.1', () => {
    const p = server.address().port;
    console.log(`${NAME}: the app on port ${appPort} with prune, on http://localhost:${p}, for ${hosts.join(', ')}
Point your tunnel here, for example: cloudflared tunnel --url http://localhost:${p}
Experimental. Anyone with the tunnel's address reaches the app and can leave prune comments, which your agent reads;
those are marked "came through the shared link" so your agent checks with you before changing code. Stop it with Ctrl+C.`);
  });
} else if (cmd === '--version' || cmd === '-v') {
  console.log(VERSION);
} else {
  console.log(`${NAME} ${VERSION}
  npx ${NAME} init                  set up this app (Vite or Next) and the MCP for Claude Code, Cursor and Codex
  npx --no-install ${NAME} mcp      the MCP server your agent starts (reads prune's comments)
  npx ${NAME} check-build <folder>  fail if a production build carries prune
  npx --no-install ${NAME} share <app port> --host <tunnel host> [--port <port>]   experimental: the app and prune on one local port, for a tunnel`);
  if (cmd && cmd !== 'help' && cmd !== '--help' && cmd !== '-h') { console.error(`unknown command: ${cmd}`); process.exitCode = 2; }
}
