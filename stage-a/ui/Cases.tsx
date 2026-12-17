// The cases of a change, on a canvas as Figma's: every case is a whole
// screen in a document of its own; the wheel moves, pinch or ⌘ + wheel zooms, and a double click or Enter goes into one,
// where its buttons and its scroll work. prune shows and the designer judges: what a case lacks is said in words.
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ChevronLeft, ChevronRight, Component, LayoutGrid, MessageSquare, Monitor, Smartphone, ZoomIn } from 'lucide-react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { openCases } from '../runtime/cases';
import type { CasesSession } from '../runtime/cases';
import { whyNot } from '../runtime/case-doc';
import { another as anotherLook, apart, changed as looksChanged } from '../runtime/case-look';
import type { Mark } from '../runtime/case-look';
import type { Broken, CaseDoc, CaseInfo, CaseKey, CaseRect, CaseReport, CaseSpot, CaseWheel } from '../runtime/case-doc';
import { fileOf, mountedOnScreen } from '../runtime/gate';
import type { OnScreen } from '../runtime/gate';
import { commentsStore, serverOf } from '../canvas/comments';
import type { CommentRecord } from '../canvas/comments';
import { PLUMBING } from './App';
import { CaseTalk } from './CaseTalk';
import type { Review } from './Changes';
import { Tooltip } from './arc/tooltip/tooltip';
import { Button, IconButton, Separator } from './components/controls';
import { CommentPin, Composer, TopBar } from './components/Battery';
import { UndoNotice } from './components/CommentList';
import { Menu } from './components/Menu';
import { CommentTool, DarkTool, SelectTool, Toolbar } from './components/Toolbar';
import { drafts } from './drafts';
import { t } from './i18n';
import { between, bringIn, columnsFor, keepInSight, NAME, NAMED, overview, place, readable, seeAll, seeOne, spaced, widthForNames, zoomAt } from './cases-camera';
import type { Camera, Placed, Room } from './cases-camera';
import { goTo, nextStop, takeStrayKeys } from './keep-tab';
import { beside } from './place-box';
import { deletePageComment, usePlacesComments } from './page-comments';
import { shortWhere } from './ScreenComments';
import { whereOf } from './screen-target';
import { keepOwn, keptOwn } from './own-storage';
import styles from './cases.module.css';

export const WIDTHS = { phone: 390, desktop: 1280 } as const;
type Width = keyof typeof WIDTHS;
// a screen's height; a case whose page is taller grows to show it whole
const SCREEN = { phone: 844, desktop: 800 } as const;
// the documents load at the same time up to here: each one runs the app's code again
const AT_ONCE = 4;

/** a case, or a file of cases that can't be loaded, in its place */
type Entry = { key: string; group: string; name: string; look: string; file: string; info: CaseInfo | null; reason?: string };
type Said = CaseReport & { unused: string[] };
/** `note`: what prune says of a case that was drawn (it opened another page) */
type State = { drawn: boolean; failed: string | null; note: string | null; report: Said };

const NEW: State = { drawn: false, failed: null, note: null, report: { missing: [], unused: [], stopped: [], left: [], errors: [] } };

const SEEN_KEY = 'prune:cases-seen';
// beside the open case, its conversation: 320 px, and the window's margin
const TALK = 336;
/** the bar over everything (TopBar) */
const BAR = 52;
const says = (s: State | undefined) => !!s && (!!s.note || s.report.missing.length + s.report.unused.length + s.report.stopped.length + s.report.left.length + s.report.errors.length > 0);
/** the app's components at a point, the nearest first, each once */
const namesAt = (s: CaseSpot) => s.chain.filter((c, i, all) => !PLUMBING.test(c.name) && all.findIndex((x) => x.name === c.name) === i);
/** how a component's page can be reached: it is on the screen behind, or on another the agent named */
type Way = { here: OnScreen | null; route?: string };
/** by its file and name, not its place in the file: the agent may write another before it. Two with one name are told apart by order */
const keyOf = (c: CaseInfo, all: CaseInfo[]) => { const n = all.filter((x) => x.file === c.file && x.name === c.name && x.index < c.index).length; return `${c.file}#${c.name}${n ? `#${n + 1}` : ''}`; };
type Marks = { seen: Set<string>; changed: Set<string> };
const keptMarks = (review: string): Marks => { try { const k = JSON.parse(keptOwn(SEEN_KEY) || 'null'), mine = k && k.review === review; return { seen: new Set(mine ? k.keys : []), changed: new Set(mine ? k.changed : []) }; } catch { return { seen: new Set(), changed: new Set() }; } };

/** the cases of a review, as a document that loaded them all has them */
function entriesOf(doc: CaseDoc, review: Review): Entry[] {
  const files = new Set((review.cases || []).map((c) => c.file)), ours = (f: string) => !files.size || files.has(f);
  const list: Entry[] = doc.list.filter((c) => ours(c.file)).map((c, _, all) => ({ key: keyOf(c, all), group: c.group || '', name: c.name, look: c.look || '', file: c.file, info: c }));
  const broken: Entry[] = doc.broken.filter((b: Broken) => ours(b.file)).map((b: Broken) => ({ key: b.file, group: '', name: b.file, look: '', file: b.file, info: null, reason: b.reason }));
  return inGroups([...list, ...broken]).flatMap((g) => g.items);
}

/** in the order they are shown: each group where its first case is */
export function inGroups<T extends { group: string }>(list: T[]): { name: string; items: T[] }[] {
  const out: { name: string; items: T[] }[] = [];
  for (const c of list) { const g = out.find((x) => x.name === c.group); if (g) g.items.push(c); else out.push({ name: c.group, items: [c] }); }
  return out;
}

// a link of this site only
const ownRoute = (r: string) => { try { return new URL(r, location.origin).origin === location.origin; } catch { return false; } };

const windowSize = () => ({ width: window.innerWidth, height: window.innerHeight });

interface Props {
  review: Review;
  /** a component of the change picked: its page opens (on the screen of the app behind) */
  onOpenPage: (at: OnScreen) => void;
  onClose: () => void;
  /** a component's page is open over it: it stays as it was, out of sight and without the keys */
  covered?: boolean;
  /** the same on another screen of the app; `from`: the case to come back to */
  onGoPage?: (route: string, what: { name: string; file: string | null }, from: string | null) => void;
  /** the case to open first, by its key (a comment made on it) */
  first?: string;
  /** `first` is not among the cases any more */
  onNoFirst?: () => void;
  /** the agent's last review: a newer one than the one opened is drawn over it */
  latest?: Review;
  /** for the tests */
  start?: (server: string) => Promise<CasesSession>;
}

export function CasesScreen(props: Props) {
  // «Try again» starts from nothing
  const [turn, setTurn] = useState(0);
  return <CasesView key={turn} {...props} onAgain={() => setTurn((n) => n + 1)} />;
}

/** where the comments about a case are kept, and the ones about no case in particular */
export const CASE_PLACE = 'case:';

function CasesView({ review: opened, latest, onOpenPage, onGoPage, onNoFirst, onClose, covered = false, first, start = openCases, onAgain }: Props & { onAgain: () => void }) {
  const [review, setReview] = useState(opened);
  const [session, setSession] = useState<CasesSession | null>(null);
  // nothing can be shown: one reason, once
  const [stop, setStop] = useState<{ title: string; reason?: string; none?: boolean; file?: string } | null>(null);
  const [slow, setSlow] = useState(false);
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [states, setStates] = useState<Record<string, State>>({});
  const [one, setOne] = useState<number | null>(null);
  const [width, setWidth] = useState<Width>('phone');
  // what was looked at, and what looks another way since the agent's last change
  const [marks, setMarks] = useState(() => keptMarks(review.id));
  const { seen, changed } = marks;
  const [win, setWin] = useState(windowSize);
  // the theme: what the app has, and the one picked here (null: the app's, untouched)
  const [theme0, setTheme] = useState<{ dark: boolean; both: boolean } | null>(null);
  const theme = theme0 || NO_THEME;
  /** a case has answered whether the app has another theme */
  const known = !!theme0;
  const [picked, setPicked] = useState<boolean | null>(null);
  const dark = picked ?? theme.dark;
  const [here, setHere] = useState<(OnScreen | null)[]>([]);
  const root = useRef<HTMLDivElement>(null);
  const nameRef = useRef<HTMLHeadingElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const dock = useRef<HTMLDivElement>(null);
  const pager = useRef<HTMLDivElement>(null);
  const hits = useRef(new Map<number, HTMLButtonElement>());
  const [at, setAt] = useState(0);

  useEffect(() => {
    let alive = true;
    let s: CasesSession | null = null;
    start(serverOf()).then((x) => {
      if (!alive) { x.close(); return; }
      s = x;
      if (!x.src.files.length) setStop({ title: t('cases.none'), none: true });
      else if (x.src.error) setStop({ title: t('cases.notPrepared'), reason: whyNot(x.src) });
      else setSession(x);
    }, (e) => { if (alive) setStop({ title: t('cases.notPrepared'), reason: String(e?.message || e) }); });
    return () => { alive = false; s?.close(); };
  }, [start]);

  // the first document says which cases there are
  const onFirst = useCallback((doc: CaseDoc) => {
    const setup = doc.broken.find((b: Broken) => b.file === 'setup');
    if (setup) { setStop({ title: t('cases.setupNotLoaded'), reason: setup.reason, file: '.prune/cases/setup' }); return; }
    const all = entriesOf(doc, opened);
    if (!all.length) setStop(doc.failed ? { title: t('cases.notPrepared'), reason: doc.failed } : { title: t('cases.none'), none: true });
    else {
      setEntries(all);
      const i = first ? all.findIndex((e) => e.key === first) : -1;
      if (i >= 0) openFirst.current = i; else if (first) noFirst.current?.();
    }
  }, [opened, first]);
  const openFirst = useRef<number | null>(null);
  const noFirst = useRef(onNoFirst); noFirst.current = onNoFirst;
  const onStuck = useCallback((reason: string) => setStop({ title: t('cases.notPrepared'), reason }), []);
  const waiting = !entries && !stop;
  useEffect(() => { if (!waiting) return; const id = window.setTimeout(() => setSlow(true), 5000); return () => window.clearTimeout(id); }, [waiting]);

  useEffect(() => {
    const onResize = () => setWin(windowSize());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  // the two tools, as on the app: what is under the pointer is asked to the case, which gets no event
  const [tool, setTool] = useState<'none' | 'open' | 'comment'>('none');
  const [over, setOver] = useState<{ i: number; rect: CaseRect; name?: string; way?: boolean } | null>(null);
  // the arrow: a click picks a component, its name opens the page (so does a double click)
  const [chosen, setChosen] = useState<{ i: number; rect: CaseRect; name: string; way: Way } | null>(null);
  /** the comment being written; `spot` null: about the whole case */
  const [draft, setDraft] = useState<{ i: number; spot: CaseSpot | null; at: string } | null>(null);
  // a press waits for the case's answer: anything else done meanwhile calls it off
  const pressing = useRef(0);
  const [active, setActive] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const docs = useRef(new Map<string, CaseDoc>());
  const { of: commentsOf, read: commentsRead } = usePlacesComments(useMemo(() => (entries || []).map((e) => CASE_PLACE + e.key), [entries]));
  // drawn before the agent's last change: said, never passed off as corrected
  const closedByAgent = (entries || []).flatMap((e) => commentsOf(CASE_PLACE + e.key)).filter((c) => c.status === 'resolved' && c.doneBy !== 'designer').map((c) => c.id);
  const closedBefore = useRef<Set<string> | null>(null);
  // the ones closed before this was opened come from the server a moment later
  if (entries && commentsRead && !closedBefore.current) closedBefore.current = new Set(closedByAgent);
  // the agent's last change: another review, or a comment it closed. What is drawn is of the one before until it is drawn again
  const target = latest || review;
  // only grows: a comment that is deleted later, or whose case is gone, is no change of the agent's
  const closedSince = useRef(new Set<string>());
  if (closedBefore.current) for (const id of closedByAgent) if (!closedBefore.current.has(id)) closedSince.current.add(id);
  const last = `${target.id} ${closedSince.current.size}`;
  const [drawnLast, setDrawnLast] = useState(`${review.id} 0`);
  const [stuck, setStuck] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [round, setRound] = useState(0);
  const roundNow = useRef(round); roundNow.current = round;
  // the open case waits for the designer. `held`: what it is in the new list, null when it is not there any more; `waits`:
  // its document is from before; `asked`: for which change the designer asked to see it as it is now
  const [held, setHeld] = useState<{ key: string; entry: Entry | null } | null>(null);
  const [waits, setWaits] = useState<string | null>(null);
  const [asked, setAsked] = useState<{ key: string; round: number } | null>(null);
  // which components of the change are on the screen behind, for their menu: looked for again each time it opens
  const lookHere = useCallback(async () => { const h = await mountedOnScreen(review.items).catch(() => []); setHere(h); return h; }, [review]);
  useEffect(() => { void lookHere(); }, [lookHere]);

  const shown = entries && one !== null ? entries[one] : null;
  const ids = useId();
  // how tall each one's page is, at this width
  const [heights, setHeights] = useState<Record<string, number>>({});
  const groups = useMemo(() => (entries ? inGroups(entries.map((e, i) => ({ ...e, i }))) : []), [entries]);
  const narrow = win.width <= 640;
  const room: Room = useMemo(() => ({ ...win, top: BAR + (narrow ? 16 : 20), bottom: 84, side: narrow ? 16 : 32 }), [win, narrow]);
  const screen = SCREEN[width];
  // on a phone a small case is narrower than many a name: as wide as they need, up to two beside each other
  const nameKey = narrow && entries ? JSON.stringify(entries.map((e) => [e.name, commentsOf(CASE_PLACE + e.key).some((c) => c.status !== 'resolved')])) : '';
  const named = useMemo(() => {
    if (!nameKey) return NAMED;
    const pen = document.createElement('canvas').getContext?.('2d') ?? null;
    if (pen) pen.font = `500 13px ${root.current ? getComputedStyle(root.current).fontFamily : 'sans-serif'}`;
    return widthForNames((JSON.parse(nameKey) as [string, boolean][]).map(([name, notes]) => ({ name, beside: 12 + (notes ? 30 : 0) })), (x) => (pen ? pen.measureText(x).width + 2 : x.length * 7), WIDTHS[width] * (room.width - 2 * room.side) / (2 * WIDTHS[width] + 64) - 1);
  }, [nameKey, room, width]);
  const columns = useMemo(() => columnsFor(groups.length ? groups.map((g) => g.items.length) : [1], WIDTHS[width], screen, room, named), [groups, width, screen, room, named]);
  const heightOf = (key: string) => Math.max(screen, heights[`${WIDTHS[width]} ${key}`] || 0);
  const sizes = entries ? groups.map((g) => g.items.map((e) => heightOf(e.key))) : [[screen]];
  const talks = (i: number) => { const e = entries?.[i]; return !!e && (!!e.look || says(states[e.key]) || commentsOf(CASE_PLACE + e.key).length > 0); };
  const plan = spaced(sizes, WIDTHS[width], columns, room, NAME, named);
  const at2 = place(sizes, WIDTHS[width], plan);

  // the camera is moved without React: a pinch is many steps a second. React knows the zoom once it stops
  const camera = useRef<Camera>({ x: 0, y: 0, k: .1 });
  // what it is showing, to show the same when the window, the width or a height changes
  const view = useRef<'all' | 'one' | 'free'>('all');
  // only what changes with it is drawn again: the number, and the names that come and go
  const percent = useRef(makeNumber()).current;
  const [far, setFar] = useState(false);
  const caseWidth = useRef(0); caseWidth.current = WIDTHS[width];
  const now = useRef({ at2, win, room, screen, one, entries, talks, named }); now.current = { at2, win, room, screen, one, entries, talks, named };
  const [rested, setRested] = useState(0);
  const flying = useRef(0);
  const resting = useRef(0);
  const looking = useRef(0);
  const show = useCallback((c: Camera) => {
    camera.current = c;
    window.clearTimeout(looking.current);
    const el = world.current;
    if (!el) return;
    el.style.transform = `translate(${c.x}px, ${c.y}px) scale(${c.k})`;
    el.style.setProperty('--k', String(c.k));
    el.style.willChange = 'transform';
    placeDraft.current();
    percent.set(Math.round(c.k * 100)); setFar(c.k * caseWidth.current < now.current.named - .5);
    window.clearTimeout(resting.current);
    // at rest it is drawn again at this size, sharp
    resting.current = window.setTimeout(() => { if (world.current) world.current.style.willChange = ''; setRested((n) => n + 1); }, 150);
  }, [percent]);
  const fly = useCallback((to: Camera, moving: boolean) => {
    cancelAnimationFrame(flying.current); flying.current = 0;
    if (!moving || matchMedia('(prefers-reduced-motion: reduce)').matches) { show(to); return; }
    const a = camera.current, t0 = performance.now();
    const frame = (t: number) => { const p = Math.min(1, Math.max(0, (t - t0) / 200)); show(p < 1 ? between(a, to, p < .5 ? 2 * p * p : 1 - (2 - 2 * p) ** 2 / 2, now.current.win) : to); flying.current = p < 1 ? requestAnimationFrame(frame) : 0; };
    flying.current = requestAnimationFrame(frame);
  }, [show]);
  useEffect(() => () => { cancelAnimationFrame(flying.current); window.clearTimeout(resting.current); }, []);
  const roomOne = useCallback((i: number): Room => {
    const { room: r, talks: t2 } = now.current;
    const phone = r.width <= 640, talk = t2(i);
    return { ...r, top: BAR + (phone ? 36 : 40), side: phone ? 16 : 24, width: r.width - (talk && !phone ? TALK : 0), bottom: r.bottom + (talk && phone ? r.height * .3 : 0) };
  }, []);
  const aim = useCallback((what: 'all' | 'one', i: number | null, moving: boolean) => {
    const n = now.current;
    view.current = what;
    fly(what === 'one' && i !== null ? seeOne(n.at2.boxes[i], n.screen, roomOne(i)) : overview(n.at2, caseWidth.current, n.room, n.named), moving);
  }, [fly, roomOne]);
  // its conversation begins or ends: the open case makes room for it, unless the designer moved it
  const talking = one !== null && talks(one);
  const talked = useRef({ one, talking });
  useEffect(() => {
    const was = talked.current; talked.current = { one, talking };
    if (one !== null && was.one === one && was.talking !== talking && view.current === 'one') aim('one', one, true);
  }, [one, talking, aim]);
  /** by hand: from here on it stays where the designer left it */
  const byHand = useCallback((f: (c: Camera) => Camera) => {
    cancelAnimationFrame(flying.current); flying.current = 0;
    view.current = 'free';
    show(keepInSight(f(camera.current), now.current.at2, now.current.win));
  }, [show]);
  const zoomTo = useCallback((f: (k: number) => number, x: number, y: number) => byHand((c) => zoomAt(c, f(c.k), x, y, seeAll(now.current.at2, now.current.room).k)), [byHand]);
  // the window, the width of the cases or what one grew to: the same view of it
  const before = useRef<{ at2: Placed; width: Width; keys: string[] } | null>(null);
  const shape = `${(entries || []).map((e) => e.key).join()} ${at2.width} ${at2.height} ${at2.boxes.map((b) => b.top).join()} ${win.width} ${win.height}`;
  useLayoutEffect(() => {
    const was = before.current, n = now.current, keys = (n.entries || []).map((e) => e.key); before.current = { at2: n.at2, width, keys };
    // at another width everything is somewhere else: the open case is brought back whole
    if (view.current !== 'free' || (was && was.width !== width && n.one !== null)) { aim(n.one !== null ? 'one' : 'all', n.one, false); return; }
    // and while one grows, the open case (or the one nearest the middle) stays where it was
    const c = camera.current;
    const far = (b: Placed['boxes'][number]) => Math.hypot(c.x + (b.left + b.width / 2) * c.k - n.win.width / 2, c.y + (b.top + b.height / 2) * c.k - n.win.height / 2);
    // by its key: the list can have another order now
    const i = !was ? 0 : n.one !== null ? was.keys.indexOf(keys[n.one]) : was.at2.boxes.reduce((best, b, j, all) => (far(b) < far(all[best]) ? j : best), 0);
    const a = was?.at2.boxes[i], b = was && was.keys.length ? n.at2.boxes[keys.indexOf(was.keys[i])] : n.at2.boxes[i];
    show(keepInSight(a && b ? { k: c.k, x: c.x + (a.left + a.width / 2 - b.left - b.width / 2) * c.k, y: c.y + (a.top - b.top) * c.k } : c, n.at2, n.win));
  }, [shape, width, aim, show]);

  useEffect(() => { keepOwn(SEEN_KEY, JSON.stringify({ review: review.id, keys: [...seen], changed: [...changed] })); }, [review.id, seen, changed]);
  const look = useCallback((keys: string[]) => setMarks((cur) => (keys.every((k) => cur.seen.has(k)) ? cur : { ...cur, seen: new Set([...cur.seen, ...keys]) })), []);
  const without = (s: Set<string>, key: string) => new Set([...s].filter((k) => k !== key));
  // one that stayed a second in sight, big enough to read, was looked at
  useEffect(() => {
    if (!entries || covered) return;
    // the camera stops this when it moves, and it starts again once it rests
    const id = looking.current = window.setTimeout(() => { if (!document.hidden) look(entries.filter((e, i) => e.info && states[e.key]?.drawn && readable(camera.current, now.current.at2.boxes[i], now.current.win)).map((e) => e.key)); }, 1000);
    return () => window.clearTimeout(id);
  }, [entries, covered, states, rested, shape, look, seen]);

  /** into a case, or out of it to all of them */
  const go = useCallback((next: number | null, byPointer: boolean) => {
    if (next === null) { if (one !== null) setAt(one); } else { const k = entries![next].key; setAt(next); look([k]); setMarks((cur) => (cur.changed.has(k) ? { ...cur, changed: without(cur.changed, k) } : cur)); }
    pressing.current++;
    setOne(next); setActive(null); setChosen(null); setDraft((d) => (d && d.i === next ? d : null));
    aim(next === null ? 'all' : 'one', next, byPointer);
  }, [entries, one, look, aim]);
  /** out of the case, and everything stays where it is */
  const leave = useCallback(() => { pressing.current++; setChosen(null); if (now.current.one !== null) { setAt(now.current.one); setOne(null); setDraft(null); setActive(null); if (view.current === 'one') view.current = 'free'; } }, []);
  useEffect(() => { if (entries && openFirst.current !== null) { go(openFirst.current, false); openFirst.current = null; } }, [entries, go]);

  /** the same cases in another list: what is open, picked or being written stays with its own */
  const relist = useCallback((list: Entry[]) => {
    const was = now.current.entries!, to = (i: number) => list.findIndex((e) => e.key === was[i]?.key);
    pressing.current++; turn.current++;
    setEntries(list); setOver(null); setChosen(null);
    setOne((i) => { const n = i === null ? -1 : to(i); return n < 0 ? null : n; });
    setAt((i) => Math.max(0, to(i)));
    setDraft((d) => { const n = d ? to(d.i) : -1; return d && n >= 0 ? { ...d, i: n } : null; });
  }, []);
  // after the agent's change the cases are drawn again by themselves, each over its old one; the open one waits
  const probe = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!session || !entries || (last === drawnLast && !retry)) return;
    let on = true;
    // the agent may close several comments in a row, and the app's own page takes its new styles meanwhile
    const id = window.setTimeout(async () => {
      setStuck(null);
      let doc: CaseDoc | null = null;
      try {
        const src = await session.refresh();
        if (src.error) throw new Error(whyNot(src));
        doc = await session.open(probe.current!, { width: WIDTHS.phone, height: SCREEN.phone });
        const setup = doc.broken.find((b) => b.file === 'setup');
        if (setup) throw new Error(setup.reason);
        let list = entriesOf(doc, target);
        if (!list.length) throw new Error(doc.failed || t('cases.none'));
        if (!on) return;
        const n = now.current, open = n.one === null ? null : n.entries![n.one];
        if (open) {
          const i = list.findIndex((e) => e.key === open.key), entry = list[i] || null;
          // gone from the list, it keeps its place until it is left
          list = inGroups(i < 0 ? [...list.slice(0, n.one!), open, ...list.slice(n.one!)] : list.map((e, j) => (j === i ? open : e))).flatMap((g) => g.items);
          setHeld({ key: open.key, entry });
        }
        relist(list); setReview(target); setRound((r) => r + 1); setDrawnLast(last); setRetry(0);
      } catch (e: any) { if (on) { setStuck(String(e?.message || e)); setDrawnLast(last); setRetry(0); } } finally { doc?.close(); }
    }, 500);
    return () => { on = false; window.clearTimeout(id); };
  }, [session, !entries, last, drawnLast, retry, relist]);
  const onHold = !!shown && (shown.key === held?.key || shown.key === waits);
  const letGo = useCallback(() => {
    const open = now.current.one === null ? null : now.current.entries![now.current.one];
    if (open) setAsked({ key: open.key, round: roundNow.current });
    if (!held) return;
    setHeld(null);
    relist(now.current.entries!.flatMap((e) => (e.key === held.key ? (held.entry ? [held.entry] : []) : [e])));
    if (!held.entry && now.current.entries![now.current.one ?? -1]?.key === held.key) { aim('all', null, false); noFirst.current?.(); }
  }, [held, relist, aim]);
  // left, it is drawn again as the rest
  useEffect(() => { if (held && shown?.key !== held.key) letGo(); }, [held, shown?.key, letGo]);
  const onWaits = useCallback((key: string, on: boolean) => setWaits((cur) => (on ? key : cur === key ? null : cur)), []);
  /** there was a change: whether it looks another way. Null, it was never drawn here: it is to look at, and no more is known */
  const onRedrawn = useCallback((key: string, another: boolean | null) => {
    if (another === false) return;
    setMarks((cur) => ({ seen: without(cur.seen, key), changed: another ? new Set([...cur.changed, key]) : cur.changed }));
  }, []);
  // how many are being compared with what they were: until then, nothing says that none changed
  const [inCompare, setInCompare] = useState(0);
  const onCompare = useCallback((on: boolean) => setInCompare((n) => n + (on ? 1 : -1)), []);
  const onTall = useCallback((key: string, tall: Partial<Record<Width, number>>) => setHeights((cur) => {
    const next = { ...cur };
    for (const w of Object.keys(WIDTHS) as Width[]) { const k = `${WIDTHS[w]} ${key}`, h = tall[w]; if (h && h > SCREEN[w]) next[k] = h; else delete next[k]; }
    return next;
  }), []);
  const wasOpen = useRef<string | null>(null);
  const openKey = shown ? shown.key : null;
  useLayoutEffect(() => {
    const was = wasOpen.current; wasOpen.current = openKey;
    // the focus stays in prune: on the case's name, or back on its place. On the toolbar, on the arrows between cases, or on another case just
    // picked, it stays there
    const on = (root.current!.getRootNode() as ShadowRoot).activeElement;
    if (on && (dock.current?.contains(on) || pager.current?.contains(on) || [...hits.current.values()].includes(on as HTMLButtonElement))) return;
    if (openKey !== null) nameRef.current?.focus({ preventScroll: true });
    else if (was !== null) hits.current.get(now.current.entries!.findIndex((e) => e.key === was))?.focus({ preventScroll: true });
  }, [openKey]);

  // the wheel, pinch and drag. Not React's: its wheel can not be held
  const wheel = useCallback((e: CaseWheel) => {
    // a pinch comes in small steps, a mouse's wheel in big ones
    if (e.zoom) zoomTo((k) => k * Math.exp(-Math.max(-50, Math.min(50, e.dy)) * .01), e.x, e.y);
    // what is left of a swipe does not stop it on its way to a case
    else if (!flying.current) byHand((c) => ({ k: c.k, x: c.x - e.dx, y: c.y - e.dy }));
  }, [byHand, zoomTo]);
  const dragged = useRef(false);
  // the last thing used: what a key does, does not move
  const byKeys = useRef(false);
  useEffect(() => {
    const el = canvas.current!;
    // on the window: over the toolbar or a menu either, the app behind does not scroll
    const onWheel = (e: WheelEvent) => {
      const path = e.composedPath() as Element[];
      if (path[0] instanceof HTMLTextAreaElement && !e.ctrlKey && !e.metaKey) return;
      const own = path.find((x) => x instanceof HTMLElement && x.dataset.pruneScrolls !== undefined);
      if (own && own.scrollHeight > own.clientHeight && !e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      if (own || !now.current.entries || !path.includes(el)) return;
      const line = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1;
      wheel({ dx: (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * line, dy: (e.shiftKey && !e.deltaX ? 0 : e.deltaY) * line, x: e.clientX, y: e.clientY, zoom: e.ctrlKey || e.metaKey });
    };
    // Safari's own pinch
    let k0 = 1;
    const onGesture = (e: any) => { e.preventDefault(); if (!now.current.entries) return; if (e.type === 'gesturestart') k0 = camera.current.k; else zoomTo(() => k0 * e.scale, e.clientX, e.clientY); };
    const fingers = new Map<number, { x: number; y: number }>();
    let from: { x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => {
      if ((e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1) || (e.target as Element).closest?.('[data-prune-scrolls]') || !now.current.entries) return;
      if (e.button === 1) e.preventDefault();
      if (!fingers.size) { dragged.current = false; from = { x: e.clientX, y: e.clientY }; }
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    };
    const onMove = (e: PointerEvent) => {
      const was = fingers.get(e.pointerId);
      if (!was) return;
      // let go outside the window
      if (e.pointerType === 'mouse' && !e.buttons) { onUp(e); return; }
      const to = { x: e.clientX, y: e.clientY };
      // a click that trembles is still a click
      if (!dragged.current) { if (Math.hypot(to.x - from!.x, to.y - from!.y) < 4) return; dragged.current = true; el.dataset.dragging = ''; }
      const other = [...fingers].find(([id]) => id !== e.pointerId)?.[1];
      fingers.set(e.pointerId, to);
      byHand((c) => ({ k: c.k, x: c.x + (to.x - was.x) / fingers.size, y: c.y + (to.y - was.y) / fingers.size }));
      if (other) { const d0 = Math.hypot(was.x - other.x, was.y - other.y), d1 = Math.hypot(to.x - other.x, to.y - other.y); if (d0 > 0) zoomTo((k) => k * (d1 / d0), (to.x + other.x) / 2, (to.y + other.y) / 2); }
    };
    const onUp = (e: PointerEvent) => { fingers.delete(e.pointerId); if (!fingers.size) delete el.dataset.dragging; };
    const gestures = ['gesturestart', 'gesturechange', 'gestureend'];
    if (covered) return;
    const onHow = (e: Event) => { byKeys.current = e.type === 'keydown'; };
    window.addEventListener('keydown', onHow, true); window.addEventListener('pointerdown', onHow, true);
    window.addEventListener('wheel', onWheel, { passive: false, capture: true });
    for (const g of gestures) window.addEventListener(g, onGesture, { passive: false, capture: true });
    el.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove, true); window.addEventListener('pointerup', onUp, true); window.addEventListener('pointercancel', onUp, true);
    return () => {
      window.removeEventListener('keydown', onHow, true); window.removeEventListener('pointerdown', onHow, true);
      window.removeEventListener('wheel', onWheel, true);
      for (const g of gestures) window.removeEventListener(g, onGesture, true);
      el.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove, true); window.removeEventListener('pointerup', onUp, true); window.removeEventListener('pointercancel', onUp, true);
    };
  }, [byHand, zoomTo, wheel, covered]);
  /** a wheel over the case that is open, in its own pixels */
  const wheelIn = useCallback((i: number, e: CaseWheel) => { const c = camera.current, b = now.current.at2.boxes[i]; wheel({ ...e, x: c.x + (b.left + e.x) * c.k, y: c.y + (b.top + e.y) * c.k }); }, [wheel]);
  const keyIn = useCallback((e: CaseKey) => onKeyRef.current({ ...e, code: '', shiftKey: false, altKey: false, defaultPrevented: false, preventDefault() {} }), []);
  const onHeight = useCallback((key: string, height: number) => setHeights((cur) => (cur[key] ? cur : { ...cur, [key]: height })), []);

  // opened, or back from a component's page: the keys are prune's
  useEffect(() => { if (covered) return; const id = requestAnimationFrame(() => (nameRef.current || root.current)?.focus({ preventScroll: true })); return () => cancelAnimationFrame(id); }, [covered]);
  useEffect(() => { root.current?.focus({ preventScroll: true }); }, []);

  const total = entries ? entries.length : 0;
  const step = useCallback((d: number) => { if (one !== null && one + d >= 0 && one + d < total) go(one + d, false); }, [one, total, go]);
  const move = (key: string): boolean => {
    let next = at;
    if (key === 'ArrowLeft') next = at - 1;
    else if (key === 'ArrowRight') next = at + 1;
    else if (key === 'Home') next = 0;
    else if (key === 'End') next = total - 1;
    else if (key === 'ArrowUp' || key === 'ArrowDown') {
      const r = hits.current.get(at)?.getBoundingClientRect();
      if (!r) return true;
      const way = key === 'ArrowDown' ? 1 : -1;
      const mid = (x: DOMRect) => x.left + x.width / 2;
      // the closest card of the nearest row that way
      const there = [...hits.current].map(([i, el]) => ({ i, r: el.getBoundingClientRect() })).filter((x) => (x.r.top - r.top) * way > r.height / 2);
      const row = there.length ? (way > 0 ? Math.min : Math.max)(...there.map((x) => x.r.top)) : 0;
      const best = there.filter((x) => Math.abs(x.r.top - row) < r.height / 2).sort((a, b) => Math.abs(mid(a.r) - mid(r)) - Math.abs(mid(b.r) - mid(r)))[0];
      next = best ? best.i : at;
    } else return false;
    next = Math.max(0, Math.min(total - 1, next));
    setAt(next);
    const el = hits.current.get(next);
    el?.focus({ preventScroll: true });
    const to = bringIn(camera.current, at2.boxes[next], room);
    if (to.x !== camera.current.x || to.y !== camera.current.y) byHand(() => to);
    return true;
  };
  const onKey = (e: { key: string; code: string; shiftKey: boolean; defaultPrevented: boolean; metaKey: boolean; ctrlKey: boolean; altKey: boolean; preventDefault(): void }) => {
    if (e.defaultPrevented || e.altKey) return;
    // the conversation scrolls with its own keys
    if (/^(Page(Up|Down)|Home|End|Arrow(Up|Down)| )$/.test(e.key) && !e.metaKey && !e.ctrlKey && (root.current!.getRootNode() as ShadowRoot).activeElement?.closest('[data-prune-talk]')) return;
    // what is written is the text's: only Tab and Esc are prune's there
    if ((root.current!.getRootNode() as ShadowRoot).activeElement?.tagName === 'TEXTAREA' && e.key !== 'Tab' && e.key !== 'Escape') return;
    if (e.metaKey || e.ctrlKey) {
      // the canvas's zoom, not the browser's
      const by = e.key === '+' || e.key === '=' ? 1.25 : e.key === '-' ? .8 : e.key === '0' ? 0 : null;
      if (by !== null && total) { e.preventDefault(); zoomTo((k) => (by ? k * by : 1), win.width / 2, win.height / 2); }
      return;
    }
    if (e.key === 'Escape' && (draft || tool !== 'none')) { e.preventDefault(); if (draft) setDraft(null); else if (chosen) setChosen(null); else setTool('none'); }
    else if (e.key === 'Escape') { e.preventDefault(); if (one !== null || (total && view.current !== 'all')) go(null, false); else onClose(); }
    else if (e.shiftKey && e.code === 'Digit1' && total) { e.preventDefault(); go(null, false); }
    else if (e.key === 'Tab') { const to = nextStop(root.current!.getRootNode() as ShadowRoot, e.shiftKey); if (to) { e.preventDefault(); goTo(to); } }
    else if (one !== null && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); step(e.key === 'ArrowRight' ? 1 : -1); }
    else if (one === null && total && move(e.key)) e.preventDefault();
    // nor does the app behind scroll
    else if (/^(Page(Up|Down)|Home|End|Arrow(Up|Down|Left|Right))$/.test(e.key) || (e.key === ' ' && !(root.current!.getRootNode() as ShadowRoot).activeElement?.closest('button'))) e.preventDefault();
  };
  // the app behind is covered: a key with the focus anywhere in it is prune's, and types nothing there
  const onKeyRef = useRef(onKey); onKeyRef.current = onKey;
  useEffect(() => {
    if (covered) return;
    return takeStrayKeys(() => root.current, (e) => { root.current?.focus({ preventScroll: true }); onKeyRef.current(e); });
  }, [covered]);

  // and a small case never has the focus, whatever its code does
  useEffect(() => {
    const el = root.current!;
    const onIn = (e: FocusEvent) => { const x = e.target as Element; if (x.tagName === 'IFRAME' && !x.closest('[data-one]')) root.current?.focus({ preventScroll: true }); };
    el.addEventListener('focusin', onIn);
    return () => el.removeEventListener('focusin', onIn);
  }, []);

  const setState = useCallback((key: string, s: Partial<State>) => setStates((cur) => ({ ...cur, [key]: { ...(cur[key] || NEW), ...s } })), []);
  const onThemes = useCallback((x: { dark: boolean; both: boolean }) => setTheme((cur) => (cur && (cur.both || !x.both) ? cur : x)), []);
  // what a case lacks (or why there are none), said to the agent as a comment of the designer's
  const at3 = `${WIDTHS[width]} px, ${dark ? 'dark' : 'light'} theme`;
  const ask = useCallback((e: Entry | null, text: string, spot: CaseSpot | null = null, seenAt = at3) => {
    const covers = (e && (review.cases || []).find((c) => c.file === e.file)?.components) || [];
    const names = spot ? namesAt(spot).map((c) => c.name).slice(0, 3) : [];
    const component = names[0] || covers.join(', ') || review.title || (e ? e.file : t('cases.label'));
    commentsStore.add({ momentId: '', place: CASE_PLACE + (e ? e.key : ''), component, file: e ? '.prune/cases/' + e.file : null, chain: [...names].reverse(), selector: spot?.selector || '',
      at: e ? seenAt : undefined, where: spot ? whereOf({ ...spot, chain: [...names].reverse(), file: null }) : undefined, caseId: e ? e.key : '', caseLabel: e ? e.name : '', change: '', frame: '', x: spot ? Math.round(spot.rect.x + spot.rect.width) : 0, y: spot ? Math.round(spot.rect.y) : 0, text });
  }, [review, at3]);

  const onDoc = useCallback((key: string, doc: CaseDoc | null) => { if (doc) { docs.current.set(key, doc); find(key); } else docs.current.delete(key); }, []);
  // where the elements with a comment are now: asked again when something may have moved them
  const [places, setPlaces] = useState<Record<string, Record<string, CaseRect | null>>>({});
  const pinned = (entries || []).map((e) => ({ key: e.key, list: [...new Set(commentsOf(CASE_PLACE + e.key).map((c) => c.selector).filter(Boolean))] })).filter((p) => p.list.length && states[p.key]?.drawn);
  const pinnedNow = useRef(pinned); pinnedNow.current = pinned;
  const find = useCallback((key?: string) => {
    for (const p of pinnedNow.current) {
      if (key !== undefined && p.key !== key) continue;
      void docs.current.get(p.key)?.rects(p.list, caseWidth.current).then((rects) => setPlaces((cur) => {
        const next = Object.fromEntries(p.list.map((s, i) => [s, rects[i]]));
        return JSON.stringify(cur[p.key]) === JSON.stringify(next) ? cur : { ...cur, [p.key]: next };
      }));
    }
  }, []);
  const which = JSON.stringify(pinned);
  useEffect(() => { find(); }, [find, which, width, dark, shape]);
  // the open one moves by itself: its buttons work
  const live = shown && pinned.some((p) => p.key === shown.key) ? shown.key : null;
  useEffect(() => {
    if (!pinned.length || covered) return;
    // and something in the others can come late
    const ids = [window.setInterval(() => find(), 2000), ...(live === null ? [] : [window.setInterval(() => find(live), 400)])];
    return () => ids.forEach((id) => window.clearInterval(id));
  }, [find, live, covered, pinned.length]);
  // the element being written about, at another width
  const about = draft?.spot ? `${draft.i} ${draft.spot.selector}` : '';
  const aboutNow = useRef(draft); aboutNow.current = draft;
  useEffect(() => {
    const d = aboutNow.current;
    if (!d?.spot) return;
    let on = true;
    void docs.current.get(now.current.entries![d.i].key)?.rects([d.spot.selector], WIDTHS[width]).then(([rect]) => { if (on && rect) setDraft((cur) => (cur === d ? { ...d, spot: { ...d.spot!, rect } } : cur)); });
    return () => { on = false; };
  }, [about, width]);

  // the arrow: the nearest component whose page can be opened, told apart before it is pressed
  const ways = useRef(new Map<string, Promise<Way>>());
  const wayTo = useCallback((name: string): Promise<Way> => {
    let w = ways.current.get(name);
    if (!w) {
      const it = review.items.find((x) => x.name === name);
      w = mountedOnScreen([{ name, file: it?.file }]).then(async ([here]) => {
        const loc = here && await fileOf(here.fiber).catch(() => null);
        return { here: here && !loc?.library ? here : null, route: it?.routes.find((r) => r !== location.pathname && ownRoute(r)) };
      }, () => ({ here: null }));
      ways.current.set(name, w);
    }
    return w;
  }, [review]);
  const turn = useRef(0);
  const point = useCallback(async (i: number, x: number, y: number) => {
    const c = camera.current, b = now.current.at2.boxes[i], e = now.current.entries?.[i];
    const mine = ++turn.current;
    const spot = (e && await docs.current.get(e.key)?.spot((x - c.x) / c.k - b.left, (y - c.y) / c.k - b.top)) || null;
    if (tool === 'comment' || !spot) { if (mine === turn.current) setOver(spot && { i, rect: spot.rect }); return { spot, way: null, pick: null }; }
    const names = namesAt(spot);
    // none can be opened: the one of this change is named, never a piece of a library
    let pick: (typeof names)[number] | undefined = names.find((n) => review.items.some((x) => x.name === n.name)), way: Way | null = null;
    for (const n of names) { const w = await wayTo(n.name); if (w.here || w.route) { pick = n; way = w; break; } }
    if (mine === turn.current) setOver(pick ? { i, rect: pick.rect, name: way?.route && !way.here ? t('cases.componentAt', { name: pick.name, route: way.route }) : pick.name, way: !!way } : null);
    return { spot, way, pick: pick || null };
  }, [tool, wayTo, review]);
  // its place is another at another width
  useEffect(() => { setChosen(null); setOver(null); }, [width, dark]);
  useEffect(() => { turn.current++; pressing.current++; setOver(null); setChosen(null); ways.current.clear(); if (tool !== 'comment') setDraft(null); }, [tool, covered]);
  // one question at a time, for the last place the pointer was at
  const moving = useRef<{ on: boolean; next: [number, number, number] | null }>({ on: false, next: null });
  /** something is written: a click elsewhere does not close it */
  const busy = () => !!draft && !!entries && drafts.has(CASE_PLACE + entries[draft.i].key);
  const onAim = (i: number, x: number, y: number) => {
    const m = moving.current; m.next = [i, x, y];
    if (m.on) return;
    m.on = true;
    void (async () => { try { while (m.next) { const n = m.next; m.next = null; await point(...n); } } finally { m.on = false; } })();
  };
  const write = (i: number, spot: CaseSpot | null, byPointer: boolean) => { setOver(null); setDraft({ i, spot, at: at3 }); if (one !== i) go(i, byPointer); };
  const onPress = async (i: number, x: number, y: number, twice = false) => {
    const mine = ++pressing.current;
    const { spot, way, pick } = await point(i, x, y);
    if (mine !== pressing.current) return;
    if (tool === 'comment') { write(i, spot, true); return; }
    // with none to open, its name says why and stays
    if (way) setOver(null);
    const c = pick && way ? { i, rect: pick.rect, name: pick.name, way } : null;
    setChosen(c);
    if (twice) await openChosen(c);
  };
  const openChosen = async (c = chosen) => {
    if (!c) return;
    const mine = ++pressing.current;
    let { way } = c;
    // the app drew it again since it was looked for
    if (way.here && !way.here.element.isConnected) { ways.current.clear(); way = await wayTo(c.name); if (mine !== pressing.current) return; }
    if (way.here?.element.isConnected) { setTool('none'); onOpenPage(way.here); } else if (way.route) goPage(way.route, c.name, c.i);
  };
  /** on another screen of the app: its page there, and this case behind it */
  const goPage = (route: string, name: string, i?: number) => {
    const file = review.items.find((x) => x.name === name)?.file || null;
    const from = entries?.[i ?? one ?? at]?.key || null;
    if (onGoPage) onGoPage(route, { name, file }, from); else location.assign(route);
  };
  // the box to write in, beside its element, whatever the canvas does
  const holder = useRef<HTMLDivElement>(null);
  const placeDraft = useRef<() => void>(() => {});
  placeDraft.current = () => {
    const el = holder.current, n = now.current;
    if (!el || !draft || !n.at2.boxes[draft.i]) return;
    const c = camera.current, b = n.at2.boxes[draft.i], r = draft.spot?.rect;
    const h = (el.firstElementChild as HTMLElement | null)?.offsetHeight || 0;
    // beside the element; with no room there (the conversation's included), under it, or over it
    const left = c.x + (b.left + (r?.x || 0)) * c.k, top = c.y + (b.top + (r?.y || 0)) * c.k;
    const end = n.win.width - 328 - (n.win.width > 640 && n.talks(draft.i) ? TALK : 0), floor = n.win.height - 76 - h;
    const after = r ? left + r.width * c.k + 12 : left;
    let y = top + 8;
    if (r && after > end) { const under = top + r.height * c.k + 8, over = top - h - 8; y = under <= floor ? under : over >= BAR + 8 ? over : y; }
    el.style.transform = `translate(${Math.round(beside(Math.max(8, after), left, 320, 8, end + 320))}px, ${Math.round(Math.max(BAR + 8, Math.min(floor, y)))}px)`;
  };
  useLayoutEffect(() => { placeDraft.current(); });
  const pickComment = (c: CommentRecord, i: number) => {
    setActive((a) => (a === c.id && one === i ? null : c.id));
    if (one !== i) { go(i, true); setActive(c.id); return; }
    const r = places[entries![i].key]?.[c.selector], b = at2.boxes[i];
    if (!r) return;
    const to = bringIn(camera.current, { left: b.left + r.x, top: b.top + r.y, width: r.width, height: r.height }, roomOne(i));
    if (to.x !== camera.current.x || to.y !== camera.current.y) byHand(() => to);
  };

  const queue = useRef({ run: 0, later: 0, wait: [] as (() => void)[], last: [] as (() => void)[] });
  // `last`: after everything that is to be drawn, and never in all the places, so there is always one to draw
  const inTurn = useCallback(async <T,>(f: () => Promise<T>, last = false): Promise<T> => {
    const q = queue.current;
    const next = () => {
      while (q.run < AT_ONCE) {
        const ok = q.wait.shift() || (q.later < AT_ONCE - 1 && q.last.length ? (q.later++, q.last.shift()) : undefined);
        if (!ok) return;
        q.run++; ok();
      }
    };
    await new Promise<void>((ok) => { (last ? q.last : q.wait).push(ok); next(); });
    try { return await f(); } finally { q.run--; if (last) q.later--; next(); }
  }, []);

  const zoomBy = (f: (k: number) => number) => { view.current = 'free'; const c = camera.current; fly(keepInSight(zoomAt(c, f(c.k), win.width / 2, win.height / 2, seeAll(at2, room).k), at2, win), !byKeys.current); };
  const differing = entries ? entries.filter((e) => changed.has(e.key)).length : 0;
  const toLook = entries ? entries.filter((e) => e.info && !seen.has(e.key) && !changed.has(e.key)).length : 0;

  const pins = (e: Entry, i: number) => {
    const taken = new Map<string, number>();
    const list = commentsOf(CASE_PLACE + e.key);
    return list.map((c) => {
      const r = c.selector ? places[e.key]?.[c.selector] : null;
      // scrolled out of the case's sight: its place is the conversation
      const b = at2.boxes[i];
      if (!r || r.y >= b.height || r.y + r.height <= 0 || r.x >= b.width || r.x + r.width <= 0) return null;
      const n = taken.get(c.selector) || 0; taken.set(c.selector, n + 1);
      // read from left to right; by the edge of an open case, out of it: there it would be over what is above
      const before = (list.filter((x) => x.selector === c.selector).length - 1 - n) * 32;
      const out = one === i && (b.width - r.x - r.width) * camera.current.k < 28;
      return <span key={c.id} className={styles.pin} style={{ left: Math.min(b.width, r.x + r.width), top: Math.max(0, r.y) }}><CommentPin n={c.n} x={out ? 6 + n * 32 : -6 - before} y={out ? 28 : 0} status={c.status === 'open' ? 'new' : c.status} active={active === c.id} onClick={() => pickComment(c, i)} /></span>;
    });
  };
  // when each case, and each group, was first seen here. The first of all has the place that was there before the list
  const born = useRef(new Map<string, number>());
  const bornOf = (k: string) => { const m = born.current; if (!m.has(k)) m.set(k, [...m.keys()].filter((x) => x.startsWith('g ') === k.startsWith('g ')).length); return m.get(k)!; };
  for (const g of groups) { bornOf('g ' + g.name); for (const e of g.items) bornOf(e.key); }
  const domKey = (e: Entry) => (bornOf(e.key) ? e.key : 'first');
  const slot = (e: Entry | null, i: number) => {
    const big = one === i;
    const b = at2.boxes[i];
    const s = e ? states[e.key] : undefined;
    const reason = e ? e.reason ?? s?.failed ?? null : null;
    const lacks = !s ? '' : s.report.missing.length ? t('cases.missingShort') : s.report.unused.length ? t('cases.unusedShort') : '';
    const unseen = !!e && !!e.info && !seen.has(e.key);
    const differs = !!e && changed.has(e.key);
    const pick = (ev: { detail: number }) => { if (dragged.current && ev.detail > 0) return; if (tool === 'comment') { write(i, null, ev.detail > 0); return; } if (busy()) return; leave(); if (ev.detail === 0) go(i, false); else { setAt(i); hits.current.get(i)?.focus({ preventScroll: true }); } };
    const enter = () => { if (!dragged.current && e) go(i, true); };
    const notes = e ? commentsOf(CASE_PLACE + e.key).filter((c) => c.status !== 'resolved').length : 0;
    return (
      <li key={e ? domKey(e) : 'first'} className={styles.card} style={{ left: b.left, top: b.top, width: b.width, height: b.height }} data-one={big || undefined} data-chosen={chosen?.i === i || undefined} data-unseen={unseen || undefined} data-changed={differs || undefined} data-prune-case={e ? e.name : undefined}>
        {e && (
          <div className={styles.label} style={{ width: `calc(${b.width}px * var(--k))` }} onClick={big && tool !== 'comment' ? undefined : pick} onDoubleClick={big || tool !== 'none' ? undefined : enter}>
            {big ? <h3 ref={nameRef} tabIndex={-1} className={styles.name}>{tool === 'comment' ? <button type="button" aria-label={t('cases.commentOn', { name: e.name })}>{e.name}</button> : e.name}</h3>
              : <p className={styles.name} aria-hidden="true">{/* one mark for each case: too far to read the word, the dot */}{(differs ? far || one !== null : unseen) && <span className={styles.dot} />}{!far && !(narrow && one !== null) && <span className={styles.nameText} data-line={one !== null || undefined}>{notes > 0 && <span className={styles.notesCount} data-prune-case-comments=""><MessageSquare aria-hidden="true" />{notes}</span>}{e.name}</span>}</p>}
            {(lacks || differs) && !big && <p id={`${ids}m${i}`} className={styles.meta} hidden={far || one !== null}>{differs && <span className={styles.changed}>{t('cases.changedShort')}</span>}{lacks && <span>{lacks}</span>}</p>}
          </div>
        )}
        {e && !big && <button ref={(el) => { if (el) hits.current.set(i, el); else hits.current.delete(i); }} type="button" className={styles.hit} tabIndex={i === at ? 0 : -1}
          aria-label={[differs ? t('cases.hasChanged', { name: e.name }) : unseen ? t('cases.notSeen', { name: e.name }) : e.name, notes ? t('cases.comments', { count: notes }) : ''].filter(Boolean).join(', ')} aria-describedby={reason !== null ? `${ids}r${i}` : lacks ? `${ids}m${i}` : undefined} onFocus={() => setAt(i)}
          // a click only picks it: going in takes a double click, or Enter (a click with no pointer)
          onClick={pick} onDoubleClick={enter} />}
        <div className={styles.thumb}>
          {session && !(e && !e.info) && <Stage session={session} info={e ? e.info : null} live={big} aimed={tool !== 'none'} width={b.width} height={b.height} dark={theme.both ? picked : null} screen={screen}
            hidden={!!reason} inTurn={inTurn} onFirst={i === 0 && !entries ? onFirst : undefined} onStuck={onStuck} onThemes={onThemes} onState={setState} onHeight={onHeight} onWheel={(w) => wheelIn(i, w)} onKey={keyIn} onDoc={onDoc} id={e ? e.key : ''}
            round={round} wait={big && !(asked?.key === e?.key && asked?.round === round)} both={theme.both} onWaits={onWaits} onRedrawn={onRedrawn} onCompare={onCompare} onTall={onTall} />}
          {e && reason !== null && (
            <div className={styles.reason} data-prune-scrolls={big ? '' : undefined}>
              <strong id={`${ids}r${i}`}>{e.info ? t('cases.notDrawn') : t('cases.fileNotLoaded')}</strong>
              <span className={styles.code}>{reason}</span>
              {big && <AskAgent place={CASE_PLACE + e.key} text={t('cases.askNotDrawn', { reason })} onAsk={(text) => ask(e, text)} />}
            </div>
          )}
        </div>
        {e && tool !== 'none' && reason === null && <div className={styles.aim} data-prune-aim="" onPointerMove={(ev) => { if (ev.pointerType !== 'touch' && !ev.buttons && !draft) onAim(i, ev.clientX, ev.clientY); }} onPointerLeave={() => { moving.current.next = null; turn.current++; setOver(null); }}
          onClick={(ev) => { if (ev.detail < 2) void onPress(i, ev.clientX, ev.clientY); }} onDoubleClick={(ev) => { if (tool === 'open') void onPress(i, ev.clientX, ev.clientY, true); }} />}
        {over?.i === i && !(chosen?.i === i && chosen.name === over.name && chosen.rect.x === over.rect.x && chosen.rect.y === over.rect.y) && <Outline hover rect={over.rect} box={b} k={camera.current.k} name={over.name && (over.way ? over.name : t('cases.componentNotHere', { name: over.name }))} off={over.way === false} />}
        {chosen?.i === i && <Outline rect={chosen.rect} box={b} k={camera.current.k} name={chosen.way.route && !chosen.way.here ? t('cases.openPageAt', { name: chosen.name, route: chosen.way.route }) : t('cases.openPage', { name: chosen.name })} onOpen={() => void openChosen()} />}
        {draft?.i === i && draft.spot && <Outline rect={draft.spot.rect} box={b} />}
        {e && !far && pins(e, i)}
      </li>
    );
  };

  const s = shown ? states[shown.key] : undefined;
  const behind = last !== drawnLast || retry > 0;
  // the notice's button goes away when pressed: the focus stays in prune
  const keep = () => (nameRef.current || root.current)?.focus({ preventScroll: true });
  // what is drawn is never passed off as the last change: until it is, or when it can't be, it is said
  const notice = !stop && entries && (stuck !== null && !behind ? (
    <div className={styles.oldLine} role="status" data-prune-cases-old="">
      <span>{t('cases.notUpdated')}</span>
      <span className={styles.code} data-prune-scrolls="">{stuck}</span>
      <Button variant="secondary" size="xs" onClick={() => { setRetry((n) => n + 1); keep(); }}>{t('cases.again')}</Button>
      <AskAgent place={CASE_PLACE} text={`${t('cases.notUpdated')}\n${stuck}`} onAsk={(text) => ask(null, text)} />
    </div>
  ) : onHold ? (
    <div className={styles.oldLine} role="status" data-prune-cases-old="">
      <span>{t('cases.before')}</span>
      <Button variant="secondary" size="xs" onClick={() => { letGo(); keep(); }}>{t('cases.update')}</Button>
    </div>
  ) : behind && one !== null ? <div className={styles.oldLine} role="status">{t('cases.updating')}</div> : null);
  // the components that changed: with one case open, the ones its file covers when the agent said which. One that is not
  // on this screen goes to a screen the agent named
  const covers = (shown && (review.cases || []).find((c) => c.file === shown.file)?.components) || [];
  const about1 = review.items.map((it, i) => ({ it, i })).filter(({ it }) => covers.includes(it.name));
  const parts = (about1.length ? about1 : review.items.map((it, i) => ({ it, i }))).map(({ it, i }) => {
    const route = here[i] ? undefined : it.routes.find((r) => r !== location.pathname && ownRoute(r));
    return {
      id: it.name + i, disabled: !here[i] && !route,
      label: here[i] ? it.name : route ? t('cases.componentAt', { name: it.name, route }) : t('cases.componentNotHere', { name: it.name }),
      onSelect: () => { if (route) goPage(route, it.name); else void lookHere().then((h) => { const x = h[i]; if (x && x.element.isConnected) onOpenPage(x); }); },
    };
  });
  const said = !entries ? t(slow && !narrow ? 'cases.preparingSlow' : 'cases.preparing') : behind ? t('cases.updating') : inCompare ? t('cases.comparing') : differing || toLook ? [differing && t('cases.changedCount', { count: differing }), toLook && !(narrow && differing) && t('cases.toLook', { count: toLook })].filter(Boolean).join(' · ') : t('cases.count', { count: total });
  return (
    <div ref={root} className={styles.screen} tabIndex={-1} role="dialog" aria-modal="true" data-covered={covered || undefined} inert={covered} aria-label={review.title || t('cases.label')} data-prune-cases={stop ? 'stopped' : !entries ? 'preparing' : one === null ? 'all' : 'one'}
      onKeyDown={(e: ReactKeyboardEvent<HTMLDivElement>) => { if (e.currentTarget.contains(e.target as Node)) onKey(e); }}>
      <TopBar className={styles.top} name={review.title || t('cases.label')} note={stop || (narrow && one !== null) ? '' : said} onClose={onClose} esc={false}>
        {one !== null && !stop && (
          <div ref={pager} className={styles.pager} role="group" aria-label={t('cases.toolbar')}>
            <IconButton label={t('cases.previous')} tooltipSide="bottom" aria-disabled={one === 0 || undefined} onClick={() => step(-1)}><ChevronLeft aria-hidden="true" /></IconButton>
            <Tooltip side="bottom" content={t('cases.seeAll')}>
              <Button size="md" data-trigger="" aria-label={t('cases.backToAll', { n: one + 1, total })} onClick={(e) => go(null, e.detail > 0)}><LayoutGrid aria-hidden="true" /><span className={styles.ofAll} data-most={t('cases.of', { n: total, total })}>{t('cases.of', { n: one + 1, total })}</span></Button>
            </Tooltip>
            <IconButton label={t('cases.next')} tooltipSide="bottom" aria-disabled={one === total - 1 || undefined} onClick={() => step(1)}><ChevronRight aria-hidden="true" /></IconButton>
          </div>
        )}
      </TopBar>
      {/* before the cases: from the start of a big one, Shift+Tab is back in prune */}
      {entries && !stop && (
        <div className={styles.dockRow}>
          <Toolbar ref={dock} className={styles.dock} aria-label={t('cases.toolbar')}>
            <SelectTool pressed={tool === 'open'} onClick={() => setTool(tool === 'open' ? 'none' : 'open')} />
            <CommentTool pressed={tool === 'comment'} onClick={() => setTool(tool === 'comment' ? 'none' : 'comment')} />
            <Separator />
            <DarkTool dark={dark} off={!theme.both} why={known} onDark={(x) => setPicked(x === theme.dark ? null : x)} />
            <ZoomMenu percent={percent} by={zoomBy} onAll={one === null ? () => go(null, !byKeys.current) : undefined} />
            <IconButton size="sm" label={t('cases.phone', { width: WIDTHS.phone })} pressed={width === 'phone'} onClick={() => setWidth('phone')}><Smartphone aria-hidden="true" /></IconButton>
            <IconButton size="sm" label={t('cases.desktop', { width: WIDTHS.desktop })} pressed={width === 'desktop'} onClick={() => setWidth('desktop')}><Monitor aria-hidden="true" /></IconButton>
            <Separator />
            <Menu side="top" align="end" sideOffset={12} label={t('cases.components')} onOpenChange={(open) => { if (open) void lookHere(); }}
              trigger={<IconButton size="sm" label={t('cases.components')} data-trigger=""><Component aria-hidden="true" /></IconButton>}
              items={parts} />
          </Toolbar>
        </div>
      )}
      {/* said when the bar's arrows change the case: the focus stays on them */}
      <span className={styles.said} role="status">{shown ? shown.name : ''}</span>
      {/* beside the open case's conversation, or over the toolbar */}
      {!talking && notice && <div className={styles.old}>{notice}</div>}
      {stop ? (
        <div className={styles.stop} data-prune-scrolls="">
          <p>{stop.title}</p>
          {stop.reason && <span className={styles.code}>{stop.reason}</span>}
          <div className={styles.actions}>
            <Button variant="secondary" size="xs" onClick={onAgain}>{t('cases.again')}</Button>
            <AskAgent place={CASE_PLACE} text={stop.none ? t('cases.askNone') : [stop.file, stop.title, stop.reason].filter(Boolean).join('\n')} onAsk={(text) => ask(null, text)} />
          </div>
        </div>
      ) : null}
      {/* out of the case: a click anywhere else */}
      <div ref={canvas} className={styles.canvas} hidden={!!stop} data-prune-canvas="" data-tool={tool !== 'none' || undefined}
        // picked by a click, not by the start of a drag
        onMouseDown={(e) => { if (!(e.target as Element).closest('[data-prune-scrolls]')) e.preventDefault(); }}
        // the end of a drag presses nothing
        onClickCapture={(e) => { if (dragged.current && e.detail > 0) { e.preventDefault(); e.stopPropagation(); } }} onClick={(e) => { if (!dragged.current && !busy() && !(e.target as Element).closest('li')) leave(); }}>
        {/* the first place is the same before and after the cases are known: its document stays */}
        <div ref={world} className={styles.world} data-waiting={!entries || undefined}>
          {/* in the order they were first drawn: one that changes place in the document would load again */}
          {(entries ? groups : [{ name: '', items: [null] }]).map((g, n) => ({ g, n })).sort((a, b) => (entries ? bornOf('g ' + a.g.name) - bornOf('g ' + b.g.name) : 0)).map(({ g, n }) => (
            <section key={entries && bornOf('g ' + g.name) ? 'g ' + g.name : 'first'}>
              {/* the open case's name and note take its room */}
              {g.name && !(one !== null && (g.items as ({ i: number } | null)[]).some((e) => e?.i === one)) && <h2 className={styles.groupName} style={{ left: at2.groups[n].left, top: at2.groups[n].top + plan.first, paddingBottom: far ? 28 : NAME, ...(at2.groups[n].last ? { maxWidth: win.width - 2 * room.side } : { width: `calc(${at2.groups[n].width}px * var(--k))` }) }}>{g.name}</h2>}
              <ul className={styles.cards}>{[...(g.items as ((Entry & { i: number }) | null)[])].sort((a, b) => (a && b ? bornOf(a.key) - bornOf(b.key) : 0)).map((e) => slot(e, e ? e.i : 0))}</ul>
            </section>
          ))}
        </div>
      </div>
      {shown && one !== null && talking && (
        <CaseTalk name={shown.name} look={shown.look} comments={commentsOf(CASE_PLACE + shown.key)} active={active} failed={failed} first={notice}
          onPick={(id) => { const c = commentsOf(CASE_PLACE + shown.key).find((x) => x.id === id); if (c) pickComment(c, one); }}
          onDone={(c) => { setFailed(null); void commentsStore.done(c.id).then((ok) => { if (!ok) setFailed(c.id); }); }}
          onDelete={(c) => { setFailed(null); deletePageComment(c); root.current?.focus({ preventScroll: true }); }}>
          {s && <Notes report={s.report} note={s.note} place={CASE_PLACE + shown.key} onAsk={(text) => ask(shown, text)} />}
        </CaseTalk>
      )}
      {draft && entries?.[draft.i] && (
        <div ref={holder} className={styles.holder}>
          <Composer key={`${entries[draft.i].key} ${draft.spot?.selector || ''}`} x={0} y={0} destination={draft.spot ? shortWhere({ ...draft.spot, chain: namesAt(draft.spot).slice(0, 3).map((c) => c.name).reverse(), file: null }) : entries[draft.i].name}
            keep={CASE_PLACE + entries[draft.i].key}
            onCancel={() => { setDraft(null); root.current?.focus({ preventScroll: true }); }}
            onAdd={(text) => { ask(entries[draft.i], text, draft.spot, draft.at); setDraft(null); root.current?.focus({ preventScroll: true }); }} />
        </div>
      )}
      <div ref={probe} className={styles.probe} aria-hidden="true" inert />
      <UndoNotice className={[styles.undo, talking ? styles.undoOver : notice && styles.undoHigh].filter(Boolean).join(' ')} />
    </div>
  );
}

/** a number that changes many times a second, read only by who shows it */
function makeNumber() {
  let n = 0; const subs = new Set<() => void>();
  return { get: () => n, set: (x: number) => { if (x !== n) { n = x; subs.forEach((f) => f()); } }, subscribe: (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; } };
}

const NO_THEME = { dark: false, both: false };

function ZoomMenu({ percent, by, onAll }: { percent: ReturnType<typeof makeNumber>; by: (f: (k: number) => number) => void; onAll?: () => void }) {
  const n = useSyncExternalStore(percent.subscribe, percent.get);
  return (
    <Menu side="top" align="center" sideOffset={12} label={t('cases.zoom')}
      trigger={<IconButton size="sm" label={t('cases.zoomIs', { percent: n })} data-trigger=""><ZoomIn aria-hidden="true" /></IconButton>}
      items={[
        { id: 'in', label: t('cases.zoomIn'), shortcut: '⌘+', onSelect: () => by((k) => k * 1.5) },
        { id: 'out', label: t('cases.zoomOut'), shortcut: '⌘−', onSelect: () => by((k) => k / 1.5) },
        { id: 'full', label: t('cases.percent', { percent: 100 }), shortcut: '⌘0', onSelect: () => by(() => 1) },
        ...(onAll ? [{ id: 'all', label: t('cases.seeAll'), shortcut: '⇧1', onSelect: onAll }] : []),
      ]} />
  );
}

/** asks once for each thing: the comment it made says whether it got there. The button stays, so does the focus */
function AskAgent({ place, text, onAsk }: { place: string; text: string; onAsk: (text: string) => void }) {
  const made = useSyncExternalStore(commentsStore.subscribe, () => commentsStore.of(place));
  const last = made.filter((c) => c.text === text && c.status !== 'resolved').at(-1);
  const asked = !!last && !last.unsent;
  const press = () => { if (asked) return; if (last) commentsStore.drop(last.id); onAsk(text); };
  return (
    <div className={styles.ask}>
      <Button variant="secondary" size="xs" aria-disabled={asked || undefined} onClick={press}>{asked ? t('cases.asked') : t('cases.ask')}</Button>
      <span role="status" className={styles.wait}>{last?.unsent ? t('cases.unsent') : ''}</span>
    </div>
  );
}

/** what a tool is on, in the case's own pixels */
function Outline({ rect, box, name, off, onOpen, hover, k = 1 }: { /** only under the pointer, not picked */ hover?: boolean; onOpen?: () => void; k?: number; rect: CaseRect; box: { width: number; height: number }; name?: string; off?: boolean }) {
  // what goes on past the case's edge is not seen there
  const left = Math.max(0, rect.x), top = Math.max(0, rect.y);
  // its name does not go out of the window
  const says = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const el = says.current;
    if (!el) return;
    el.style.marginLeft = '';
    const r = el.getBoundingClientRect(), out = Math.min(r.right - (window.innerWidth - 8), r.left - 8);
    if (out > 0) el.style.marginLeft = `${-out / k}px`;
  });
  return <div className={styles.outline} data-off={off || undefined} data-hover={hover || undefined} style={{ left, top, width: Math.max(0, Math.min(box.width, rect.x + rect.width) - left), height: Math.max(0, Math.min(box.height, rect.y + rect.height) - top) }}>{name && (onOpen ? <button ref={(el) => { says.current = el; }} type="button" data-in={top * k < 26 || undefined} data-prune-open-page="" onClick={(e) => { e.stopPropagation(); onOpen(); }}>{name}</button> : <span ref={(el) => { says.current = el; }} data-in={top * k < 26 || undefined}>{name}</span>)}</div>;
}

/** what the case tried and could not do, with what was said of it */
function Notes({ report, note: own, place, onAsk }: { report: Said; note: string | null; place: string; onAsk: (text: string) => void }) {
  const { missing, unused, stopped, left, errors } = report;
  if (!own && !missing.length && !unused.length && !stopped.length && !left.length && !errors.length) return null;
  const note = (title: string, list: string[]) => list.length > 0 && <div className={styles.note}><span>{title}</span>{list.map((x) => <span key={x} className={styles.code}>{x}</span>)}</div>;
  const text = [missing.length && t('cases.askMissing', { requests: missing.join(', ') }), unused.length && t('cases.askUnused', { requests: unused.join(', ') }), errors.length && t('cases.askSaid', { said: errors.join('\n') })].filter(Boolean).join('\n');
  return (
    <div className={styles.notes} role="status">
      {own && <div className={styles.note}><span>{own}</span></div>}
      {note(t('cases.missing'), missing)}
      {note(t('cases.unused'), unused)}
      {/* the last one: a button pressed twice says it once */}
      {note(t('cases.left'), left.slice(-1))}
      {note(t('cases.stopped'), stopped)}
      {note(t('cases.said'), errors)}
      {text && <AskAgent place={place} text={text} onAsk={onAsk} />}
    </div>
  );
}

interface StageProps {
  session: CasesSession; info: CaseInfo | null; id: string; live: boolean; /** a tool is on: nothing in it takes the focus */ aimed: boolean; width: number; height: number; screen: number; dark: boolean | null; hidden: boolean;
  inTurn: <T>(f: () => Promise<T>, last?: boolean) => Promise<T>;
  onFirst?: (doc: CaseDoc) => void;
  /** the first document could not be opened: there is nothing to show */
  onStuck: (reason: string) => void;
  onThemes: (x: { dark: boolean; both: boolean }) => void;
  onState: (key: string, s: Partial<State>) => void;
  /** its page is taller than a screen: once for each width */
  onHeight: (key: string, height: number) => void;
  onWheel: (e: CaseWheel) => void;
  onKey: (e: CaseKey) => void;
  onDoc: (key: string, doc: CaseDoc | null) => void;
  /** goes up when it has to be drawn again; what it had stays until the new one is ready */
  round: number;
  /** the designer is in it and did not ask: it keeps what it has */
  wait: boolean;
  onWaits: (key: string, on: boolean) => void;
  /** the app has two themes */
  both: boolean;
  onRedrawn: (key: string, another: boolean | null) => void;
  onCompare: (on: boolean) => void;
  onTall: (key: string, tall: Partial<Record<Width, number>>) => void;
}

/** a document that drew its case: why it could not, how wide it was when it did, and when. `reached`: the designer used
 *  it before another took its place */
type Open = { doc: CaseDoc; info: CaseInfo; failed: string | null; at: number; born: number; reached?: boolean };
// what a case loads has come by then, and what goes by itself has gone (as long as `watch` looks at it, in case-frame.ts)
const GROWN = 4000;

// a tab behind another one has its timers slowed down, up to one a minute: nothing is read there
let hides = 0;
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.hidden) hides++; });
const inSight = () => new Promise<void>((ok) => {
  if (!document.hidden) { ok(); return; }
  const on = () => { if (document.hidden) return; document.removeEventListener('visibilitychange', on); ok(); };
  document.addEventListener('visibilitychange', on);
});

/** where a case is in a document. The agent may have written since the list was read: its own place there, never another case's */
function placeIn(doc: CaseDoc, info: CaseInfo): CaseInfo | null {
  const same = doc.list.filter((c) => c.file === info.file && c.name === info.name);
  return same.find((c) => c.index === info.index) || same[0] || (doc.list.length ? null : info);
}

/** one case's document: opened once it is near the window, kept for the review's life (its state stays) */
function Stage({ session, info, id, live, aimed, width, height, screen, dark, hidden, inTurn, onFirst, onStuck, onThemes, onState, onHeight, onWheel, onKey, onDoc, round, wait, onWaits, both, onRedrawn, onCompare, onTall }: StageProps) {
  const box = useRef<HTMLDivElement>(null);
  const [doc, setDoc] = useState<CaseDoc | null>(null);
  const [drawn, setDrawn] = useState(false);
  const size = useRef({ width, height }); size.current = { width, height };
  const openedAt = useRef(width);
  const first = useRef(onFirst); first.current = onFirst;
  const who = useRef(id); who.current = id;
  const begin = useRef<() => void>(() => {});
  // the document on show, and every one that is open
  const open = useRef<Open | null>(null);
  const all = useRef(new Set<CaseDoc>());
  const opening = useRef<Promise<void> | null>(null);
  const comparing = useRef(new Set<CaseDoc>());
  const compares = useRef(Promise.resolve());
  // pressed, scrolled or written in: it is not as it was drawn
  const touched = useRef(false);
  // until a new document knows, what the one before said stays
  const unasked = useRef<string[]>([]);
  // its case went away: a document still opening there never will, and holds its turn until it gives up (30 s)
  const away = useRef<{ said: Promise<never>; say: () => void }>(null as never);
  const openHere = async (size: { width: number; height: number }) => {
    const doc = session.open(box.current!, size), { said } = away.current;
    return Promise.race([doc, said]).catch((e) => { void doc.then((d) => d.close(), () => {}); throw e; });
  };
  const atNow = useRef({ info, dark, live, screen }); atNow.current = { info, dark, live, screen };
  if (live) touched.current = true;
  useEffect(() => {
    let alive = true;
    let say = () => {}; const said = new Promise<never>((_, no) => { say = () => no(new Error('closed')); }); said.catch(() => {});
    away.current = { said, say };
    let io: IntersectionObserver | null = null;
    let begun = false;
    begin.current = () => {
      if (begun) return;
      begun = true;
      io?.disconnect();
      const isFirst = !!first.current;
      opening.current = inTurn(async () => {
        if (!alive || !box.current) return;
        openedAt.current = size.current.width;
        const d = await openHere(size.current);
        if (!alive) { d.close(); return; }
        all.current.add(d);
        d.frame.tabIndex = 0;
        setDoc(d);
        first.current?.(d);
      }).catch((e) => {
        if (!alive) return;
        const reason = String(e?.message || e);
        if (isFirst) onStuck(reason); else onState(who.current, { failed: reason });
      });
    };
    if (first.current || typeof IntersectionObserver === 'undefined') begin.current();
    else {
      // against the canvas, or the margin is not counted
      io = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) begin.current(); }, { root: box.current!.closest('[data-prune-canvas]'), rootMargin: '400px' });
      io.observe(box.current!);
    }
    return () => { alive = false; say(); begin.current = () => {}; opening.current = null; io?.disconnect(); for (const d of all.current) d.close(); all.current.clear(); open.current = null; };
  }, [session]);
  // made big before it was near the window
  useEffect(() => { if (live) begin.current(); }, [live, session]);
  // the agent changed something: the case as it is now, beside the old one until it is ready; then the two are compared
  const drawnRound = useRef(round);
  useEffect(() => {
    if (drawnRound.current === round) return;
    // not near the window yet: it opens with what there is then
    if (!opening.current) { drawnRound.current = round; onRedrawn(id, null); return; }
    // entered while its turn came, too: what is being used does not change underneath
    if (wait) { onWaits(id, true); return () => onWaits(id, false); }
    const opened = opening.current, themes = both;
    let alive = true;
    const drop = (d: CaseDoc) => { all.current.delete(d); d.close(); };
    const hide = (d: CaseDoc) => { d.frame.tabIndex = -1; Object.assign(d.frame.style, { position: 'absolute', top: '0', left: '0', opacity: '0', pointerEvents: 'none' }); };
    // at both widths, as tall as a screen: what changed only in one counts, and so does how tall it is now
    const looks = async (d: CaseDoc) => {
      const marks: (Mark[] | null)[] = [], tall: Partial<Record<Width, number>> = {};
      for (const w of Object.keys(WIDTHS) as Width[]) {
        await d.size(WIDTHS[w], SCREEN[w]);
        marks.push(...(await d.look(WIDTHS[w], themes) || [null]));
        if (d.tall?.width === WIDTHS[w]) tall[w] = d.tall.height;
      }
      return { marks, tall };
    };
    const compare = async (was: Open, next: Open, tallAt: number, after: (Mark[] | null)[]) => {
      const { at, failed } = next, reached = !!was.reached;
      // looked at since: the designer saw it as it is now
      const say = (another: boolean | null) => { if (all.current.has(was.doc)) onRedrawn(who.current, another && !touched.current); };
      // from the start, at the width the new one was drawn: what reads the width only once has to read the same
      const again = async () => { await was.doc.size(at, tallAt); await was.doc.again(was.info, at); };
      try {
        if (failed !== null || was.failed !== null) { say(failed !== was.failed); return; }
        const same = await inTurn(async () => {
          if (reached || was.at !== at) await again();
          const before = (await looks(was.doc)).marks;
          return before.length === after.length && before.every((m, i) => m && after[i] && !looksChanged(m, after[i]!));
        }, true);
        if (same) { say(false); return; }
        // it is short, so it does not wait for the long ones: most changes are still there once both have all they load: seen at once, with the new one where it is
        const left = next.born + GROWN - Date.now();
        if (left > 0) await new Promise((ok) => setTimeout(ok, left));
        await inSight();
        if (await inTurn(() => plain(was, next, reached))) { say(true); return; }
        await inSight();
        await inTurn(() => sideBySide(was, at, tallAt, say), true);
      } catch { say(null); } finally { drop(was.doc); }
    };
    const plain = async (was: Open, next: Open, reached: boolean) => {
      const shown = () => open.current?.doc === next.doc;
      const used = () => (shown() ? touched.current : next.reached);
      const { width: w, height: h } = next.doc.frame.style, at = parseInt(w), tall = parseInt(h);
      if (reached || was.at !== at || next.at !== at || used() || next.born - was.born < GROWN) return false;
      const n = hides;
      if (!(await was.doc.size(at, tall))) return false;
      was.doc.setDark(shown() ? atNow.current.dark : null);
      const [a, b] = await Promise.all([was.doc.look(at, themes), next.doc.look(at, themes)]);
      was.doc.setDark(null);
      if (!a || !b || used() || !a.some((m, i) => looksChanged(m, b[i]))) return false;
      // once more, to leave out what is never the same twice
      await was.doc.again(was.info, at);
      was.doc.setDark(shown() ? atNow.current.dark : null);
      const twice = await was.doc.look(at, themes);
      was.doc.setDark(null);
      return n === hides && !!twice && a.some((m, i) => !!apart(m, twice[i]) && looksChanged(m, b[i], twice[i]));
    };
    const sideBySide = async (was: Open, at: number, tallAt: number, say: (another: boolean | null) => void) => {
      let fresh: CaseDoc | null = null;
      try {
        // it was read when it had just been drawn, and the old one when all it had to load was there. So the two from
        // the start, side by side and for as long: what came later in one is not a change
        fresh = await openHere({ width: at, height: tallAt });
        if (!all.current.has(was.doc)) { fresh.close(); return; }
        all.current.add(fresh); comparing.current.add(fresh); hide(fresh);
        const now = placeIn(fresh, was.info);
        if (!now) { say(true); return; }
        // one that could not be read says nothing: it is left to be looked at, with no mark
        let is = false, unread = false;
        for (const w of [at, ...Object.values(WIDTHS).filter((x) => x !== at)]) {
          const h = w === at ? tallAt : SCREEN[(Object.keys(WIDTHS) as Width[]).find((k) => WIDTHS[k] === w)!];
          const both2 = async (d: CaseDoc, c: CaseInfo) => ((await d.size(w, h)) ? d.watch(c, w, themes) : null);
          const f = fresh;
          const pair = async () => {
            for (;;) {
              await inSight();
              const n = hides, got = await Promise.all([both2(was.doc, was.info), both2(f, now)]);
              if (n === hides || !all.current.has(was.doc)) return got;
            }
          };
          const [a, b] = await pair();
          let found = a && b ? a.map((x, i) => anotherLook(x, b[i])) : [null];
          if (a && b && found.includes(true)) {
            // once more, both: to leave out what is never the same twice, and what one of them had kept in memory
            const [a2, b2] = await pair();
            found = a2 && b2 ? a.map((x, i) => { const p = anotherLook(x, b[i], a2[i]), q = anotherLook(a2[i], b2[i], x); return p && q ? true : p === false || q === false ? false : null; }) : [null];
          }
          if (found.includes(true)) { is = true; break; }
          if (found.includes(null)) unread = true;
        }
        say(is || (unread ? null : false));
      } finally { if (fresh) { comparing.current.delete(fresh); drop(fresh); } }
    };
    void opened.then(inSight).then(() => inTurn(async () => {
      if (!alive || !box.current || !atNow.current.info) return;
      const at = size.current.width, tallAt = atNow.current.screen;
      const d = await openHere({ width: at, height: tallAt });
      all.current.add(d);
      hide(d);
      const to = atNow.current.info!, mine = placeIn(d, to);
      const born = Date.now();
      const failed = await (mine ? d.draw(mine) : Promise.reject(new Error(d.failed || t('cases.changed')))).then(() => null, (e) => String(e?.message || e));
      const { marks, tall } = failed === null ? await looks(d) : { marks: [], tall: {} };
      if (!alive || !all.current.has(d)) { drop(d); return; }
      const was = open.current, dark = atNow.current.dark;
      drawnRound.current = round;
      if (was) was.reached = touched.current;
      touched.current = atNow.current.live;
      const next: Open = open.current = { doc: d, info: mine || to, failed, at, born };
      // one that had not finished drawing is of no use now
      for (const x of [...all.current]) if (x !== d && x !== was?.doc && !comparing.current.has(x)) drop(x);
      if (dark !== null) d.setDark(dark);
      Object.assign(d.frame.style, { position: '', opacity: '', pointerEvents: '' }); d.frame.tabIndex = 0;
      void d.size(size.current.width, size.current.height);
      onTall(who.current, tall);
      setDoc(d);
      if (!was) { onRedrawn(who.current, null); return; }
      hide(was.doc); was.doc.setDark(null); comparing.current.add(was.doc); onCompare(true);
      // after the rest are drawn: they are what the designer waits for. And one change after the other
      compares.current = compares.current.then(inSight).then(() => compare(was, next, tallAt, marks)).finally(() => { comparing.current.delete(was.doc); onCompare(false); });
    })).catch((e) => { if (alive) { drawnRound.current = round; onState(who.current, { failed: String(e?.message || e) }); } });
    return () => { alive = false; };
  }, [round, wait, session]);
  useEffect(() => {
    if (!doc || !info) return;
    let alive = true;
    let ok = false;
    const say = (s: Partial<State> = {}) => { if (doc.report.unused) unasked.current = doc.report.unused; if (alive) onState(id, { ...s, note: ok ? doc.failed : null, report: { missing: [...doc.report.missing], unused: [...unasked.current], stopped: [...doc.report.stopped], left: [...doc.report.left], errors: [...doc.report.errors] } }); };
    doc.onReport = () => say();
    doc.frame.title = info.name;
    const mine = placeIn(doc, info);
    // one that took the place of the one before is drawn already
    const drawing = open.current?.doc === doc ? Promise.resolve(open.current.failed)
      : (mine ? doc.draw(mine) : Promise.reject(new Error(t('cases.changed')))).then(() => null, (e) => String(e?.message || e));
    void drawing.then((failed) => {
      if (!alive) return;
      if (open.current?.doc !== doc) open.current = { doc, info: mine || info, failed, at: openedAt.current, born: Date.now() };
      setDrawn(true);
      if (failed && doc.report.unused === null) unasked.current = [];
      ok = !failed;
      say({ drawn: true, failed });
      if (!failed) void doc.themes().then((x) => { if (alive) onThemes(x); });
    });
    return () => { alive = false; doc.onReport = null; };
  }, [doc, !info]);
  useEffect(() => { if (doc) void doc.size(width, height); }, [doc, width, height]);
  // a page taller than a screen is shown whole. Once, and measured at a screen's height: a page as tall as its window, or
  // one that loads more when there is room, would never stop growing
  const told = useRef(onWheel); told.current = onWheel;
  useEffect(() => {
    if (!doc || !drawn) return;
    let id = 0;
    doc.onHeight = () => { const h = doc.tall; window.clearTimeout(id); if (h && h.width === width && size.current.height === screen && h.height > screen) id = window.setTimeout(() => onHeight(`${width} ${who.current}`, h.height), 200); };
    // it may have said it before it was drawn
    doc.onHeight();
    doc.onWheel = (e) => told.current(e);
    doc.onKey = onKey;
    return () => { window.clearTimeout(id); doc.onHeight = null; doc.onWheel = null; doc.onKey = null; };
  }, [doc, drawn, width, screen, onHeight, onKey]);
  useEffect(() => { if (!doc || !id) return; onDoc(id, doc); return () => onDoc(id, null); }, [doc, id, onDoc]);
  // until the designer picks one, the app's theme is not touched
  const turned = useRef(false);
  useEffect(() => { if (doc && drawn && (dark !== null || turned.current)) { doc.setDark(dark); turned.current = dark !== null; } }, [doc, drawn, dark]);
  return <div ref={box} className={styles.stage} data-drawn={(drawn && !hidden) || undefined} inert={!live || aimed || hidden} style={{ width, height }} />;
}
