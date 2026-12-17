import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { createPropsService } from '../server/props.mjs';

// Data states from the render's branches (server/states.mjs), read with the checker over a fixture with
// miniature TanStack Query, SWR and React types.
const root = path.resolve(__dirname, 'fixtures/states');
const typescript = createRequire(__filename)('typescript5');
const svc = createPropsService({ root, typescript });
const file = path.join(root, 'States.tsx');
const at = (text: string) => { const lines = fs.readFileSync(file, 'utf8').split('\n'); const i = lines.findIndex((l) => l.includes(text)); return { file, line: i + 1, column: lines[i].indexOf(text) + 1 }; };
const statesOf = (decl: string) => {
  const r = svc.props(at(decl)) as { error?: string; states: { state: string; source: string; lib?: string; path?: string[]; by?: string }[] };
  expect(r.error).toBeUndefined();
  return r.states.map((s) => [s.state, s.source, s.lib || '', (s.path || []).join('.'), s.by || ''].join(' ').trim());
};

// the first question builds the checker's program: slow on a loaded machine
describe('data states from the render', { timeout: 60000 }, () => {
  it('reads a query\'s loading, error and empty from its fields, by the library\'s types', () => {
    expect(statesOf('export function UserList')).toEqual(['loading query tanstack', 'error query tanstack', 'empty query tanstack']);
  });
  it('follows the result kept whole, the status compared, and a list inside the data', () => {
    // isFetching is a refetch with the data shown, not the first load: not read
    expect(statesOf('export function PagedList').sort()).toEqual(['empty query tanstack items', 'error query tanstack'].sort());
  });
  it('takes "no data yet" for loading', () => {
    expect(statesOf('export function Profile')).toEqual(['loading query tanstack']);
  });
  it('reads an array prop\'s empty and an error-typed prop, never a boolean by its name', () => {
    expect(statesOf('export function Messages').sort()).toEqual(['empty prop  messages', 'error prop  failure'].sort());
  });
  it('skips a branch that draws nothing, and follows a list made from a prop with array methods', () => {
    expect(statesOf('export function Table')).toEqual(['empty prop  rows']);
  });
  it('names a list it cannot set, and follows a flag made of query fields', () => {
    expect(statesOf('export function Other').sort()).toEqual(['empty other', 'loading query tanstack'].sort());
  });
  it('leaves a suspending hook\'s and use()\'s loading and error to a parent', () => {
    expect(statesOf('export function Suspended').sort()).toEqual(['error parent react  boundary', 'error parent tanstack  boundary', 'loading parent react  suspense', 'loading parent tanstack  suspense'].sort());
  });
  it('reads nothing from a comparison that doesn\'t tell a state apart', () => {
    expect(statesOf('export function Unclear')).toEqual([]);
  });
  it('reads SWR\'s fields', () => {
    expect(statesOf('export function Avatar')).toEqual(['loading query swr', 'error query swr']);
  });
});
