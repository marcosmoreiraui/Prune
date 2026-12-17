// prune entry: loaded by the dev-only loader inside the app page. Boots once per page.
import { boot } from './ui/boot';

declare global {
  interface Window { __prune?: unknown; __pruneBridge?: unknown }
}
const SENTINEL = 'PRUNE_SENTINEL_9c41';
const script = document.currentScript as HTMLScriptElement | null;
const base = script ? script.src.replace(/prune\.js(\?.*)?$/, '') : '';
if (!window.__prune) boot({ base, sentinel: SENTINEL }).catch((e) => console.error('[prune] could not start:', e));
