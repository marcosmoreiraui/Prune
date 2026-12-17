// A component's documentation page: the component on its own (like a story), its variants in grids with
// the values on the axes, its examples from the app's code and buttons to ask the agent for more. Read at
// 100 % in a column of a fixed width and scrolled; a grid wider than the column scrolls sideways inside
// its section. Select and comment tools; comments pinned on cases, listed in a panel once there is one.
import { flushSync } from 'react-dom';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { Key } from '../ui/i18n';
import type { LeftOut } from '../runtime/variants';
import { writeOwnClipboard } from '../runtime/isolation';
import { locale, t } from '../ui/i18n';
import type { Host } from '../ui/host';
import { Button } from '../ui/components/controls';
import { Menu } from '../ui/components/Menu';
import { Plus } from 'lucide-react';
import { CommentActions, CommentBody } from '../ui/components/CommentList';
import { internalProp, propWords } from './words';

import { takeStrayKeys } from '../ui/keep-tab';
import { beside } from '../ui/place-box';
import { drafts } from '../ui/drafts';
import { CommentPin, Composer, Dock, Panel, TopBar, batteryStyles as b } from '../ui/components/Battery';
import type { Tool } from '../ui/components/Battery';
import { PAD, BOX_PAD, caseRoom, sectionShrink, layoutGrid, scrollingBandAt, shiftAt, cutAt, outOfViewAt, edgeFades } from './layout';
import { goTo, nextStop } from '../ui/keep-tab';
import { list, pageFooter, exampleNotes, docNote, typesNote, askText } from './notes';
import type { ExamplesState } from './notes';
import type { WhyUnread } from '../runtime/capture';
import { describeTarget, spotIn } from './target';
import type { Target } from './target';
import { commentsStore, placeOf, toMarkdown } from './comments';
import { deletePageComment, usePlaceComments } from '../ui/page-comments';
import { undo } from '../ui/undo';
import { DocText, docTextHeight } from './DocText';
import { Playground, contentLabel, iconName, playCount, playHeight, optionLabel, playOrder } from './Playground';
import type { ContentPick, PlayControl } from './Playground';

// Stress tests leave the MVP: the buttons are hidden until their interface is redone.
// a case prune couldn't draw: room for its text on one or two lines
const NOT_BUILT_W = 200;
// a pin's card (.pinCard), as wide as the app's screen's
const PIN_CARD_W = 288;
// the request box's height with a few lines written and its width (px, .composer): room it needs under a last line, else
// it opens above; never past the page's right edge
const ASK_H = 200, ASK_W = 320;
const SHOW_TESTS = false;

export interface BatteryInput {
  momentId: string;
  name: string;
  file: string | null;
  /** where the component is defined (an app file or a library file): for its Examples, read from the code */
  defFile?: string | null;
  chain: string[];
  viewport: { width: number; height: number };
}

interface Place { section: string; title: { text?: string; key?: string }; aside?: { key: string; vars?: Record<string, string | string[]> }; row?: string; col: { text?: string; key?: string; prop?: string; id?: string }; isDefault?: boolean }
interface VariantInfo { id: string; family: string; label: string; width: number | null; ref: boolean; caseKey?: string; caseVars?: Record<string, string | number>; place: Place | null;
  /** an Example: the places in the code that write it */
  where?: { file: string; line: number }[];
  /** another use of the component on the page: its own moment, shown as it is (its reference) */
  moment?: string;
  /** a variant from the component's .md: its cell's background, and why prune can't draw it */
  background?: string | null; notDrawn?: { key: string; vars: Record<string, string> } | null }
interface TestInfo { id: string; label: string; caseKey?: string; caseVars?: Record<string, string | number>; width: number | null }
interface FrameState {
  v: VariantInfo;
  status: 'building' | 'ready' | 'unavailable';
  /** unavailable with no error: on its own it draws nothing */
  hidden?: boolean;
  /** unavailable for a reason the page says (the playground's picks no branch of the type admits) */
  reason?: Key;
  cell?: string;
  size: { width: number; height: number };
  region?: { x: number; y: number; width: number; height: number };
  /** stress tests the designer put on this case */
  tests: string[];
}

const ceil4 = (n: number) => Math.ceil(n / 4) * 4;
// a documentation page is a column: examples wrap at this width (world px) however wide the window is
const PAGE_MAX = 1200;
// the page's column on a view this wide
const pageWidthOf = (vp: number) => Math.max(800, Math.min(PAGE_MAX, vp - 80));
// mounting every case at once makes the page stall on big components: a few at a time
const MOUNTS_AT_ONCE = 6;
// how long the page's width stays the same before the cases that fill it are drawn again
const RESIZE_SETTLE_MS = 200;
async function pool<T>(xs: T[], fn: (x: T) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(MOUNTS_AT_ONCE, xs.length) }, async () => { while (i < xs.length) await fn(xs[i++]); }));
}
// the note's text measured in its own font (13 px UI text), to know how many lines each wraps to
let measureCtx: CanvasRenderingContext2D | null | undefined;
const noteWidth = (s: string) => {
  if (measureCtx === undefined) { try { measureCtx = document.createElement('canvas').getContext('2d'); if (measureCtx) measureCtx.font = '13px "Prune Inter", system-ui, -apple-system, "Segoe UI", sans-serif'; } catch { measureCtx = null; } }
  return measureCtx ? measureCtx.measureText(s).width : s.length * 7.2;
};
// the .md's text, 14 px
let proseCtx: CanvasRenderingContext2D | null | undefined;
const proseWidth = (s: string) => {
  if (proseCtx === undefined) { try { proseCtx = document.createElement('canvas').getContext('2d'); if (proseCtx) proseCtx.font = '14px "Prune Inter", system-ui, -apple-system, "Segoe UI", sans-serif'; } catch { proseCtx = null; } }
  return proseCtx ? proseCtx.measureText(s).width : s.length * 7.8;
};
/** how long the first cases wait for the component's .md, so a page with one is laid out once */
const DOC_WAIT_MS = 150;
type DocInfo = { failed?: 'timeout' | 'noserver' | 'large' | 'error' | null; description: string; sections: { id: string; title: string; text: string }[]; cases: VariantInfo[] };
// a section is titled like a heading: "size" reads "Size"
const upperFirst = (x: string) => x.charAt(0).toLocaleUpperCase(locale()) + x.slice(1);
// a case with no name of its own (a .md variant, an Example) by where the page shows it: «Sizes · Big»
// (a comment on a .md variant reached the agent as «Reference»)
const placeText = (x?: { text?: string; key?: string } | null) => (x ? x.text || (x.key ? t(x.key as Key) : '') : '');
const caseName = (v: VariantInfo) => {
  if (v.caseKey) return t(v.caseKey as Key, v.caseVars || {});
  const p = v.place as { title?: { text?: string; key?: string }; col?: { text?: string; key?: string } } | null;
  const col = placeText(p ? p.col : null);
  return col ? [placeText(p ? p.title : null), col].filter(Boolean).join(' · ') : t('battery.reference');
};
// an i18n key's values: a list (the props a block needs on) joined the language's way
// the values that name a prop (a cross's two props, what a section needs on) are said in words, like a section's title
// (a title's, capitalised: «Color × Loading position»; inside a sentence, in lower case: «with loading»)
const PROP_VARS = new Set(['rows', 'cols', 'need', 'prop']), IN_TEXT = new Set(['need']);
const varsOf = (v?: Record<string, string | string[]>, words = false) => Object.fromEntries(Object.entries(v || {}).map(([k, x]) => {
  const say = (y: string) => (words && PROP_VARS.has(k) ? propWords(y, IN_TEXT.has(k)) : y);
  return [k, Array.isArray(x) ? list(x.map(say)) : say(x)];
}));
// a value written as an empty string («status: ''») reads «not set», as in the playground: an empty column
// header read as a missing one
const valueText = (x: string) => (x === '' ? t('battery.notSet') : x);
const label = (l: { text?: string; key?: string; prop?: string; vars?: Record<string, string | string[]> }) => (l.prop ? t('battery.propValue', { prop: propWords(l.prop), value: l.key ? t(l.key as Key) : valueText(l.text || '') }) : l.key ? t(l.key as Key, varsOf(l.vars, true)) : l.text === '' ? valueText('') : l.text || '');
// a section's title in words: a prop's section «Loading position», a cross «Color × Loading
// position»; a title of the code's own text (an Example's, a .md's) as it is written
const titleOf = (p: Place): string => {
  const tt = p.title as { text?: string; key?: string; vars?: Record<string, string | string[]> };
  if (p.section.startsWith('prop:') && tt.text && !tt.key) return propWords(tt.text);
  return label(tt);
};
// a case of a prop the component keeps for itself (`_skipSemantic`, words.ts): its section, its column or a cross with it
const internalCase = (v: VariantInfo): boolean => {
  const p = v.place;
  if (!p) return false;
  if (p.section.startsWith('prop:') && internalProp(p.section.slice('prop:'.length))) return true;
  if (p.section.startsWith('cross:') && p.section.slice('cross:'.length).split(':').some(internalProp)) return true;
  return internalProp(p.col.prop);
};
const testName = (x: TestInfo) => t((x.caseKey || 'battery.reference') as Key, x.caseVars || {});

// plumbing that is never what the designer points at
const SKIP = /Providers?$|Boundary$|Router$|Handler$|Anchor$|^use[A-Z]|\.use[A-Z]\w*$|^Anonymous$|^.{1,2}$|^(SegmentViewNode|SlotClone|Slot|Primitive\..*|Presence|Portal|Wrapper|PruneReplica)$/;

type Picked = { name: string; path: string; isRoot: boolean; rect: { x: number; y: number; width: number; height: number } };
export function BatteryScreen({ host, input, runtime, onClose, onTiming, onGoTo }: {
  host: Host; input: BatteryInput; runtime: any; onClose: () => void; onTiming?: (ms: number) => void;
  /** go into a component found inside a frame (double click): its own battery */
  onGoTo?: (fiber: unknown, name: string) => void;
}) {
  const [frames, setFrames] = useState<FrameState[]>([]);
  const [tool, setTool] = useState<Tool>('select');
  // the theme the cases are looked at in: the app's (null) or the one picked here. Only the app changes; prune's panels, bar
  // and menus stay
  const [theme, setTheme] = useState<'light' | 'dark' | null>(() => runtime.lookingIn?.() ?? null);
  const appDark = !!runtime.appDark?.(input.momentId);
  const dark = theme ? theme === 'dark' : appDark;
  // nothing is selected when the page opens: a ring on the main example would read as a mark on it
  const [selected, setSelected] = useState<string | null>(null);
  const [tests, setTests] = useState<TestInfo[]>([]);
  const [composer, setComposer] = useState<null | { frame: string; x: number; y: number; target: ReturnType<typeof describeTarget> }>(null);
  // what the code can't say, asked to the agent: the description, another variant, a section
  // of text. The agent writes it in the component's .md
  // a missing variant of the page's last lines asks with its request written, and says which one to the agent
  // a variant the page had no room for (it is in the code: `document`) is asked to be documented only, not
    // made. `above`: where the box's bottom goes when it opens above its line (it would cover the dock)
  const [ask, setAsk] = useState<null | { kind: 'description' | 'variant' | 'section' | 'document'; x: number; y: number; above?: number; missing?: { prop: string; values?: string[] } }>(null);
  // the page's comments, made on this moment or on an earlier visit to the same component
  const place = placeOf(input);
  // with what the agent did with each, and a deleted one waiting for Undo kept out (ui/page-comments.ts)
  const comments = usePlaceComments(place);
  const undoing = useSyncExternalStore(undo.subscribe, () => !!undo.get().pending);
  const [activeComment, setActiveComment] = useState<string | null>(null);
  // the pin whose card is open (its comment, done and delete, as on the app's screen)
  const [card, setCard] = useState<string | null>(null);
  // the page's pins hidden («Hide pins», as on the app's screen)
  const [pinsOff, setPinsOff] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  // an opened card takes the focus (Esc closes it)
  useEffect(() => { if (card) cardRef.current?.focus({ preventScroll: true }); }, [card]);
  const [hover, setHover] = useState<string | null>(null);
  // the sections shown smaller that the designer opened whole (a click on one of their cases)
  const [whole, setWhole] = useState<Set<string>>(() => new Set());
  const [propsNote, setPropsNote] = useState<null | 'reading' | 'unread'>(null);
  // why the types could not be read, when the app is the reason (no TypeScript): the page's last lines say it
  const [typesWhy, setTypesWhy] = useState<WhyUnread | null>(null);
  // the page is still settling (types arriving, the search for the value that shows most, the theme check): the top
  // is drawn first, and a note says the rest is still loading
  const [settling, setSettling] = useState(true);
  const [omitted, setOmitted] = useState<LeftOut[]>([]);
  // the component's .md, read again on every build: the types may have arrived to check it
  const [doc, setDoc] = useState<DocInfo | null>(null);
  // the pick for what is under the pointer, while it reads the components' files
  const picking = useRef<{ key: string; pick: Promise<Picked | null> } | null>(null);
  const [inner, setInner] = useState<null | { frame: string; name: string; path: string; isRoot: boolean; /** the path the pointer hit first, before the pick refined it */ from?: string; rect: { x: number; y: number; width: number; height: number } }>(null);
  // the main example's playground: its controls, the designer's picks (prop → value's index) and what the
  // picks cleared of the opened use (the type forbids it with them)
  const [playControls, setPlayControls] = useState<PlayControl[]>([]);
  const [picks, setPicks] = useState<Record<string, number>>({});
  const [cleared, setCleared] = useState<string[]>([]);
  const picksRef = useRef(picks);
  picksRef.current = picks;
  // the playground's text slots: the text the designer writes, and an icon of the app's
  const [content, setContent] = useState<Record<string, ContentPick>>({});
  const contentRef = useRef(content);
  contentRef.current = content;
  const [icons, setIcons] = useState<string[]>([]);
  const iconsRef = useRef<string[]>([]);
  const typing = useRef<ReturnType<typeof setTimeout> | null>(null);
  const playRef = useRef<PlayControl[]>([]);
  // the playground's props whose cases all looked the same (looksQuiet): under its «More», folded until opened.
  // Null until the page has judged them: all but the slots' content wait folded, so nothing folds at once when it settles
  const [quiet, setQuiet] = useState<Set<string> | null>(null);
  // a prop's section whose cases are, value by value, the same as another prop's (two names for one prop, as Ant's
  // `iconPosition` and `iconPlacement`): not shown twice. Read on what the page drew (findAliases), never by name
  const [aliases, setAliases] = useState<Map<string, string>>(() => new Map());
  const [playOpen, setPlayOpen] = useState(false);
  // the main example drawn in the other theme looks the same: the app has no theme prune turns on here
  const [themeSame, setThemeSame] = useState(false);
  // the dark theme was asked for in an app captured in light: the note that it has none is said only then
  // (in light it spoke of nothing on screen)
  const viewingDark = theme === 'dark' && !appDark;
  // each change of the picks starts a draw of the main example: an older one still drawing is dropped
  const playGen = useRef(0);
  // each change of the playground's content draws the page's cases again with it: an older draw still going is dropped
  const contentGen = useRef(0);
  const tickets = useRef(new Map<string, number>());
  // the cell each case shows now: a newer draw drops the one before, even one its frame did not hold yet
  const shown = useRef(new Map<string, string>());
  // the redraw of drawn cases going now: the next one waits for it
  const redrawing = useRef<Promise<void>>(Promise.resolve());
  // the room each case was drawn with, and the width it had in the app: a page that changes width draws again the
  // cases that took its column's (below)
  const rooms = useRef(new Map<string, { room: number; had: number | null }>());
  const viewport = useRef<HTMLDivElement>(null);
  const backdrop = useRef<HTMLDivElement>(null);
  const screen = useRef<HTMLDivElement>(null);
  // the wheel over the dimmed app or the page's bar does not scroll the app under it; inside the page it scrolls
  // the page. Not passive, so it can be stopped (React's wheel handler is passive)
  useEffect(() => {
    // only on the dimmed app and the bar: the page and the comments panel scroll as they do
    const stop = (e: Event) => { const el = e.target as Element | null; if (el && (el === backdrop.current || (el.closest && el.closest('header')))) e.preventDefault(); };
    const els = [backdrop.current, screen.current].filter(Boolean) as HTMLElement[];
    for (const el of els) { el.addEventListener('wheel', stop, { passive: false }); el.addEventListener('touchmove', stop, { passive: false }); }
    return () => { for (const el of els) { el.removeEventListener('wheel', stop); el.removeEventListener('touchmove', stop); } };
  }, []);
  const bodies = useRef(new Map<string, HTMLDivElement>());
  const fitted = useRef(false);
  const focusCanvas = () => viewport.current?.focus({ preventScroll: true });

  const framesRef = useRef<FrameState[]>([]);
  framesRef.current = frames;
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const testsRef = useRef<TestInfo[]>([]);
  const refWidth = useRef(400);
  // mount one case (with its tests) into its frame's body
  // each buildAll starts a generation: a case still building from an earlier one is unmounted, not kept
  // (a test can only be toggled on a case that is not building)
  const generation = useRef(0);
  const build = async (v: VariantInfo, on: string[], again = 0, redraw = false): Promise<void> => {
    if (!alive.current) return;
    const gen = generation.current;
    // the last draw of a case wins: an older one still mounting (a full rebuild and a content redraw at once) drops
    // its result, so a case is never mounted twice in its frame
    const ticket = (tickets.current.get(v.id) || 0) + 1;
    tickets.current.set(v.id, ticket);
    // the frame's body appears once React commits the frames list
    // the body in the page now: a frame drawn again (the Examples arrive and the list is laid out anew) leaves
    // its old body out of the document, and a case mounted there fails
    const current = () => { const x = bodies.current.get(v.id); return x && x.isConnected ? x : undefined; };
    let body = current();
    for (let i = 0; !body && i < 60 && alive.current; i++) { await new Promise((r) => requestAnimationFrame(() => r(null))); body = current(); }
    if (!body) return;
    const tw = testsRef.current.find((x) => on.includes(x.id) && x.width);
    const width = tw ? tw.width : v.width;
    const w = width || input.viewport.width;
    // the app's window: what is measured by it (vh, vw) measures as in the app; a taller case grows its own once
    const h = input.viewport.height;
    let res: any = null;
    let drawnWith: { room: number; had: number | null } | null = null;
    // the main example with the playground's picks on it
    const playing = v.id === 'base' && (Object.keys(picksRef.current).length > 0 || Object.keys(contentRef.current).length > 0);
    const played = playing ? { ...picksRef.current } : null;
    const content = playing ? { ...contentRef.current } : null;
    const pg = playGen.current;
    if (played) {
      let ok: { ok: boolean; cleared?: string[]; failed?: boolean } = { ok: false };
      try { ok = runtime.play(input.momentId, played, content || {}); } catch { ok = { ok: false, failed: true }; }
      setCleared(ok.ok ? ok.cleared || [] : []);
      if (!ok.ok) {
        const left = shown.current.get(v.id);
        if (left) { runtime.unmount(left); shown.current.delete(v.id); }
        const reason: Key = ok.failed ? 'battery.cellNotBuilt' : 'battery.play.noBranch';
        setFrames((fs) => fs.map((f) => (f.v.id === v.id ? { ...f, cell: undefined, status: 'unavailable', reason, size: { width: Math.max(f.size.width, NOT_BUILT_W), height: Math.max(f.size.height, 64) } } : f)));
        return;
      }
    } else if (v.id === 'base') setCleared([]);
    try {
      // every case mounted on its own, like a story:
      // its own size and the case's props, not where the opened use sat. The copy of the moment stays for
      // measuring (window.__prune.copyCases)
      const isolated = !((window as any).__prune && (window as any).__prune.copyCases === true);
      // a case with no width of its own fits the page's column when what it was in the app came from its container
      const room = width ? undefined : caseRoom(pageWidthOf(viewport.current ? viewport.current.clientWidth : 1100));
      res = await runtime.mount(v.moment || input.momentId, v.moment ? 'base' : played ? 'play' : v.id, { settle: 150, tests: on, isolated, ...(played ? { play: played, content: content || {} } : {}), place: { container: body, viewport: { width: w, height: h }, offset: width ? { x: 0, y: PAD } : { x: PAD, y: PAD }, ...(room ? { maxWidth: room } : {}) } });
      drawnWith = room ? { room, had: res.had || null } : null;
    } catch (e: any) { res = { errors: [{ kind: 'build', msg: String(e && e.message) }] }; }
    if (!alive.current || gen !== generation.current || (v.id === 'base' && pg !== playGen.current) || tickets.current.get(v.id) !== ticket) { if (res && res.cell) runtime.unmount(res.cell); return; }
    // its frame was drawn again while it was mounting: once more, in the new body
    if (!body.isConnected && again < 2) { if (res && res.cell) runtime.unmount(res.cell); return build(v, on, again + 1, redraw); }
    // (a draw that is dropped says nothing of its room: the case in view is still the one before)
    if (drawnWith) rooms.current.set(v.id, drawnWith); else rooms.current.delete(v.id);
    const region = res && (res.region || res.rootRegion);
    const unavailable = !region || (res.errors && res.errors.some((x: any) => x.kind === 'render' || x.kind === 'build'));
    const prev = shown.current.get(v.id);
    // drawn again only for its width and it failed: the drawing there is is still the component
    if (redraw && unavailable && prev) { if (res && res.cell) runtime.unmount(res.cell); setFrames((fs) => [...fs]); return; }
    if (prev && prev !== (res && res.cell)) runtime.unmount(prev);
    if (res && res.cell) shown.current.set(v.id, res.cell); else shown.current.delete(v.id);
    if (!unavailable && v.id === 'base' && !on.length && !played) { refWidth.current = region.width; }
    const iframe: HTMLIFrameElement | undefined = res && res.cell ? runtime.cell(res.cell)?.iframe : undefined;
    if (iframe && region) { iframe.style.position = 'absolute'; iframe.style.left = -(region.x - PAD) + 'px'; iframe.style.top = -(region.y - PAD) + 'px'; }
    // the one in view: another of this case still being drawn, newer or left behind, is not seen (.frameBody)
    if (iframe) { for (const x of body.querySelectorAll('iframe[data-shown]')) x.removeAttribute('data-shown'); iframe.setAttribute('data-shown', ''); }
    // a .md variant's background is the case's whole document, not only the cell around it
    const doc = iframe && v.background ? iframe.contentDocument : null;
    if (doc) for (const el of [doc.documentElement, doc.body]) el && el.style.setProperty('background', v.background!, 'important');
    let stale = false;
    setFrames((fs) => fs.map((f) => {
      if (f.v.id !== v.id) return f;
      // the designer changed the tests while this one was building: drop it
      if (f.tests.join() !== on.join()) { stale = true; return f; }
      // a case prune couldn't draw keeps room for its line of text, never a narrow block
      const size = region ? { width: ceil4(region.width + 2 * PAD), height: ceil4(region.height + 2 * PAD) } : { width: ceil4(refWidth.current + 2 * PAD), height: 96 };
      return { ...f, cell: res && res.cell, region, status: unavailable ? 'unavailable' : 'ready', reason: undefined, hidden: unavailable && !region && !(res && res.errors && res.errors.length),
        size: unavailable ? { width: Math.max(size.width, NOT_BUILT_W), height: Math.max(size.height, 64) } : size };
    }));
    await Promise.resolve();
    if (stale && res && res.cell) runtime.unmount(res.cell);
  };

  // build every case: the reference first, then the others at once (a few at a time). When the types
  // arrive after the first build, the cases are made again from them.
  // The Examples: every design of the component the app's code writes, anywhere in the
  // app, read from the code; they come with the page's first build
  const examples = useRef<null | (ExamplesState & { cases: VariantInfo[] })>(null);
  // the page's last lines say what the Examples could not show: drawn again once they are known
  const [examplesKnown, setExamplesKnown] = useState(0);
  // one read of the Examples at a time: a second build while the first is reading waits for the same answer
  // (StrictMode runs the effect twice in development)
  const examplesReading = useRef<Promise<NonNullable<typeof examples.current>> | null>(null);
  const examplesOf = async () => {
    if (examples.current) return examples.current;
    if (examplesReading.current) return examplesReading.current;
    examplesReading.current = readExamples();
    try { return await examplesReading.current; } finally { examplesReading.current = null; }
  };
  const readExamples = async () => {
    let found: { examples: VariantInfo[]; more: number; notDrawn: number; sameAsMain?: number; failed?: ExamplesState['failed']; unread?: ExamplesState['unread'] } | null = null;
    try { found = await runtime.examples(input.momentId, input.defFile || null, undefined, t('battery.ex.sampleText'), (prop: string, on: boolean) => t('battery.propValue', { prop: propWords(prop), value: t(on ? 'battery.play.on' : 'battery.play.off') })); } catch { found = null; }
    examples.current = found ? { cases: found.examples, more: found.more, notDrawn: found.notDrawn, sameAsMain: found.sameAsMain || 0, failed: found.failed || null, unread: found.unread || null } : { cases: [], more: 0, notDrawn: 0, failed: 'error', unread: null };
    if (alive.current) setExamplesKnown((n) => n + 1);
    return examples.current!;
  };
  const buildAll = async (keepBase: boolean) => {
    // every case made from the opened use shows the app's own text. What the designer writes in the playground goes to all of them (pageContent)
    try { runtime.setPageText(input.momentId, null); } catch { /* the app's text is what the cases show anyway */ }
    const own: VariantInfo[] = (runtime.variants(input.momentId, 'stageA') as VariantInfo[]).filter((v) => !internalCase(v));
    // the Examples are read from the app's code meanwhile: the cases never wait for them (they come
    // after, in this order: the component as it is, its variants, then the Examples)
    const exampled = examples.current ? Promise.resolve(examples.current) : examplesOf();
    // the .md too: read in a few milliseconds it is in the first build; a server that takes longer (up to its 5 s) never
    // holds the cases, and its own come when it answers
    const docRead: Promise<DocInfo | null> = (async () => runtime.doc(input.momentId, input.defFile || null))().catch(() => ({ description: '', sections: [], cases: [], failed: 'error' as const }));
    const docInfo = await Promise.race([docRead, new Promise<undefined>((ok) => setTimeout(() => ok(undefined), DOC_WAIT_MS))]);
    if (!alive.current) return;
    if (docInfo !== undefined) setDoc(docInfo);
    const fromDoc = docInfo ? docInfo.cases : [];
    const variants: VariantInfo[] = [...own, ...(examples.current ? examples.current.cases : []), ...fromDoc];
    // stress tests are out of the MVP: none are offered (SHOW_TESTS)
    try { testsRef.current = SHOW_TESTS ? runtime.tests(input.momentId) : []; } catch { testsRef.current = []; }
    setTests(testsRef.current);
    setOmitted(runtime.propsInfo(input.momentId)?.omitted || []);
    // the theme check runs again once this build settles; what it said stays meanwhile (the app's themes don't change
    // with a build, and the cases' ground would flash dark and back)
    // the playground's controls, from the same plan; a pick whose prop or value is gone is dropped
    // the app's icons first: the controls say where one is offered
    let found: string[] = [];
    try { found = runtime.appIcons(); } catch (e) { console.warn('[prune] the app\'s icons were not read', e); }
    let controls: PlayControl[] = [];
    try { controls = (runtime.playProps(input.momentId) as PlayControl[]).filter((c) => !internalProp(c.prop)); } catch (e) { console.warn('[prune] the playground was not read', e); controls = []; }
    // a pick stays while its control has the same values (the types arriving may change them); the main example is
    // drawn again when one is dropped
    const before = playRef.current;
    // (a node prop's icon is kept only while the list of icons is the same)
    const same = (k: string) => { const a = before.find((x) => x.prop === k), c = controls.find((x) => x.prop === k); return !!a && !!c && JSON.stringify(a.values) === JSON.stringify(c.values); };
    // a node prop's icon pick (an index past its values) follows its icon by name, and goes when it is no longer offered
    const kept: Record<string, number> = {};
    for (const [k, i] of Object.entries(picksRef.current)) {
      if (!same(k)) continue;
      const c = controls.find((x) => x.prop === k)!;
      if (i < c.values.length) { kept[k] = i; continue; }
      const at = c.icon ? found.indexOf(iconsRef.current[i - c.values.length]) : -1;
      if (at >= 0) kept[k] = c.values.length + at;
    }
    const dropped = JSON.stringify(kept) !== JSON.stringify(picksRef.current);
    if (dropped) { picksRef.current = kept; setPicks(kept); playGen.current++; }
    playRef.current = controls;
    setPlayControls(controls);
    // the app's icons, found again (the page may have changed): a picked icon is kept by its name, and its pick
    // goes back to no icon when the page no longer draws it
    const old = iconsRef.current;
    iconsRef.current = found;
    setIcons(found);
    const keptContent: Record<string, ContentPick> = {};
    for (const [k, c] of Object.entries(contentRef.current)) {
      if (!controls.some((x) => x.prop === k && x.kind === 'content')) continue;
      const offered = controls.some((x) => x.prop === k && x.icon);
      const at = c.mode === 'text' ? c.icon : offered ? found.indexOf(old[c.icon]) : -1;
      keptContent[k] = at >= 0 ? { ...c, icon: at } : { ...c, mode: 'text', icon: 0 };
    }
    if (JSON.stringify(keptContent) !== JSON.stringify(contentRef.current)) { contentRef.current = keptContent; setContent(keptContent); }
    // the cases built next take the playground's content as it is now
    if (JSON.stringify(keptContent) !== JSON.stringify(pageContent.current)) {
      pageContent.current = keptContent;
      try { runtime.setPageContent(input.momentId, Object.keys(keptContent).length ? keptContent : null); } catch (e) { console.warn('[prune] the playground\'s content was not set on the page', e); }
    }
    generation.current++;
    contentGen.current++;
    // (one still being drawn, after a change of width or a pick, is dropped with this generation: it is drawn again)
    const base = keepBase && !dropped ? framesRef.current.find((f) => f.v.id === 'base' && f.status !== 'building') : undefined;
    for (const f of framesRef.current) if (f.cell && f !== base) runtime.unmount(f.cell);
    // a variant of the .md prune can't draw is not built: its cell says why
    setFrames(variants.map((v) => (base && v.id === 'base' ? base : v.notDrawn ? { v, status: 'unavailable' as const, tests: [], size: { width: 240, height: 72 } } : { v, status: 'building' as const, tests: [], size: { width: ceil4((v.width || 400) + 2 * PAD), height: 160 } })));
    const docGen = generation.current;
    const lateDoc = docInfo !== undefined ? null : docRead.then(async (d) => {
      if (!alive.current || docGen !== generation.current) return;
      setDoc(d);
      const late = d ? d.cases : [];
      setFrames((fs) => [...fs, ...late.map((v) => (v.notDrawn ? { v, status: 'unavailable' as const, tests: [], size: { width: 240, height: 72 } } : { v, status: 'building' as const, tests: [], size: { width: ceil4((v.width || 400) + 2 * PAD), height: 160 } }))]);
      await pool(late.filter((v) => !v.notDrawn), (v) => build(v, []));
    });
    if (!base) await build(variants[0], []);
    await pool(variants.slice(1).filter((v) => !v.notDrawn), (v) => build(v, []));
    if (!examples.current || variants.length === own.length + fromDoc.length) {
      const gen0 = generation.current;
      const ex = await exampled;
      if (alive.current && gen0 === generation.current && ex.cases.length && !framesRef.current.some((f) => f.v.id === ex.cases[0].id)) {
        setFrames((fs) => [...fs, ...ex.cases.map((v) => ({ v, status: 'building' as const, tests: [], size: { width: ceil4((v.width || 400) + 2 * PAD), height: 160 } }))]);
        await pool(ex.cases, (v) => build(v, []));
      }
    }
    await lateDoc;
    // the last cases' results reach framesRef only when React commits them: compare once none is
    // still building (or after a second, comparing what is there)
    const gen = generation.current;
    for (let i = 0; i < 60 && alive.current && framesRef.current.some((f) => f.status === 'building'); i++) await new Promise((r) => requestAnimationFrame(() => r(null)));
    // an Example that, drawn, looks like the main example (it differs only in what does not show on its own, a
    // column of a grid) is not another design: counted with the uses that look like it, not shown
    const ex = examples.current, main = framesRef.current.find((f) => f.v.id === 'base');
    if (alive.current && gen === generation.current && ex) {
      // compared with the main example only when that one was drawn; the ones that draw nothing need no comparison
      // (not against the playground's: the main example is then not the opened use)
      const same = main && main.cell && !Object.keys(picksRef.current).length ? framesRef.current.filter((f) => ex.cases.some((c) => c.id === f.v.id) && f.status === 'ready' && f.cell
        && (() => { try { return runtime.compareCells(main.cell!, f.cell!, true).equal; } catch { return false; } })()) : [];
      // an Example that, on its own, draws nothing and gives no error (a class that hides it on a wide screen, or
      // props with which it renders nothing): counted with that, never shown as a case prune couldn't draw
      const hidden = framesRef.current.filter((f) => ex.cases.some((c) => c.id === f.v.id) && f.status === 'unavailable' && f.hidden);
      if (same.length || hidden.length) {
        const gone = new Set([...same, ...hidden].map((f) => f.v.id));
        for (const f of [...same, ...hidden]) if (f.cell) runtime.unmount(f.cell);
        ex.cases = ex.cases.filter((c) => !gone.has(c.id));
        ex.sameDrawn = (ex.sameDrawn || 0) + same.reduce((n, f) => n + (f.v.where?.length || 1), 0);
        ex.hidden = (ex.hidden || 0) + hidden.reduce((n, f) => n + (f.v.where?.length || 1), 0);
        setFrames((fs) => fs.filter((f) => !gone.has(f.v.id)));
        setExamplesKnown((n) => n + 1);
      }
    }
  };
  // A design prop whose cases all look the same (`loadingPosition` without `loading`, a colour without a
  // variant): the runtime finds, by what is seen, the prop that makes them differ,
  // drawing all of them again out of sight (a difference only the third shows is not lost) and keeping
  // the one with which they show most; then the cases are built again with it set. Never by name. A block
  // whose values are rows (the main prop crossed with the states) is read on its first column
  const revealSilent = async () => {
    const bySection = new Map<string, FrameState[]>();
    const firstCol = new Map<string, string>();
    for (const f of framesRef.current) {
      const p = f.v.place;
      const sec = p && p.section;
      if (f.status !== 'ready' || !f.cell || f.v.moment || !sec || !sec.startsWith('prop:')) continue;
      if (p!.row !== undefined) {
        const col = JSON.stringify(p!.col);
        if (!firstCol.has(sec)) firstCol.set(sec, col);
        if (firstCol.get(sec) !== col) continue;
      }
      bySection.set(sec, [...(bySection.get(sec) || []), f]);
    }
    let found = false;
    for (const [sec, fs] of bySection) {
      if (fs.length < 2 || !alive.current) continue;
      const same = fs.slice(1).every((f) => { try { return runtime.compareCells(fs[0].cell!, f.cell!, true).equal; } catch { return false; } });
      if (!same) continue;
      const body = bodies.current.get(fs[0].v.id);
      if (!body) continue;
      const out = document.createElement('div');
      out.style.cssText = 'position:absolute;left:0;top:0;visibility:hidden;pointer-events:none;';
      body.appendChild(out);
      try {
        const b = await runtime.revealWith(input.momentId, sec.slice('prop:'.length), fs.map((f) => f.v.id), { container: out, viewport: { width: input.viewport.width, height: input.viewport.height }, offset: { x: PAD, y: PAD } }, () => !alive.current);
        if (b) found = true;
      } catch { /* the cases stay as they are */ } finally { out.remove(); }
    }
    if (found && alive.current) { fitted.current = false; await buildAll(true); }
  };
  // Whether the app changes with the theme prune knows how to turn on (the .dark class on the case's document,
  // replica.ts; .light for the other): the main example drawn twice more, hidden, once with each class and the same
  // color-scheme (so nothing but the class differs: color-scheme alone changes only the browser's default colours, which
  // an app with no dark theme shows too; MUI's test app), compared by what is seen and by the root's background
  // the app's styles give. The same: the page says so at the end instead of a dark that looks like the light. Taken
    // down after
  const checkTheme = async () => {
    const main = framesRef.current.find((f) => f.v.id === 'base');
    if (!main || main.status !== 'ready' || !main.cell || Object.keys(picksRef.current).length) return;
    const body = bodies.current.get('base');
    if (!body) return;
    const out = document.createElement('div');
    out.style.cssText = 'position:absolute;left:0;top:0;visibility:hidden;pointer-events:none;';
    body.appendChild(out);
    const w = window as any;
    const cells: string[] = [];
    try {
      const place = { container: out, viewport: { width: input.viewport.width, height: input.viewport.height }, offset: { x: PAD, y: PAD } };
      // both waited for: when one is not drawn, the other is still taken down
      const both = await Promise.allSettled((['light', 'dark'] as const).map((theme) => runtime.mount(input.momentId, 'base', { settle: 150, isolated: true, place, theme })));
      const rs = both.flatMap((x) => (x.status === 'fulfilled' && x.value ? [x.value] : []));
      for (const r of rs) if (r.cell) cells.push(r.cell);
      // the errors that leave a case undrawn, as for any case (build): a warning the replica logs is not one
      const broken = cells.length < 2 || rs.some((r) => (r.errors || []).some((x: any) => x.kind === 'render' || x.kind === 'build'));
      if (!alive.current || broken) { if (w.__prune) w.__prune.themeCheck = { said: false, why: 'not drawn' }; return; }
      const now = framesRef.current.find((f) => f.v.id === 'base');
      if (!now || now.cell !== main.cell) return;
      const cmp = runtime.compareCells(cells[0], cells[1], true);
      const a = runtime.docColors(cells[0]), b2 = runtime.docColors(cells[1]);
      const same = !!cmp.equal && !!a && !!b2 && a.join() === b2.join();
      // for a measurement: what the check saw (window.__prune.themeCheck; kinds and colours only)
      if (w.__prune) w.__prune.themeCheck = { said: same, seenEqual: !!cmp.equal, first: cmp.first ? String(cmp.first[0] || '').slice(0, 160) : undefined, root: [a, b2] };
      setThemeSame(same);
      // the app has no dark prune can turn on: its cases stay in the theme they were captured in, whatever the
      // theme button says (Ant's Input addon and Button, MUI's Disabled, light on a dark ground). The
      // runtime keeps them so when it offers it (runtime.noTheme); the page's frames do in any case (caseGround)
      try { runtime.noTheme?.(input.momentId, same); } catch { /* the frames still take the app's ground */ }
    } catch { /* nothing said */ } finally { for (const c of cells) runtime.unmount(c); out.remove(); }
  };
  // Which of the playground's props change the drawing, by what the page drew (never by a prop's name): a block
  // whose values all look the same (its first column: the rest state of a grid with the states), an on/off or a slot
  // case that looks like the component at its defaults (a block's default case, all of whose design props are at their
  // default; an on/off case at its default value says nothing and is not read). A prop the page has no case for, or no
  // case to compare with, is not quiet. Read once the page settles (after revealSilent: a block it made differ is not
  // quiet)
  const looksQuiet = () => {
    const t0 = performance.now();
    const fs = framesRef.current.filter((f) => f.status === 'ready' && f.cell && !f.v.moment && f.v.place);
    const equal = (a: FrameState, b: FrameState) => { try { return !!runtime.compareCells(a.cell!, b.cell!, true).equal; } catch { return false; } };
    const restCol = (f: FrameState) => f.v.place!.row === undefined || (f.v.place!.col as { key?: string }).key === 'state.rest';
    // the component at its defaults: a block's case at its default value; with no default known (a type that doesn't say
    // it), any case of a block, one of which is at the default: an on/off case that looks like one of them changed
    // nothing (that it looks like another value of another prop instead is a coincidence the page does not chase)
    const blockCase = (f: FrameState) => f.v.place!.section.startsWith('prop:') && restCol(f) && !(f.v.place as Place).aside && !/ \+ /.test(f.v.label);
    const atDefault = fs.find((f) => blockCase(f) && f.v.place!.isDefault);
    const bases = atDefault ? [atDefault] : fs.filter(blockCase);
    const out = new Set<string>();
    // for a measurement: what was read of each prop (window.__prune.playLooks)
    const seen: Record<string, string> = {};
    for (const c of playRef.current) {
      if (c.kind === 'values') {
        const block = fs.filter((f) => f.v.place!.section === 'prop:' + c.prop && restCol(f));
        if (block.length < 2) { seen[c.prop] = 'no block'; continue; }
        const same = block.slice(1).every((f) => equal(block[0], f));
        seen[c.prop] = same ? 'same' : 'differs';
        if (same) out.add(c.prop);
      } else if (c.kind === 'flag' || c.kind === 'slot') {
        const f = fs.find((x) => x.v.id === (c.kind === 'flag' ? 'prop-' : 'node-') + c.prop);
        if (!f || !bases.length || f.v.place!.isDefault) { seen[c.prop] = !f ? 'no case' : !bases.length ? 'no defaults case' : 'case at its default'; continue; }
        const same = bases.some((b) => equal(b, f));
        seen[c.prop] = same ? 'same' : 'differs';
        if (same) out.add(c.prop);
      }
    }
    if (alive.current) setQuiet((q) => (q && JSON.stringify([...q].sort()) === JSON.stringify([...out].sort()) ? q : out));
    findAliases(fs, equal, restCol);
    const w = window as any;
    if (w.__prune) { w.__prune.playQuiet = [...out]; w.__prune.playLooks = { bases: bases.map((b) => b.v.id), seen, ms: Math.round(performance.now() - t0) }; }
  };
  // Two props' sections that show the same thing (Ant's Button had «IconPosition» and «IconPlacement»,
  // one an old name of the other): the same values, in the same order, and each value's case drawn the same in both;
  // their cases must differ among themselves (two props that change nothing look alike too, and are not one prop). The
  // later one is not shown, the first says «also» its name. By what the page drew only
  const findAliases = (fs: FrameState[], equal: (a: FrameState, b: FrameState) => boolean, restCol: (f: FrameState) => boolean) => {
    const blocks = new Map<string, FrameState[]>();
    for (const f of fs) { const sec = f.v.place!.section; if (sec.startsWith('prop:') && restCol(f) && f.v.place!.row === undefined) blocks.set(sec, [...(blocks.get(sec) || []), f]); }
    const valuesOf = (b: FrameState[]) => b.map((f) => label(f.v.place!.col)).join('\u0000');
    const out = new Map<string, string>();
    const secs = [...blocks.keys()];
    for (let i = 0; i < secs.length; i++) {
      const a = blocks.get(secs[i])!;
      if (out.has(secs[i]) || a.length < 2 || a.slice(1).every((f) => equal(a[0], f))) continue;
      for (let j = i + 1; j < secs.length; j++) {
        const b = blocks.get(secs[j])!;
        if (out.has(secs[j]) || b.length !== a.length || valuesOf(a) !== valuesOf(b)) continue;
        if (a.every((f, k) => equal(f, b[k]))) out.set(secs[j], secs[i]);
      }
    }
    if (alive.current) setAliases((m) => (JSON.stringify([...m]) === JSON.stringify([...out]) ? m : out));
    const w = window as any;
    if (w.__prune) w.__prune.playAliases = Object.fromEntries(out);
  };
  useEffect(() => {
    const t0 = performance.now();
    // React may run this twice for one screen (development): only the run still current goes on
    let current = true;
    // measurements wait while the page is still settling (window.__prune.revealing): the types arriving and the
    // search for props that only show with another can build it again after its first build
    const w = window as any;
    if (w.__prune) w.__prune.revealing = true;
    (async () => {
      let pending = false;
      try { pending = !!(await runtime.discover(input.momentId)).pending; } catch { /* the cases from the capture alone */ }
      if (!alive.current || !current) return;
      setPropsNote(pending ? 'reading' : runtime.propsInfo(input.momentId)?.unread ? 'unread' : null);
      setTypesWhy(runtime.propsInfo(input.momentId)?.why || null);
      await buildAll(false);
      if (!current) return;
      onTiming?.(Math.round(performance.now() - t0));
      if (!pending) { await revealSilent(); if (alive.current && current) { looksQuiet(); await checkTheme(); } return; }
      const changed = await runtime.typedLater(input.momentId);
      if (!alive.current || !current) return;
      setPropsNote(runtime.propsInfo(input.momentId)?.unread ? 'unread' : null);
      setTypesWhy(runtime.propsInfo(input.momentId)?.why || null);
      // with the types, the Examples are grouped again (a design prop known only now separates uses)
      // (grouped first and then built with the rest, so the old ones never show half rebuilt)
      if (changed === 'cases') { fitted.current = false; if (examples.current && !examples.current.failed) { examples.current = null; await examplesOf(); } await buildAll(true); }
      else if (changed === 'notes') { runtime.variants(input.momentId, 'stageA'); setOmitted(runtime.propsInfo(input.momentId)?.omitted || []); }
      if (alive.current && current) await revealSilent();
      if (alive.current && current) looksQuiet();
      if (alive.current && current) await checkTheme();
    })().finally(() => { if (current && w.__prune) w.__prune.revealing = false; if (current && alive.current) setSettling(false); });
    // a page closed (or opened again) while settling is not settling any more
    return () => { current = false; if (w.__prune) w.__prune.revealing = false; };
  }, [input.momentId]);

  // a stress test on or off on the selected case: rebuild that case with its tests
  const toggleTest = (id: string) => {
    const f = frames.find((x) => x.v.id === selected);
    if (!f || f.status === 'building') return;
    const order = testsRef.current.map((x) => x.id);
    // one width and one theme at a time; the rest add up
    const on = f.tests.includes(id) ? f.tests.filter((x) => x !== id) : [...f.tests.filter((x) => !(/^count-/.test(id) && /^count-/.test(x))), id].sort((a, b) => order.indexOf(a) - order.indexOf(b));
    if (f.cell) runtime.unmount(f.cell);
    setFrames((fs) => fs.map((x) => (x.v.id === f.v.id ? { ...x, tests: on, cell: undefined, status: 'building' } : x)));
    build(f.v, on);
  };

  // The window changed size with the page open: the page is laid out again at its width, and the cases that fill the
  // column (wider in the app than the room they got, then or now) are drawn again with the room there is. The others
  // keep their own width: nothing to draw. Once the width settles, not on every pixel of a drag, and once the page has
  // settled: its checks (the theme, the values that show nothing) compare cases already drawn. The drawing there is stays
  // in view until the new one is ready: a blank with a spinner looked like something was lost, right after a comment opens
  // the side panel
  const [, setSeenWidth] = useState(0);
  useEffect(() => {
    const vp = viewport.current;
    if (!vp || typeof ResizeObserver !== 'function') return;
    const ro = new ResizeObserver(() => flushSync(() => setSeenWidth(vp.clientWidth)));
    ro.observe(vp);
    return () => ro.disconnect();
  }, []);
  const roomOf = () => caseRoom(pageWidthOf(viewport.current ? viewport.current.clientWidth : 1100));
  const roomNow = roomOf();
  const drawnAtOther = (f: FrameState, room: number) => { const r = rooms.current.get(f.v.id); return f.status === 'ready' && !!r && r.had !== null && Math.min(r.had, r.room) !== Math.min(r.had, room); };
  useEffect(() => {
    const stale = (f: FrameState) => drawnAtOther(f, roomNow);
    if (settling || !frames.some(stale)) return;
    const wait = setTimeout(() => {
      const redo = framesRef.current.filter(stale);
      // after a redraw already going (the playground's content), as that one does: never two in one frame at once
      const before = redrawing.current, g = generation.current;
      redrawing.current = (async () => {
        await before;
        await pool(redo, async (x) => {
          // as it is when its turn comes: drawn by something else meanwhile (the playground, an earlier turn), or back at its width, it stays
          const f = framesRef.current.find((y) => y.v.id === x.v.id);
          if (g === generation.current && f && drawnAtOther(f, roomOf())) await build(f.v, f.tests, 0, true);
        });
      })();
    }, RESIZE_SETTLE_MS);
    return () => clearTimeout(wait);
  }, [roomNow, frames, settling]);

  // a control of the playground changed: only the main example is drawn again
  const pickPlay = (next: Record<string, number>, nextContent: Record<string, ContentPick> = contentRef.current) => {
    const contentChanged = JSON.stringify(nextContent) !== JSON.stringify(pageContent.current);
    picksRef.current = next;
    setPicks(next);
    contentRef.current = nextContent;
    setContent(nextContent);
    if (typing.current) { clearTimeout(typing.current); typing.current = null; }
    playGen.current++;
    const f = framesRef.current.find((x) => x.v.id === 'base');
    if (!f) return;
    if (f.cell) runtime.unmount(f.cell);
    setFrames((fs) => fs.map((x) => (x.v.id === 'base' ? { ...x, cell: undefined, status: 'building', reason: undefined } : x)));
    build(f.v, []);
    if (contentChanged) redrawWithContent(nextContent);
  };
  // the playground's text and icon go to every case made from the opened use, not only to the main example: those
  // cases are drawn again with it. Other uses of the component (their own
  // moment) and the .md's variants prune can't draw stay as they are
  const pageContent = useRef<Record<string, ContentPick>>({});
  const redrawWithContent = (nextContent: Record<string, ContentPick>) => {
    pageContent.current = nextContent;
    try { runtime.setPageContent(input.momentId, Object.keys(nextContent).length ? nextContent : null); } catch (e) { console.warn('[prune] the playground\'s content was not set on the page', e); return; }
    const cg = ++contentGen.current, g = generation.current;
    const redo = framesRef.current.filter((x) => x.v.id !== 'base' && !x.v.moment && !x.v.notDrawn);
    for (const x of redo) if (x.cell) runtime.unmount(x.cell);
    const ids = new Set(redo.map((x) => x.v.id));
    setFrames((fs) => fs.map((x) => (ids.has(x.v.id) ? { ...x, cell: undefined, status: 'building', reason: undefined } : x)));
    // one draw of the page's cases at a time: two at once mount the same case twice in its frame, and both fail (seen
    // on shadcn-admin's Button, a change of the slot's content then its text). The older one starts no more cases and
    // this one waits for those it has going
    const before = redrawing.current;
    redrawing.current = (async () => {
      await before;
      const fresh = () => cg === contentGen.current && g === generation.current;
      if (!fresh()) return;
      await pool(redo.map((x) => x.v), (v) => (fresh() ? build(v, []) : Promise.resolve()));
    })();
  };
  const onPick = (prop: string, index: number) => {
    const c = playControls.find((x) => x.prop === prop);
    const next = { ...picksRef.current };
    // back at the opened use's value (and not cleared by another pick): no pick
    if (c && index === c.current && !cleared.includes(prop)) delete next[prop]; else next[prop] = index;
    pickPlay(next);
  };
  // a text slot changed: drawn again at once, or after a short pause while the designer types
  const onContent = (prop: string, c: ContentPick, typed: boolean) => {
    const next = { ...contentRef.current, [prop]: c };
    if (!typed) { pickPlay(picksRef.current, next); return; }
    contentRef.current = next;
    setContent(next);
    if (typing.current) clearTimeout(typing.current);
    typing.current = setTimeout(() => { typing.current = null; pickPlay(picksRef.current, contentRef.current); }, 300);
  };
  // closing the page: the opened use is the app's again for anything else that draws it (in place, the screen's comments)
  useEffect(() => () => { if (typing.current) clearTimeout(typing.current); try { runtime.setPageText(input.momentId, null); } catch { /* gone with the page */ } try { runtime.setPageContent(input.momentId, null); } catch { /* gone with the page */ } }, []);
  // what the playground set, said the way the page names a prop's value (for a comment on the main example)
  const playText = () => [
    ...Object.entries(picksRef.current).map(([k, i]) => { const c = playControls.find((x) => x.prop === k); return !c ? k : i >= c.values.length ? `${k}: ${t('battery.play.iconOnly', { name: iconName(icons[i - c.values.length] || '') })}` : `${k}: ${optionLabel(c, c.values[i])}`; }),
    ...Object.entries(contentRef.current).map(([k, c]) => `${k}: ${contentLabel(c, icons)}`),
  ].join(', ');

  // every replica the page made, the one drawn just before closing too (in `shown`, not in the frames until React
  // draws the page again): one left open keeps the safety net on and the app's own writes stopped
  useEffect(() => () => {
    for (const c of new Set([...framesRef.current.map((f) => f.cell), ...shown.current.values()])) if (c) { try { runtime.unmount(c); } catch { /* the others still close */ } }
    // and the ones still mounting, which the page has no id of: their iframes left with the page
    runtime.closeDetached?.();
  }, []);

  const k = 1;
  // a section with a big case is shown smaller, all its cases at one zoom (layout.ts, sectionShrink); its «NN %»
  // after the title shows it at full size and back. The main example never is
  const sectionOf = (f: FrameState) => (f.v.place ? f.v.place.section : 'other');
  const vpNow = viewport.current ? viewport.current.clientWidth : 1100;
  // a case waiting to be drawn narrower takes its new width at once, cut there: at the old one the page showed it past the
  // column with a scrollbar, and hid a pin near its edge, until it was drawn. Not while the page settles: it waits, and the
  // cut would last. One wider than its room scrolls anyway
  const sizeOf = (f: FrameState) => {
    const r = rooms.current.get(f.v.id);
    return !settling && drawnAtOther(f, roomNow) && r && f.region && f.region.width <= r.room + 1 ? { ...f.size, width: Math.min(f.size.width, ceil4(roomNow + 2 * PAD)) } : f.size;
  };
  const scales = useMemo(() => {
    const by = new Map<string, { width: number; height: number }[]>();
    for (const f of frames) { const sec = sectionOf(f); if (sec !== 'reference') by.set(sec, [...(by.get(sec) || []), sizeOf(f)]); }
    const room = caseRoom(pageWidthOf(vpNow)) + 2 * BOX_PAD + 2 * PAD;
    return new Map([...by].map(([sec, sizes]) => [sec, sectionShrink(sizes, room)]));
  }, [frames, vpNow, settling]);
  const fitOf = (f: FrameState) => scales.get(sectionOf(f)) || 1;
  const scaleOf = (f: FrameState) => (whole.has(sectionOf(f)) ? 1 : fitOf(f));
  const toggleWhole = (sec: string) => setWhole((w) => { const n = new Set(w); if (n.has(sec)) n.delete(sec); else n.add(sec); return n; });
  const shownSize = (f: FrameState) => { const sc = scaleOf(f); const size = sizeOf(f); return sc === 1 ? size : { width: Math.round(size.width * sc), height: Math.round(size.height * sc) }; };
  const vpWidth = viewport.current ? viewport.current.clientWidth : 1100;
  // Every case stays on the sheet, and no note says which ones look like the reference (no
  // notes on cases; a hover with no design of its own is for the designer to see)
  const sheet = (all: FrameState[]) => {
    // the Examples' lines apart from the props' ones: a blank line between the two groups
    // the crosses of props the playground has are seen there; a missing variant's line asks the agent for it.
    // A line's name in words, as the sections say it (its data keeps the code's name for the request)
    const propLines = pageFooter(omitted, new Set(playControls.map((c) => c.prop))).map((l) => ({ ...l, ...(l.label ? { name: l.label } : {}), ...(l.ask ? { action: t('battery.askAgent') } : {}) })), exLines = [...docNote(doc && doc.failed, examples.current), ...typesNote(typesWhy, examples.current), ...exampleNotes(examples.current)];
    // the theme prune turned on changed nothing here: said in a designer's words, with no class name, and only
    // while the designer looks at the page in dark
    if (themeSame && viewingDark) { if (propLines.length && propLines.some((l) => l.name) && !propLines.some((l) => !l.name && l.text === '')) propLines.push({ text: '' }); propLines.push({ text: t('battery.left.noDarkTheme') }); }
    const footer = [...propLines, ...(propLines.length && exLines.length ? [''] : []), ...exLines];
    // a section that shows what another shows (findAliases) is left out; the first says «also» the other's name
    const shownFrames = all.filter((f) => !(f.v.place && aliases.has(f.v.place.section)));
    const alsoOf = new Map<string, string[]>();
    for (const [dup, of] of aliases) { const f = all.find((x) => x.v.place && x.v.place.section === dup); if (f) alsoOf.set(of, [...(alsoOf.get(of) || []), titleOf(f.v.place as Place)]); }
    // a case prune couldn't draw is never taller than the cases drawn in its row: its message fits their height (its 64 px minimum stretched a row of 40 px buttons)
    const rowKey = (f: FrameState) => (f.v.place ? f.v.place.section + '\u0000' + (f.v.place.row ?? '') : '');
    const rowTall = new Map<string, number>();
    for (const f of shownFrames) if (f.status !== 'unavailable' && f.v.place) rowTall.set(rowKey(f), Math.max(rowTall.get(rowKey(f)) || 0, shownSize(f).height));
    const items = shownFrames.map((f) => {
      const p = f.v.place || { section: 'other', title: { key: 'battery.reference' }, col: { text: caseName(f.v) } };
      // "default" next to the default value, unless the value is already called that
      const isDefault = p.isDefault && (p.row ?? p.col.text) !== 'default';
      const colLabel = isDefault && !p.row ? t('battery.valueDefault', { value: label(p.col) }) : label(p.col);
      // a documentation page: the component as it is in the app right under its
      // name, with no title or label; then one section per property. The designs found in the app go in a
      // section with no title of their own, each named by what it changes
      const main = p.section === 'reference';
      const fit = fitOf(f), sc = scaleOf(f);
      const aside = (p as Place).aside;
      const also = alsoOf.get(p.section);
      const asideText = [aside ? t(aside.key as Key, varsOf(aside.vars, true)) : '', also ? t('battery.alsoNamed', { name: list(also) }) : ''].filter(Boolean).join(' · ');
      const own = shownSize(f), tall = rowTall.get(rowKey(f));
      const size = f.status === 'unavailable' && tall && own.height > tall ? { width: own.width, height: Math.max(40, tall) } : own;
      return { id: f.v.id, size, ...(fit < 1 ? { sectionNote: t('battery.shrunkNote', { percent: Math.round(sc * 100) }) } : {}), ...(asideText ? { sectionAside: asideText } : {}), section: p.section, sectionLabel: main ? '' : upperFirst(titleOf(p as Place)), row: p.row == null ? null : valueText(p.row), col: (p.col as { id?: string }).id || label(p.col), colLabel, isDefault, note: f.tests.length > 0 };
    });
    return { items, footer };
  };
  // the .md's sections by the names the page shows: a capital first, as every section's («variant»
  // under «Variant»); one named like a section of the page's own says it is the documentation's, and a second of the same
  // name is numbered
  const docTitles = (items: { section: string; sectionLabel: string }[]): Map<string, string> => {
    const out = new Map<string, string>();
    const ids = new Set((doc ? doc.sections : []).map((x) => x.id));
    const lower = (x: string) => x.toLocaleLowerCase(locale());
    const own = new Set(items.filter((i) => !ids.has(i.section) && i.sectionLabel).map((i) => lower(i.sectionLabel)));
    const seen = new Map<string, number>();
    for (const x of doc ? doc.sections : []) {
      if (!x.title) { out.set(x.id, ''); continue; }
      const title = upperFirst(x.title), k = lower(title);
      const n = (seen.get(k) || 0) + 1;
      seen.set(k, n);
      out.set(x.id, n > 1 ? t('battery.sectionNumbered', { title, n }) : own.has(k) ? t('battery.docSectionSame', { title }) : title);
    }
    return out;
  };
  const docTitleSet = useRef<Set<string>>(new Set());
  const grid = (all: FrameState[], maxWidth: number, kk: number) => {
    const sh = sheet(all);
    // the .md's description and sections, as tall as their text at the column's width
    const descriptionHeight = doc && doc.description ? docTextHeight(doc.description, maxWidth - 80, proseWidth) : 0;
    const titles = docTitles(sh.items);
    docTitleSet.current = new Set([...titles.values()].filter(Boolean));
    const docSections = (doc ? doc.sections : []).map((x) => ({ id: x.id, title: titles.get(x.id) ?? x.title, height: (w: number) => docTextHeight(x.text, w, proseWidth) }));
    // the «Show N more» under the playground's controls takes a cell of its grid
    const playCells = playCount(playShown, icons) + (playParts.more.length ? 1 : 0);
    return layoutGrid(sh.items, maxWidth, kk, noteWidth, sh.footer, t('battery.default'), noteWidth, input.name, { description: true, add: true, descriptionHeight, doc: docSections, playground: (w) => playHeight(playCells, w) });
  };
  const pageWidth = pageWidthOf(vpWidth);
  // the playground's controls in view: those that change the drawing first, the others when «More» is open
  const playParts = playOrder(playControls, quiet, new Set([...Object.keys(picks), ...Object.keys(content)]));
  const playShown = playOpen ? [...playParts.first, ...playParts.more] : playParts.first;
  const layout = useMemo(() => grid(frames, pageWidth, k), [frames, vpWidth, settling, propsNote, typesWhy, omitted, doc, playControls, icons, themeSame, viewingDark, whole, quiet, playOpen, picks, content, aliases]);
  // a grid wider than the column scrolls sideways inside its section (its own scrollbar, or a sideways
  // wheel over it); everything of that grid moves together and is cut at the column's edges
  const [scrollX, setScrollX] = useState<Record<string, number>>({});
  const scrollRef = useRef(scrollX);
  scrollRef.current = scrollX;
  // move a grid to v (clamped); a comment box open on one of its cases closes
  const scrollTo = (bd: { section: string; right: number; clip: number; top: number; bottom: number }, v: number) => {
    const n = Math.round(Math.min(Math.max(0, v), bd.right - bd.clip));
    setScrollX((m) => ((m[bd.section] || 0) === n ? m : { ...m, [bd.section]: n }));
    setComposer((c) => { if (!c) return c; const f = layoutRef.current.frames.find((x) => x.id === c.frame); return f && f.y >= bd.top && f.y < bd.bottom ? null : c; });
  };
  const scrollToRef = useRef(scrollTo);
  scrollToRef.current = scrollTo;
  const bands = layout.bands || [];
  const bandOf = (y: number) => scrollingBandAt(bands, y);
  const sx = (y: number) => shiftAt(bands, scrollX, y);
  const clipOf = (x: number, w: number, y: number) => { const c = cutAt(bands, x, w, y); return c ? `inset(0 ${c.right}px 0 ${c.left}px)` : undefined; };
  const pageRef = useRef<HTMLDivElement>(null);
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  useEffect(() => {
    const vp = viewport.current;
    if (!vp) return;
    const onWheel = (e: WheelEvent) => {
      const dx = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX;
      if (!dx || Math.abs(dx) < Math.abs(e.shiftKey ? 0 : e.deltaY)) return;
      const page = pageRef.current;
      if (!page) return;
      const y = e.clientY - page.getBoundingClientRect().top;
      const bd = (layoutRef.current.bands || []).find((x) => y >= x.top && y < x.bottom + 24 && x.right > x.clip);
      if (!bd) return;
      scrollToRef.current(bd, (scrollRef.current[bd.section] || 0) + dx);
      e.preventDefault();
    };
    vp.addEventListener('wheel', onWheel, { passive: false });
    return () => vp.removeEventListener('wheel', onWheel);
  }, []);
  // a point of a scrolled grid (a comment pin) that is out of the visible part of its section
  const hiddenAt = (x: number, y: number) => outOfViewAt(bands, x, y);
  // what a band's edge fades over: its cases, in their own background (a section with cells: the cells; else the frames)
  const fadeBoxes = (bd: { top: number; gridBottom: number }) => {
    const inBand = (r: { y: number; height: number }) => r.y + r.height > bd.top && r.y < bd.gridBottom;
    const cs = layout.cells.filter(inBand);
    const bgOf = (id?: string) => (id ? frames.find((f) => f.v.id === id)?.v.background : null) || null;
    return cs.length ? cs.map((c) => ({ ...c, bg: bgOf(c.id) })) : layout.frames.filter(inBand).map((f) => ({ x: f.x, y: f.y, width: f.width, height: f.height, bg: bgOf(f.id) }));
  };
  const position = (id: string) => { const f = layout.frames.find((x) => x.id === id); return f ? { ...f, x: f.x - sx(f.y) } : null; };

  // What the designer reads stays put when the page above it changes height (the playground's controls coming into view
  // once judged, a case drawn taller, the Examples arriving): the first title at or below the top of
  // the view is kept where it was. Not at the page's top, where a page grows downward as it loads
  const laidOut = useRef<typeof layout | null>(null);
  useLayoutEffect(() => {
    const prev = laidOut.current;
    laidOut.current = layout;
    const vp = viewport.current;
    if (!prev || prev === layout || !vp || vp.scrollTop <= 0) return;
    const top = vp.scrollTop;
    const keyOf = (h: { kind: string; text: string; section?: string }) => h.kind + '|' + h.text + '|' + (h.section || '');
    const anchor = prev.headers.find((h) => (h.kind === 'section' || h.kind === 'footer' || h.kind === 'add') && h.y >= top);
    if (!anchor) return;
    const now = layout.headers.find((h) => keyOf(h) === keyOf(anchor));
    if (now && now.y !== anchor.y) vp.scrollTop = top + (now.y - anchor.y);
  }, [layout]);

  // a page opens at its top (again after its cases are rebuilt)
  useLayoutEffect(() => {
    if (fitted.current || !frames.length || frames.some((f) => f.status === 'building')) return;
    fitted.current = true;
    if (viewport.current) viewport.current.scrollTop = 0;
  }, [frames]);

  // one step back at a time, as on the app and on the canvas of cases: what is open on the page (a comment
  // box, a request box, a pin's card), then Comment, and the page only then
  const stepBack = () => {
    if (composer || ask || card) { setComposer(null); setAsk(null); setCard(null); focusCanvas(); }
    else if (tool === 'comment') setTool('select');
    else onClose();
  };
  // where what is written is kept: the page's comments, and each request apart
  const commentKeep = 'page:' + place;
  const askKeep = ask ? `ask:${place} ${ask.kind}${ask.missing ? ' ' + JSON.stringify(ask.missing) : ''}` : '';
  /** something is written: a click elsewhere does not close its box */
  const writing = () => (!!composer && drafts.has(commentKeep)) || (!!ask && drafts.has(askKeep));

  // keyboard: tools, close (the host replays keys inside the shadow root only)
  useEffect(() => {
    const el = host.root;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      // the page is modal: Tab goes round inside prune (a menu that handles it, closing, did already)
      if (e.key === 'Tab' && !e.defaultPrevented && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const to = nextStop(host.shadow, e.shiftKey);
        if (to) { e.preventDefault(); goTo(to); }
        return;
      }
      // typing in a field of prune's own; a field of the app behind has no say (takeStrayKeys)
      if (target && host.root.contains(target) && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      const mod = e.metaKey || e.ctrlKey;
      if (e.key === 'Escape') { stepBack(); e.preventDefault(); }
      else if (!mod && (e.key === 'v' || e.key === 'V')) setTool('select');

      else if (!mod && (e.key === 'c' || e.key === 'C')) setTool('comment');

    };
    // While the battery is open the app is behind it: if focus fell to the app's <body> (a modal of the
    // app moved it) or to something of the app (it takes the focus by itself), the key belongs to prune. Take it
    // back and handle it here; Enter or a letter never reaches what is behind. The browser's own shortcuts go on.
    const letGo = takeStrayKeys(() => el, (e) => { focusCanvas(); onKey(e); });
    el.addEventListener('keydown', onKey);
    return () => { el.removeEventListener('keydown', onKey); letGo(); };
  }, [composer, ask, card, tool, onClose, host]);

  // focus the canvas, again a moment later if the app's focus handling moved it away
  useEffect(() => {
    focusCanvas();
    const timers = [50, 250].map((ms) => window.setTimeout(() => { if (document.activeElement === document.body) focusCanvas(); }, ms));
    return () => timers.forEach(clearTimeout);
  }, []);

  /** while something is written, a press on what takes no focus of its own leaves the focus in the box */
  const keepFocus = (e: React.MouseEvent) => { if (writing() && !(e.target as HTMLElement).closest('textarea, input, button, a, [role=menuitem]')) e.preventDefault(); };
  const onPointerDown = (e: React.PointerEvent) => {
    // clicking a frame or the canvas must not drop the focus to the app's <body> (keys would go to the app)
    if (!writing() && !(e.target as HTMLElement).closest('textarea, input, button, [role=menuitem]')) focusCanvas();
    // a press inside the composer is the composer's own (its «Add comment», its text): it must not close it before the click
    if (!(e.target as HTMLElement).closest('[data-frame], [data-tests], [data-composer]') && !writing()) setComposer(null);
    if (!(e.target as HTMLElement).closest('[data-page-card], [data-page-pin]')) setCard(null);
  };

  // what is under the pointer inside a frame: outlined with its name, like the gate on the app
  const pointInFrame = (f: FrameState, e: React.MouseEvent) => {
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
    // a case shown smaller: the pointer is read back at the case's own size
    const sc = scaleOf(f), lx = (e.clientX - box.left) / sc, ly = (e.clientY - box.top) / sc;
    return { lx, ly, ix: f.region!.x - PAD + lx, iy: f.region!.y - PAD + ly };
  };
  const onFrameMove = (f: FrameState, e: React.MouseEvent) => {
    if (tool !== 'select' || f.status !== 'ready' || !f.cell || !f.region) { if (inner) setInner(null); return; }
    const p = pointInFrame(f, e);
    const hit = runtime.componentAt(f.cell, p.ix, p.iy, SKIP);
    if (!hit) { if (inner) setInner(null); return; }
    if (inner && inner.frame === f.v.id && (inner.path === hit.path || inner.from === hit.path)) return;
    setInner({ frame: f.v.id, ...hit, from: hit.path });
    // then the one the gate would pick there: the app's component before a library's of the same name
    if (!runtime.componentPick) { picking.current = null; return; }
    const key = f.v.id + '|' + hit.path;
    const pending: Promise<Picked | null> = runtime.componentPick(f.cell, p.ix, p.iy, SKIP).catch(() => null);
    picking.current = { key, pick: pending };
    void pending.then((pick) => {
      if (pick && pick.path !== hit.path) setInner((cur) => (cur && cur.frame === f.v.id && cur.from === hit.path ? { frame: f.v.id, ...pick, from: hit.path } : cur));
    });
  };
  const onFrameDoubleClick = async () => {
    if (!inner || !onGoTo) return;
    // a double click before the pick came back (it reads the components' files): it waits for it
    let target = inner;
    const pend = picking.current;
    if (pend && pend.key === inner.frame + '|' + (inner.from || inner.path)) {
      const pick = await pend.pick;
      // the page was closed while it waited: going into a component now would open it again
      if (!alive.current) return;
      if (pick) target = { frame: inner.frame, ...pick, from: inner.from };
    }
    if (target.isRoot) return;
    const f = frames.find((x) => x.v.id === target.frame);
    const fiber = runtime.originalAt((f && f.v.moment) || input.momentId, target.path);
    if (fiber) onGoTo(fiber, target.name);
  };

  const onFrameClick = (f: FrameState, e: React.MouseEvent) => {
    setSelected(f.v.id);
    if (tool !== 'comment' || f.status !== 'ready' || !f.cell || !f.region) return;
    // a case shown smaller takes comments like any case: the spot is kept at the case's own size
    const { lx, ly, ix, iy } = pointInFrame(f, e);
    const cell = runtime.cell(f.cell);
    // closed an instant ago, its new drawing not on the page yet
    if (!cell) return;
    const target = describeTarget(cell, ix, iy, input);
    setAsk(null); setComposer({ frame: f.v.id, x: lx, y: ly, target });
  };

  const addComment = (text: string) => {
    if (!composer) return;
    const f = frames.find((x) => x.v.id === composer.frame)!;
    const c = commentsStore.add({
      momentId: input.momentId, place, component: input.name, file: input.file, chain: composer.target.chain,
      // a case from the .md: the server says which .md it is
      ...(/^md-\d+$/.test(f.v.id) ? { defFile: input.defFile || null } : {}),
      selector: composer.target.selector, caseId: f.v.id + (f.tests.length ? '+' + f.tests.join('+') : ''),
      caseLabel: f.tests.length ? t('battery.caseWithTests', { case: caseName(f.v), tests: list(f.tests.map((id) => tests.find((x) => x.id === id)).filter(Boolean).map((x) => testName(x!))) }) : caseName(f.v),
      change: [f.v.id === 'base' ? (Object.keys(picksRef.current).length || Object.keys(contentRef.current).length ? 'playground: ' + playText() : '') : f.v.label,
        ...(f.v.id !== 'base' && !f.v.moment && Object.keys(pageContent.current).length ? ['playground content: ' + Object.entries(pageContent.current).map(([k, c]) => `${k}: ${contentLabel(c, icons)}`).join(', ')] : []), ...f.tests.map((id) => tests.find((x) => x.id === id)?.label || id)].filter(Boolean).join(' + '),
      frame: f.v.id, x: composer.x, y: composer.y, ...(composer.target.spot ? { spot: composer.target.spot } : {}), text,
    });
    setActiveComment(c.id);
    setComposer(null);
    focusCanvas();
  };

  const askTitle = (kind: NonNullable<typeof ask>['kind']): Key => (kind === 'description' ? 'battery.askDescription' : kind === 'variant' ? 'battery.askVariant' : kind === 'document' ? 'battery.askDocument' : 'battery.askSection');
  // a request for the component's .md: it reaches the agent like any comment, with no pin on a case
  const askAgent = (text: string) => {
    if (!ask) return;
    // a missing variant of the page's last lines: which one, from its data (prop and value), not from the translated text
    const missing = ask.missing ? ` It is missing on the page: ${ask.missing.prop}${ask.missing.values && ask.missing.values.length ? ` = ${ask.missing.values.join(', ')}` : ''}.` : '';
    // said as the agent's tools say it (server/mcp.mjs, docAsk): «as a variant with its props»
    const what = ask.kind === 'description' ? "Write what this component is for, in its .md (the page's description)."
      : ask.kind === 'variant' ? "Add this variant to the component's code, then document it in its .md as a variant with its props, so the page shows it." + missing
      // in the code already, and the page had no room for it (a full page, a cross it doesn't make): documented only
      : ask.kind === 'document' ? "This variant is already in the component's code; the page had no room to show it. Document it in the component's .md as a variant with its props, so the page shows it. Do not add it to the code." + missing
      : "Add this section of text to the component's .md, so the page shows it.";
    commentsStore.add({ momentId: input.momentId, place, component: input.name, file: input.file, defFile: input.defFile || null, chain: input.chain, selector: '', caseId: ask.kind,
      caseLabel: t(askTitle(ask.kind), { name: input.name }),
      change: what, frame: 'ask:' + ask.kind, x: 0, y: 0, text });
    setAsk(null);
    focusCanvas();
  };
  // the app's page background, behind prune: what every case is drawn on
  const appBackground = useMemo(() => {
    const opaque = (c: string) => c && !/^(transparent|rgba\(\s*0,\s*0,\s*0,\s*0\s*\))$/.test(c);
    try {
      const b = getComputedStyle(document.body).backgroundColor, h = getComputedStyle(document.documentElement).backgroundColor;
      return opaque(b) ? b : opaque(h) ? h : 'white';
    } catch { return 'white'; }
  }, [theme]);
  // the page's «Dark theme» turned on a theme the app was not captured in: the cases take that theme's background
  // (runtime.caseBackground), so the frames and boxes around them take it too, once the cases are drawn again
  const [themeBackground, setThemeBackground] = useState<string | null>(null);
  // read again when the theme changes, when cases are drawn and when the page settles: a slow page draws them late
  const drawnCount = frames.filter((f) => f.status === 'ready').length;
  useEffect(() => {
    setThemeBackground(runtime.caseBackground?.() ?? null);
    // an app with no dark prune can turn on, with «Dark theme» on one it was not captured in: until the runtime
    // keeps such cases in the app's theme (runtime.noTheme), each case's document takes the app's ground here, as a
    // .md variant takes its own (Ant's Button drawn on rgb(17, 17, 17) inside white cells)
    if (!themeSame || !theme || runtime.noTheme) return;
    for (const f of framesRef.current) {
      if (!f.cell || f.v.background) continue;
      const d = runtime.cell(f.cell)?.iframe?.contentDocument as Document | undefined;
      if (d && d.body) d.body.style.setProperty('background', appBackground, 'important');
    }
  }, [theme, runtime, settling, drawnCount, themeSame, appBackground]);
  // an app with no dark prune can turn on (the theme check, themeSame): its ground as captured, never the dark one
  const caseGround = themeSame ? appBackground : themeBackground || appBackground;
  // the lowest a box opened on the page may reach, in the page's coordinates: 8 px above the dock
    // (a case's comment box covered the dock); null when the dock or the page is not there
  const dockLimit = (): number | null => {
    const dock = screen.current?.querySelector('[data-page-dock]') as HTMLElement | null, pg = pageRef.current;
    if (!dock || !pg) return null;
    return Math.round(dock.getBoundingClientRect().top - pg.getBoundingClientRect().top - 8);
  };
  // A case said in words for the comment box (it showed the code's chain, «Button › MuiButtonRoot ›
  // ButtonBase…»), as the app's screen says a spot short: «Variant: default · Hover», «Full width: On», the main example
  // by the component's name
  const caseWords = (f: FrameState): string => {
    const p = f.v.place;
    if (!p || p.section === 'reference') return input.name;
    const parts = [p.row != null ? valueText(p.row) : '', label(p.col)].filter(Boolean).join(' · ');
    if (p.col.prop) return parts;
    const title = upperFirst(titleOf(p));
    return title ? (parts ? `${title}: ${parts}` : title) : parts || caseName(f.v);
  };
  // page coordinates: the page scrolls, nothing is zoomed
  const toScreen = (x: number, y: number) => ({ x: Math.round(x), y: Math.round(y) });
  // where a comment's pin is on the page, or null when its case is not shown (or scrolled out of its grid)
  // A case drawn again at another width moves what the comment is on: the pin stays on that element; with no element to
  // find (a comment read back from the server), at its spot, inside the case
  type Spot = { frame: string; x: number; y: number; selector: string; spot?: Target['spot'] };
  const placeIn = (c: Spot) => {
    const fb = position(c.frame);
    if (!fb) return null;
    const cf = frames.find((x) => x.v.id === c.frame);
    const sc = cf ? scaleOf(cf) : 1;
    const on = cf && cf.cell && cf.region && c.spot ? spotIn(runtime.cell(cf.cell), c.selector, c.spot) : null;
    const spot = on ? { x: on.x - cf!.region!.x + PAD, y: on.y - cf!.region!.y + PAD } : cf && cf.status === 'ready' ? { x: Math.min(c.x, cf.size.width), y: Math.min(c.y, cf.size.height) } : c;
    // never past the case as the page shows it (drawn narrower in a moment)
    const at = { x: cf && cf.status === 'ready' ? Math.min(spot.x, sizeOf(cf).width) : spot.x, y: spot.y };
    const p = toScreen(fb.x + at.x * sc, fb.y + at.y * sc);
    return { ...p, row: fb.y };
  };
  const pinAt = (c: Spot) => { const p = placeIn(c); return !p || hiddenAt(p.x, p.row) ? null : p; };
  // what is in view of the page, across: a window narrower than the page shows a part of it
  const acrossView = () => {
    const vp = viewport.current, pg = pageRef.current;
    if (!vp) return { left: 0, right: layout.width };
    const from = vp.scrollLeft - (pg ? pg.offsetLeft : 0);
    return { left: Math.max(0, from), right: Math.min(layout.width, from + vp.clientWidth) };
  };
  // a box beside a spot: after it, else before it, and never past what is in view
  const besideIn = (after: number, before: number, w: number) => { const v = acrossView(); return beside(after, before, w, v.left + 8, v.right - 8); };
  const cardOne = card && !pinsOff ? comments.find((c) => c.id === card) || null : null;
  const cardAt = cardOne ? pinAt(cardOne) : null;
  const withPanel = comments.length > 0 || undoing;
  // the page's sections on the bar, to go to one, and the one in view
  const drawnHeads = layout.headers.filter((hd) => hd.kind === 'section').map((hd, i) => ({ id: i + ':' + hd.text, text: hd.text, y: hd.y, pending: false }));
  // the Examples keep their place on the bar while the app's code is read (the bar grew a section at
  // the end of the load): shown, not a link, before the .md's sections, where they will go
  const examplesTitle = t('battery.examples');
  // (until the Examples are drawn, or known to be none: examplesKnown re-renders when they are read)
  const exWaiting = examplesKnown >= 0 && (!examples.current || examples.current.cases.length > 0) && !drawnHeads.some((h) => h.text === examplesTitle);
  const sectionHeads = !exWaiting ? drawnHeads : (() => {
    const at = drawnHeads.findIndex((h) => docTitleSet.current.has(h.text));
    const pend = { id: 'pending:examples', text: examplesTitle, y: Infinity, pending: true };
    return at >= 0 ? [...drawnHeads.slice(0, at), pend, ...drawnHeads.slice(at)] : [...drawnHeads, pend];
  })();
  const [scrollTop, setScrollTop] = useState(0);
  const scrollFrame = useRef<number | null>(null);
  const onViewScroll = () => {
    if (scrollFrame.current != null) return;
    scrollFrame.current = requestAnimationFrame(() => { scrollFrame.current = null; if (viewport.current) setScrollTop(viewport.current.scrollTop); });
  };
  useEffect(() => () => { if (scrollFrame.current != null) cancelAnimationFrame(scrollFrame.current); }, []);
  // a section is in view once its title is in the top third of the page; at the page's end, the last one
  const atEnd = viewport.current ? scrollTop + viewport.current.clientHeight >= viewport.current.scrollHeight - 4 : false;
  const inView = atEnd && drawnHeads.length ? drawnHeads[drawnHeads.length - 1] : [...drawnHeads].reverse().find((x) => x.y <= scrollTop + (viewport.current ? viewport.current.clientHeight / 3 : 48));
  const goToSection = (id: string) => {
    const x = sectionHeads.find((h) => h.id === id);
    const vp = viewport.current;
    if (!x || !vp) return;
    const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    vp.scrollTo({ top: Math.max(0, x.y - 24), behavior: still ? 'auto' : 'smooth' });
  };

  return (
    <>
    {/* a click outside goes one step back, and closes nothing while something is written */}
    <div ref={backdrop} className={b.backdrop} data-prune-backdrop="" onMouseDown={keepFocus} onClick={() => { if (!writing()) stepBack(); }} />
    <div ref={screen} className={b.screen} onMouseDown={keepFocus} data-prune-battery="" data-panel={withPanel || undefined} role="dialog" aria-modal="true" aria-label={input.name}>
      <TopBar name={input.name} file={input.file || undefined} onClose={onClose} esc={tool === 'select' && !composer && !ask && !card} sections={sectionHeads} active={inView ? inView.id : null} onSection={goToSection} />
      {/* the page scrolls inside; the dock stays put over it */}
      <div className={b.view}>
      {settling && <div className={b.loadingNote} role="status" data-page-loading=""><span className={b.spinner} aria-hidden="true" />{t('battery.loadingRest')}</div>}
      <div ref={viewport} className={b.viewport} data-tool={tool} data-examples={examplesKnown ? 'known' : undefined} tabIndex={-1}
        onPointerDown={onPointerDown} onScroll={onViewScroll}>
        {/* a documentation page: read at 100 %, scrolled like any page, in a centred column */}
        <div ref={pageRef} className={b.page} style={{ width: layout.width, height: layout.height }}>
        <div className={b.layer}>
          {/* the cases show the app's own background: each cell takes it whole, so there is one box, not a
              box of the app's colour inside a box of prune's. Only the main example keeps a box of its own */}
          {layout.boxes.filter((bx) => bx.section === 'reference').map((bx) => <div key={'box-' + bx.section} className={b.box} style={{ left: bx.x, top: bx.y, width: bx.width, height: bx.height, background: caseGround }} />)}
          {layout.cells.map((c, i) => { const x = c.x - sx(c.y); const bg = c.id ? frames.find((f) => f.v.id === c.id)?.v.background : null; return <div key={'cell-' + i} className={b.cell} style={{ left: x - 1, top: c.y - 1, width: c.width + 1, height: c.height + 1, background: bg || caseGround, clipPath: clipOf(x - 1, c.width + 1, c.y - 1) }} />; })}
          {/* in a fixed DOM order (by id): frames are placed by position, and moving a frame in the DOM
              would reload its iframe blank (a rebuild that reorders the cases) */}
          {[...frames].sort((a, b) => (a.v.id < b.v.id ? -1 : a.v.id > b.v.id ? 1 : 0)).map((f) => {
            const p = position(f.v.id);
            const parked = !p;
            const sc = scaleOf(f);
            // as the layout placed it (a case prune couldn't draw may be lower than its own size: its row's height)
            const style = parked ? { left: -100000, top: 0, width: f.size.width, height: f.size.height, visibility: 'hidden' as const } : { left: p!.x, top: p!.y, width: p!.width, height: p!.height, clipPath: clipOf(p!.x, p!.width, p!.y) };
            return (
              <div key={f.v.id} className={b.frame} style={style} data-frame={f.v.id} data-parked={parked || undefined} data-state={f.status} data-shrunk={sc < 1 || undefined} data-selected={selected === f.v.id || undefined}
                data-hover={hover === f.v.id || undefined} onMouseEnter={() => setHover(f.v.id)} onMouseLeave={() => { setHover(null); setInner(null); }}
                onMouseMove={(e) => onFrameMove(f, e)} onDoubleClick={onFrameDoubleClick} onClick={(e) => onFrameClick(f, e)}>
                <div className={b.frameBody} ref={(el) => { if (el) bodies.current.set(f.v.id, el); }}
                  style={sc < 1 ? { overflow: 'hidden', right: 'auto', bottom: 'auto', width: sizeOf(f).width, height: f.size.height, transform: `scale(${sc})`, transformOrigin: '0 0' } : { overflow: 'hidden' }} />
                {/* frames are pictures of the component: the canvas takes the pointer, not the replica */}
                <div style={{ position: 'absolute', inset: 0 }} />
                {f.status === 'building' && <div className={b.frameState}><span className={b.spinner} aria-label={t('battery.building')} /></div>}
                {f.status === 'unavailable' && <div className={b.frameState}>{f.reason ? t(f.reason) : f.v.notDrawn ? t(f.v.notDrawn.key as Key, f.v.notDrawn.vars) : t('battery.cellNotBuilt')}</div>}
              </div>
            );
          })}
        </div>
        <div className={b.overlay}>
          {layout.headers.map((hd, i) => {
            const p = toScreen(hd.x, hd.y);
            if (hd.kind === 'description' && doc && doc.description) return <DocText key={i} text={doc.description} className={b.docText} style={{ left: p.x, top: p.y, width: hd.width }} />;
            if (hd.kind === 'prose') { const x = doc && doc.sections.find((d) => d.id === hd.text); return x ? <DocText key={i} text={x.text} className={b.docText} style={{ left: p.x, top: p.y, width: hd.width }} /> : null; }
            if (hd.kind === 'playground') return (
              <Playground key={i} controls={playShown} more={playParts.more.length} open={playOpen} onOpen={setPlayOpen} picks={picks} cleared={cleared} content={content} icons={icons} style={{ left: p.x, top: p.y, width: hd.width, height: playHeight(playCount(playShown, icons) + (playParts.more.length ? 1 : 0), hd.width - 2 * BOX_PAD) + BOX_PAD }}
                onPick={onPick} onContent={onContent} onReset={() => pickPlay({}, {})} />
            );
            if (hd.kind === 'description') return (
              <button key={i} type="button" className={b.describe} style={{ left: p.x, top: p.y, width: hd.width }}
                onClick={() => { setComposer(null); setAsk({ kind: 'description', x: p.x, y: p.y + 56, above: p.y - 8 }); }}>{t('battery.describe')}</button>
            );
            if (hd.kind === 'add') return (
              <div key={i} className={b.adds} style={{ left: p.x, top: p.y }}>
                {/* one «+» that asks the agent for what the code can't say: a variant or a section of text */}
                <Menu align="start" side="bottom" label={t('battery.add')}
                  trigger={<Button variant="secondary" size="md" aria-label={t('battery.add')}><Plus aria-hidden="true" /></Button>}
                  items={[
                    { id: 'variant', label: t('battery.addVariant'), onSelect: () => { setComposer(null); setAsk({ kind: 'variant', x: p.x, y: p.y + 44, above: p.y - 8 }); } },
                    { id: 'section', label: t('battery.addSection'), onSelect: () => { setComposer(null); setAsk({ kind: 'section', x: p.x, y: p.y + 44, above: p.y - 8 }); } },
                  ]} />
              </div>
            );
            if (hd.kind === 'col') { const x = p.x - sx(hd.y), w = Math.max(40, hd.width); return (
              <div key={i} className={b.gridHeader} data-kind="col" title={hd.text} style={{ left: x, top: p.y, width: w, clipPath: clipOf(x, w, hd.y) }}>
                <span className={b.frameTitleText}>{hd.text}</span>
              </div>
            ); }
            const hx = p.x;
            return (
              <div key={i} className={b.gridHeader} data-kind={hd.kind} style={{ left: hx, top: p.y, ...(hd.kind === 'row' ? { width: hd.width } : { maxWidth: hd.kind === 'footer' ? hd.width : Math.max(40, hd.width + 24) }) }}>
                {hd.name && <span className={b.footName} style={{ width: hd.nameWidth }}>{hd.name}</span>}
                {/* the request is beside the reason, not inside its clipped text: its focus ring is never cut */}
                <span className={b.frameTitleText}>{hd.text}</span>
                {hd.ask && hd.action && (
                  <button type="button" className={b.footAsk} data-ask=""
                    onClick={(e) => {
                      const r = e.currentTarget.getBoundingClientRect(), pg = pageRef.current?.getBoundingClientRect();
                      // under the line, or above it when the page ends before the box would (the last lines sit at its end)
                      const below = pg ? Math.round(r.bottom - pg.top + 8) : p.y + 28, above = pg ? Math.round(r.top - pg.top - 8 - ASK_H) : p.y - ASK_H;
                      // a variant in the code the page had no room for is asked to be documented, not made
                      setComposer(null); setAsk({ kind: hd.ask!.inCode ? 'document' : 'variant', x: Math.max(0, Math.min(pg ? Math.round(r.left - pg.left) : p.x, acrossView().right - ASK_W - 16)), y: below + ASK_H > layout.height && above > 0 ? above : below, above: above + ASK_H, missing: { prop: hd.ask!.prop, ...(hd.ask!.values ? { values: hd.ask!.values } : {}) } });
                    }}>{hd.action}</button>
                )}
                {hd.isDefault && hd.kind === 'row' && <span className={b.frameMeta}>{t('battery.default')}</span>}
                {/* what the section's cases all have on, small beside its title */}
                {hd.aside && <span className={b.sectionAside}>{hd.aside}</span>}
                {/* a section shown smaller says by how much, so a size is never read wrong; a click shows it at full size and back */}
                {hd.note && hd.section && (() => { const full = whole.has(hd.section); return (
                  <button type="button" className={b.sectionNote} aria-pressed={full} aria-label={`${hd.note}, ${t('battery.showFull')}`}
                    onClick={() => toggleWhole(hd.section!)}>{hd.note}</button>
                ); })()}
              </div>
            );
          })}
          {layout.frames.map((fb) => {
            const f = frames.find((x) => x.v.id === fb.id)!;
            if (!f.tests.length) return null;
            const p = toScreen(fb.x - sx(fb.y), fb.y + fb.height);
            return (
              <div key={'n' + fb.id} className={b.frameNote} style={{ left: p.x, top: p.y + 6, maxWidth: Math.max(80, fb.width + 40), clipPath: clipOf(p.x, Math.max(80, fb.width + 40), fb.y) }}>
                {list(f.tests.map((id) => tests.find((x) => x.id === id)).filter(Boolean).map((x) => testName(x!)))}
              </div>
            );
          })}
          {inner && (() => {
            const fb = position(inner.frame);
            const f = frames.find((x) => x.v.id === inner.frame);
            if (!fb || !f || !f.region) return null;
            const sc = scaleOf(f);
            const p = toScreen(fb.x + (inner.rect.x - (f.region.x - PAD)) * sc, fb.y + (inner.rect.y - (f.region.y - PAD)) * sc);
            const w = Math.round(inner.rect.width * sc), h = Math.round(inner.rect.height * sc);
            return (
              <>
                <div className={b.target} style={{ left: p.x - 1, top: p.y - 1, width: w + 2, height: h + 2 }} />
                <div className={b.targetLabel} style={{ left: p.x - 1, top: Math.max(0, p.y - 28) }}>
                  {inner.name}{!inner.isRoot && onGoTo && <span className={b.targetHint}>{t('battery.goInto')}</span>}
                </div>
              </>
            );
          })()}
          {bands.filter((bd) => bd.right > bd.clip).map((bd) => {
            // a grid that goes on past the column: its edges fade where there is more to see, and a rail of
            // its own under it (always drawn: the system's scrollbars may be hidden)
            const v = sx(bd.top), range = bd.right - bd.clip, track = bd.clip - bd.start;
            const thumb = Math.max(32, Math.round(track * track / (bd.right - bd.start))), at = range ? Math.round((track - thumb) * v / range) : 0;
            return (
              <div key={'hs-' + bd.section}>
                {edgeFades(bd, v, fadeBoxes(bd)).map((fd, i) => <div key={i} className={b.fade} data-side={fd.side} style={{ left: fd.x, top: fd.y, height: fd.height, ['--fade' as string]: fd.bg || caseGround }} />)}
                <div className={b.rail} data-hscroll={bd.section} data-band-top={bd.top} role="scrollbar" tabIndex={0} aria-orientation="horizontal" aria-label={bd.label || input.name}
                  aria-valuemin={0} aria-valuemax={range} aria-valuenow={v} style={{ left: bd.start, top: bd.gridBottom + 8, width: track }}
                  onKeyDown={(e) => {
                    const step = e.key === 'ArrowRight' ? 80 : e.key === 'ArrowLeft' ? -80 : e.key === 'PageDown' ? track : e.key === 'PageUp' ? -track : null;
                    if (step != null) scrollTo(bd, v + step);
                    else if (e.key === 'Home') scrollTo(bd, 0);
                    else if (e.key === 'End') scrollTo(bd, range);
                    else return;
                    e.preventDefault(); e.stopPropagation();
                  }}
                  onPointerDown={(e) => {
                    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
                    const px = e.clientX - box.left;
                    // on the handle: drag it; elsewhere on the rail: centre the handle there, then drag
                    const grab = px >= at && px <= at + thumb ? px - at : thumb / 2;
                    const move = (cx: number) => scrollTo(bd, ((cx - box.left - grab) / Math.max(1, track - thumb)) * range);
                    move(e.clientX);
                    // the rail keeps the pointer (prune's host stops pointer events before they reach the window)
                    const rail = e.currentTarget as HTMLElement;
                    const onMove = (m: PointerEvent) => move(m.clientX);
                    const onUp = () => { rail.removeEventListener('pointermove', onMove); for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) rail.removeEventListener(t, onUp); };
                    try { rail.setPointerCapture(e.pointerId); } catch { /* a synthetic event: no pointer to keep */ }
                    rail.addEventListener('pointermove', onMove);
                    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) rail.addEventListener(t, onUp);
                    e.preventDefault(); e.stopPropagation();
                  }}>
                  <div className={b.railThumb} style={{ left: at, width: thumb }} />
                </div>
              </div>
            );
          })}
          {!pinsOff && comments.map((c) => {
            const at = pinAt(c);
            if (!at) return null;
            // a click opens its card beside it, as on the app's screen
            return <span key={c.id} data-page-pin=""><CommentPin n={c.n} x={at.x} y={at.y} status={c.status === 'open' ? 'new' : c.status} active={activeComment === c.id} onClick={() => { setActiveComment(c.id); setCard((o) => (o === c.id ? null : c.id)); }} /></span>;
          })}
          {cardOne && cardAt && (
            <div className={b.pinCard} data-page-card="" role="dialog" aria-label={t('pin.label', { n: cardOne.n })} tabIndex={-1} ref={cardRef}
              style={{ left: besideIn(cardAt.x + 8, cardAt.x - 28 - 8 - PIN_CARD_W, PIN_CARD_W), top: Math.max(0, cardAt.y - 28) }}
              onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setCard(null); focusCanvas(); } }}>
              <CommentBody c={cardOne} where={cardOne.caseLabel} />
              <div className={b.pinCardActions}>
                <CommentActions c={cardOne} onDone={() => { void commentsStore.done(cardOne.id); }} onDelete={() => { setCard(null); deletePageComment(cardOne); focusCanvas(); }} />
              </div>
            </div>
          )}
          {ask && (
            <Composer key={askKeep} keep={askKeep} x={ask.x} y={ask.y} above={ask.above} limit={dockLimit()} destination={t(askTitle(ask.kind), { name: input.name })}
              initial={ask.missing ? askText(ask.missing) : undefined} onCancel={() => { setAsk(null); focusCanvas(); }} onAdd={askAgent}
              request={{ send: t('battery.ask.send'), placeholder: t(ask.kind === 'description' ? 'battery.ask.placeholderDescription' : ask.kind === 'section' ? 'battery.ask.placeholderSection' : 'battery.ask.placeholderVariant') }} />
          )}
          {composer && (() => {
            const cf = frames.find((x) => x.v.id === composer.frame);
            const p = placeIn({ ...composer, selector: composer.target.selector, spot: composer.target.spot });
            if (!p) return null;
            // beside the spot, or on its other side when it would pass the page's edge, as a pin's card (its «Add» was cut there)
            const x = besideIn(p.x + 8, p.x - 8 - ASK_W, ASK_W);
            return <Composer key={`${composer.frame} ${composer.target.selector}`} keep={commentKeep} x={x} y={p.y - 28} above={p.y - 8} limit={dockLimit()} destination={cf ? caseWords(cf) : composer.target.label} onCancel={() => { setComposer(null); focusCanvas(); }} onAdd={addComment} />;
          })()}
        </div>
        </div>
        {tests.length > 0 && (() => {
          const f = frames.find((x) => x.v.id === selected);
          return (
            <div className={b.tests} role="toolbar" aria-label={t('battery.tests')} data-tests="">
              <span className={b.testsLabel}>{f ? t('battery.testsOn', { name: caseName(f.v) }) : t('battery.testsPick')}</span>
              {tests.map((x) => (
                <Button key={x.id} variant="secondary" size="xs" className={b.test} aria-pressed={!!f && f.tests.includes(x.id)} disabled={!f || f.status === 'building'} onClick={() => toggleTest(x.id)}>{testName(x)}</Button>
              ))}
            </div>
          );
        })()}
      </div>
        <Dock tool={tool} onTool={setTool} dark={dark} onDark={(x) => { const next = x === appDark ? null : x ? 'dark' : 'light'; runtime.lookIn?.(next); setTheme(next); }} />
      </div>
      {withPanel && (
        <Panel
          selectedCase={null}
          comments={comments}
          activeComment={activeComment}
          onComment={(id) => { setActiveComment(id); const c = comments.find((x) => x.id === id); if (c) setSelected(c.frame); }}
          // the ones still to do, as the app's screen copies them
          onCopy={async () => { await writeOwnClipboard(toMarkdown(commentsStore.of(place).filter((c) => c.status !== 'resolved'))); }}
          canCopy={comments.some((c) => c.status !== 'resolved')}
          pinsOff={pinsOff} onPins={() => { setPinsOff((x) => !x); setCard(null); }}
          onDone={(id) => commentsStore.done(id)}
          onDelete={(id) => { const c = comments.find((x) => x.id === id); if (c) deletePageComment(c); }}
        />
      )}
    </div>
    </>
  );
}
