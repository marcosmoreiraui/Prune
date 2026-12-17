// Comments on the app's screen: from the app itself, without opening a component's
// page. The Comment button of prune's toolbar turns on comment mode; prune's own layer takes the pointer, so
// the app receives no event and keeps its styles; a click on a spot opens the composer, which can switch to
// the whole screen. The mode stays on after sending, until the button or Esc. The comment goes to prune's
// server like the page's, and the agent reads and resolves it over MCP: the pin turns green.
// The toolbar does not change length: Changes, Select, Comment, Comments (n) and Hide.
// Comments (n) opens one list of every comment, by screen and then by component (the ones made on components'
// pages), with Copy as Markdown and Hide pins; n counts the ones still to do.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { Check, Copy, Eye, EyeOff, Inbox, X } from 'lucide-react';
import { drafts } from './drafts';
import { beside } from './place-box';
import { writeOwnClipboard } from '../runtime/isolation';
import { bootOf, commentsStore, serverOf, toMarkdown } from '../canvas/comments';
import { t } from './i18n';
import { Button, IconButton, Separator } from './components/controls';
import { CommentTool, Toolbar } from './components/Toolbar';
import { CommentPin, Composer } from './components/Battery';
import { CommentActions, CommentBody, CommentGroup, CommentGroups, CommentItem, UndoNotice, commentStyles } from './components/CommentList';
import { GateOutline } from './components/Gate';
import { mountedOnScreen } from '../runtime/gate';
import type { OnScreen } from '../runtime/gate';
import { isCase, pageGroups, pageMarkdown, toolbarPageComments } from './toolbar-page-comments';
import type { PageListed } from './toolbar-page-comments';
import { captureAround } from './screen-capture';
import { appElementAt, besideToolbar, describeScreenTarget, fractionIn, instanceText, useLift, useWheelToApp, whereOf } from './screen-target';
import type { ScreenTarget as Target } from './screen-target';
import type { ScreenTarget } from './screen-target';
import { findBy } from '../runtime/element';
import { undo } from './undo';
import styles from './screen.module.css';
import { keepOwn, keptOwn } from './own-storage';

export type Status = 'open' | 'read' | 'resolved';
export interface ScreenComment {
  id: string;
  n: number;
  text: string;
  status: Status;
  note?: string;
  route: string;
  /** a spot: where in its element, and where on the viewport when it was made (0–1) */
  selector?: string;
  point?: [number, number];
  vpoint?: [number, number];
  where?: string;
  /** about the whole screen, not a spot */
  whole?: boolean;
  /** the components around the spot and the file that wrote it, for the copied text */
  chain?: string[];
  file?: string | null;
  /** the line that renders this instance, with several of its component on the page */
  usedAt?: string | null;
  /** one of several items of a list: which one, its key and the props that tell it apart (instanceText) */
  which?: string | null;
  /** kept in this page only: prune's server did not answer */
  local?: boolean;
  /** resolved by the designer on the page, not by the agent */
  doneBy?: 'designer';
  /** the run of prune's server that has it (server.mjs, BOOT) */
  boot?: string;
  /** prune's server restarted and lost it: only this page has it now */
  lost?: boolean;
}

// Kept for the page's life, outside React: opening a component's page and coming back keeps them.
let list: ScreenComment[] = [];
const els = new Map<string, Element>();
const subs = new Set<() => void>();
const set = (next: ScreenComment[]) => { list = next; subs.forEach((f) => f()); };
// a read of the server that started before the designer marked one done, deleted one or made one says what was
// before: it is dropped (its stamp is old), and a deleted one never comes back
let changes = 0;
const deleted = new Set<string>();
// deleted ones waiting for Undo (ui/undo.ts): out of view, back where they were with Undo
const waitingUndo = new Map<string, { c: ScreenComment; at: number }>();
// the documents' titles of the screens seen in this page's life, to name a screen in the list (never sent)
const titles = new Map<string, string>();
export const screenComments = {
  all: () => list,
  subscribe(f: () => void) { subs.add(f); return () => { subs.delete(f); }; },
  /** what merge() takes with a read started now */
  stamp: () => changes,
  /** the next pin's number: one past the highest there is, a deleted one waiting for Undo included */
  nextN: () => Math.max(0, ...list.map((c) => c.n), ...[...waitingUndo.values()].map((h) => h.c.n)) + 1,
  /** statuses and notes from the server; screen comments it has that this page does not (after a reload); with
   *  `boot`, the ones a new run of the server does not have are lost (kept here, said so), and the ones the same
   *  run does not have anymore were deleted elsewhere (another tab) */
  merge(fromServer: Array<Partial<ScreenComment> & { id: string; kind?: string }>, stamp?: number, boot?: string) {
    if (stamp !== undefined && stamp !== changes) return;
    const known = new Map(list.map((c) => [c.id, c]));
    const byId = new Map(fromServer.map((x) => [x.id, x]));
    let changed = false;
    const next: ScreenComment[] = [];
    for (const c of list) {
      const s = byId.get(c.id);
      if (!s) {
        if (boot && !c.local && c.boot && c.boot !== boot) {
          if (!c.lost && c.status !== 'resolved') { changed = true; next.push({ ...c, lost: true }); continue; }
        } else if (boot && !c.local && c.boot === boot) { changed = true; els.delete(c.id); continue; }
        next.push(c);
        continue;
      }
      const b = boot || c.boot;
      if (s.status === c.status && s.note === c.note && !c.lost && b === c.boot) { next.push(c); continue; }
      changed = true;
      next.push({ ...c, status: (s.status as Status) || c.status, note: s.note, doneBy: s.doneBy === 'designer' ? 'designer' as const : undefined, lost: undefined, boot: b });
    }
    for (const s of fromServer) {
      if (s.kind !== 'screen' || known.has(s.id) || deleted.has(s.id) || waitingUndo.has(s.id) || typeof s.text !== 'string' || typeof s.route !== 'string') continue;
      changed = true;
      next.push({ id: s.id, n: s.n || screenComments.nextN(), text: s.text, status: (s.status as Status) || 'open', note: s.note, route: s.route, selector: s.selector || undefined, point: s.point, vpoint: s.vpoint, where: s.where, whole: !s.selector, chain: Array.isArray(s.chain) ? s.chain : undefined, file: typeof s.file === 'string' ? s.file : null, usedAt: typeof s.usedAt === 'string' ? s.usedAt : null, which: typeof s.which === 'string' ? s.which : null, doneBy: s.doneBy === 'designer' ? 'designer' : undefined, boot });
    }
    if (changed) set(next);
  },
  add(c: ScreenComment, el: Element | null) { changes++; if (el) els.set(c.id, el); set([...list, c]); },
  /** the designer marked it done */
  done(id: string) { changes++; set(list.map((c) => (c.id === id ? { ...c, status: 'resolved' as Status, doneBy: 'designer' as const } : c))); },
  /** the designer deleted it, for good */
  remove(id: string) { changes++; deleted.add(id); waitingUndo.delete(id); els.delete(id); set(list.filter((c) => c.id !== id)); },
  /** deleted, waiting for Undo: out of view */
  hold(id: string) {
    const at = list.findIndex((c) => c.id === id);
    if (at < 0) return;
    changes++; waitingUndo.set(id, { c: list[at], at }); set(list.filter((c) => c.id !== id));
  },
  /** Undo: back where it was */
  restore(id: string) {
    const h = waitingUndo.get(id);
    if (!h) return;
    changes++; waitingUndo.delete(id);
    const next = [...list]; next.splice(Math.min(h.at, next.length), 0, h.c); set(next);
  },
  /** the screen's name for the list: its document's title, when this page has seen it */
  titleOf: (r: string): string | null => titles.get(r) || null,
  noteTitle(r: string, title: string) { if (title.trim()) titles.set(r, title.replace(/\s+/g, ' ').trim().slice(0, 80)); },
  reset() { els.clear(); waitingUndo.clear(); titles.clear(); set([]); },
};

const route = () => location.pathname;

/** The comments still to do, as Markdown to paste to an agent by hand: by route, each with
 *  where it is and the files to open. No selector (the file and line say more, in fewer words) and none the
 *  agent already resolved. */
export const pending = (all: ScreenComment[]) => all.filter((c) => c.status !== 'resolved');
export function screenMarkdown(all: ScreenComment[]): string {
  const todo = pending(all);
  if (!todo.length) return '';
  const lines = ['## Comments on the app\'s screens', ''];
  for (const r of [...new Set(todo.map((c) => c.route))]) {
    lines.push(`### \`${r}\``, '');
    for (const c of todo.filter((x) => x.route === r)) {
      lines.push(`${c.n}. **${c.whole ? 'whole screen' : c.where || 'a spot'}**`);
      // a component's own markup (a Card's div): this one is rendered at `usedAt`, the component is in `file`
      if (c.usedAt) lines.push(`   Used at \`${c.usedAt}\`${c.file ? ` · component \`${c.file}\`` : ''}`);
      else if (c.file) lines.push(`   \`${c.file}\``);
      // the same line draws several (a list): which one this is
      if (c.which) lines.push(`   This one: ${c.which}`);
      lines.push(`   ${c.text.replace(/\n/g, '\n   ')}`);
      lines.push('');
    }
  }
  return lines.join('\n');
}
// keys down right now (by code), to give the focus back to the app only once they are up
const held = new Set<string>();

// which keys are down, only looked at (nothing stopped): to know when the keys that ended a mode are up. The
// app's keys pass by the window; prune's own are replayed inside its shadow root (ui/host.ts). Installed once
// per root and never removed.
const tracked = new WeakSet<object>();
function trackKeys(root: Node | null) {
  const targets: EventTarget[] = [window, ...(root && root !== document ? [root] : [])];
  for (const x of targets) {
    if (tracked.has(x)) continue;
    tracked.add(x);
    x.addEventListener('keydown', ((e: KeyboardEvent) => { held.add(e.code); }) as EventListener, true);
    x.addEventListener('keyup', ((e: KeyboardEvent) => { held.delete(e.code); }) as EventListener, true);
    if (x === window) window.addEventListener('blur', () => held.clear());
  }
}

/** Gives the focus back to the app's element `a` once the keys down now are up (an Esc or ⌘ released on the
 *  app would reach it); meanwhile the focus waits on `anchor`, one of prune's buttons. */
export function focusBackToApp(a: HTMLElement | null, anchor: HTMLElement | null) {
  let done = false;
  const back = () => {
    if (done) return; done = true;
    window.removeEventListener('keyup', onUp, true); window.removeEventListener('blur', back);
    anchor?.getRootNode().removeEventListener('keyup', onUp as EventListener, true);
    if (a && a.isConnected) a.focus({ preventScroll: true }); else anchor?.blur();
  };
  const onUp = (e: KeyboardEvent) => { held.delete(e.code); if (!held.size) window.setTimeout(back, 0); };
  // no key down (the button was clicked): straight back
  if (!held.size) { back(); return; }
  anchor?.focus({ preventScroll: true });
  anchor?.getRootNode().addEventListener('keyup', onUp as EventListener, true);
  window.addEventListener('keyup', onUp, true);
  // a window that loses the focus never sees the keys go up
  window.addEventListener('blur', back);
}

/** The app's element that has the focus, if any (not the page, not prune). */
export function appFocused(): HTMLElement | null {
  const a = document.activeElement;
  return a instanceof HTMLElement && a !== document.body && a.tagName !== 'PRUNE-ROOT' ? a : null;
}

/** The element a comment points at: the one it was made on while it is in the page, else its selector. */
function elementOf(c: ScreenComment): Element | null {
  const kept = els.get(c.id);
  if (kept && kept.isConnected) return kept;
  if (!c.selector) return null;
  const found = findBy(document, c.selector);
  if (found) els.set(c.id, found);
  return found;
}

/** Where a pin goes: on the top right corner of its element, so it never covers what the comment is about;
 * its tip on the corner, the pin above it. Kept inside the window. The point the designer
 *  clicked still goes to the agent (`point`). */
export function cornerOf(r: { left: number; top: number; width: number }): { x: number; y: number } {
  const x = Math.round(Math.max(4, Math.min(r.left + r.width - 6, innerWidth - 28 - 4)));
  const y = Math.round(Math.max(28 + 4, r.top));
  return { x, y };
}

/** Where each comment of this route goes: its element's corner, or nowhere (whole screen, or a spot that is not
 *  on the screen anymore: listed under Comments, never moved somewhere else in silence). */
export function placeOf(c: ScreenComment): { x: number; y: number } | null {
  if (!c.selector || !c.point) return null;
  const el = elementOf(c);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  if (!r.width && !r.height) return null;
  return cornerOf(r);
}

async function post(path: string, body: unknown, keepalive = false): Promise<{ json: any; boot?: string }> {
  const base = serverOf();
  if (!base) throw new Error('no server');
  const r = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), keepalive });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return { json: await r.json(), boot: bootOf(r) };
}

/** The composer's line, short and in the designer's words: the nearest component and the
 *  element's own text, «TabsContent · “$45,231.89”»; the agent still gets the whole `where`. */
export function shortWhere(tg: Target): string {
  // cut at a word when there is one past the middle
  const cut = (x: string) => { const head = x.slice(0, 31); const sp = head.lastIndexOf(' '); return (sp > 16 ? head.slice(0, sp) : head).trimEnd() + '…'; };
  const label = tg.label ? (tg.label.length > 32 ? cut(tg.label) : tg.label) : '';
  const component = tg.chain.length ? tg.chain[tg.chain.length - 1] : '';
  if (component && label) return t('screen.whereShort', { component, label });
  return component || (label ? t('screen.whereLabel', { label }) : tg.tag);
}

/** A screen's name in the list: its document's title when this page saw it, and its address. */
function screenName(r: string): { title: string | null; route: string } {
  return { title: screenComments.titleOf(r), route: r === '/' ? t('screen.routeRoot') : r };
}

// the comment to open once the app has gone to its screen (a click in the list): prune's own state, for the tab
const OPEN_KEY = 'prune:open-comment';
const openNext = (id: string | null) => keepOwn(OPEN_KEY, id || null);
const toOpen = () => keptOwn(OPEN_KEY);
// the component's page to open once the app has gone to the screen it was opened on (a page comment in the list)
const OPEN_PAGE_KEY = 'prune:open-page';
const openPageNext = (v: { name: string; file: string | null; key: string } | null) => keepOwn(OPEN_PAGE_KEY, v && JSON.stringify(v));
const pageToOpen = (): { name: string; file: string | null; key: string } | null => { try { const v = JSON.parse(keptOwn(OPEN_PAGE_KEY) || 'null'); return v && typeof v.name === 'string' ? v : null; } catch { return null; } };

interface Draft { /** its box: another one opened meanwhile is not this one */ id: number; /** where what is written is kept (ui/drafts.ts) */ keep: string; /** the screen it was opened on, though the app goes to another one meanwhile */ at: string; x: number; y: number; scope: 'spot' | 'screen'; el: Element | null; target: ScreenTarget | null; box: { x: number; y: number; width: number; height: number } | null }

interface Props {
  /** comment mode, when the toolbar owns it; without it the component keeps its own */
  on?: boolean;
  onChange?: (on: boolean) => void;
  /** the toolbar's hint, left of it (the select mode's) */
  hint?: string | null;
  /** the toolbar's other buttons, before and after Comment */
  before?: ReactNode;
  after?: ReactNode;
  /** the toolbar hidden: only this handle shows in the corner (pins with a spot stay on the screen) */
  hidden?: ReactNode;
  /** a press on the toolbar, before the focus moves into prune */
  onToolbarPointerDown?: () => void;
  /** the review of a change, a tab of the panel of comments: whether the designer has not opened
   *  it yet, and its panel given how far up it opens (the list's), the tabs and how to close it */
  changes?: { unseen: () => boolean; panel: (place: CSSProperties, tabs: ReactNode, close: () => void) => ReactNode };
  /** the toolbar's other mode (Open) is on: the panel closes, one thing at a time */
  selecting?: boolean;
  /** the panel opened: the toolbar turns its mode off */
  onPanelOpen?: () => void;
  /** opens the page of that instance of a component (a comment made on its page, picked in the list) */
  onOpenPage?: (at: OnScreen) => void;
  /** opens the cases of the change on one of them (a comment made there); false when there are none now */
  onOpenCase?: (key: string) => boolean;
}

export function ScreenComments({ on: onProp, onChange, hint, before, after, hidden, onToolbarPointerDown, changes, selecting, onPanelOpen, onOpenPage, onOpenCase }: Props) {
  const comments = useSyncExternalStore(screenComments.subscribe, screenComments.all);
  // the ones made on components' pages, from this page's memory and from prune's server
  const pageList = useSyncExternalStore(toolbarPageComments.subscribe, toolbarPageComments.all);
  // page comments whose component is not on this screen, after a click (said on the item)
  const [notHere, setNotHere] = useState<Set<string>>(() => new Set());
  const [ownOn, setOwnOn] = useState(false);
  const on = onProp ?? ownOn;
  const setOn = useCallback((v: boolean) => { if (onChange) onChange(v); else setOwnOn(v); }, [onChange]);
  const [hover, setHover] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  // the box whose comment was sent and is not there yet: the spot is described with the app's source maps, some seconds
  // when they travel through a tunnel
  const [sending, setSending] = useState<number | null>(null);
  const lastDraft = useRef(0);
  /** the boxes left with Cancel or Esc: one of them may still be on its way */
  const calledOff = useRef(new Set<number>());
  /** something is written, or on its way: a click elsewhere does not close it */
  const busy = () => !!draft && (sending === draft.id || drafts.has(draft.keep));
  const [open, setOpen] = useState<string | null>(null);
  // the comment whose done or delete prune's server did not take
  const [failed, setFailed] = useState<string | null>(null);
  const [here, setHere] = useState(route);
  // the pins out of the way, from the list
  const [pinsOff, setPinsOff] = useState(false);
  const [listOpen, setListOpenState] = useState(false);
  // the panel's tab, when there is a review of a change
  const [tab, setTab] = useState<'comments' | 'changes'>('comments');
  const [copied, setCopied] = useState<string | null>(null);
  useEffect(() => { if (!copied) return; const id = window.setTimeout(() => setCopied(null), 1500); return () => window.clearTimeout(id); }, [copied]);
  // the lost ones the designer already saw the notice for
  const [lostSeen, setLostSeen] = useState(0);
  const [, tick] = useState(0);
  const layer = useRef<HTMLDivElement>(null);
  const appFocus = useRef<HTMLElement | null>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const listButton = useRef<HTMLButtonElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLElement>(null);
  const frame = useRef(0);
  const cornerRef = useRef<HTMLDivElement>(null);
  const lift = useLift(cornerRef, on || !!selecting || listOpen || !!draft || !!open, !!hidden);
  // what opens beside the toolbar (the list, Changes, a card with no pin): above it, or below when it is up
  const place = besideToolbar(lift);
  const setListOpen = useCallback((v: boolean) => { setListOpenState(v); if (v) setOpen(null); }, []);

  // the comments the server has (a reload of the app keeps them while the server runs), and their status
  // while one waits for the agent; a new run of the server (it restarted) has lost the ones it kept
  const waiting = comments.some((c) => c.status !== 'resolved' && !c.local && !c.lost) || pageList.some((c) => c.status !== 'resolved' && !c.lost);
  useEffect(() => {
    const base = serverOf();
    if (!base) return;
    let alive = true;
    const pull = () => {
      const at = screenComments.stamp();
      return fetch(base + '/comments').then(async (r) => {
        const all = r.ok ? await r.json() : [];
        if (alive && Array.isArray(all)) { screenComments.merge(all, at, bootOf(r)); toolbarPageComments.fromServer(all); }
      }).catch(() => {});
    };
    void pull();
    if (!waiting) return () => { alive = false; };
    const id = window.setInterval(() => { if (document.visibilityState === 'visible') void pull(); }, 2000);
    return () => { alive = false; window.clearInterval(id); };
  }, [waiting]);

  // the app's route, always: a client-side navigation changes it without a reload; and its title, to name it
  useEffect(() => {
    const look = () => { const r = route(); setHere(r); screenComments.noteTitle(r, document.title || ''); };
    look();
    const id = window.setInterval(look, 300);
    return () => window.clearInterval(id);
  }, []);
  const shown = comments.filter((c) => c.route === here);
  // a comment picked in the list on another screen: opened once the app is there
  useEffect(() => {
    const id = toOpen();
    if (!id) return;
    const c = comments.find((x) => x.id === id);
    if (!c || c.route !== here) return;
    openNext(null);
    const el = elementOf(c);
    if (el && el.isConnected) el.scrollIntoView({ block: 'center' });
    setOpen(id);
  }, [comments, here]);
  // a page comment picked in the list on another screen: its component's page opens once the app is there and
  // shows it (looked for a few times: data that loads); if it does not, the list says so on that comment
  useEffect(() => {
    const want = pageToOpen();
    if (!want) return;
    let stop = false;
    let tries = 0;
    // the key goes once it is done with (an effect run twice in development looks again)
    const look = async () => {
      const [at] = await mountedOnScreen([{ name: want.name, file: want.file }]).catch(() => [null]);
      if (stop) return;
      if (at && at.element.isConnected && onOpenPage) { openPageNext(null); at.element.scrollIntoView({ block: 'center' }); onOpenPage(at); return; }
      if (++tries < 8) { window.setTimeout(() => void look(), 500); return; }
      openPageNext(null); setNotHere((s) => new Set(s).add(want.key)); setListOpen(true);
    };
    void look();
    return () => { stop = true; };
  }, []);
  // pins follow their element (scroll, layout)
  // a route of this site only (a route like //host would be another site's link)
  const sameSite = (r: string) => { try { return new URL(r, location.origin).origin === location.origin; } catch { return false; } };
  useEffect(() => {
    if (!shown.length) return;
    let timer = 0;
    const run = () => { tick((v) => v + 1); timer = window.setTimeout(run, 150); };
    timer = window.setTimeout(run, 150);
    const now = () => tick((v) => v + 1);
    window.addEventListener('scroll', now, true);
    window.addEventListener('resize', now);
    return () => { window.clearTimeout(timer); window.removeEventListener('scroll', now, true); window.removeEventListener('resize', now); };
  }, [shown.length, here]);

  // the mode ends (the button or Esc): back to where the designer was in the app, once the keys are up
  const stop = useCallback(() => {
    setOn(false); setHover(null); setDraft(null);
    const a = appFocus.current;
    appFocus.current = null;
    // with the toolbar, it gives the focus back itself (it knows where it was before any mode)
    if (!onChange) focusBackToApp(a, toggleRef.current);
  }, [setOn, onChange]);
  // the mode ended from outside (the toolbar picked another tool, or was hidden): nothing left half done
  useEffect(() => { if (!on) { setHover(null); setDraft(null); } }, [on]);
  useWheelToApp(layer, on);

  // which keys are down: watched for the page's life (a component's page opened with ↵ unmounts this before
  // the key goes up)
  useEffect(() => { trackKeys(cornerRef.current?.getRootNode() || null); }, []);

  useLayoutEffect(() => { if (on && !draft) layer.current?.focus({ preventScroll: true }); }, [on, draft]);

  // an opened pin or the panel (its Comments or Changes) closes with a press anywhere else (prune's own presses stop at its host: the window
  // sees them first, in the capture phase; nothing of the app's is touched)
  useEffect(() => {
    if (!open && !listOpen) return;
    const onDown = (e: Event) => {
      if (e.composedPath().some((n) => n instanceof HTMLElement && (n.dataset.screenCard !== undefined || n.dataset.screenPin !== undefined || n.dataset.screenList !== undefined || n.dataset.pruneChanges !== undefined || n.dataset.pruneToolbar !== undefined || n.dataset.pruneUndo !== undefined))) return;
      setOpen(null); setListOpenState(false);
    };
    window.addEventListener('pointerdown', onDown, true);
    return () => window.removeEventListener('pointerdown', onDown, true);
  }, [open, listOpen]);

  // an opened pin takes the focus (Esc closes it), and gives it back to its pin
  useLayoutEffect(() => {
    if (!open) return;
    const from = (cardRef.current?.getRootNode() as ShadowRoot | null)?.activeElement as HTMLElement | null;
    cardRef.current?.focus({ preventScroll: true });
    return () => { if (from && from.isConnected) from.focus({ preventScroll: true }); };
  }, [open]);
  // the list takes the focus, and gives it back to its button
  useLayoutEffect(() => {
    if (!listOpen) return;
    listRef.current?.focus({ preventScroll: true });
    return () => { const b = listButton.current; if (b && b.isConnected && (b.getRootNode() as ShadowRoot).activeElement === null) b.focus({ preventScroll: true }); };
  }, [listOpen]);

  const onMove = (e: React.PointerEvent) => {
    if (draft) return;
    const { clientX: x, clientY: y } = e;
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      const el = appElementAt(x, y);
      const r = el ? el.getBoundingClientRect() : null;
      setHover(r ? { x: r.left, y: r.top, width: r.width, height: r.height } : null);
    });
  };
  const onClick = (e: React.MouseEvent) => {
    if (draft && sending === draft.id) return;
    // with something written, the box goes to what was clicked, as on a page and on a case; with nothing, it closes
    const text = draft ? drafts.get(draft.keep) : undefined;
    if (draft && !text) { setDraft(null); return; }
    const at = route(), keep = 'screen:' + at;
    if (draft && text && draft.keep !== keep) { drafts.drop(draft.keep); drafts.set(keep, text); }
    const el = appElementAt(e.clientX, e.clientY);
    if (draft && text && draft.keep === keep && el && draft.el === el) return;
    const r = el ? el.getBoundingClientRect() : null;
    const box = r ? { x: r.left, y: r.top, width: r.width, height: r.height } : null;
    // the number the pin shows now is the one it keeps (the server takes it when no other comment has it)
    const d: Draft = { id: ++lastDraft.current, keep, at, x: e.clientX, y: e.clientY, scope: el ? 'spot' : 'screen', el, target: null, box };
    setDraft(d);
    setHover(box);
    if (el) void describeScreenTarget(el).then((target) => setDraft((cur) => (cur && cur.el === el ? { ...cur, target } : cur))).catch(() => {});
  };

  const add = async (text: string) => {
    if (!draft || sending === draft.id) return;
    const { at, id: mine } = draft;
    setSending(mine);
    const spot = draft.scope === 'spot' && draft.el;
    // with no description (the source maps failed), the spot still goes, by its tag
    const target: Target | null = spot ? draft.target || await describeScreenTarget(draft.el!).catch(() => ({ selector: '', chain: [], file: null, tag: draft.el!.tagName.toLowerCase() })) : null;
    // Cancel or Esc while it was on its way
    if (calledOff.current.has(mine)) return;
    const point = spot && draft.box ? fractionIn(draft.x, draft.y, draft.box) : undefined;
    const vpoint = spot ? fractionIn(draft.x, draft.y, { x: 0, y: 0, width: innerWidth, height: innerHeight }) : undefined;
    const where = target ? whereOf(target) : 'whole screen';
    const n = screenComments.nextN();
    const body = { kind: 'screen', n, route: at, text, where, selector: target ? target.selector : '', chain: target ? target.chain : [], file: target ? target.file : null, usedAt: target ? target.usedAt || null : null, which: target ? instanceText(target.instance) : null, component: target && target.chain.length ? target.chain[target.chain.length - 1] : '', caseLabel: where, point, vpoint };
    // the cut around the marked element, drawn now, as the designer sees it; sent once saved
    const helperParent = cornerRef.current ? cornerRef.current.getRootNode() : null;
    const cut = spot && helperParent ? captureAround(draft.el!, helperParent).catch((e) => { console.warn('[prune] no cut of the screen for this comment:', e); return null; }) : Promise.resolve(null);
    let c: ScreenComment;
    try {
      const { json: saved, boot } = await post('/comments', body);
      void cut.then((image) => (image && !calledOff.current.has(mine) ? post('/comments/image', { id: saved.id, image }) : null)).catch((e) => console.warn('[prune] the cut of the screen did not reach prune\'s server:', e));
      // called off while the server was taking it: it goes from there too. If it can't, it is shown, since the agent has it
      if (calledOff.current.has(mine) && await post('/comments/delete', { id: saved.id }).then(() => true, () => false)) return;
      c = { id: saved.id, n: saved.n, text, status: saved.status || 'open', route: saved.route, selector: body.selector || undefined, point, vpoint, where, whole: !spot, chain: body.chain, file: body.file, usedAt: body.usedAt, which: body.which, boot };
    } catch {
      if (calledOff.current.has(mine)) return;
      console.warn('[prune] the comment stays in this page: the prune server did not answer');
      c = { id: 'local-' + crypto.randomUUID(), n, text, status: 'open', route: body.route, selector: body.selector || undefined, point, vpoint, where, whole: !spot, chain: body.chain, file: body.file, usedAt: body.usedAt, which: body.which, local: true };
    }
    screenComments.add(c, spot ? draft.el : null);
    // the mode stays on: the next click leaves the next comment
    setSending((s) => (s === mine ? null : s));
    if (lastDraft.current === mine) { setDraft(null); setHover(null); }
  };
  const cancel = () => { if (draft && sending === draft.id) calledOff.current.add(draft.id); setSending(null); setDraft(null); layer.current?.focus({ preventScroll: true }); };

  const toggle = () => { if (on) stop(); else { setOpen(null); setListOpenState(false); setOn(true); } };
  // a new comment with the pins hidden would vanish: the mode shows them again, from wherever it was turned on
  useEffect(() => { if (on) setPinsOff(false); }, [on]);
  const destination = draft ? (draft.scope === 'screen' ? t('composer.wholeScreen') : draft.target ? shortWhere(draft.target) : draft.el ? draft.el.tagName.toLowerCase() : t('composer.thisSpot')) : '';
  // several pins on one element's corner: side by side, to its left
  const placed: { c: ScreenComment; at: { x: number; y: number } | null }[] = [];
  const taken = new Map<string, number>();
  if (!pinsOff) {
    for (const c of shown) {
      const at = placeOf(c);
      if (!at) { placed.push({ c, at }); continue; }
      const k = at.x + ',' + at.y;
      const i = taken.get(k) || 0;
      taken.set(k, i + 1);
      placed.push({ c, at: { x: Math.max(4, at.x - i * 32), y: at.y } });
    }
  }
  const openOne = open ? comments.find((c) => c.id === open) : null;
  const openAt = openOne ? placed.find((p) => p.c.id === openOne.id)?.at : null;
  // mark done: on prune's server when it has the comment, here in any case (a local or lost one has no server);
  // only once prune's server has it: else the next pull would undo it without a word
  const markDone = async (c: ScreenComment) => {
    if (!c.local && !c.lost) { try { await post('/comments/done', { id: c.id }); } catch { setFailed(c.id); return; } }
    setFailed(null); screenComments.done(c.id);
  };
  // delete: out of view now, on prune's server once Undo's time is up (ui/undo.ts)
  const remove = (c: ScreenComment) => {
    setFailed(null); setOpen(null);
    screenComments.hold(c.id);
    undo.schedule({
      n: c.n,
      commit: async (leaving) => {
        if (!c.local && !c.lost) await post('/comments/delete', { id: c.id }, leaving);
        screenComments.remove(c.id);
      },
      restore: () => screenComments.restore(c.id),
    });
  };
  // a comment picked in the list: its pin's card here, or its screen
  const pick = (c: ScreenComment) => {
    if (c.route === here) {
      const el = elementOf(c);
      if (el && el.isConnected && !pinsOff) el.scrollIntoView({ block: 'center' });
      setListOpenState(false); setOpen(c.id);
      return;
    }
    if (!sameSite(c.route)) return;
    openNext(c.id);
    // the app's own address: a full load, as following a link of the app would
    location.assign(c.route);
  };
  // a page comment picked in the list: its component's page, when the component is on this screen; else the screen
  // its page was opened on, where it opens once there; else the list says it is not on this screen
  const pickPage = async (c: PageListed) => {
    if (isCase(c)) { if (onOpenCase?.(c.place.slice(5))) setListOpenState(false); else setNotHere((s) => new Set(s).add(c.key)); return; }
    const want = toolbarPageComments.target(c);
    const [at] = await mountedOnScreen([want]).catch(() => [null]);
    if (at && at.element.isConnected && onOpenPage) { setListOpenState(false); at.element.scrollIntoView({ block: 'center' }); onOpenPage(at); return; }
    if (c.route && c.route !== here && sameSite(c.route)) { openPageNext({ ...want, key: c.key }); location.assign(c.route); return; }
    setNotHere((s) => new Set(s).add(c.key));
  };
  const markPageDone = async (c: PageListed) => { if (await toolbarPageComments.done(c)) setFailed(null); else setFailed(c.key); };
  const removePage = (c: PageListed) => { setFailed(null); toolbarPageComments.remove(c); };
  const lostOnes = comments.filter((c) => c.lost);
  const pageLost = commentsStore.pending().filter((c) => c.lost);
  const lostCount = lostOnes.length + pageLost.length;
  const lostMarkdown = () => [screenMarkdown(lostOnes), ...[...new Set(pageLost.map((c) => c.place))].map((p) => toMarkdown(pageLost.filter((c) => c.place === p)))].filter(Boolean).join('\n');
  const allMarkdown = () => [screenMarkdown(comments), pageMarkdown(pageList)].filter(Boolean).join('\n');
  const copy = async (what: 'all' | 'lost') => { await writeOwnClipboard(what === 'lost' ? lostMarkdown() : allMarkdown()); setCopied(what); };
  // next to the pin (28 px wide, its tip on the point), 8 px apart; on its left when it doesn't fit
  const besideIt = (x: number, width: number) => Math.round(beside(x + 28 + 8, x - 8 - width, width, 8, innerWidth - 8));
  const draftCorner = draft && draft.scope === 'spot' && draft.box ? cornerOf({ left: draft.box.x, top: draft.box.y, width: draft.box.width }) : null;
  // after the pins already on that corner
  const draftPin = draftCorner && { x: Math.max(4, draftCorner.x - (taken.get(draftCorner.x + ',' + draftCorner.y) || 0) * 32), y: draftCorner.y };
  // the composer beside the element's corner (right of every pin there), so the pins stay in view; the whole
  // screen has no pin: beside the click
  const anchor = draftCorner || (draft ? { x: draft.x, y: draft.y } : null);
  const cx = anchor ? besideIt(anchor.x, 320) : 0;
  const cy = anchor ? Math.round(Math.min(Math.max(8, anchor.y - 28), innerHeight - 8 - 200)) : 0;
  const routes = [here, ...new Set(comments.map((c) => c.route).filter((r) => r !== here))].filter((r) => comments.some((c) => c.route === r));
  // every comment, the screen's and the pages'; the button counts the ones still to do
  const total = comments.length + pageList.length;
  const todo = pending(comments).length + pageList.filter((c) => c.status !== 'resolved').length;
  const thisTitle = (document.title || '').replace(/\s+/g, ' ').trim();
  // the review went away (the server restarted) while its tab was open: back to the comments, or closed
  // the review alone (no comment): Changes, without tabs; comments alone: the list, without tabs
  const showing = changes ? (total ? tab : 'changes') : 'comments';
  const unseen = !!changes && changes.unseen();
  useEffect(() => { if (!changes) { setTab('comments'); if (!total) setListOpenState(false); } }, [!!changes]);
  useEffect(() => { if (selecting) setListOpenState(false); }, [selecting]);
  // the button opens on the comments, or on a new change when there is nothing to do
  // a mode on ends without giving the focus back to the app: the panel takes it
  const openPanel = () => { setTab(changes && !todo && (unseen || !total) ? 'changes' : 'comments'); setListOpen(true); if (onPanelOpen) onPanelOpen(); else if (on) setOn(false); };
  const closePanel = () => { setListOpen(false); listButton.current?.focus({ preventScroll: true }); };
  // the tabs only with both: the number is on the toolbar's button, right under them
  const tabs = changes && total ? (
    <div className={styles.tabs} role="tablist" aria-label={t('screen.commentsAndChanges')}
      onKeyDown={(e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); setTab(showing === 'comments' ? 'changes' : 'comments'); } }}>
      <button type="button" role="tab" className={styles.tab} aria-selected={showing === 'comments'} aria-controls={showing === 'comments' ? 'prune-comments' : undefined}
        tabIndex={showing === 'comments' ? 0 : -1} data-prune-tab="comments" onClick={() => setTab('comments')}>
        {t('panel.comments')}</button>
      <button type="button" role="tab" className={styles.tab} aria-selected={showing === 'changes'} aria-controls={showing === 'changes' ? 'prune-changes' : undefined}
        aria-label={unseen && showing !== 'changes' ? t('changes.labelNew') : undefined}
        tabIndex={showing === 'changes' ? 0 : -1} data-prune-tab="changes" onClick={() => setTab('changes')}>
        {t('changes.label')}{unseen && showing !== 'changes' && <span className={styles.tabDot} aria-hidden="true" />}</button>
    </div>
  ) : null;
  // one dot in sight: on the button while the panel is closed, on the Changes tab while it is open
  const dot = unseen && !listOpen;
  // a tab picked: the other panel mounts its own tabs, the focus goes to the tab picked (not lost to the page)
  useLayoutEffect(() => {
    const root = listButton.current?.getRootNode() as ShadowRoot | null;
    if (!listOpen) return;
    // the tabs went (the review was cleared while it showed): the list takes the focus
    if (root && !tabs && !root.activeElement) { listRef.current?.focus({ preventScroll: true }); return; }
    if (root && (!root.activeElement || root.activeElement.getAttribute('role') === 'tab')) (root.querySelector(`[data-prune-tab="${showing}"]`) as HTMLElement | null)?.focus({ preventScroll: true });
  }, [showing]);
  return (
    <>
      {on && <div ref={layer} className={styles.layer} tabIndex={-1} data-prune-screen-layer="" onPointerMove={onMove} onClick={onClick}
        // the focus stays in the box while something is written there
        onMouseDown={(e) => { if (busy()) e.preventDefault(); }}
        // one step back at a time: the box, then the mode
        onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); if (!draft) stop(); else if (sending === draft.id) cancel(); else setDraft(null); } }} />}
      {on && hover && (!draft || draft.scope === 'spot') && <GateOutline rect={hover} pinned={!!draft} />}
      {on && draft && draft.scope === 'screen' && <div className={styles.screenOutline} />}
      <div className={styles.pins} data-screen-pin="" role="group" aria-label={t('screen.pins')}>
        {placed.filter((p) => p.at).map(({ c, at }) => (
          <CommentPin key={c.id} n={c.n} x={at!.x} y={at!.y} status={c.status === 'open' ? 'new' : c.status} active={open === c.id} onClick={() => { setListOpenState(false); setOpen(open === c.id ? null : c.id); }} />
        ))}
        {/* the pin being written: on its element's corner while the composer is open */}
        {draftPin && <CommentPin n={screenComments.nextN()} x={draftPin.x} y={draftPin.y} active />}
      </div>
      {draft && (
        <div className={styles.composerLayer}>
          <Composer key={draft.id} x={cx} y={cy} destination={destination} keep={draft.keep} sending={sending === draft.id}
            scopes={draft.el ? [{ value: 'spot', label: t('composer.thisSpot') }, { value: 'screen', label: t('composer.wholeScreen') }] : undefined}
            scope={draft.scope} onScope={(v) => setDraft((d) => (d ? { ...d, scope: v as Draft['scope'] } : d))}
            onCancel={cancel} onAdd={(text) => void add(text)} />
        </div>
      )}
      {openOne && (
        <div ref={cardRef} tabIndex={-1} className={styles.card} data-screen-card="" role="dialog" aria-label={t('pin.label', { n: openOne.n })}
          style={openAt ? { left: besideIt(openAt.x, 288), top: Math.max(8, Math.min(openAt.y - 28, innerHeight - 8 - 120)) } : { right: 16, ...place }}
          onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); setOpen(null); } }}>
          <CommentBody c={openOne} failed={failed === openOne.id}
            where={openOne.whole ? t('composer.wholeScreen') : openOne.selector && !openAt ? t('screen.lost') : null} />
          <div className={styles.cardActions}>
            <CommentActions c={openOne} onDone={() => void markDone(openOne)} onDelete={() => remove(openOne)} />
          </div>
        </div>
      )}
      {listOpen && !hidden && showing === 'comments' && (
        <section ref={listRef} id="prune-comments" tabIndex={-1} className={styles.list} data-screen-list="" role="dialog" aria-label={t('panel.comments')} style={place}
          onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); closePanel(); } }}>
          {tabs}
          <CommentGroups>
            {routes.map((r) => {
              // another screen by its title only when it is not this one's (an app often has one title for every
              // screen), else by its address
              const name = screenName(r);
              const title = name.title && name.title !== thisTitle ? name.title : null;
              const label = <>{title ? <span>{title}</span> : null}<span className={title ? commentStyles.groupRoute : undefined}>{name.route}</span></>;
              return (
                <CommentGroup key={r} title={r === here
                  ? <span>{t('screen.thisScreen')}</span>
                  : sameSite(r) ? <a href={r} data-prune-screen-goto="" title={r}>{label}</a> : <span title={r}>{label}</span>}>
                  {comments.filter((c) => c.route === r).map((c) => (
                    <CommentItem key={c.id} c={c} where={c.whole ? t('composer.wholeScreen') : c.where ? shortOfWhere(c.where) : null} active={open === c.id} failed={failed === c.id}
                      onOpen={() => pick(c)} onDone={() => void markDone(c)} onDelete={() => remove(c)} />
                  ))}
                </CommentGroup>
              );
            })}
            {/* the ones made on components' pages, by component: a click opens its page */}
            {pageGroups(pageList).map((g) => (
              <CommentGroup key={'page:' + g[0].place} title={<><span data-prune-page-group="">{(isCase(g[0]) && g[0].caseLabel) || g[0].component || t('screen.pageUnnamed')}</span>
                {g[0].route && g[0].route !== here ? <span className={commentStyles.groupRoute}>{g[0].route === '/' ? t('screen.routeRoot') : g[0].route}</span> : null}</>}>
                {g.map((c) => (
                  <CommentItem key={c.key} c={c} active={false} failed={failed === c.key}
                    where={[isCase(c) ? c.component : c.caseLabel, notHere.has(c.key) ? t(isCase(c) ? 'cases.notFound' : 'screen.pageNotHere') : c.route && c.route !== here && c.route !== g[0].route ? t('screen.pageOpenedOn', { route: c.route === '/' ? t('screen.routeRoot') : c.route }) : null].filter(Boolean).join(' · ') || null}
                    onOpen={() => void pickPage(c)} onDone={() => void markPageDone(c)} onDelete={() => removePage(c)} />
                ))}
              </CommentGroup>
            ))}
          </CommentGroups>
          <div className={styles.listActions}>
            <Button variant="secondary" size="sm" data-prune-screen-copy="" disabled={!todo} onClick={() => void copy('all')}>
              {copied === 'all' ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}{copied === 'all' ? t('panel.copied') : t('panel.copyMarkdown')}</Button>
            <Button variant="ghost" size="sm" data-prune-screen-pins-toggle="" disabled={!shown.length} onClick={() => { setPinsOff(!pinsOff); setOpen(null); }}>
              {pinsOff ? <Eye aria-hidden="true" /> : <EyeOff aria-hidden="true" />}{pinsOff ? t('screen.showPins') : t('screen.hidePins')}</Button>
          </div>
        </section>
      )}
      {listOpen && !hidden && showing === 'changes' && changes && changes.panel(place, tabs, closePanel)}
      <div ref={cornerRef} className={styles.corner} style={lift ? { bottom: 16 + lift } : undefined}>
        {hint && !hidden && <div className={styles.hint} role="status">{hint}</div>}
        {!hidden && <UndoNotice />}
        {!hidden && lostCount > lostSeen && (
          <div className={styles.lostNotice} role="status" data-prune-lost="">
            <span>{t('screen.lostNotice', { n: lostCount })}</span>
            <Button variant="ghost" size="xs" data-prune-lost-copy="" onClick={() => void copy('lost')}>{copied === 'lost' ? t('panel.copied') : t('panel.copyMarkdown')}</Button>
            <IconButton label={t('screen.dismiss')} size="sm" noTooltip onClick={() => setLostSeen(lostCount)}><X aria-hidden="true" /></IconButton>
          </div>
        )}
        {hidden || (
          <Toolbar aria-label={t('toolbar.label')} data-prune-toolbar="" onPointerDownCapture={onToolbarPointerDown}>
            {before}
            <CommentTool ref={toggleRef} data-prune-screen-toggle="" pressed={on}
              onPointerDown={() => { if (!on) appFocus.current = appFocused(); }}
              onClick={toggle} />
            <Separator />
            {/* the comments to do and the agent's changes: one button that never moves */}
            <IconButton ref={listButton} size="sm" data-prune-screen-list="" aria-expanded={listOpen}
              label={changes
                ? dot ? (todo ? t('screen.commentsAndNewChangesN', { n: todo }) : t('screen.commentsAndNewChanges')) : (todo ? t('screen.commentsAndChangesN', { n: todo }) : t('screen.commentsAndChanges'))
                : todo ? t('screen.comments', { n: todo }) : t('screen.commentsNone')}
              aria-controls={showing === 'comments' ? 'prune-comments' : 'prune-changes'} aria-disabled={(total === 0 && !changes) || undefined}
              onClick={() => { if (listOpen) closePanel(); else if (total || changes) openPanel(); }}>
              <span className={styles.inbox}><Inbox aria-hidden="true" />{dot && <span className={styles.changesDot} aria-hidden="true" />}</span></IconButton>
            {after}
          </Toolbar>
        )}
      </div>
    </>
  );
}

/** The agent's `where` («button «Save» in Page › Toolbar»), short for the list: the last component and the label. */
function shortOfWhere(where: string): string {
  const m = /^(\S+)(?: «(.*)»)?(?: in (.+))?$/.exec(where);
  if (!m) return where;
  const chain = m[3] ? m[3].split(' › ') : [];
  return shortWhere({ tag: m[1], label: m[2] || null, chain, selector: '', file: null });
}
