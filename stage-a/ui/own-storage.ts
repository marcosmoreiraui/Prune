// What prune keeps for the tab's life, so a reload or a change of screen doesn't lose it: the toolbar hidden, the last
// review seen, the comment or the page to open next. sessionStorage only, under `prune:` keys: never the app's data.
// Written through the net: it holds every write of the page while a replica mounts or closes, and prune's own were lost
// with them (the toolbar hidden right after a page closed came back on reload).
import { writeOwnStorage } from '../runtime/isolation';

export type OwnKey = `prune:${string}`;
/** what is kept under `key`; null with nothing there, or where the browser blocks storage */
export function keptOwn(key: OwnKey): string | null { try { return sessionStorage.getItem(key); } catch { return null; } }
/** keeps `value`, or drops the key with null. Where the browser blocks storage it is not kept */
export function keepOwn(key: OwnKey, value: string | null) { try { writeOwnStorage(sessionStorage, key, value); } catch { /* blocked or full */ } }
