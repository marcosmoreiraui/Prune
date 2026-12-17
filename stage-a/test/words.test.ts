// The page's words for a prop, a library's file and the .md's text: read by how a
// name is written, never by which prop, component or library it is.
import { describe, expect, it } from 'vitest';
import { internalProp, nameWords, propWords } from '../canvas/words';
import { packageOf } from '../ui/components/Battery';
import { blocksOf, docTextHeight, LINE, GAP } from '../canvas/DocText';
import { playOrder } from '../canvas/Playground';
import type { PlayControl } from '../canvas/Playground';
import { pageFooter } from '../canvas/notes';

describe('a prop in words', () => {
  it('splits camelCase, PascalCase, kebab-case and snake_case, a capital first', () => {
    expect(propWords('loadingPosition')).toBe('Loading position');
    expect(propWords('fullWidth')).toBe('Full width');
    expect(propWords('full-width')).toBe('Full width');
    expect(propWords('icon_placement')).toBe('Icon placement');
    expect(propWords('IconPosition')).toBe('Icon position');
    expect(propWords('size')).toBe('Size');
    expect(propWords('aria-invalid')).toBe('Aria invalid');
  });
  it('keeps an acronym, and is all lower case inside a sentence', () => {
    expect(propWords('iconURL')).toBe('Icon URL');
    expect(propWords('URLPath')).toBe('URL path');
    expect(propWords('loadingPosition', true)).toBe('loading position');
    expect(nameWords('htmlType')).toEqual(['html', 'Type']);
  });
  it('tells a prop the component keeps for itself by JavaScript\'s «_»', () => {
    expect(internalProp('_skipSemantic')).toBe(true);
    expect(internalProp('skip')).toBe(false);
    expect(internalProp(undefined)).toBe(false);
  });
});

describe('the last lines', () => {
  it('have no line for a prop the component keeps for itself, and name each in words', () => {
    const lines = pageFooter([{ prop: '_skipSemantic', reason: 'limit' }, { prop: 'loadingPosition', reason: 'no-sample' }, { prop: 'htmlType', other: 'iconPosition', reason: 'cross-none' }]);
    expect(lines.map((l) => l.label)).toEqual(['Html type × Icon position', 'Loading position']);
    // the request keeps the code's name
    expect(lines[1].ask).toEqual({ prop: 'loadingPosition' });
  });
  it('mark as in the code only the variants the page had no room for', () => {
    const [limit, sample, none] = pageFooter([{ prop: 'a', reason: 'limit', values: 1, missing: ['x'] }, { prop: 'b', reason: 'sample', values: 3 }, { prop: 'c', reason: 'no-branch' }]);
    expect(limit.ask!.inCode).toBe(true);
    expect(sample.ask!.inCode).toBe(true);
    expect(none.ask!.inCode).toBeUndefined();
    // a prop that is both: one the page had no room for, one not in the code: not in the code
    const [both] = pageFooter([{ prop: 'a', reason: 'limit', values: 1, missing: ['x'] }, { prop: 'a', reason: 'no-sample' }]);
    expect(both.ask).toEqual({ prop: 'a', values: ['x'] });
  });
});

describe('a library\'s file on the bar', () => {
  it('is its package\'s name', () => {
    expect(packageOf('node_modules/antd/es/button/button.js')).toBe('antd');
    expect(packageOf('/app/node_modules/@mui/material/Button/Button.js')).toBe('@mui/material');
    expect(packageOf('node_modules/.pnpm/antd@5.1.0/node_modules/antd/es/button/index.js')).toBe('antd');
    expect(packageOf('src/components/ui/button.tsx')).toBeNull();
  });
});

describe('the .md\'s text', () => {
  it('reads headings, ordered lists and fenced code as such, not as their raw marks', () => {
    expect(blocksOf('Intro.\n\n### destructive\nUse it to delete.\n\n1. one\n2. two\n\n```tsx\nconst a = 1;\n\nconst b = 2;\n```')).toEqual([
      { list: false, text: 'Intro.' },
      { list: false, heading: 3, text: 'destructive' },
      { list: false, text: 'Use it to delete.' },
      { list: true, ordered: true, items: ['one', 'two'] },
      { list: false, code: true, text: 'const a = 1;\n\nconst b = 2;' },
    ]);
    // a code block keeps its lines
    expect(docTextHeight('```\na\nb\n```', 1000, (s) => s.length * 10)).toBe(2 * LINE);
    expect(docTextHeight('### x\ny', 1000, (s) => s.length * 10)).toBe(2 * LINE + GAP);
  });
});

describe('the playground\'s order', () => {
  const ctl = (prop: string, kind: PlayControl['kind'] = 'values'): PlayControl => ({ prop, kind, values: ['a', 'b'], current: 0, def: null, generic: false });
  const cs = [ctl('children', 'content'), ctl('size'), ctl('tone'), ctl('ripple', 'flag')];
  it('folds every prop but the slots\' content until the page has judged them', () => {
    const o = playOrder(cs, null, new Set());
    expect(o.first.map((c) => c.prop)).toEqual(['children']);
    expect(o.more.map((c) => c.prop)).toEqual(['size', 'tone', 'ripple']);
  });
  it('shows one alone instead of a button that opens one', () => {
    const o = playOrder(cs, new Set(['tone']), new Set());
    expect(o.more).toEqual([]);
    expect(o.first.map((c) => c.prop)).toEqual(['children', 'size', 'tone', 'ripple']);
  });
});
