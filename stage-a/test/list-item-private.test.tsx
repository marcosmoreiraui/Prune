// @vitest-environment jsdom
// A comment on an item of a list says which one with values the item shows on screen only: never what
// someone typed into an editable box, nor a hidden part's text or title.
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it } from 'vitest';
import { repeatOf } from '../runtime/gate';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

function Row({ note, token, title }: { note: string; token: string; title: string }) {
  return <li><span>{title}</span><div contentEditable suppressContentEditableWarning>{note}</div><span hidden title={token}>{token}</span></li>;
}

it('takes neither the editable text nor the hidden token as a distinguishing value', async () => {
  const el = document.createElement('div'); document.body.appendChild(el);
  const rows = [{ id: 'a', title: 'Alpha', note: 'private draft alpha', token: 'tok-secret-a' }, { id: 'b', title: 'Beta', note: 'private draft beta', token: 'tok-secret-b' }];
  await act(async () => { createRoot(el).render(<ul>{rows.map((r) => <Row key={r.id} {...r} />)}</ul>); });
  const r = repeatOf(el.querySelectorAll('li')[1].querySelector('span')!)!;
  const said = JSON.stringify(r);
  expect(said).toContain('Beta');
  expect(said).not.toMatch(/private draft|tok-secret/);
});
