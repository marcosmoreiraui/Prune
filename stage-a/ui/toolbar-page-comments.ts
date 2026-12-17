// The comments made on components' pages, as prune's toolbar lists them under «Comments (n)» with the screen's:
// the ones this page's memory has (canvas/comments.ts) and the ones prune's server
// has from before a reload, one entry each, with the same two actions as on the page (mark as done, delete with
// Undo). Grouped by component in the list; a click opens that component's page when it is on the screen, or goes to
// the screen its page was opened on. Nothing here is the app's data: what the page sent to prune's server.
import { commentsStore, serverOf, toMarkdown } from '../canvas/comments';
import type { CommentRecord } from '../canvas/comments';
import type { ListedComment } from './components/CommentList';
import { undo } from './undo';
import { keepOwn, keptOwn } from './own-storage';

export interface PageListed extends ListedComment {
  /** the server's id when it has one, else this page's */
  key: string;
  serverId?: string;
  localId?: string;
  component: string;
  /** its page (canvas/comments.ts, placeOf): where the component is defined and its name */
  place: string;
  file: string | null;
  caseLabel: string;
  /** the screen its page was opened on, when known */
  route?: string;
}

/** made on a case of a review, not on a component's page */
export const isCase = (c: PageListed): boolean => c.place.startsWith('case:');

type Wire = Record<string, any> & { id: string };

// what the toolbar read last from prune's server (page comments only)
let server: Wire[] = [];
// deleted here, waiting for Undo; and deleted for good
const held = new Set<string>();
const gone = new Set<string>();
// marked done here, until the server says so
const doneHere = new Set<string>();
const subs = new Set<() => void>();
let snap: PageListed[] | null = null;
const emit = () => { snap = null; subs.forEach((f) => f()); };
let following = false;
const follow = () => { if (!following) { following = true; commentsStore.subscribe(emit); } };

// the screen a component's page was opened on, by its name, for the tab's life (prune's own key, never the app's
// data): where the toolbar goes back to open it again
const ROUTES_KEY = 'prune:page-routes';
function routes(): Record<string, string> { try { const v = JSON.parse(keptOwn(ROUTES_KEY) || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; } }
/** the page of `name` was opened on this screen */
export function notePageRoute(name: string, route: string) {
  if (!name || !route.startsWith('/')) return;
  const all = routes();
  if (all[name] === route) return;
  all[name] = route;
  // the last 50 components
  const keys = Object.keys(all);
  for (const k of keys.slice(0, Math.max(0, keys.length - 50))) delete all[k];
  keepOwn(ROUTES_KEY, JSON.stringify(all));
  emit();
}

const nameOf = (place: string, component: string) => { const i = place.lastIndexOf('#'); return i >= 0 ? place.slice(i + 1) : component; };
const fileOfPlace = (place: string) => { const i = place.lastIndexOf('#'); return i > 0 ? place.slice(0, i) : null; };
const routeOf = (s: Wire | undefined, name: string): string | undefined => (s && typeof s.route === 'string' ? s.route : routes()[name]);

function build(): PageListed[] {
  const local: CommentRecord[] = commentsStore.list();
  const byServer = new Map(server.map((s) => [s.id, s]));
  const out: PageListed[] = [];
  const seen = new Set<string>();
  for (const c of local) {
    const key = c.serverId || c.id;
    if (c.serverId) seen.add(c.serverId);
    if (held.has(key) || gone.has(key)) continue;
    const s = c.serverId ? byServer.get(c.serverId) : undefined;
    out.push({ key, id: key, localId: c.id, serverId: c.serverId, n: c.n, text: c.text, status: c.status, doneBy: c.doneBy, lost: c.lost, note: c.note,
      component: c.component, place: c.place, file: c.file, caseLabel: c.caseLabel, route: routeOf(s, nameOf(c.place, c.component)) });
  }
  for (const s of server) {
    if (seen.has(s.id) || held.has(s.id) || gone.has(s.id)) continue;
    const place = typeof s.place === 'string' ? s.place : (s.file || '') + '#' + (s.component || '');
    // the same one this page made before the server answered: by its page, when it was made and its text
    if (local.some((c) => !c.serverId && c.place === place && c.createdAt === s.createdAt && c.text === s.text)) continue;
    const done = doneHere.has(s.id) || s.status === 'resolved';
    out.push({ key: s.id, id: s.id, serverId: s.id, n: Number.isInteger(s.n) ? s.n : 0, text: String(s.text), status: done ? 'resolved' : s.status === 'read' ? 'read' : 'open',
      doneBy: doneHere.has(s.id) || s.doneBy === 'designer' ? 'designer' : undefined, note: typeof s.note === 'string' ? s.note : undefined,
      component: typeof s.component === 'string' ? s.component : '', place, file: typeof s.file === 'string' ? s.file : null,
      caseLabel: typeof s.caseLabel === 'string' ? s.caseLabel : '', route: routeOf(s, nameOf(place, s.component || '')) });
  }
  return out;
}

async function post(path: string, body: unknown, keepalive = false): Promise<void> {
  const base = serverOf();
  if (!base) throw new Error('no server');
  const r = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), keepalive });
  if (!r.ok) throw new Error('HTTP ' + r.status);
}

export const toolbarPageComments = {
  subscribe(f: () => void) { follow(); subs.add(f); return () => { subs.delete(f); }; },
  all(): PageListed[] { follow(); if (!snap) snap = build(); return snap; },
  /** what prune's server has now (GET /comments): its page comments */
  fromServer(list: unknown[]) {
    server = list.filter((x): x is Wire => !!x && typeof x === 'object' && typeof (x as Wire).id === 'string' && (x as Wire).kind !== 'screen' && typeof (x as Wire).text === 'string');
    for (const id of [...doneHere]) if (server.some((s) => s.id === id && s.status === 'resolved')) doneHere.delete(id);
    emit();
  },
  /** the component and file to look for on the screen */
  target: (c: PageListed) => ({ name: nameOf(c.place, c.component), file: fileOfPlace(c.place) || c.file }),
  /** mark as done: on prune's server first (false when it did not take it) */
  async done(c: PageListed): Promise<boolean> {
    if (c.localId) return commentsStore.done(c.localId);
    if (c.serverId) { try { await post('/comments/done', { id: c.serverId }); } catch { return false; } }
    doneHere.add(c.key); emit();
    return true;
  },
  /** delete, with Undo: out of view now, on prune's server once Undo's time is up */
  remove(c: PageListed) {
    held.add(c.key);
    if (c.localId) commentsStore.hide(c.localId);
    emit();
    undo.schedule({
      n: c.n,
      commit: async (leaving) => {
        if (c.localId) await commentsStore.drop(c.localId, leaving);
        else if (c.serverId) await post('/comments/delete', { id: c.serverId }, leaving);
        held.delete(c.key); gone.add(c.key); emit();
      },
      restore: () => { held.delete(c.key); if (c.localId) commentsStore.unhide(c.localId); emit(); },
    });
  },
  /** for the tests */
  reset() { server = []; held.clear(); gone.clear(); doneHere.clear(); keepOwn(ROUTES_KEY, null); emit(); },
};

/** the comments by their component's page, in the order they come */
export function pageGroups(list: PageListed[]): PageListed[][] {
  const by = new Map<string, PageListed[]>();
  for (const c of list) (by.get(c.place) || by.set(c.place, []).get(c.place)!).push(c);
  return [...by.values()];
}

/** the ones still to do, as Markdown, one section per page (as the page copies them, canvas/comments.ts) */
export function pageMarkdown(list: PageListed[]): string {
  const local = new Map(commentsStore.list().map((c) => [c.id, c]));
  const wire = new Map(server.map((s) => [s.id, s]));
  const rec = (c: PageListed): CommentRecord => {
    const l = c.localId ? local.get(c.localId) : undefined;
    if (l) return l;
    const s = (c.serverId && wire.get(c.serverId)) || {} as Wire;
    return { id: c.key, n: c.n, momentId: '', place: c.place, component: c.component, file: c.file, chain: Array.isArray(s.chain) ? s.chain : [], selector: typeof s.selector === 'string' ? s.selector : '',
      caseId: '', caseLabel: c.caseLabel, change: typeof s.change === 'string' ? s.change : '', frame: '', x: 0, y: 0, text: c.text, status: c.status, createdAt: '' };
  };
  return pageGroups(list.filter((c) => c.status !== 'resolved')).map((g) => toMarkdown(g.map(rec))).filter(Boolean).join('\n');
}
