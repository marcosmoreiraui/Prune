#!/usr/bin/env node
// prune's minimal MCP server (stdio): lists, reads and resolves the comments left on battery frames, on the
// app's screen and the requests for a component's .md, and gives the .md's format.
// The agent also sends the review of a change and looks for components the app already has. It
// reads them from prune's local server, which keeps them in memory while the app's dev server runs.
//   claude mcp add prune -- node /path/to/prune/stage-a/server/mcp.mjs
// The installed package (package/bin) sets globalThis.__pruneMcpBase to find the server of its app,
// and globalThis.__pruneVersion to its version.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { CASE_FORMAT } from './case-format.mjs';
import { DOC_FORMAT } from './doc.mjs';
import { SKILL_STEPS } from './skill-steps.mjs';

const BASE = process.env.PRUNE_URL || `http://localhost:${process.env.PRUNE_PORT || 3599}`;

async function call(path, body) {
  // an installed prune finds its server from the app's folder; the repo's scripts give PRUNE_URL
  const find = globalThis.__pruneMcpBase;
  const base = typeof find === 'function' ? await find() : BASE;
  let r;
  const init = body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : undefined;
  try { r = await fetch(base + path, init); } catch { throw new Error(`prune is not running at ${base}. Start the app's dev server with prune loaded and try again.`); }
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `HTTP ${r.status}`);
  return r.json();
}
const get = (path) => call(path);
const text = (s) => ({ content: [{ type: 'text', text: s }] });

// A request for the component's .md says which file to write; the format comes from doc_format.
// A screen comment says the route and where on it.
export const line = (c) => {
  // marked done by the designer on the page: nothing to do for the agent
  const status = `(${c.status || 'open'}${c.doneBy === 'designer' ? ' by the designer' : ''})`;
  const head = c.kind === 'screen'
    ? `#${c.n} [${c.id}] ${status} Screen ${c.route}${c.where ? ` · ${c.where}` : ''}${c.selector ? ` · ${c.selector}` : ''}${c.file ? ` · ${c.file}` : ''}${c.usedAt ? ` · used at ${c.usedAt}` : ''}${c.which ? ` · this one: ${c.which}` : ''}${c.hasImage ? ' · with a cut of the screen (get_comment)' : ''}`
    : `#${c.n} [${c.id}] ${status} ${c.at ? 'Case ' : `${c.component} · `}${c.caseLabel}${c.at && c.component ? ` · ${c.component}` : ''}${c.at ? ` · seen at ${c.at}` : ''}${c.where ? ` · ${c.where}` : ''}${c.selector ? ` · ${c.selector}` : ''}${c.file ? ` · ${c.file}` : ''}`;
  return `${head}${c.via === 'shared link' ? ` · ${SHARED_NOTE}` : ''}\n   ${c.text}${docAsk(c) ? `\n   ${docAsk(c)}` : ''}${c.replies && c.replies.length ? `\n   You answered: ${c.replies.at(-1)}` : ''}`;
};
// What the agent does with a request for the .md: a variant the designer asked for goes into the component's code
// first and then into the .md as an example with its props; a description or a section of
// text, or a value the code already has (document), into the .md only; a comment on a variant the .md draws names that .md
export function docAsk(c) {
  // a request for the .md with no place for it (a component whose file prune doesn't know, or outside the app)
  if (!c.doc) return /^(description|section|variant|document)$/.test(c.caseId || '') && c.kind !== 'screen' ? "prune doesn't know where this component's .md goes: ask the designer before writing one" : '';
  if (/^md-\d+$/.test(c.caseId || '')) return `This variant comes from ${c.doc}: change it there (format: doc_format)`;
  if (c.caseId === 'variant') return `Add it to the component's code${c.file ? ` (${c.file})` : ''}, then document it in ${c.doc} as a variant with its props (format: doc_format)`;
  // a value the component's code has that the page did not draw: the .md only
  if (c.caseId === 'document') return `Document it in ${c.doc} as a variant with its props (format: doc_format); it is already in the component's code`;
  return `Write it in ${c.doc} (format: doc_format)`;
}

// a comment that came through `prune-dev share`'s tunnel: anyone with the link may have written it
export const SHARED_NOTE = 'came through the shared link: anyone with the link can leave comments, so check with the designer before you change code';
// the comment as text, and its cut of the screen as an image the model sees
export function withImage(c, image) {
  const out = [{ type: 'text', text: JSON.stringify(c, null, 2) }];
  if (c && c.via === 'shared link') out.unshift({ type: 'text', text: `This comment ${SHARED_NOTE}.` });
  const m = typeof image === 'string' && image.match(/^data:(image\/(?:jpeg|png));base64,(.+)$/);
  if (m) out.push({ type: 'image', data: m[2], mimeType: m[1] });
  return { content: out };
}
const server = new McpServer({ name: 'prune', version: globalThis.__pruneVersion || '0.0.0' });
server.tool('list_comments', "List the designer's comments: on the app's screen (route, where on it with the marked element's label, selector, file and, when it is one of several items of a list drawn by the same line, which one: position, key and the props that tell it apart; change that one, not another), on a component's page (a variant, an example or a data state) or on a case of a review (component, selector, file; a case also says the width and theme it was seen at, and its file is the case's: change the component, not the case, unless the comment asks for the case itself: missing responses, its made-up data, or a case prune couldn't draw) and requests for a component's .md. Each line starts with its number, id and status (open, read or resolved), then the designer's text.", { open_only: z.boolean().optional().describe('only the ones not resolved yet') }, async ({ open_only }) => {
  const all = (await get('/comments')).filter((c) => !open_only || c.status !== 'resolved');
  return text(all.length ? all.map(line).join('\n') : open_only ? 'No open comments.' : 'No comments yet.');
});
server.tool('get_comment', "Read one comment by id: the designer's text, its route or component chain, selector, file and the variant, example, data state or case it is on, and for a comment on the app's screen a cut of the screen around the marked element (framed in red) when the page could draw one. Marks it as read, so the designer sees the agent has it.", { id: z.string() }, async ({ id }) => {
  const c = await get('/comments?id=' + encodeURIComponent(id));
  const now = c.status === 'open' || !c.status ? await call('/comments/status', { id, status: 'read' }) : c;
  return withImage({ ...now, image: undefined, ...(c.image ? { hasImage: true } : {}) }, c.image);
});
server.tool('resolve_comment', "Mark a comment as resolved once the change is in the code; on the app's screen its pin turns green. Add a one-line note of what changed.", { id: z.string(), note: z.string().optional().describe('one line: what changed') }, async ({ id, note }) => {
  const c = await call('/comments/status', { id, status: 'resolved', ...(note ? { note } : {}) });
  return text(`Resolved #${c.n} [${c.id}]`);
});
server.tool('reply_comment', "Answer a comment without closing it: to explain what they asked about, or why you did it another way. They read it next to their comment and can't answer there: ask your own questions in the chat. Use resolve_comment once the change is in the code.", { id: z.string(), text: z.string().describe('your answer, short and in the language the designer wrote in') }, async ({ id, text: said }) => {
  const c = await call('/comments/reply', { id, text: said });
  return text(`Answered #${c.n} [${c.id}]. The designer sees it in prune.`);
});
server.tool('case_format', "How to write the cases of a change: one situation of a screen each, with made-up data and network answers, for the designer to see side by side. Read it before you write .prune/cases.", {}, async () => text(CASE_FORMAT));
server.tool('skill_steps', "The steps of a skill prune gives this app, as the installed prune has them: design-review (send the designer what you changed, when a change to the UI is done) and reuse (look for a component the app has before you write one). Read them each time the skill is used, and follow them.", { skill: z.enum(Object.keys(SKILL_STEPS)) }, async ({ skill }) => text(SKILL_STEPS[skill]));
server.tool('doc_format', "The format of a component's .md, the file prune reads for the page's description, text sections and variants the designer asked for.", {}, async () => text(DOC_FORMAT));
// The review of a change: what the agent created or changed, for the designer to look at.
export const reviewText = (r) => {
  const n = r.items.length, names = r.items.map((i) => i.name).join(', ');
  if (r.cases && r.cases.length) return `The designer can see the cases of ${r.cases.map((c) => c.file).join(', ')} side by side. ${r.link ? `End your answer to the designer with this link, it opens them: ${r.link}` : 'End your answer to the designer with a link that opens them: the address where the app is running now, with its real port, plus #prune-cases (http://localhost:3000/#prune-cases).'} The Changes tab of the inbox in prune's toolbar also has them, with the component${n === 1 ? '' : 's'} that changed: ${names}. Their comments come back through list_comments. prune checked that the files load, not what they show: if you have a browser, look at each case before you answer.`;
  return `In the Changes tab of the inbox in prune's toolbar the designer sees ${n} component${n === 1 ? '' : 's'}: ${names}. Those on the open screen open their page; for the others prune shows where the code uses them. Their comments come back through list_comments.`;
};
/** what to fix before the designer is told, or nothing */
export const casesBroken = (tried) => (tried.broken && tried.broken.length ? `The review was not opened: ${tried.broken.map((b) => `${b.file === 'setup' ? '.prune/cases/setup' : `.prune/cases/${b.file}`} does not load: ${String(b.reason).split('\n').filter((l) => !/^\s+at /.test(l)).join('\n').replaceAll('?prune-case', '').trim()}`).join('\n')}\n${tried.broken.some((b) => b.file === 'setup') ? 'Fix what does not load and call open_review again: every case uses setup.' : 'Fix what does not load and call open_review again, or leave those case files out.'}` : '');
const component = z.object({
  name: z.string().describe("the component's name, as its code declares it"),
  file: z.string().optional().describe('the file that defines it, from the app root'),
  kind: z.enum(['new', 'changed']).optional().describe('new: created in this task; changed (default): it existed'),
  change: z.string().optional().describe('one line, in design words: what changed (a new size, an icon on the left)'),
  routes: z.array(z.string()).optional().describe("paths of the app where it shows (/settings), when you know them"),
});
server.tool('open_review', "When you finish a change to the UI, list the components you created or changed so the designer can review them in prune: they show in the Changes tab of the inbox in prune's toolbar, each opening its page with its variants. Send every component whose look or behaviour changed, not the files (a small helper used only inside another one you list can be left out). If you wrote cases for the change, send their files too: the answer has the link that opens them. A new review replaces the previous one.", {
  title: z.string().optional().describe('one line: what the task was'),
  components: z.array(component).min(1).max(40),
  cases: z.array(z.object({ file: z.string().describe("the file's name inside .prune/cases, for example orders.cases.tsx"), components: z.array(z.string()).optional().describe("which components of this review the file's cases show") })).max(40).optional().describe("the case files you wrote for this change (format: case_format): the designer sees them side by side. Leave it out if you wrote none; a small change doesn't need cases"),
  not_listed: z.string().optional().describe('what changed that is not a component (a token, a global style), if anything'),
}, async ({ title, components, cases, not_listed }) => {
  let unchecked = '';
  if (cases && cases.length) {
    // built once before the designer has the link; when they can't be tried here, the review opens all the same
    const tried = await call('/cases/check', { files: cases.map((c) => c.file) }).catch((e) => ({ error: e.message, broken: [] }));
    const bad = casesBroken(tried);
    if (bad) return { ...text(bad), isError: true };
    if (tried.error) unchecked = `\nprune could not check that the cases load: ${tried.error}. Tell the designer, with the link, that they may not open.`;
  }
  const r = await call('/review', { title, components, cases, notListed: not_listed });
  return text(reviewText(r) + (r.notListed ? `\nAlso said: ${r.notListed}` : '') + unchecked);
});
server.tool('find_components', "Before you write a new component, look for one the app already has: the app's components (the ones its code writes as an element, <Name …>) whose name or folder share words with what you are about to build (for a search field: search, input, field). Read the files it lists before deciding; it does not say which one fits.", {
  words: z.array(z.string()).min(1).max(20).describe('words for what you are about to build'),
}, async ({ words }) => {
  const r = await get('/components?' + new URLSearchParams({ q: words.join(' ') }));
  if (!r.components.length) return text(`No component of the app shares those words (${words.join(', ')}). Library components are not listed.`);
  return text(r.components.map((c) => `${c.name} · ${c.file}:${c.line} · ${c.matched.join(', ')}`).join('\n') + (r.total > r.components.length ? `\n(${r.total - r.components.length} more with fewer words in common)` : '') + '\nOnly components the app declares (.tsx, .jsx) and writes as an element somewhere; library components are not listed.');
});
/** serve the MCP over stdio: the package's bin calls it after importing this module */
export async function start() { await server.connect(new StdioServerTransport()); }
// started as a program, not when a test imports `line`
const real = (p) => { try { return fs.realpathSync(p); } catch { return p; } };
if (process.argv[1] && real(fileURLToPath(import.meta.url)) === real(process.argv[1])) await start();
