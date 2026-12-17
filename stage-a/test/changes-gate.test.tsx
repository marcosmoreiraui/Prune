// @vitest-environment jsdom
// Which instance the review of a change opens: the one defined in the file the agent named, also
// when a bundle renamed its function, never another of the same name; and one that renders only a portal.
import { act } from 'react';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { mountedOnScreen, sameInstance } from '../runtime/gate';
import type { SourceLocation } from '../runtime/source';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// two components named Card in two folders, one written by a bundle as Card2, one with nothing to show
function CardA() { return <article data-from="a">A</article>; }
CardA.displayName = 'Card';
function Card2() { return <article data-from="b">B</article>; }
function Dialog() { return createPortal(<div data-from="portal">In a portal</div>, document.body); }
function Hidden() { return null; }
const FILES = new Map<unknown, SourceLocation>([
  [CardA, { file: 'src/a/Card.tsx', absFile: '/app/src/a/Card.tsx', line: 1, column: 1, library: false }],
  [Card2, { file: 'src/b/Card.tsx', absFile: '/app/src/b/Card.tsx', line: 1, column: 1, library: false, name: 'Card' }],
]);
const locate = async (f: any) => FILES.get(f.type) || null;
const typeOf = (x: any) => x && x.fiber.type;

beforeAll(async () => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ x: 0, y: 0, left: 0, top: 0, right: 100, bottom: 40, width: 100, height: 40, toJSON() {} } as DOMRect);
  const el = document.createElement('div'); document.body.appendChild(el);
  await act(async () => { createRoot(el).render(<main><CardA /><Card2 /><Dialog /><Hidden /></main>); });
});

describe('the instance a review opens', () => {
  it('is the one defined in the named file, renamed by the bundle or not', async () => {
    const [b, a] = await mountedOnScreen([{ name: 'Card', file: 'src/b/Card.tsx' }, { name: 'Card', file: './src/a/Card.tsx' }], locate);
    expect(typeOf(b)).toBe(Card2);
    expect(b!.element.getAttribute('data-from')).toBe('b');
    expect(typeOf(a)).toBe(CardA);
  });
  it('prefers the path written the same way to one that only ends like it (a monorepo)', async () => {
    const files = new Map<unknown, SourceLocation>([
      [CardA, { file: 'packages/other/src/b/Card.tsx', absFile: '/m/packages/other/src/b/Card.tsx', line: 1, column: 1, library: false }],
      [Card2, { file: 'src/b/Card.tsx', absFile: '/m/src/b/Card.tsx', line: 1, column: 1, library: false, name: 'Card' }],
    ]);
    const [x] = await mountedOnScreen([{ name: 'Card', file: 'src/b/Card.tsx' }], async (f: any) => files.get(f.type) || null);
    expect(typeOf(x)).toBe(Card2);
  });
  it('is none when the named file is another than every instance on the screen', async () => {
    expect(await mountedOnScreen([{ name: 'Card', file: 'src/c/Card.tsx' }], locate)).toEqual([null]);
  });
  it('is the first shown when no file was named or none can be read', async () => {
    const [x] = await mountedOnScreen([{ name: 'Card' }], locate);
    expect(typeOf(x)).toBe(CardA);
    const [y] = await mountedOnScreen([{ name: 'Card', file: 'src/b/Card.tsx' }], async () => null);
    expect(typeOf(y)).toBe(CardA);
  });
  it('finds a component that renders only a portal by what its portal shows', async () => {
    const [d] = await mountedOnScreen([{ name: 'Dialog' }], locate);
    expect(d!.element.getAttribute('data-from')).toBe('portal');
  });
  it('is none for one that shows nothing or is not mounted', async () => {
    expect(await mountedOnScreen([{ name: 'Hidden' }, { name: 'Ghost' }], locate)).toEqual([null, null]);
  });
  it('tells the same instance through its alternate', () => {
    const f: any = { alternate: null }; const g: any = { alternate: f }; f.alternate = g;
    expect(sameInstance(f, g)).toBe(true);
    expect(sameInstance(f, { alternate: null } as any)).toBe(false);
  });
});
