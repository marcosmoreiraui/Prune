// The component's .md read back for the page: description, sections, and variants written with
// literal values; a variant prune can't draw stays on the page with its reason
import { describe, expect, it } from 'vitest';
import { docCases, parseDoc, parseJsx } from '../runtime/doc';

const MD = `# Button

Starts an action. Use one primary button per view.

## When to use

- To submit a form
- To open a dialog

## On dark backgrounds

### Ghost

Ghost buttons go on coloured surfaces.

\`\`\`jsx prune background="#141414"
<Button type="primary" ghost>Ghost</Button>
\`\`\`

### Misspelt

\`\`\`jsx prune
<Button shapee="circle">A</Button>
\`\`\`

## Icon only

\`\`\`jsx prune
<Button shape="circle" aria-label="Add">
  <svg viewBox="0 0 24 24" width={16} height={16}><path d="M11 5h2v14h-2z" fill="currentColor" /></svg>
</Button>
\`\`\`

\`\`\`jsx prune
<Button onClick={() => go()}>Go</Button>
\`\`\`

\`\`\`jsx prune
<Button><AddIcon /></Button>
\`\`\`

\`\`\`jsx prune
<Link href="/">Home</Link>
\`\`\`
`;

describe('the .md, read', () => {
  const doc = parseDoc(MD);
  it('takes the text before the first section as the description, and every ## as a section in order', () => {
    expect(doc.description).toBe('Starts an action. Use one primary button per view.');
    expect(doc.sections.map((s) => s.title)).toEqual(['When to use', 'On dark backgrounds', 'Icon only']);
    expect(doc.sections[0].text).toBe('- To submit a form\n- To open a dialog');
  });
  it('reads each jsx prune block as a variant named by the ### above it, with its background', () => {
    const dark = doc.sections[1];
    expect(dark.variants.map((v) => [v.name, v.background, v.note])).toEqual([['Ghost', '#141414', 'Ghost buttons go on coloured surfaces.'], ['Misspelt', null, '']]);
    expect(dark.text).toBe('');
    expect(doc.sections[2].variants.map((v) => v.name)).toEqual(['Icon only', 'Icon only', 'Icon only', 'Icon only']);
  });
  it('parses one element with literal values, text and nested tags; anything computed is named', () => {
    const el = parseJsx('<Button type="primary" n={2} on size={"sm"}>\n  Save\n  <svg width={16}><path d="M0" /></svg>\n</Button>');
    expect(el.props).toEqual({ type: 'primary', n: 2, on: true, size: 'sm' });
    expect(el.children[0]).toBe('Save');
    expect(el.children[1]).toMatchObject({ tag: 'svg', props: { width: 16 }, children: [{ tag: 'path', props: { d: 'M0' } }] });
    expect(parseJsx('<B onClick={() => x()} {...rest} />').computed).toEqual(['onClick', '{…}']);
    expect(() => parseJsx('<B>text</C>')).toThrow();
  });
});

describe('the .md variants, as cases', () => {
  const known = new Set(['type', 'ghost', 'shape', 'aria-label', 'onClick', 'children', 'className']);
  const build = (el: any) => (el.tag === 'AddIcon' ? null : { el: el.tag });
  const { cases, sections } = docCases(parseDoc(MD), 'Button', known, ['type', 'shape', 'size'], { className: 'x', children: 'Captured' }, build);
  const byName = (i: number) => cases[i];
  it('a variant with a prop the type does not have stays on the page with its reason, and is not drawn', () => {
    expect(byName(1).notDrawn).toEqual({ key: 'battery.docNoProp', vars: { name: 'Button', prop: 'shapee' } });
    expect(byName(1).at).toBeUndefined();
    expect(byName(1).place.col.text).toBe('Misspelt');
  });
  it('sets what the variant writes and puts the design props and class it leaves out back to their default', () => {
    const ghost = byName(0);
    expect(ghost.notDrawn).toBeNull();
    expect(ghost.background).toBe('#141414');
    const changes = [ghost.at!, ...(ghost.more || [])].map((c) => [c.path[0], c.fn(undefined)]);
    expect(changes).toEqual([['type', 'primary'], ['ghost', true], ['shape', undefined], ['size', undefined], ['className', undefined], ['children', 'Ghost']]);
  });
  it('draws lowercase tags as written; keeps the reason for a computed value, a component not on the page and another root', () => {
    const icon = byName(2);
    expect(icon.notDrawn).toBeNull();
    const kids = [icon.at!, ...(icon.more || [])].find((c) => c.path[0] === 'children')!.fn(undefined);
    expect(kids).toEqual({ el: 'svg' });
    expect(cases.slice(3).map((c) => c.notDrawn)).toEqual([
      { key: 'battery.docNotLiteral', vars: { prop: 'onClick' } },
      { key: 'battery.docNoElement', vars: { tag: 'AddIcon' } },
      { key: 'battery.docOtherTag', vars: { tag: 'Link', name: 'Button' } },
    ]);
  });
  it('places each variant in its section, after the page\'s own; without types, props are not checked', () => {
    expect(sections.map((s) => s.id)).toEqual(['doc:0', 'doc:1', 'doc:2']);
    expect(cases.map((c) => c.place.section)).toEqual(['doc:1', 'doc:1', 'doc:2', 'doc:2', 'doc:2', 'doc:2']);
    const loose = docCases(parseDoc(MD), 'Button', null, [], {}, build).cases;
    expect(loose[1].notDrawn).toBeNull();
  });
});

// A .md can't make a case load or run anything, nor hang
// or empty the page
describe('the .md, from a hostile file', () => {
  const one = (code: string, bg = '') => parseDoc('## S\n\n```jsx prune' + (bg ? ` background="${bg}"` : '') + '\n' + code + '\n```\n');
  const run = (code: string) => docCases(one(code), 'Button', null, [], {}, () => ({})).cases[0].notDrawn;
  it('draws only text marks and SVG shapes, with no attribute that loads or runs something', () => {
    expect(run('<Button><iframe src="/" /></Button>')).toEqual({ key: 'battery.docTagNotDrawn', vars: { tag: 'iframe' } });
    expect(run('<Button><img src="/api/x" /></Button>')).toEqual({ key: 'battery.docTagNotDrawn', vars: { tag: 'img' } });
    expect(run('<Button><svg><image href="/x" /></svg></Button>')).toEqual({ key: 'battery.docTagNotDrawn', vars: { tag: 'image' } });
    expect(run('<Button><svg onload="x()"><path d="M0" /></svg></Button>')).toEqual({ key: 'battery.docAttrNotDrawn', vars: { attr: 'onload', tag: 'svg' } });
    expect(run('<Button><span style="color:red">a</span></Button>')).toEqual({ key: 'battery.docAttrNotDrawn', vars: { attr: 'style', tag: 'span' } });
    expect(run('<Button><svg viewBox="0 0 2 2"><path d="M0" fill="currentColor" /></svg></Button>')).toBeNull();
  });
  it('takes a colour as background, never something that loads', () => {
    expect(one('<Button />', '#1f1f1f').sections[0].variants[0].background).toBe('#1f1f1f');
    expect(one('<Button />', 'rgb(0 0 0 / 50%)').sections[0].variants[0].background).toBe('rgb(0 0 0 / 50%)');
    expect(one('<Button />', 'url(/api/x)').sections[0].variants[0].background).toBeNull();
  });
  it('a variant too deep is not read, and the rest of the .md still is', () => {
    const deep = '<Button>' + '<span>'.repeat(3000) + '</span>'.repeat(3000) + '</Button>';
    const doc = parseDoc('Desc.\n\n## S\n\n```jsx prune\n' + deep + '\n```\n\n```jsx prune\n<Button>Ok</Button>\n```\n');
    const r = docCases(doc, 'Button', null, [], {}, () => ({}));
    expect(r.cases.map((c) => c.notDrawn && c.notDrawn.key)).toEqual(['battery.docUnreadable', null]);
    expect(doc.description).toBe('Desc.');
  });
  it('reads many blank lines at once', () => {
    const t0 = Date.now();
    expect(parseDoc('\n'.repeat(20000) + 'text').description).toBe('text');
    expect(Date.now() - t0).toBeLessThan(2000);
  });
  it('a variant before the first section leaves the text after it in the description; a fence closes only on its own; a number is text', () => {
    const doc = parseDoc('```jsx prune\n<Button>{1}</Button>\n```\n\nAfter it.\n\n## S\n\n````md\n```js\nx\n```\n````\n');
    expect(doc.description).toBe('After it.');
    expect(doc.sections.map((s) => s.title)).toEqual(['', 'S']);
    expect(doc.sections[1].text).toBe('````md\n```js\nx\n```\n````');
    expect(parseJsx('<Button>{1}</Button>').children).toEqual(['1']);
  });
});
