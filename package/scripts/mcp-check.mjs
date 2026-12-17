// The MCP of an installed app, the way each agent starts it: leaves a comment on prune's server as the page
// would (with the app's origin), then runs the command written in .mcp.json (Claude Code), .cursor/mcp.json
// (Cursor) and .codex/config.toml (Codex), with the app folder as working directory, and calls list_comments.
//   node package/scripts/mcp-check.mjs <app dir> <app url> [out.json]   (with PRUNE_PORT when the app was started with it)
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const [dir, appUrl, out] = process.argv.slice(2);
if (!dir || !appUrl) { console.error('usage: mcp-check.mjs <app dir> <app url> [out.json]'); process.exit(2); }
// the MCP client from this repo (stage-a has the SDK); the package bundles its own server side
const req = createRequire(new URL('../../stage-a/package.json', import.meta.url));
const imp = (m) => import(pathToFileURL(req.resolve(m)).href);
const { Client } = await imp('@modelcontextprotocol/sdk/client/index.js');
const { StdioClientTransport } = await imp('@modelcontextprotocol/sdk/client/stdio.js');
const where = await import(pathToFileURL(path.join(path.resolve(dir), 'node_modules', 'prune-dev', 'lib', 'where.mjs')).href);

const root = where.findRoot(path.resolve(dir));
const server = await where.findServer(root);
if (!server) { console.error('no prune server for this app: is its dev server up?'); process.exit(1); }
const text = `install check ${new Date().toISOString()}`;
const posted = await fetch(server + '/comments', { method: 'POST', headers: { 'content-type': 'application/json', origin: new URL(appUrl).origin }, body: JSON.stringify({ text, component: 'Check', caseLabel: 'install', n: 1 }) });

const toml = fs.readFileSync(path.join(dir, '.codex', 'config.toml'), 'utf8');
const block = toml.split(/^\[/m).find((b) => b.startsWith('mcp_servers.prune-dev]')) || '';
const codex = { command: JSON.parse((block.match(/^command\s*=\s*(".*")\s*$/m) || [])[1] || 'null'), args: JSON.parse((block.match(/^args\s*=\s*(\[.*\])\s*$/m) || [])[1] || '[]') };
const configs = {
  'claude-code': JSON.parse(fs.readFileSync(path.join(dir, '.mcp.json'), 'utf8')).mcpServers['prune-dev'],
  // Cursor fills ${workspaceFolder} in; here it is filled the same way
  cursor: (() => { const c = JSON.parse(fs.readFileSync(path.join(dir, '.cursor', 'mcp.json'), 'utf8')).mcpServers['prune-dev']; return { ...c, args: c.args.map((a) => a.replace('${workspaceFolder}', path.resolve(dir))) }; })(),
  codex,
};
const { version } = JSON.parse(fs.readFileSync(path.join(dir, 'node_modules', 'prune-dev', 'package.json'), 'utf8'));
const results = { app: appUrl, server, posted: posted.status, agents: {} };
for (const [who, c] of Object.entries(configs)) {
  const client = new Client({ name: 'install-check', version: '0' });
  try {
    await client.connect(new StdioClientTransport({ command: c.command, args: c.args, cwd: path.resolve(dir), stderr: 'ignore', env: { ...process.env } }));
    const tools = (await client.listTools()).tools.map((t) => t.name);
    const r = await client.callTool({ name: 'list_comments', arguments: {} });
    const body = r.content.map((x) => x.text).join('\n');
    results.agents[who] = { command: [c.command, ...c.args].join(' '), version: client.getServerVersion()?.version, tools, sawComment: body.includes(text) };
  } catch (e) {
    results.agents[who] = { command: [c.command, ...c.args].join(' '), error: String(e && e.message || e) };
  } finally { await client.close().catch(() => {}); }
}
// the app's folder is a temporary copy: written as <app>
const shown = JSON.stringify(results, null, 2).split(path.resolve(dir)).join('<app>');
console.log(shown);
if (out) fs.writeFileSync(out, shown + '\n');
if (Object.values(results.agents).some((a) => !a.sawComment || a.version !== version)) process.exitCode = 1;
