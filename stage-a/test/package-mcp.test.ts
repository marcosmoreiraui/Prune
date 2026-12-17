// The installed package's MCP (`npx prune-dev mcp`): the bin imports server/mcp.mjs, so the MCP must answer when
// it is started that way and not only as its own program. A package laid out as pack.mjs lays it out (bin, lib,
// package.json, and server/ pointing at stage-a's server, which resolves its SDK from stage-a).
import { afterAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PKG = path.resolve(__dirname, '../../package');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'prune-pkg-mcp-'));
for (const d of ['bin', 'lib']) fs.cpSync(path.join(PKG, d), path.join(tmp, d), { recursive: true });
fs.copyFileSync(path.join(PKG, 'package.json'), path.join(tmp, 'package.json'));
fs.symlinkSync(path.resolve(__dirname, '../server'), path.join(tmp, 'server'), 'dir');
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('prune-dev mcp', () => {
  it('answers over stdio when the bin starts it', async () => {
    const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
    const { StdioClientTransport } = await import('@modelcontextprotocol/sdk/client/stdio.js');
    const client = new Client({ name: 'test', version: '0' });
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(tmp, 'bin', 'prune-dev.mjs'), 'mcp', '--root', tmp] }));
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(['list_comments', 'get_comment', 'resolve_comment', 'doc_format', 'open_review', 'find_components']));
    await client.close();
  }, 20000);
});
