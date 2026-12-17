// The cases of the open review, from the page's side: asks prune's server for what their documents load,
// which starts the process that builds them, and keeps it up only while the review is open.
import { openCaseDoc, readLook, whyNot } from './case-doc';
import type { CaseDoc, CaseLook, CaseScripts } from './case-doc';

export interface CasesSession {
  src: CaseScripts;
  /** after the agent changed something: what to load now */
  refresh(): Promise<CaseScripts>;
  open(box: HTMLElement, size: { width: number; height: number }): Promise<CaseDoc>;
  close(): void;
}

// the server lets a session go after 3 minutes without a word (package/lib/cases.mjs): a tab in the background may
// speak only once a minute
const ALIVE_MS = 20_000;

/** the app's page has loaded, or takes too long to: one request that never ends does not keep the cases waiting */
const loaded = () => (document.readyState === 'complete' ? Promise.resolve() : new Promise<void>((ok) => {
  const go = () => { clearTimeout(id); removeEventListener('load', go); ok(); };
  const id = window.setTimeout(go, 10_000);
  addEventListener('load', go);
}));

export async function openCases(server: string): Promise<CasesSession> {
  const base = server.replace(/\/dist\/?$/, '').replace(/\/$/, '') + '/';
  // each review open in a tab is told apart: closing one leaves the others
  const id = [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('');
  // never through the app's fetch: prune's own address, and a replica open on the page does not hold it
  const ask = async (path: string, method = 'GET', more: RequestInit = {}) => {
    const r = await fetch(`${base}${path}?session=${id}`, { method, cache: 'no-store', ...more });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(whyNot({ error: body.error || `HTTP ${r.status}`, code: body.code }));
    return body;
  };
  let closed = false;
  // the server let go (a laptop that slept): the next case asks for it again
  let lost = false;
  let look: Promise<CaseLook>;
  // said from the start: building the first time can take long
  const alive = window.setInterval(() => { ask('cases/alive', 'POST').then((a) => { if (!a.running) lost = true; }, () => { lost = true; }); }, ALIVE_MS);
  const docs = new Set<CaseDoc>();
  // closed while some are still opening: they stop too
  const end = new AbortController();
  // what many documents find out at once is asked for once
  let renewing: Promise<unknown> | null = null;
  const renew = (from: CaseScripts) => {
    if (session.src !== from && !lost) return renewing || Promise.resolve();
    renewing ||= session.refresh().finally(() => { renewing = null; });
    return renewing;
  };
  const leave = () => { ask('cases/close', 'POST', { keepalive: true }).catch(() => {}); lost = true; };
  addEventListener('pagehide', leave);
  const close = () => {
    if (closed) return;
    closed = true;
    clearInterval(alive);
    removeEventListener('pagehide', leave);
    end.abort();
    for (const d of docs) d.close();
    docs.clear();
    leave();
  };
  const session: CasesSession = {
    src: { files: [], scripts: [], broken: [] },
    async refresh() {
      if (closed) throw new Error('the review was closed');
      lost = false;
      const src = await ask('cases');
      // its styles once it has them: opened by a link, prune is here before the app has loaded
      look = loaded().then(() => readLook());
      look.catch(() => {});
      session.src = src;
      return session.src;
    },
    async open(box, size) {
      if (lost) await renew(session.src);
      for (let again = 0; ; again++) {
        const src = session.src;
        const doc = await openCaseDoc(box, src, { ...size, signal: end.signal, look: await look, errorsOf: () => ask('cases/errors'), alive: () => ask('cases/alive', 'POST').then((a) => a.running) });
        const shut = doc.close;
        doc.close = () => { docs.delete(doc); shut(); };
        // another tab, or the agent, changed the cases in between, or their server went away
        if ((doc.stale || doc.lost) && again < 4 && !closed) { if (doc.lost && session.src === src) lost = true; doc.close(); await renew(src); continue; }
        if (closed) doc.close(); else docs.add(doc);
        return doc;
      }
    },
    close,
  };
  try { await session.refresh(); } catch (e) { close(); throw e; }
  return session;
}
