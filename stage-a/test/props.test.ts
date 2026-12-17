import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { createPropsService } from '../server/props.mjs';

const root = path.resolve(__dirname, 'fixtures/props');
const typescript = createRequire(__filename)('typescript5');
const svc = createPropsService({ root, typescript });
const file = path.join(root, 'Chip.tsx');
const more = path.join(root, 'More.tsx');
// the line of a fixture that contains a text, 1-based, and the column of the text on it
const at = (f: string, text: string) => { const lines = fs.readFileSync(f, 'utf8').split('\n'); const i = lines.findIndex((l) => l.includes(text)); return { file: f, line: i + 1, column: lines[i].indexOf(text) + 1 }; };
// an answer, or the test fails with the error the service gave
const ok = (r: any) => { expect(r.error).toBeUndefined(); return r as { names: string[]; props: Record<string, { lib?: string; [k: string]: any }>; branches: { never: string[]; required: string[]; only: Record<string, any[]> }[]; left?: Record<string, string>; omitted?: number }; };

describe('props from the type checker', () => {
  const r = ok(svc.props({ file, line: 6, column: 5 }));
  it('finds the component at a position inside it', () => expect(r.names[0]).toBe('Chip'));
  it('reads literal unions, numbers, booleans and names from another file', () => {
    expect(r.props.tone.values).toEqual(expect.arrayContaining(['neutral', 'danger']));
    expect(r.props.size.values).toEqual(expect.arrayContaining([1, 2, 3]));
    expect(r.props.rounded.values).toEqual(expect.arrayContaining([true, false]));
    expect(r.props.startIcon.total).toBe(18);
    expect(r.props.withDot.values).toEqual([true]);
  });
  it('keeps the branches: an icon and a dot never go together', () => {
    expect(r.branches.some((b) => b.never.includes('withDot') && !b.never.includes('startIcon'))).toBe(true);
    expect(r.branches.some((b) => b.never.includes('startIcon') && !b.never.includes('withDot'))).toBe(true);
  });
  it('tells content, functions and nodes apart', () => {
    expect(r.props.label.free).toContain('string');
    expect(r.props.onPick.fn).toBe(true);
    expect(r.props.extra.node).toBe(true);
  });
  it('reads defaults from the destructuring', () => {
    expect(r.props.tone.def).toBe('neutral');
    expect(r.props.size.def).toBe(2);
    expect(r.props.rounded.def).toBe(false);
  });
  it('reads a wrapped component through its public contract', () => {
    const w = ok(svc.props({ file, line: 11, column: 10 }));
    expect(w.names[0]).toBe('Wrapped');
    expect(Object.keys(w.props).sort()).toEqual(['open', 'side']);
  });
  it('reads nothing outside the root', () => {
    expect(svc.props({ file: '/etc/hosts', line: 1, column: 1 }).error).toBeTruthy();
    expect(svc.props({ file: path.join(root, '../../../package.json'), line: 1, column: 1 }).error).toBeTruthy();
  });
});

describe('what is a node, and what is data', () => {
  const l = ok(svc.props(at(more, 'props.options.map')));
  it('a callback inside a component is not the component', () => expect(l.names[0]).toBe('List'));
  it('a list of options or an object holding a node is data, not a node', () => {
    expect(l.props.options.node).toBe(false);
    expect(l.props.action.node).toBe(false);
    expect(l.props.header.node).toBe(true);
    expect(l.props.density.values).toEqual(['compact', 'cozy']);
  });
  it('says what a node prop accepts, by its type: text (ReactNode) or one element', () => {
    expect(ok(svc.props({ file, line: 6, column: 5 })).props.extra.accepts).toBe('text');
    expect(l.props.header.accepts).toBe('element');
  });
});

describe('components the checker reads beyond functions', () => {
  it('a class component: the type of this.props', () => {
    const c = ok(svc.props(at(more, 'render()')));
    expect(c.names).toContain('Boundary');
    expect(c.props.tone.values).toEqual(['quiet', 'loud']);
  });
  it('a discriminated union keeps what each branch narrows; never in an intersection is never', () => {
    const a = ok(svc.props(at(more, 'data-k')));
    expect(a.props.iconSlot).toBeUndefined();
    expect(a.branches.map((b) => b.only.kind).sort()).toEqual([['button'], ['link']]);
    expect(a.branches.find((b) => b.only.kind?.[0] === 'link')!.required).toContain('href');
  });
  it('the line that renders a component leads to its declaration, through imports and displayName', () => {
    expect(ok(svc.propsAtUse({ ...at(more, '<Chip'), name: 'Chip' })).names[0]).toBe('Chip');
    expect(ok(svc.propsAtUse({ ...at(more, '<Sheet.Header'), name: 'Sheet.Header' })).names).toContain('Sheet.Header');
  });
  it('by name, when the page has no stack for it', () => {
    expect(ok(svc.propsByName({ name: 'Chip' })).props.tone).toBeTruthy();
    expect(ok(svc.propsByName({ name: 'Sheet.Header' })).props.showClose.values).toEqual(expect.arrayContaining([true, false]));
    expect(svc.propsByName({ name: 'Nope' }).error).toBeTruthy();
  });
  it('by name and owner: the `<Chip` the owner writes', () => {
    expect(ok(svc.propsByName({ name: 'Chip', owner: 'Page' })).names[0]).toBe('Chip');
  });
  it('two components with the same name: the file the gate picked says which, not the folders', () => {
    const near = path.join(root, 'homonyms/kit/KitScreen.tsx');
    // by folders alone, the one next to `near`
    expect(Object.keys(ok(svc.propsByName({ name: 'Toggle', near })).props)).toEqual(['shape']);
    // the gate resolved the component to the other file: that one
    const file = path.join(root, 'homonyms/ui/Toggle.tsx');
    expect(Object.keys(ok(svc.propsByName({ name: 'Toggle', near, file })).props)).toEqual(['size']);
  });
});

describe('props the checker sets aside', () => {
  const c = ok(svc.props(at(more, 'data-card')));
  it('names them with a reason instead of dropping them', () => {
    expect(Object.keys(c.props)).toEqual(['tone']);
    expect(c.left).toEqual({ className: 'styling', children: 'content' });
  });
});

describe('a tag on the last line of a file', () => {
  it('is found on that line, even with no newline after it', () => {
    const text = fs.readFileSync(more, 'utf8');
    expect(text.endsWith('\n')).toBe(false);
    expect(ok(svc.propsAtUse({ ...at(more, '<Chip label="last"'), name: 'Chip' })).names[0]).toBe('Chip');
  });
});

describe('props inherited from a library', () => {
  const lib = path.join(root, 'Lib.tsx');
  it('a component that re-exposes a library type gets the library props, not the HTML ones', () => {
    const t = ok(svc.props(at(lib, 'data-toggle')));
    expect(Object.keys(t.props).sort()).toEqual(['checked', 'disabled', 'onCheckedChange', 'size']);
    expect(t.props.size.values).toEqual(['sm', 'md']);
    expect(t.props.checked.own).toBe(false);
  });
  it('a component that extends a button gets no HTML attribute beyond disabled', () => {
    expect(Object.keys(ok(svc.props(at(lib, 'data-plain'))).props).sort()).toEqual(['disabled', 'tone']);
  });
});

describe('library props, the edges', () => {
  const lib = path.join(root, 'Lib.tsx');
  it('marks a library prop with its package', () => expect(ok(svc.props(at(lib, 'data-toggle'))).props.checked.lib).toBe('@acme/switch'));
  it('a prop a library adds to React\'s own interfaces is an element attribute', () => {
    const e = ok(svc.props(at(lib, 'data-emo')));
    expect(Object.keys(e.props)).toEqual(['disabled']);
    expect(e.left?.css).toBe('html');
  });
  it('past the cap, the component\'s own props come first', () => {
    const b = ok(svc.props(at(lib, 'data-big')));
    expect(b.props.tone).toBeTruthy();
    expect(Object.values(b.left || {}).filter((r) => r === 'limit').length).toBe(11);
  });
});

describe('GET /props', () => {
  it('a file with a name and no line is where the component is declared, not a position', async () => {
    // @ts-ignore plain ESM module
    const { propsQuery } = await import('../server/server.mjs');
    const q = propsQuery(new URLSearchParams({ name: 'Toggle', file: '/app/ui/Toggle.tsx', near: '/app/kit/KitScreen.tsx' }));
    expect(q).toEqual({ op: 'name', args: { name: 'Toggle', file: '/app/ui/Toggle.tsx', near: '/app/kit/KitScreen.tsx', owner: '' } });
    expect(propsQuery(new URLSearchParams({ name: 'A', file: '/app/a.tsx', line: '', column: '' })).op).toBe('name');
    expect(propsQuery(new URLSearchParams({ file: '/app/a.tsx', line: '3', column: '1' })).op).toBe('at');
    expect(propsQuery(new URLSearchParams({ file: '/app/a.tsx', line: '3', column: '1', name: 'A' })).op).toBe('use');
  });
});

describe('a tsconfig.json that only references other projects', () => {
  // create-vite writes "files": [] plus references to tsconfig.app.json and tsconfig.node.json; a program on
  // the top tsconfig never loads the source of a referenced project
  const pill = path.join(root, 'references/src/Pill.tsx');
  it('reads the props from the referenced project that includes the file', () => {
    const r = ok(svc.propsByName({ name: 'Pill', file: pill }));
    expect(Object.keys(r.props).sort()).toEqual(['compact', 'tone']);
    expect(r.props.tone.def).toBe('plain');
  });
  it('finds a file created after the projects were read', () => {
    const later = path.join(root, 'references/src/Later.tsx');
    try {
      fs.writeFileSync(later, 'export function Later({ size = 1 }: { size?: 1 | 2 }) { return <i data-size={size} />; }\n');
      // by position (the name index is built once: a new file is not in it, a known limit)
      const r = ok(svc.props({ file: later, line: 1, column: 20 }));
      expect(r.props.size.values).toEqual(expect.arrayContaining([1, 2]));
    } finally { fs.rmSync(later, { force: true }); }
  });
});


describe('a library component the app writes as it is', () => {
  it('has its props read at the element the app writes, from the library\'s types', () => {
    const f = path.join(root, 'UsesLib.tsx');
    const r = ok(svc.propsAtUse({ ...at(f, '<Root'), name: 'Root' }));
    expect(r.props.size).toMatchObject({ values: ['sm', 'md'], lib: '@acme/switch' });
    expect(r.props.checked.lib).toBe('@acme/switch');
  });
});
