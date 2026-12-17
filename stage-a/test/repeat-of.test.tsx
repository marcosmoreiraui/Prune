// @vitest-environment jsdom
// repeatOf, on its own so it also runs on React 18: which item of a list an
// element is, the lists it sits in, and only what the item shows (never a field's value, a token in a URL, an
// email that is not on screen, an id React made up).
import { act, memo, useId, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeAll, describe, expect, it } from 'vitest';
import { repeatOf } from '../runtime/gate';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const PEOPLE = [{ id: 'u-1', name: 'Ana', email: 'ana@corp.com', qty: 1 }, { id: 'u-2', name: 'Bruno', email: 'bruno@corp.com', qty: 2 }, { id: 'u-3', name: 'Carla', email: 'carla@corp.com', qty: 3 }];
function Row({ email, qty, children }: { email: string; qty: number; children: React.ReactNode }) {
  const id = useId();
  return <li data-email-hidden={email.length}><Cell id={id}>{children}</Cell><input value={String(qty * 7)} onChange={() => {}} /></li>;
}
function Cell({ id, children }: { id: string; children: React.ReactNode }) { return <span data-id={id}>{children}</span>; }
function People() {
  return <ul>{PEOPLE.map((p) => <Row key={p.id} email={p.email} qty={p.qty}><a href={`/people/${p.id}?token=SECRET${p.id}#x`}>{p.name}</a></Row>)}</ul>;
}
const GROUPS = [{ key: 'main', items: ['Home', 'Help', 'About'] }, { key: 'admin', items: ['Music', 'Help', 'Settings'] }];
function Menu() {
  return <nav>{GROUPS.map((g) => <section key={g.key}><h3>{g.key}</h3>{g.items.map((i) => <em key={i}>{i}</em>)}</section>)}</nav>;
}
const Item = memo(function Item({ label }: { label: string }) { const [n, setN] = useState(0); return <span data-n={n}><a href={`/go/${label}`}>{label}</a><button onClick={() => setN(n + 1)}>{label}</button></span>; });
function Links() { return <p>{['Ana', 'Bruno'].map((n) => <b key={n} data-to={`https://user:pass@interno.corp/reset/abc123${n}`}>{`Reset ${n}`}</b>)}</p>; }
function Buttons() { return <div>{['x', 'y', 'z'].map((l) => <Item key={l} label={l + 'label'} />)}</div>; }

beforeAll(async () => {
  const el = document.createElement('div'); document.body.appendChild(el);
  await act(async () => { createRoot(el).render(<main><People /><Menu /><Buttons /><Links /></main>); });
});
const byText = (sel: string, t: string, n = 0) => [...document.querySelectorAll(sel)].filter((e) => e.textContent === t)[n]!;

describe('repeatOf', () => {
  it('keeps out what is not on screen: a typed value, a token, an email, an id React made up', () => {
    const r = repeatOf(byText('a', 'Bruno'))!;
    expect(r).toMatchObject({ index: 2, count: 3 });
    const wire = JSON.stringify(r);
    for (const secret of ['14', 'SECRET', 'bruno@corp.com', '«', ':r', '_r_']) expect(wire).not.toContain(secret);
    // the path of a link goes, without its query or hash
    expect(r.props).toEqual(expect.arrayContaining([{ component: 'a', prop: 'href', value: '/people/:id' }]));
    expect(wire).not.toContain('u-2');
    // the key is an id of the database, not on screen: it stays out
    expect(r.key).toBeNull();
    // the field itself: its value never goes
    expect(JSON.stringify(repeatOf(document.querySelectorAll('input')[1]))).not.toContain('14');
  });

  it('sends a link as a path of words and what is on screen, and another site as its host only', () => {
    const r = repeatOf(byText('b', 'Reset Bruno'))!;
    const wire = JSON.stringify(r);
    for (const secret of ['user', 'pass', 'abc123', 'reset/']) expect(wire).not.toContain(secret);
    expect(r.props).toEqual(expect.arrayContaining([{ component: 'b', prop: 'data-to', value: 'https://interno.corp' }]));
  });

  it('in a list inside a list, says which item of the outer one too', () => {
    const inMain = repeatOf(byText('em', 'Help', 0))!;
    const inAdmin = repeatOf(byText('em', 'Help', 1))!;
    expect(inMain).toMatchObject({ index: 2, count: 3, key: 'Help', outer: [{ index: 1, count: 2, key: 'main' }] });
    expect(inAdmin).toMatchObject({ index: 2, count: 3, key: 'Help', outer: [{ index: 2, count: 2, key: 'admin' }] });
  });

  // Not a proof that repeatOf reads the current fiber: in jsdom this passes without currentOf too (a prop was lost after a re-render in a browser). It keeps the result stable.
  it('reads the same after an item draws again (the fiber on the DOM may be the old one)', async () => {
    const button = byText('button', 'ylabel') as HTMLButtonElement;
    const link = byText('a', 'ylabel');
    const before = repeatOf(link);
    expect(before).toMatchObject({ index: 2, count: 3, props: [{ component: expect.stringMatching(/^Item/), prop: 'label', value: 'ylabel' }, { component: 'a', prop: 'href', value: '/go/ylabel' }] });
    for (let i = 0; i < 3; i++) {
      await act(async () => { button.click(); });
      expect(repeatOf(link)).toEqual(before);
    }
  });
});
