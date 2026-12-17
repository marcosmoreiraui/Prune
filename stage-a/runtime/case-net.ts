// The network of a case: every request its document makes is answered with what the case wrote, or waits
// and is listed as missing. Nothing is invented and nothing goes out; the document's own policy is the second stop
// (package/lib/case-host.mjs).

export interface CaseAnswer { status?: number; json?: unknown; text?: string; headers?: Record<string, string>; file?: string; delay?: number; pending?: boolean; offline?: boolean }
export interface CaseRequest { method: string; url: string; path: string; params: Record<string, string>; query: Record<string, string>; body: unknown }
export type Responses = Record<string, CaseAnswer | ((r: CaseRequest) => CaseAnswer)>;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** `GET /api/users/:id?tab=all`, with or without an origin in front of the path; `*` is anything */
export function matchKey(key: string, method: string, url: URL): Record<string, string> | null {
  const m = key.trim().match(/^([A-Za-z]+)\s+(\S+)$/);
  if (!m || m[1].toUpperCase() !== method) return null;
  let rest = m[2];
  const origin = rest.match(/^https?:\/\/[^/?#]+/i);
  if (origin) { if (origin[0].toLowerCase() !== url.origin.toLowerCase()) return null; rest = rest.slice(origin[0].length) || '/'; }
  const q = rest.indexOf('?');
  const path = q < 0 ? rest : rest.slice(0, q);
  if (q >= 0) for (const [k, v] of new URLSearchParams(rest.slice(q + 1))) if (!url.searchParams.getAll(k).includes(v)) return null;
  const names: string[] = [];
  const re = path.split(/(\/:[A-Za-z_]\w*|\*)/).map((s) => { if (s === '*') return '.*'; if (s.startsWith('/:')) { names.push(s.slice(2)); return '/([^/]+)'; } return escape(s); }).join('');
  const hit = url.pathname.match(new RegExp(`^${re}/?$`));
  return hit ? Object.fromEntries(names.map((n, i) => { let v = hit[i + 1]; try { v = decodeURIComponent(v); } catch { /* as it came */ } return [n, v]; })) : null;
}

// how exact a key is: one with a query before one without, a literal path before one with :names, and that before *
const weight = (key: string) => (key.includes('?') ? 4 : 0) + (key.includes('*') ? 0 : key.includes('/:') ? 1 : 2);

export function answerFor(responses: Responses, method: string, url: URL, body: unknown): CaseAnswer | null {
  const M = method.toUpperCase();
  for (const key of Object.keys(responses).sort((a, b) => weight(b) - weight(a))) {
    const params = matchKey(key, M, url);
    if (!params) continue;
    const a = responses[key];
    return typeof a === 'function' ? a({ method: M, url: url.href, path: url.pathname, params, query: Object.fromEntries(url.searchParams), body }) || {} : a || {};
  }
  return null;
}

const bodyOf = (a: CaseAnswer): string | null => (a.text !== undefined ? a.text : a.json !== undefined ? JSON.stringify(a.json) : null);
const typeOf = (a: CaseAnswer): Record<string, string> => (a.json !== undefined && a.text === undefined ? { 'content-type': 'application/json' } : a.text !== undefined ? { 'content-type': 'text/plain;charset=UTF-8' } : {});
const readBody = (b: unknown): unknown => { if (typeof b !== 'string') return b ?? null; try { return JSON.parse(b); } catch { return b; } };

export interface CaseNetHooks { responses: () => Responses; missing: (what: string) => void; answered?: () => void; base: string; resolve?: (href: string) => URL }

/** installs the case's fetch, XMLHttpRequest, sendBeacon, WebSocket and EventSource in its window */
export function installNet(w: any, { responses, missing, answered, base, resolve = (href) => new URL(href, base) }: CaseNetHooks) {
  const name = (method: string, url: URL) => `${method.toUpperCase()} ${url.origin === new URL(base).origin ? '' : url.origin}${url.pathname}`;
  const find = (method: string, href: string, body: unknown) => {
    const url = resolve(href);
    const a = answerFor(responses(), method, url, readBody(body));
    if (a) answered?.(); else missing(name(method, url));
    return { url, a };
  };
  // data the page already has (a data: or blob: address) is not a request
  const own = (href: string) => /^(data|blob):/i.test(href);
  const realFetch = w.fetch;

  w.fetch = function fetch(input: any, init: any = {}) {
    const asRequest = input && typeof input === 'object' && typeof input.url === 'string';
    const href = asRequest ? input.url : String(input);
    if (own(href) && realFetch) return realFetch.call(w, input, init);
    const method = String(init.method || (asRequest && input.method) || 'GET').toUpperCase();
    const signal: AbortSignal | undefined = init.signal || (asRequest ? input.signal : undefined);
    return new w.Promise((ok: (r: unknown) => void, no: (e: unknown) => void) => {
      const aborted = () => no(signal?.reason || new w.DOMException('The operation was aborted.', 'AbortError'));
      if (signal?.aborted) { aborted(); return; }
      signal?.addEventListener('abort', aborted, { once: true });
      const go = (body: unknown) => {
        let r;
        try { r = find(method, href, body); } catch (e) { no(e); return; }
        const { a, url } = r;
        if (!a || a.pending) return;
        w.setTimeout(() => {
          if (a.offline) { no(new w.TypeError('Failed to fetch')); return; }
          const status = a.status ?? 200;
          try {
            const res = new w.Response([101, 204, 205, 304].includes(status) ? null : bodyOf(a), { status, headers: { ...typeOf(a), ...a.headers } });
            Object.defineProperty(res, 'url', { value: url.href });
            ok(res);
          } catch (e) { no(e); }
        }, a.delay || 0);
      };
      if (init.body === undefined && asRequest && method !== 'GET' && method !== 'HEAD' && typeof input.clone === 'function') input.clone().text().then(go, () => go(null));
      else go(init.body);
    });
  };

  const EventTargetOf = w.EventTarget;
  class CaseXhr extends EventTargetOf {
    static UNSENT = 0; static OPENED = 1; static HEADERS_RECEIVED = 2; static LOADING = 3; static DONE = 4;
    UNSENT = 0; OPENED = 1; HEADERS_RECEIVED = 2; LOADING = 3; DONE = 4;
    readyState = 0; status = 0; statusText = ''; responseText = ''; response: any = ''; responseType = ''; responseURL = ''; timeout = 0; withCredentials = false;
    upload = new EventTargetOf();
    onreadystatechange: any = null; onload: any = null; onloadend: any = null; onloadstart: any = null; onerror: any = null; onabort: any = null; ontimeout: any = null; onprogress: any = null;
    private how = 'GET'; private where = ''; private got: Record<string, string> = {}; private timers: number[] = []; private turn = 0;
    open(method: string, url: string) { this.turn++; this.how = String(method).toUpperCase(); this.where = String(url); this.state(1); }
    setRequestHeader() { /* the case answers whatever the headers are */ }
    overrideMimeType() { /* as above */ }
    getResponseHeader(k: string) { return this.got[String(k).toLowerCase()] ?? null; }
    getAllResponseHeaders() { return Object.entries(this.got).map(([k, v]) => `${k}: ${v}\r\n`).join(''); }
    private tell(type: string) { const e = new w.ProgressEvent(type); (this as any)['on' + type]?.call(this, e); (this as any).dispatchEvent(e); }
    private state(n: number) { this.readyState = n; const e = new w.Event('readystatechange'); this.onreadystatechange?.call(this, e); (this as any).dispatchEvent(e); }
    private fail(type: string) { this.status = 0; this.state(4); this.tell(type); this.tell('loadend'); }
    send(body?: unknown) {
      const turn = this.turn;
      this.tell('loadstart');
      const { url, a } = find(this.how, this.where, body);
      if (!a || a.pending) { if (this.timeout) this.timers.push(w.setTimeout(() => { if (turn === this.turn) this.fail('timeout'); }, this.timeout)); return; }
      this.timers.push(w.setTimeout(() => {
        if (turn !== this.turn) return;
        if (a.offline) { this.fail('error'); return; }
        this.status = a.status ?? 200; this.responseURL = url.href;
        this.got = Object.fromEntries(Object.entries({ ...typeOf(a), ...a.headers }).map(([k, v]) => [k.toLowerCase(), String(v)]));
        this.state(2);
        const text = bodyOf(a) ?? '';
        if (this.responseType === '' || this.responseType === 'text') this.responseText = text;
        this.response = this.responseType === 'json' ? (() => { try { return w.JSON.parse(text); } catch { return null; } })()
          : this.responseType === 'blob' ? new w.Blob([text], { type: this.got['content-type'] || '' })
          : this.responseType === 'arraybuffer' ? new w.TextEncoder().encode(text).buffer : text;
        this.state(3); this.state(4); this.tell('load'); this.tell('loadend');
      }, a.delay || 0));
    }
    abort() { if (this.readyState === 0 || this.readyState === 4) return; this.turn++; for (const t of this.timers) w.clearTimeout(t); this.fail('abort'); this.readyState = 0; }
  }
  w.XMLHttpRequest = CaseXhr;

  // live connections are not part of a case yet: they stay as if never answered, and prune says which
  const silent = (kind: string) => class extends EventTargetOf {
    static CONNECTING = 0; static OPEN = 1; static CLOSING = 2; static CLOSED = 3;
    readyState = 0; url: string; bufferedAmount = 0; extensions = ''; protocol = ''; binaryType = 'blob'; withCredentials = false;
    onopen = null; onmessage = null; onerror = null; onclose = null;
    constructor(url: string, protocols?: string | string[]) {
      super(); this.url = String(url);
      // the bundler's own line to its server, not the app's
      if (/^vite-/.test(String(protocols || '')) || /\/_next\/(webpack-)?hmr/.test(this.url)) return;
      const u = resolve(this.url.replace(/^ws/i, 'http')); missing(`${kind} ${u.pathname}`);
    }
    send() { /* nobody listens */ } close() { this.readyState = kind === 'EventSource' ? 2 : 3; }
  };
  w.WebSocket = silent('WebSocket');
  w.EventSource = silent('EventSource');
  try { w.navigator.sendBeacon = (url: string, body: unknown) => { find('POST', String(url), body); return true; }; } catch { /* the document's policy still stops it */ }
}

/** storage of the case's own: gone with its document */
export function memoryStorage() {
  const kept = new Map<string, string>();
  const api: any = {
    getItem: (k: string) => kept.get(String(k)) ?? null, setItem: (k: string, v: string) => { kept.set(String(k), String(v)); }, removeItem: (k: string) => { kept.delete(String(k)); },
    clear: () => kept.clear(), key: (i: number) => [...kept.keys()][i] ?? null,
  };
  return new Proxy(api, {
    get: (t, k) => (k === 'length' ? kept.size : k in t ? t[k] : typeof k === 'string' ? kept.get(k) : undefined),
    set: (_t, k, v) => { kept.set(String(k), String(v)); return true; },
    deleteProperty: (_t, k) => { kept.delete(String(k)); return true; },
    has: (t, k) => k in t || kept.has(String(k)), ownKeys: () => [...kept.keys()],
    getOwnPropertyDescriptor: (_t, k) => (kept.has(String(k)) ? { configurable: true, enumerable: true, writable: true, value: kept.get(String(k)) } : undefined),
  });
}
