// Boot: load prune's CSS, create the shadow host, mount the UI and expose window.__prune.
import './styles/tokens.css';
import { createHost } from './host';
import type { Host } from './host';
import type React from "react";
import { mountUi } from './mount';
import { Sample } from './Sample';
import { App, PLUMBING, fileOf } from './App';
import type { GateApi, GateSelection } from './App';
import { VERIFIED, VERIFIED_CANARIES, getBridge, missingFor } from '../runtime/react-internals';
import { runtime, setPropsServer, setShadowRoot } from '../runtime';
import { allowOwnOrigin, ownPrefixOf } from '../runtime/isolation';
import { BatteryScreen } from '../canvas/BatteryScreen';
import type { BatteryInput } from '../canvas/BatteryScreen';
import { setServer } from '../canvas/comments';
import type { Runtime } from '../runtime';
import { openCases } from '../runtime/cases';
import type { CasesSession } from '../runtime/cases';

export interface PruneApi {
  version: string;
  sentinel: string;
  host: Host | null;
  gate: GateApi | null;
  /** the toolbar on the app: its mode and whether it is hidden */
  toolbar: GateApi['toolbar'] | null;
  sample(open?: boolean): void;
  onOpen: ((sel: GateSelection) => void) | null;
  runtime: Runtime | null;
  /** ms from opening the battery until its last frame was built */
  lastBatteryMs: number | null;
  battery(): boolean;
  closeBattery(): void;
  /** the cases of a review, each in a document of its own */
  cases(): Promise<CasesSession>;
}

export async function boot({ base, sentinel }: { base: string; sentinel: string }): Promise<void> {
  const api: PruneApi = { version: '0.0.0-stage-a', sentinel, host: null, gate: null, toolbar: null, sample: () => {}, onOpen: null, runtime: null, lastBatteryMs: null, battery: () => false, closeBattery: () => {}, cases: () => openCases(base) };
  window.__prune = api;
  if (!base) throw new Error('could not tell where prune.js was loaded from (document.currentScript is null)');
  let css = '';
  try {
    const r = await fetch(base + 'prune.css', { cache: 'no-store' });
    if (r.ok && /text\/css/.test(r.headers.get('content-type') || '')) css = await r.text();
  } catch { /* reported below */ }
  if (!css) console.warn(`[prune] could not load ${base}prune.css: is the prune server running? (it starts with the app's dev server)`);
  const host = createHost(css);
  api.host = host;
  const bridge = getBridge();
  // a verified React (18.2, 18.3, 19.0 to 19.3, the canaries Next 14.2 and 16.4 pin for the App Router) whose internals are
  // where prune looks; anything else does not run
  const missing = missingFor(bridge);
  const supported = missing.length === 0;
  if (supported) { setShadowRoot(host.shadow); api.runtime = runtime; allowOwnOrigin(ownPrefixOf(base)); setServer(base); setPropsServer(base); }
  if (!supported) console.warn(`[prune] runs on React ${VERIFIED.join(', ')} and the canaries ${VERIFIED_CANARIES.join(', ')} (Next's App Router), development builds only; this page has ${bridge ? `React ${bridge.version}` : 'no React prune can reach (no bridge)'} (missing: ${missing.join(', ')})`);
  let sampleOpen = false;
  let battery: React.ReactNode = null;
  let returnFocus: HTMLElement | null = null;
  // the app's element that had focus last (focus moves into prune when the designer clicks the bar)
  let lastAppFocus: HTMLElement | null = null;
  const noteAppFocus = () => { const a = document.activeElement; if (a instanceof HTMLElement && a !== document.body && a.tagName !== 'PRUNE-ROOT') lastAppFocus = a; };
  window.addEventListener('focusin', noteAppFocus, true);
  // a pointerdown on prune is about to move the focus into prune: remember where it was
  window.addEventListener('pointerdown', (e) => { if (e.composedPath().includes(host.element)) noteAppFocus(); }, true);
  const root = mountUi(host);
  const closeBattery = () => {
    battery = null;
    api.gate?.unpin();
    render();
    // back to where the designer was in the app
    if (returnFocus && returnFocus.isConnected && document.activeElement !== returnFocus) returnFocus.focus({ preventScroll: true });
    returnFocus = null;
  };
  api.closeBattery = closeBattery;
  api.battery = () => !!battery;
  api.onOpen = (sel) => {
    const item = sel.chain[sel.selected];
    const m = runtime.capture(item.fiber);
    const active = document.activeElement;
    returnFocus = active instanceof HTMLElement && active !== document.body && active.tagName !== 'PRUNE-ROOT' ? active : lastAppFocus;
    const shown = sel.chain.slice(sel.selected).filter((c, i) => i === 0 || (!(c.file && c.file.library) && !PLUMBING.test(c.name))).slice(0, 4).map((c) => c.name).reverse();
    const input: BatteryInput = { momentId: m.id, name: (item.file && item.file.name) || m.name, file: item.file ? item.file.file : null, defFile: item.file ? item.file.absFile : null, chain: shown, viewport: { width: innerWidth, height: innerHeight } };
    api.lastBatteryMs = null;
    battery = <BatteryScreen key={m.id} host={host} input={input} runtime={runtime} onClose={closeBattery} onTiming={(ms) => { api.lastBatteryMs = ms; }} onGoTo={goTo} />;
    render();
  };
  // into a component found inside a frame: its own battery, with the chain extended
  const goTo = async (fiber: unknown, name: string) => {
    const m = runtime.capture(fiber);
    const loc = await fileOf(fiber);
    const prev = battery && (battery as any).props && (battery as any).props.input as BatteryInput | undefined;
    const shownName = (loc && loc.name) || m.name || name;
    const input: BatteryInput = { momentId: m.id, name: shownName, file: loc ? loc.file : null, defFile: loc ? loc.absFile : null, chain: [...(prev ? prev.chain : []), shownName].slice(-4), viewport: { width: innerWidth, height: innerHeight } };
    api.lastBatteryMs = null;
    battery = <BatteryScreen key={m.id} host={host} input={input} runtime={runtime} onClose={closeBattery} onTiming={(ms) => { api.lastBatteryMs = ms; }} onGoTo={goTo} />;
    render();
  };
  const render = () => root.render(sampleOpen ? <Sample host={host} onClose={() => api.sample(false)} /> : (
    <App host={host} supported={supported} battery={battery} register={(g) => { api.gate = g; api.toolbar = g.toolbar; }}
      onOpen={(sel) => api.onOpen && api.onOpen(sel)} />
  ));
  api.sample = (open = true) => { sampleOpen = open; render(); };
  render();
  if (supported) console.info('[prune] Toolbar at the bottom right: click the arrow, then double-click a component to open its page');
  if (location.hash === '#prune-sample') api.sample(true);
}
