// @vitest-environment jsdom
// Data states: each state the render branches on is a case, forced only in the replica (a prop, the
// replica's own copy of the query cache, a child that throws inside an error boundary); the app is not touched.
import * as React from 'react';
import * as ReactDOM from 'react-dom';
import * as ReactDOMClient from 'react-dom/client';
import { act } from 'react';
import { describe, expect, it } from 'vitest';
import { runtime } from '../runtime/index';
import { getMoment } from '../runtime/capture';
import { findComponentsByName } from '../runtime/react-internals';
import { getCell, liveCells } from '../runtime/replica';
import { resetLogs, writeLog } from '../runtime/isolation';
import { dataPlan } from '../runtime/variants';
import { pageFooter } from '../canvas/notes';
const leftNotes = (xs: Parameters<typeof pageFooter>[0]) => pageFooter(xs).filter((l) => l.text).map((l) => (l.name ? l.name + ': ' + l.text : l.text));

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
(window as any).__pruneBridge = { React: { ...React }, ReactDOM: { ...ReactDOM }, ReactDOMClient };
(globalThis as any).requestAnimationFrame ||= (f: FrameRequestCallback) => setTimeout(() => f(performance.now()), 4);

// A query client in miniature, with the shape prune recognises (getQueryCache, getDefaultOptions): a query with no
// state starts 'pending', like TanStack Query 5's
let fetchesAnywhere = 0;
class MiniQuery { state: any; fetches = 0; constructor(public queryKey: any, public queryHash: string, state?: any) { this.state = state || { status: 'pending', data: undefined, fetchStatus: 'idle' }; } fetch() { this.fetches++; fetchesAnywhere++; return Promise.resolve(); } }
class MiniClient {
  queries = new Map<string, MiniQuery>();
  constructor(public opts: any = {}) {}
  getDefaultOptions() { return this.opts.defaultOptions || {}; }
  // one cache per client, like TanStack Query's
  private cache: any = null;
  getQueryCache() {
    if (this.cache) return this.cache;
    const qs = this.queries;
    return this.cache = { getAll: () => [...qs.values()], get: (h: string) => qs.get(h), remove: (q: MiniQuery) => qs.delete(q.queryHash),
      build: (_c: unknown, o: { queryKey: any; queryHash: string }, state?: any) => { let q = qs.get(o.queryHash); if (!q) { q = new MiniQuery(o.queryKey, o.queryHash, state); qs.set(o.queryHash, q); } return q; } };
  }
  getMutationCache() { return { build: () => ({}) }; }
}
const ClientCtx = React.createContext<MiniClient | null>(null);
// the component's own observer of one query, kept in a state hook like TanStack Query's
function useMini(hash: string) {
  const client = React.useContext(ClientCtx)!;
  const [obs] = React.useState(() => ({ getCurrentQuery: () => client.getQueryCache().get(hash)! }));
  return obs.getCurrentQuery().state;
}

function MessageList({ messages }: { messages: string[] }) {
  if (messages.length === 0) return <p>Start the chat</p>;
  return <ul>{messages.map((m) => <li key={m}>{m}</li>)}</ul>;
}
let reported = 0;
class Boundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  // what an app does after a child fails (a report): never run in a replica
  componentDidCatch() { reported++; void fetch('/log', { method: 'POST' }); }
  render() { return this.state.failed ? <p>Something went wrong</p> : this.props.children; }
}
// a boundary that draws something of its own instead of its children: its fallback can't be reached
class Elsewhere extends React.Component<{ children?: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <p>Broken</p> : <p>Own content</p>; }
}
// a boundary whose fallback is set only after drawing
class Later extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  componentDidCatch() { this.setState({ failed: true }); }
  render() { return this.state.failed ? <p>Later broken</p> : this.props.children; }
}
function Users() {
  const st = useMini('["users"]');
  // a query it builds from what it sees (another key): it must not fetch either
  if (st.status === 'pending') { React.useContext(ClientCtx)!.getQueryCache().build(null, { queryKey: ['more'], queryHash: '["more"]' }).fetch(); return <p>Loading users</p>; }
  if (st.status === 'error') return <p>Failed: {st.error.message}</p>;
  return <ol>{st.data.map((u: string) => <li key={u}>{u}</li>)}</ol>;
}

const live = new MiniClient();
live.queries.set('["users"]', new MiniQuery(['users'], '["users"]', { status: 'success', data: ['Ana', 'Bo'], fetchStatus: 'idle' }));
function App() {
  return <ClientCtx.Provider value={live}><Boundary><MessageList messages={['hi']} /></Boundary><Users /><Elsewhere /><Later><i>x</i></Later></ClientCtx.Provider>;
}

async function textOf(name: string, variant: string, states?: any[]) {
  const m = runtime.capture(findComponentsByName(name)[0]);
  if (states) getMoment(m.id)!.dataStates = states;
  const ids = runtime.variants(m.id, 'stageA').map((v: { id: string }) => v.id);
  if (!ids.includes(variant)) return { ids, text: null };
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = false;
  const r = await runtime.mount(m.id, variant, { settle: 0, isolated: true });
  const cell = getCell(r.cell)!;
  const text = cell.content.textContent;
  const errors = cell.errors.slice();
  runtime.unmount(r.cell);
  return { ids, text, errors };
}

describe('data states as cases, forced only in the replica', () => {
  const el = document.createElement('div'); document.body.appendChild(el);
  it('empties an array prop the render branches on', async () => {
    await act(async () => { ReactDOMClient.createRoot(el).render(<App />); });
    const r = await textOf('MessageList', 'data-empty', [{ state: 'empty', source: 'prop', path: ['messages'] }]);
    expect(r.text).toBe('Start the chat');
    // the app keeps its message
    expect(el.textContent).toContain('hi');
  });
  it('draws an error boundary with a child that throws, without running its componentDidCatch', async () => {
    resetLogs();
    // the app's own listener of errors on its window never sees the sample error (React 18 reports it there)
    let seen = 0; const onError = () => { seen++; };
    window.addEventListener('error', onError);
    const r = await textOf('Boundary', 'data-error');
    window.removeEventListener('error', onError);
    expect(seen).toBe(0);
    expect(r.text).toBe('Something went wrong');
    expect(el.textContent).not.toContain('Something went wrong');
    expect(reported).toBe(0);
    expect(writeLog()).toEqual([]);
  });
  it("takes its window error listener off when the last cell goes, with no clear of the whole runtime", async () => {
    const on: string[] = [], off: string[] = [];
    const add = window.addEventListener.bind(window), remove = window.removeEventListener.bind(window);
    window.addEventListener = ((type: string, ...rest: any[]) => { on.push(type); return (add as any)(type, ...rest); }) as any;
    window.removeEventListener = ((type: string, ...rest: any[]) => { off.push(type); return (remove as any)(type, ...rest); }) as any;
    // draws the case and closes it, as a page does
    try { await textOf('Boundary', 'data-error'); } finally { window.addEventListener = add; window.removeEventListener = remove; }
    expect(liveCells()).toBe(0);
    expect(on).toContain('error');
    expect(off).toContain('error');
  });
  it('makes no error case when the boundary does not draw its children: the case is not drawn', async () => {
    const r = await textOf('Elsewhere', 'data-error');
    expect(r.text).toBe('Own content');
    expect((r.errors || []).some((e) => e.kind === 'render')).toBe(true);
  });
  it('names a boundary whose fallback is set only after drawing', async () => {
    const r = await textOf('Later', 'data-error');
    expect(r.ids).not.toContain('data-error');
  });
  it('puts its own query in loading and in error in the replica\'s copy of the cache; the app\'s cache does not change', async () => {
    const states = [{ state: 'loading', source: 'query', lib: 'tanstack' }, { state: 'error', source: 'query', lib: 'tanstack' }];
    expect((await textOf('Users', 'data-loading', states)).text).toBe('Loading users');
    expect((await textOf('Users', 'data-error', states)).text).toBe('Failed: Example error message');
    const q = live.queries.get('["users"]')!;
    expect(q.state.status).toBe('success');
    expect(q.state.data).toEqual(['Ana', 'Bo']);
    expect(q.fetches).toBe(0);
    // the query the loading case built from what it saw was not fetched
    expect(fetchesAnywhere).toBe(0);
    expect(el.textContent).toContain('Ana');
    expect(writeLog()).toEqual([]);
  });
});

describe('what a data state can\'t show is named, never dropped', () => {
  const base: any = { props: { items: [] }, contexts: [], ownQueryHashes: [] };
  it('names a parent\'s, a computed one, a library prune does not force and one already shown', () => {
    const { cases, left } = dataPlan({ ...base, dataStates: [
      { state: 'loading', source: 'parent', by: 'suspense' }, { state: 'error', source: 'parent', by: 'boundary' },
      { state: 'empty', source: 'other' }, { state: 'loading', source: 'query', lib: 'swr' },
      { state: 'error', source: 'query', lib: 'tanstack' }, { state: 'empty', source: 'prop', path: ['items'] },
    ] });
    // the computed list is named here because the prop's empty can't be shown either (already the main example)
    expect(cases).toEqual([]);
    expect(left.map((x) => `${x.state} ${x.why}`)).toEqual(['loading suspense', 'error boundary', 'loading library', 'error no-query', 'empty already', 'empty derived']);
    const lines = leftNotes(left);
    expect(lines).toContain('Drawn by a parent component (Suspense), not this one: loading');
    expect(lines).toContain('Already shown in the main example: empty');
    expect(lines).toHaveLength(6);
  });
  it('puts the cases in the order a screen goes through: loading, empty, error', () => {
    const qc = { getQueryCache: () => ({ getAll: () => [{ queryKey: ['x'], queryHash: 'h', state: { data: [1] } }] }), getDefaultOptions: () => ({}) };
    const { cases } = dataPlan({ ...base, contexts: [{ value: qc }], ownQueryHashes: ['h'], dataStates: [
      { state: 'error', source: 'query', lib: 'tanstack' }, { state: 'empty', source: 'query', lib: 'tanstack', path: [] }, { state: 'loading', source: 'query', lib: 'tanstack' },
    ] });
    expect(cases.map((c) => c.id)).toEqual(['data-loading', 'data-empty', 'data-error']);
  });
  it('says when the code that draws it is not read (a library\'s component, a class), and when the reading was cut', () => {
    const lines = leftNotes(dataPlan({ ...base, props: { options: ['a'] }, statesNotRead: true, statesUnread: true, dataStates: [] }).left);
    // a library's component that takes no list (a Button): no line
    expect(dataPlan({ ...base, props: { label: 'x' }, statesNotRead: true, dataStates: [] }).left).toEqual([]);
    expect(lines).toEqual(["Some data states may be missing: prune couldn't read all of the component's code", "Data states come only from its props: prune can't read the code that draws this component"]);
  });
  it('says nothing about unread code next to an error boundary\'s drawn error', () => {
    expect(dataPlan({ ...base, statesNotRead: true, errorBoundary: 'render', dataStates: [] }).left).toEqual([]);
  });
  it('names a list it can\'t set only when no other branch of that state can be shown', () => {
    const { cases, left } = dataPlan({ ...base, props: { rows: [1] }, dataStates: [{ state: 'empty', source: 'prop', path: ['rows'] }, { state: 'empty', source: 'other' }] });
    expect(cases.map((c) => c.id)).toEqual(['data-empty']);
    expect(left).toEqual([]);
  });
  it('makes no case without a branch: no states, no cases', () => {
    expect(dataPlan({ ...base, dataStates: [] })).toEqual({ cases: [], left: [] });
  });
});
