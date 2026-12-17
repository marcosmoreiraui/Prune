// prune's UI root: the toolbar over the real app, the gate and, once opened, the component's page.
// With no mode on, the app gets every click and key. Select mode: a click pins a component and opens its menu,
// a double click opens its page; ↵ opens, ⇧↵ selects the parent, Esc unpins and then leaves the mode.
// Comment mode: comments on the screen.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { Tooltip } from './arc/tooltip/tooltip';
import { MoreHorizontal } from 'lucide-react';
import { ChangesPanel, isUnseen, useReview } from './Changes';
import type { Review } from './Changes';
import { CasesScreen } from './Cases';
import { chainOf, defaultIndex, fileOf, indexByName, isMounted, isPruneNode, mountedOnScreen, rectOfFiber, sameInstance } from '../runtime/gate';
import type { ChainItem, OnScreen, Rect } from '../runtime/gate';
import { t } from './i18n';
import { VERIFIED, getBridge } from '../runtime/react-internals';
import type { Host } from './host';
import { ElementLabel, GateOutline, GatePanel, Notice } from './components/Gate';
import { IconButton, Separator } from './components/controls';
import { SelectTool, Toolbar } from './components/Toolbar';
import { Menu } from './components/Menu';
import { ScreenComments, appFocused, focusBackToApp } from './ScreenComments';
import { notePageRoute } from './toolbar-page-comments';
import { appElementAt, useWheelToApp } from './screen-target';
import screen from './screen.module.css';
import { keepOwn, keptOwn } from './own-storage';

export interface GateSelection { chain: ChainItem[]; selected: number; element: Element }

export interface AppProps {
  host: Host;
  supported: boolean;
  onOpen: (sel: GateSelection) => void;
  register: (api: GateApi) => void;
  battery: React.ReactNode;
}

export type Tool = 'none' | 'select' | 'comment';

export interface GateApi {
  /** the toolbar: which mode is on, and whether it is hidden (for the measurements) */
  toolbar: { tool(): Tool; setTool(tool: Tool): void; hidden(): boolean; setHidden(hidden: boolean): void };
  pinElement(el: Element, name?: string): Promise<GateSelection | null>;
  select(name: string): boolean;
  open(): boolean;
  unpin(): void;
  /** the fiber of the selected component (for the runtime) */
  selectedFiber(): unknown;
  state(): { mode: string; selected?: string; chain?: string[]; file?: string | null; rect?: Rect | null };
}

// the chain the bar shows: the app's own components (not libraries, not context providers)
// framework plumbing that is never what the designer means (Next's router and boundaries, Radix slots)
export const PLUMBING = /Providers?$|Boundary$|Router$|Handler$|Anchor$|^use[A-Z]|\.use[A-Z]\w*$|^Anonymous$|^.{1,2}$|^(SegmentViewNode|RenderFromTemplateContext|SlotClone|Slot|Primitive\..*|Presence|Portal|Wrapper|ErrorBoundaryHandler)$/;
export const shownInChain = (c: ChainItem, i: number, sel: GateSelection) => i === sel.selected || (!(c.file && c.file.library) && !PLUMBING.test(c.name));
export function parentIndex(sel: GateSelection): number {
  for (let i = sel.selected + 1; i < sel.chain.length; i++) if (shownInChain(sel.chain[i], i, sel)) return i;
  return sel.selected;
}

// "hidden" is kept for the tab's life (a reload keeps it), under one key of prune's: not the app's data
const HIDDEN_KEY = 'prune:toolbar';
const storedHidden = () => keptOwn(HIDDEN_KEY) === 'hidden';
const storeHidden = (hidden: boolean) => keepOwn(HIDDEN_KEY, hidden ? 'hidden' : null);

// the link the agent gives when it finishes: a screen of the app with this at its end. Taken off the address right
// away, before the app's router or a reload finds it
const CASES_HASH = '#prune-cases';
// a component's page asked for from a case, on another screen of the app: kept for that load only
const GO_KEY = 'prune:page-from-case';
interface GoPage { name: string; file: string | null; from: string | null }
const goPage = (route: string, what: GoPage) => { keepOwn(GO_KEY, JSON.stringify(what)); location.assign(route); };
const takeGoPage = (): GoPage | null => { const s = keptOwn(GO_KEY); keepOwn(GO_KEY, null); try { const v = JSON.parse(s || 'null'); return v && typeof v.name === 'string' ? v : null; } catch { return null; } };
function useCasesLink(): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    const look = () => {
      // at the end: an app may keep its own route in the hash
      if (!location.hash.endsWith(CASES_HASH)) return;
      const off = (s: string) => (s.endsWith(CASES_HASH) ? s.slice(0, -CASES_HASH.length) : s);
      // a router may have kept the address in the state too, and write it back
      const kept = history.state;
      const state = kept && typeof kept === 'object' && !Array.isArray(kept) ? Object.fromEntries(Object.entries(kept).map(([k, v]) => [k, typeof v === 'string' ? off(v) : v])) : kept;
      history.replaceState(state, '', off(location.href));
      setN((x) => x + 1);
    };
    look();
    window.addEventListener('hashchange', look);
    return () => window.removeEventListener('hashchange', look);
  }, []);
  return n;
}

export function App({ host, supported, onOpen: openPage, register, battery }: AppProps) {
  const [tool, setToolState] = useState<Tool>('none');
  const [hidden, setHiddenState] = useState(storedHidden);
  const [notice, setNotice] = useState<string | null>(null);
  // the review of the agent's last change
  const review = useReview();
  const inspecting = tool === 'select';
  // the cases of the change, over the whole window: from Changes, or with the agent's link
  const hasCases = !!review && !!review.cases && review.cases.length > 0;
  // the one that was opened: a newer review is drawn over it, and does not take the designer out of a case
  const [cases, setCases] = useState<{ review: Review; first?: string } | null>(null);
  const linked = useCasesLink();
  const linkDone = useRef(0);
  useEffect(() => {
    // each link once: later reviews open nothing by themselves
    if (linked === linkDone.current) return;
    if (hasCases) { linkDone.current = linked; setCases({ review: review! }); return; }
    // the server restarted: it has no review any more
    const id = window.setTimeout(() => { linkDone.current = linked; setNotice(t('cases.gone')); }, 4000);
    return () => window.clearTimeout(id);
  }, [linked, hasCases]);
  const [hover, setHover] = useState<GateSelection | null>(null);
  const [pinned, setPinned] = useState<GateSelection | null>(null);
  const [rect, setRect] = useState<Rect | null>(null);
  const layer = useRef<HTMLDivElement>(null);
  const selectButton = useRef<HTMLButtonElement>(null);
  // the app's element that had the focus before a mode went on: it gets it back when the mode goes off
  const appFocus = useRef<HTMLElement | null>(null);
  const toolRef = useRef<Tool>('none');
  toolRef.current = tool;
  // a page that opens later (the double click waits for the default pick) only if nothing changed meanwhile
  const openToken = useRef(0);
  const pinnedRef = useRef<GateSelection | null>(null);
  pinnedRef.current = pinned;
  const hoverRef = useRef<GateSelection | null>(null);
  hoverRef.current = hover;

  const selectionAt = useCallback((el: Element | null): GateSelection | null => {
    if (!el) return null;
    const chain = chainOf(el);
    if (!chain.length) return null;
    return { chain, selected: 0, element: el };
  }, []);

  const refine = useCallback((sel: GateSelection, set: (fn: (s: GateSelection | null) => GateSelection | null) => void) => {
    defaultIndex(sel.chain).then((i) => set((cur) => (cur && cur.element === sel.element && cur.selected === 0 ? { ...cur, selected: i } : cur)));
  }, []);

  const pin = useCallback((sel: GateSelection | null) => {
    setPinned(sel);
    setHover(null);
    if (sel && sel.selected === 0) refine(sel, setPinned);
  }, [refine]);

  // The toolbar's modes. Off, prune listens to nothing of the app's: no key and no click is prune's. On,
  // prune's layer covers the window and takes the pointer, so the app receives no event.
  // `keepFocus`: the mode ends because prune's own panel opened, which takes the focus (not the app's element)
  const setTool = useCallback((next: Tool, keepFocus = false) => {
    const prev = toolRef.current;
    if (next === prev) return;
    toolRef.current = next;
    openToken.current++;
    if (prev === 'none') appFocus.current = appFocus.current || appFocused();
    if (next !== 'select') { setHover(null); setPinned(null); }
    setToolState(next);
    if (next === 'none') {
      // back to where the designer was in the app, once the keys that ended the mode are up
      const a = appFocus.current;
      appFocus.current = null;
      if (!keepFocus) focusBackToApp(a, selectButton.current);
    }
  }, []);
  // where the focus goes once the toolbar is hidden or shown again: the handle, or Open (never the page)
  const focusAfterHide = useRef(false);
  // the last input inside prune: the focus moves to the handle (or back to Open) only for the keyboard; with the
  // pointer it would show a focus ring and a tooltip nobody asked for
  const byKeyboard = useRef(false);
  useEffect(() => {
    const key = () => { byKeyboard.current = true; };
    const press = () => { byKeyboard.current = false; };
    host.shadow.addEventListener('keydown', key, true);
    host.shadow.addEventListener('pointerdown', press, true);
    return () => { host.shadow.removeEventListener('keydown', key, true); host.shadow.removeEventListener('pointerdown', press, true); };
  }, [host]);
  const handleRef = useRef<HTMLButtonElement>(null);
  const setHidden = useCallback((next: boolean) => {
    if (next) setTool('none');
    appFocus.current = null;
    storeHidden(next);
    focusAfterHide.current = true;
    setHiddenState(next);
  }, [setTool]);
  useLayoutEffect(() => {
    if (!focusAfterHide.current) return;
    focusAfterHide.current = false;
    if (!byKeyboard.current) return;
    (hidden ? handleRef.current : selectButton.current)?.focus({ preventScroll: true });
  }, [hidden]);
  // a mode turned on from a script while the toolbar is hidden shows it: the way out stays on screen
  const setToolShown = useCallback((next: Tool) => {
    if (next !== 'none' && hidden) { storeHidden(false); setHiddenState(false); }
    setTool(next);
  }, [hidden, setTool]);
  // a press on the toolbar, before the focus moves into prune: where the focus was in the app
  const noteAppFocus = useCallback(() => { if (toolRef.current === 'none') appFocus.current = appFocused(); }, []);

  // the page opens: the select mode is done (the app gets its clicks back when the page closes)
  const onOpen = useCallback((sel: GateSelection) => {
    toolRef.current = 'none'; setToolState('none'); setHover(null);
    appFocus.current = null;
    // the screen its page was opened on: the toolbar's list goes back there for a comment made on it
    notePageRoute(sel.chain[sel.selected].name, location.pathname);
    openPage(sel);
  }, [openPage]);
  // a component of the review: the page of that instance (not another of the same name in the chain)
  // (also a comment made on a component's page, picked in the toolbar's list)
  const openChanged = useCallback((at: OnScreen) => {
    const sel = selectionAt(at.element);
    if (!sel) return;
    const i = sel.chain.findIndex((c) => sameInstance(c.fiber, at.fiber));
    if (i < 0) return;
    onOpen({ ...sel, selected: i });
  }, [selectionAt, onOpen]);
  // the page asked for from a case, once the app is on its screen: the case waits behind it
  const [going, setGoing] = useState<GoPage | null>(takeGoPage);
  useEffect(() => {
    if (!going) return;
    // the server restarted, or its review has no cases any more: a later one opens nothing by itself
    if (!hasCases) { const late = window.setTimeout(() => setGoing(null), 4000); return () => window.clearTimeout(late); }
    let stop = false, tries = 0, id = 0;
    setCases({ review: review!, first: going.from || undefined });
    const look = async () => {
      const [at] = await mountedOnScreen([{ name: going.name, file: going.file }]).catch(() => [null]);
      if (stop) return;
      if (at && at.element.isConnected) { setGoing(null); at.element.scrollIntoView({ block: 'center' }); openChanged(at); }
      else if (++tries < 8) id = window.setTimeout(() => void look(), 500);
      else { setGoing(null); setNotice(t('screen.namedNotHere', { name: going.name })); }
    };
    void look();
    return () => { stop = true; window.clearTimeout(id); };
  }, [going, hasCases]);
  // the default pick of a pinned selection, when it is still being worked out (it reads source maps)
  const settled = useCallback(async (p: GateSelection): Promise<GateSelection> => (p.selected === 0 ? { ...p, selected: await defaultIndex(p.chain) } : p), []);

  // select mode: what is under the pointer, read under prune's layer without touching the app
  const frame = useRef(0);
  const onLayerMove = (e: React.PointerEvent) => {
    const { clientX: x, clientY: y } = e;
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      const el = appElementAt(x, y);
      if (hoverRef.current && hoverRef.current.element === el) return;
      const sel = selectionAt(el);
      setHover(sel);
      if (sel) refine(sel, setHover);
    });
  };
  // a click pins and opens the menu; the second click of a double click opens the page of what the first
  // one pinned, wherever it lands (on the layer, or on the menu right after a click on the layer)
  const lastLayerClick = useRef(0);
  const openSecond = useCallback(() => {
    const p = pinnedRef.current;
    if (!p) return;
    const token = ++openToken.current;
    void settled(p).then((s) => { if (token === openToken.current && toolRef.current === 'select' && pinnedRef.current && pinnedRef.current.element === p.element) onOpen(s); });
  }, [settled, onOpen]);
  const onLayerClick = (e: React.MouseEvent) => {
    if (e.detail >= 2 && pinnedRef.current) { openSecond(); return; }
    lastLayerClick.current = Date.now();
    openToken.current++;
    const el = appElementAt(e.clientX, e.clientY);
    // the component the outline was showing, already worked out, when the click lands on the same element
    const h = hoverRef.current;
    pin(h && h.element === el ? h : selectionAt(el));
  };
  const onLayerKey = (e: React.KeyboardEvent) => {
    const p = pinnedRef.current;
    if (e.key === 'Escape') { e.preventDefault(); if (p) setPinned(null); else setTool('none'); }
    else if (e.key === 'Enter' && p) { e.preventDefault(); if (e.shiftKey) setPinned({ ...p, selected: parentIndex(p) }); else onOpen(p); }
  };
  useWheelToApp(layer, inspecting);
  // with a mode on, the keys are prune's: Tab can't take the focus out to the app
  useEffect(() => {
    if (tool === 'none') return;
    const onOut = (e: Event) => {
      const to = (e as FocusEvent).relatedTarget as Node | null;
      if (toolRef.current !== 'none' && to && !isPruneNode(to) && e.target instanceof HTMLElement) e.target.focus({ preventScroll: true });
    };
    host.shadow.addEventListener('focusout', onOut, true);
    return () => host.shadow.removeEventListener('focusout', onOut, true);
  }, [tool, host]);
  // the layer has the focus while the mode is on and nothing is pinned (the menu takes it when pinned)
  useLayoutEffect(() => { if (inspecting && !pinned && !battery) layer.current?.focus({ preventScroll: true }); }, [inspecting, pinned, battery]);

  // keep the outline on the component while the page scrolls or re-renders
  const current = pinned || (inspecting ? hover : null);
  // Every 120 ms, not every frame: resolving the current fiber walks the tree. A component that is
  // no longer mounted releases the gate.
  useEffect(() => {
    if (!current) { setRect(null); return; }
    let timer = 0;
    const tick = () => {
      const f = current.chain[current.selected].fiber;
      if (!isMounted(f)) { setRect(null); if (pinnedRef.current === current) setPinned(null); return; }
      const r = rectOfFiber(f);
      setRect((prev) => (prev && r && prev.x === r.x && prev.y === r.y && prev.width === r.width && prev.height === r.height ? prev : r));
      timer = window.setTimeout(tick, 120);
    };
    tick();
    const onScroll = () => { window.clearTimeout(timer); tick(); };
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onScroll);
    return () => { window.clearTimeout(timer); window.removeEventListener('scroll', onScroll, true); window.removeEventListener('resize', onScroll); };
  }, [current]);

  // resolve the source files of the whole chain once pinned: the bar shows only the app's components
  const [, setFilesVersion] = useState(0);
  useEffect(() => {
    if (!pinned) return;
    let alive = true;
    Promise.all(pinned.chain.map((c) => fileOf(c.fiber).then((loc) => { c.file = loc; if (loc && loc.name) c.name = loc.name; }))).then(() => { if (alive) setFilesVersion((v) => v + 1); });
    return () => { alive = false; };
  }, [pinned]);

  useEffect(() => {
    if (!notice) return;
    const id = window.setTimeout(() => setNotice(null), 1500 + notice.length * 50);
    return () => window.clearTimeout(id);
  }, [notice]);

  register({
    toolbar: { tool: () => toolRef.current, setTool: setToolShown, hidden: () => hidden, setHidden },
    async pinElement(el, name) {
      const sel = selectionAt(el);
      if (!sel) return null;
      if (name) {
        const i = await indexByName(sel.chain, name);
        if (i < 0) return null;
        sel.selected = i;
        setPinned(sel);
        setHover(null);
      } else {
        sel.selected = await defaultIndex(sel.chain);
        setPinned(sel);
      }
      return sel;
    },
    select(name) {
      const p = pinnedRef.current;
      if (!p) return false;
      const i = p.chain.findIndex((c) => c.name === name);
      if (i < 0) return false;
      setPinned({ ...p, selected: i });
      return true;
    },
    open() { const p = pinnedRef.current; if (!p) return false; onOpen(p); return true; },
    unpin() { setPinned(null); },
    selectedFiber() { const p = pinnedRef.current; return p ? p.chain[p.selected].fiber : null; },
    state() {
      const p = pinnedRef.current;
      if (!p) return { mode: inspecting ? 'inspect' : tool === 'comment' ? 'comment' : 'idle' };
      const item = p.chain[p.selected];
      return { mode: 'pinned', selected: item.name, chain: p.chain.map((c) => c.name), file: item.file ? item.file.file : null, rect: rectOfFiber(item.fiber) };
    },
  });

  // a component's page opened from the cases goes over them: they wait behind as they were
  const overApp = cases && supported ? (
    <CasesScreen key={`cases${cases.review.id}`} review={cases.review} first={cases.first} covered={!!battery} onOpenPage={openChanged}
      onGoPage={(route, what, from) => goPage(route, { ...what, from })} onNoFirst={() => setNotice(t('cases.notFound'))}
      latest={hasCases ? review! : undefined}
      onClose={() => { setGoing(null); setCases(null); const a = appFocus.current; appFocus.current = null; focusBackToApp(a, selectButton.current); }} />
  ) : null;
  if (battery || overApp) return <>{battery}{overApp}{overApp && notice && <Notice text={notice} high />}</>;
  // what is used little goes in a menu, not on the toolbar
  const hide = (
    <Menu side="top" align="end" sideOffset={12} label={t('toolbar.more')}
      trigger={<IconButton label={t('toolbar.more')} size="sm" data-trigger="" data-prune-toolbar-more=""><MoreHorizontal aria-hidden="true" /></IconButton>}
      items={[{ id: 'hide', label: t('toolbar.hide'), onSelect: () => setHidden(true) }]} />
  );
  const handle = (
    <Tooltip side="top" content={t('toolbar.show')}>
      <button ref={handleRef} type="button" className={screen.handle} data-prune-toolbar-handle="" aria-label={t('toolbar.show')} onClick={() => setHidden(false)}>{t('toolbar.handle')}</button>
    </Tooltip>
  );
  if (!supported) {
    // a React prune does not know: the toolbar says so in words (the versions it runs on), Open is off, and it can
    // still be hidden
    const found = (getBridge() || { version: '' }).version || '?';
    return (
      <div className={screen.corner}>
        {hidden ? handle : (
          <Toolbar aria-label={t('toolbar.label')} data-prune-toolbar="">
            <span className={screen.cantRun} role="status" data-prune-cant-run="">{t('gate.cantRun', { needed: t('notice.range', { from: VERIFIED[0], to: VERIFIED[VERIFIED.length - 1] }), found })}</span>
            <SelectTool aria-disabled="true" data-prune-select-toggle="" />
            <Separator />
            {hide}
          </Toolbar>
        )}
      </div>
    );
  }
  const item = current ? current.chain[current.selected] : null;
  const selectToggle = (
    <SelectTool ref={selectButton} pressed={inspecting} data-prune-select-toggle="" onClick={() => setTool(inspecting ? 'none' : 'select')} />
  );
  // the review of a change goes in the panel of the comments, as a tab
  const changes = review && review.items.length > 0 ? {
    // asked on each render of the toolbar: opening the tab marks it seen in the tab's storage
    unseen: () => isUnseen(review),
    panel: (place: CSSProperties, tabs: ReactNode, close: () => void) => <ChangesPanel review={review} place={place} tabs={tabs} onOpenPage={(at) => { close(); openChanged(at); }}
      onOpenCases={hasCases ? () => { close(); setCases({ review: review! }); } : undefined} onClose={close} />,
  } : undefined;
  // from the nearest app component of the pinned element up: going back to a child stays possible
  return (
    <>
      {inspecting && <div ref={layer} className={screen.layer} tabIndex={-1} data-prune-select-layer="" onPointerMove={onLayerMove} onClick={onLayerClick} onKeyDown={onLayerKey} />}
      {current && rect && item && <GateOutline rect={rect} pinned={!!pinned} />}
      {/* pinned, the menu says the name */}
      {current && rect && item && !pinned && <ElementLabel rect={rect} name={item.name} />}
      {pinned && rect && (
        <GatePanel
          rect={rect}
          name={pinned.chain[pinned.selected].name}
          parent={parentIndex(pinned) !== pinned.selected ? pinned.chain[parentIndex(pinned)].name : null}
          viewport={{ width: window.innerWidth, height: window.innerHeight }}
          onOpen={() => onOpen(pinned)}
          onSecondClick={() => { if (Date.now() - lastLayerClick.current < 500) { openSecond(); return true; } return false; }}
          onSelectParent={() => setPinned({ ...pinned, selected: parentIndex(pinned) })}
          onClose={() => { setPinned(null); if (toolRef.current === 'select') layer.current?.focus({ preventScroll: true }); }}
        />
      )}
      {/* bottom right: prune's toolbar, with comments on the screen */}
      {/* Open and Comment in words, then the comments and changes, then a menu */}
      <ScreenComments on={tool === 'comment'} onChange={(on) => setTool(on ? 'comment' : 'none')} selecting={inspecting} onPanelOpen={() => setTool('none', true)} hint={inspecting && !pinned ? t('gate.hint') : null}
        before={selectToggle} after={hide} hidden={hidden ? handle : undefined} onToolbarPointerDown={noteAppFocus}
        changes={changes} onOpenCase={(key) => { if (!hasCases) return false; setCases({ review: review!, first: key }); return true; }} onOpenPage={openChanged} />
      {notice && <Notice text={notice} />}
    </>
  );
}

export { fileOf };
