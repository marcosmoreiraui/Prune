// Comments on frames. In memory in the page and mirrored to prune's local server (also in memory),
// where the MCP tool reads them. A comment carries the selector, the file, the component chain and
// the description of the case; never values of the captured moment.
// A comment belongs to its component's page, not to the moment it was made on: going into the component again
// captures a new moment, and the page shows the comments made before. After a reload of the app,
// the page takes them back from prune's server, pins included (the case and the point on it).
export interface CommentRecord {
  id: string;
  n: number;
  momentId: string;
  /** the component's page it was made on: its file and its name (placeOf) */
  place: string;
  /** the id prune's server gave it, once it answered */
  serverId?: string;
  component: string;
  file: string | null;
  /** where the component is defined, on a request for its .md only: the server turns it into the .md's path */
  defFile?: string | null;
  chain: string[];
  selector: string;
  caseId: string;
  caseLabel: string;
  /** what the case changes, as data paths (no values of the capture): "attendees → 0" */
  change: string;
  frame: string;
  x: number;
  y: number;
  /** where in its element it is (target.ts), for a case drawn at another width; this page's only, not sent */
  spot?: { x: number; y: number };
  text: string;
  /** open until the agent reads it over MCP, then read, then resolved (by the agent, or by the designer: doneBy) */
  status: 'open' | 'read' | 'resolved';
  createdAt: string;
  /** on a case of a review: the width and the theme it was looked at with, and the element in words */
  at?: string;
  where?: string;
  note?: string;
  /** what the agent answered without closing it */
  replies?: string[];
  doneBy?: 'designer';
  /** the run of prune's server that has it (bootOf), to tell a restart that lost it */
  boot?: string;
  /** prune's server restarted and does not have it anymore: only this page does */
  lost?: boolean;
  /** prune's server did not take it when it was made: only this page has it */
  unsent?: boolean;
}

let serverBase = '';
export function setServer(base: string): void { serverBase = base.replace(/\/dist\/?$/, '').replace(/\/$/, ''); }
/** prune's server, or "" when the page does not know it */
export const serverOf = (): string => serverBase;

/** a component's page, the same each time it is opened: where it is defined (or used) and its name */
export const placeOf = (c: { name: string; file: string | null; defFile?: string | null }): string => (c.defFile || c.file || '') + '#' + c.name;

/** Which run of prune's server answered (server.mjs, BOOT): a new one has lost what the old one kept in memory. */
export const bootOf = (r: { headers?: { get?: (k: string) => string | null } } | null | undefined): string | undefined => {
  try { return r && r.headers && typeof r.headers.get === 'function' ? r.headers.get('x-prune-boot') || undefined : undefined; } catch { return undefined; }
};

const all: CommentRecord[] = [];
let seq = 0;
// deleted ones waiting for Undo (ui/undo.ts): out of view, still counted for the next number
const hidden = new Set<string>();
// changes made here: a read of the server started before one of them says what was before, and is dropped
let changes = 0;
const subs = new Set<() => void>();
const snapshots = new Map<string, CommentRecord[]>();
let rev = 0;
const emit = () => { rev++; snapshots.clear(); subs.forEach((f) => f()); };

type Wire = Partial<CommentRecord> & { id: string; kind?: string };

const repliesOf = (s: Wire): string[] | undefined => (Array.isArray(s.replies) && s.replies.length ? s.replies.filter((x) => typeof x === 'string') : undefined);

async function postTo(path: string, body: unknown, keepalive = false): Promise<void> {
  if (!serverBase) throw new Error('no server');
  const r = await fetch(serverBase + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), keepalive });
  if (!r.ok) throw new Error('HTTP ' + r.status);
}

// the cases of a change are looked at together: their comments are numbered as one list, not from 1 in each
const sameSeries = (a: string, b: string) => a === b || (a.startsWith('case:') && b.startsWith('case:'));

export const commentsStore = {
  add(c: Omit<CommentRecord, 'id' | 'n' | 'status' | 'createdAt'>): CommentRecord {
    const rec: CommentRecord = { ...c, id: 'cm' + ++seq, n: commentsStore.nextN(c.place), status: 'open', createdAt: new Date().toISOString() };
    all.push(rec);
    changes++;
    emit();
    if (serverBase) {
      const { momentId, id, serverId, spot, ...wire } = rec;
      void fetch(serverBase + '/comments', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...wire, route: typeof location !== 'undefined' ? location.pathname : undefined }) })
        .then((r) => { rec.boot = bootOf(r); return r.ok ? r.json() : null; }).then((saved) => { if (saved && typeof saved.id === 'string') rec.serverId = saved.id; else rec.unsent = true; emit(); })
        .catch(() => { rec.unsent = true; emit(); console.warn('[prune] the comment stays in this page: the prune server did not answer'); });
    } else rec.unsent = true;
    return rec;
  },
  /** the next pin's number on a page: one past the highest it has (a deleted one waiting for Undo included),
   *  never how many there are (two would share a number after a delete) */
  nextN(place: string): number { return all.reduce((m, x) => (sameSeries(x.place, place) ? Math.max(m, x.n) : m), 0) + 1; },
  list(momentId?: string): CommentRecord[] { return all.filter((c) => !hidden.has(c.id) && (!momentId || c.momentId === momentId)); },
  /** the comments of a component's page, whatever moment they were made on (the same list until one changes) */
  of(place: string): CommentRecord[] {
    let out = snapshots.get(place);
    if (!out) { out = all.filter((c) => c.place === place && !hidden.has(c.id)); snapshots.set(place, out); }
    return out;
  },
  /** every comment of every page still to do, for «Copy as Markdown» after prune's server lost them */
  pending(): CommentRecord[] { return all.filter((c) => !hidden.has(c.id) && c.status !== 'resolved'); },
  /** goes up each time any of them changes */
  rev: () => rev,
  subscribe(f: () => void) { subs.add(f); return () => { subs.delete(f); }; },
  /** what merge() takes with a read started now */
  stamp: () => changes,
  /** the designer marked it done: on prune's server when it has it, then here. False when the server refused. */
  async done(id: string): Promise<boolean> {
    const c = all.find((x) => x.id === id);
    if (!c) return false;
    if (c.serverId && !c.lost) { try { await postTo('/comments/done', { id: c.serverId }); } catch { return false; } }
    changes++;
    Object.assign(c, { status: 'resolved', doneBy: 'designer' });
    replace(c);
    return true;
  },
  /** the designer deleted it: out of view now, for the server once Undo's time is up (ui/undo.ts) */
  hide(id: string) { hidden.add(id); changes++; emit(); },
  unhide(id: string) { hidden.delete(id); changes++; emit(); },
  /** prune's server forgot it (or never had it): gone from this page too */
  async drop(id: string, leaving = false): Promise<void> {
    const c = all.find((x) => x.id === id);
    if (c && c.serverId && !c.lost) await postTo('/comments/delete', { id: c.serverId }, leaving);
    const i = all.findIndex((x) => x.id === id);
    if (i >= 0) all.splice(i, 1);
    hidden.delete(id);
    changes++;
    emit();
  },
  /** the server's comments of this page that this one does not have (after a reload of the app). True when any came. */
  merge(place: string, fromServer: Wire[], opts: { boot?: string; stamp?: number } = {}): boolean {
    if (opts.stamp !== undefined && opts.stamp !== changes) return false;
    let changed = false;
    // what the agent did with the ones this page has (read, resolved, its note); the ones a new run of the
    // server does not have were lost with its memory
    const byId = new Map(fromServer.map((s) => [s.id, s]));
    for (let i = 0; i < all.length; i++) {
      const c = all[i];
      if (!c.serverId) continue;
      const s = byId.get(c.serverId);
      if (s) {
        const status = s.status === 'read' || s.status === 'resolved' ? s.status : 'open';
        const replies = repliesOf(s);
        if (status !== c.status || s.note !== c.note || c.lost || replies?.length !== c.replies?.length) {
          all[i] = { ...c, status, note: typeof s.note === 'string' ? s.note : undefined, replies, doneBy: s.doneBy === 'designer' ? 'designer' : undefined, lost: undefined };
          changed = true;
        }
      } else if (opts.boot && c.boot && c.boot !== opts.boot && !c.lost && c.status !== 'resolved') {
        all[i] = { ...c, lost: true };
        changed = true;
      }
    }
    for (const s of fromServer) {
      if (s.kind === 'screen' || s.place !== place || typeof s.text !== 'string') continue;
      // the same one, by the server's id or, before the server answered, by when it was made and its text
      if (all.some((c) => c.serverId === s.id || (c.place === place && c.createdAt === s.createdAt && c.text === s.text))) continue;
      all.push({ id: 'cm' + ++seq, serverId: s.id, boot: opts.boot, momentId: '', place, n: Number.isInteger(s.n) && !all.some((x) => sameSeries(x.place, place) && x.n === s.n) ? s.n! : commentsStore.nextN(place),
        component: s.component || '', file: s.file ?? null, chain: Array.isArray(s.chain) ? s.chain : [], selector: s.selector || '',
        caseId: s.caseId || '', caseLabel: s.caseLabel || '', change: s.change || '', frame: typeof s.frame === 'string' ? s.frame : '',
        x: Number.isFinite(s.x) ? s.x! : 0, y: Number.isFinite(s.y) ? s.y! : 0, text: s.text,
        status: s.status === 'resolved' || s.status === 'read' ? s.status : 'open', note: typeof s.note === 'string' ? s.note : undefined,
        doneBy: s.doneBy === 'designer' ? 'designer' : undefined, createdAt: s.createdAt || '', at: s.at, where: s.where, replies: repliesOf(s) });
      changed = true;
    }
    // the run that answered has them now
    if (opts.boot) for (const c of all) if (c.serverId && byId.has(c.serverId)) c.boot = opts.boot;
    if (changed) emit();
    return changed;
  },
  /** for the tests */
  reset() { all.length = 0; hidden.clear(); changes++; emit(); },
};

function replace(c: CommentRecord) {
  const i = all.findIndex((x) => x.id === c.id);
  if (i >= 0) all[i] = { ...c };
  emit();
}

export function toMarkdown(list: CommentRecord[]): string {
  if (!list.length) return '';
  const head = list[0];
  const lines = [`## ${head.component}${head.file ? ` — \`${head.file}\`` : ''}`, ''];
  for (const c of list) {
    // a bare tag selector ("a", "button") says nothing to the agent
    const sel = /[[.#:>]/.test(c.selector) ? ` · \`${c.selector}\`` : '';
    lines.push(`${c.n}. **${c.caseLabel}**${sel}`);
    lines.push(`   ${c.chain.join(' › ')}`);
    if (c.at || c.where) lines.push(`   ${[c.at, c.where].filter(Boolean).join(' · ')}`);
    if (c.change) lines.push(`   Change: ${c.change}`);
    lines.push(`   ${c.text.replace(/\n/g, '\n   ')}`);
    lines.push('');
  }
  return lines.join('\n');
}
