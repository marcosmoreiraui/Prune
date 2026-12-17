// Where a component's code writes the element it returns: Safari's stacks keep no line for it (a comment on it would
// carry the file alone). Told only when the code has one such element; a guess is not given.
import { createRequire } from 'node:module';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createPropsService } from '../server/props.mjs';

const typescript = createRequire(import.meta.url)('typescript5');
const root = path.resolve(__dirname, 'fixtures/returned');
const svc: any = createPropsService({ root, typescript });
const at = (line: number, name: string, tag: string, file = 'parts.tsx') => svc.returned({ file: path.join(root, file), line, column: line === 8 ? 45 : 12, name, tag });

describe('the element a component returns', () => {
  it('its line, not the one of a function inside it', () => { expect(at(2, 'One', 'ul')).toEqual({ line: 5, column: 5 }); });
  it('of several, the one with that tag', () => {
    expect(at(8, 'Two', 'span')).toMatchObject({ line: 8 });
    expect(at(8, 'Two', 'span').column).toBeGreaterThan(at(8, 'Two', 'a').column);
  });
  it('one whose tag is a variable', () => { expect(at(13, 'Poly', 'button')).toMatchObject({ line: 15 }); });
  it('nothing when it could be what another function gives, another component\'s, or one whose tag is a variable', () => {
    expect(at(18, 'Helper', 'div').error).toBe('returns what another function gives');
    expect(at(22, 'Wraps', 'div').error).toBe('no such returned element');
    expect(at(22, 'Wraps', 'Layout')).toMatchObject({ line: 23 });
    expect(at(25, 'Poly2', 'div').error).toBe('several returned elements');
    // what it was given was written before the return, and kept its line
    expect(at(28, 'Given', 'p')).toMatchObject({ line: 29 });
  });
  it('nothing when it cannot be told, or the place is not that component', () => {
    expect(at(9, 'Same', 'div').error).toBe('several returned elements');
    expect(at(2, 'One', 'li').error).toBe('no such returned element');
    expect(at(2, 'Two', 'a').error).toBe('no such component at that position');
    expect(at(1, 'One', 'ul', '../../../package.json').error).toMatch(/outside the app/);
  });
});
