// A deleted comment can come back for a few seconds: it leaves the list and the
// screen at once, and prune's server is told only when the time is up, or when another comment is deleted, or when
// the page goes away. Undo puts it back where it was. One at a time, the last one; in this page's memory only.
export const UNDO_MS = 5000;

export interface Deletion {
  /** the pin's number, for «Comment 3 deleted» */
  n: number;
  /** tells prune's server; a rejection puts the comment back and says so */
  commit: (leaving?: boolean) => Promise<void>;
  /** puts the comment back where it was */
  restore: () => void;
}

interface State { pending: Deletion | null; failed: number | null }
let state: State = { pending: null, failed: null };
let timer = 0;
const subs = new Set<() => void>();
const emit = (next: State) => { state = next; subs.forEach((f) => f()); };

async function commit(d: Deletion, leaving = false) {
  try { await d.commit(leaving); }
  catch (e) {
    console.warn('[prune] the comment could not be deleted on prune\'s server:', e);
    d.restore();
    emit({ pending: null, failed: d.n });
  }
}

let listening = false;
function listen() {
  if (listening || typeof window === 'undefined') return;
  listening = true;
  // the page goes away (a reload, a link of the app): the deletion is sent now, it would be lost otherwise
  window.addEventListener('pagehide', () => { undo.flush(true); });
}

export const undo = {
  get: () => state,
  subscribe(f: () => void) { subs.add(f); return () => { subs.delete(f); }; },
  /** the comment is already out of view; this waits UNDO_MS before telling the server */
  schedule(d: Deletion) {
    listen();
    undo.flush();
    emit({ pending: d, failed: null });
    timer = window.setTimeout(() => undo.flush(), UNDO_MS);
  },
  undo() {
    const d = state.pending;
    if (!d) return;
    window.clearTimeout(timer);
    emit({ pending: null, failed: null });
    d.restore();
  },
  /** sends the one waiting now */
  flush(leaving = false) {
    const d = state.pending;
    if (!d) return;
    window.clearTimeout(timer);
    emit({ pending: null, failed: state.failed });
    void commit(d, leaving);
  },
  dismiss() { if (state.failed !== null) emit({ ...state, failed: null }); },
  /** for the tests */
  reset() { window.clearTimeout(timer); emit({ pending: null, failed: null }); },
};
