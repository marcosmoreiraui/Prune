// @vitest-environment jsdom
// A screen comment on one item of a list: nine menu items drawn by the same
// `.map` share the selector shape, the file and the line that renders them, so the comment must say which one
// was marked: its label, its position, its key and the props that differ. Before, a comment on «Help»
// read the same as one on «Music», and the agent moved the wrong item.
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeAll, describe, expect, it } from 'vitest';
import { repeatOf } from '../runtime/gate';
import { instanceText, labelOf, whereOf } from '../ui/screen-target';
import { screenMarkdown } from '../ui/ScreenComments';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const ITEMS = ['Home', 'Music', 'Photos', 'Videos', 'Books', 'Maps', 'Help', 'Notes', 'Settings']
  .map((title) => ({ title, key: title.toLowerCase(), url: `/${title.toLowerCase()}` }));

function MenuItem({ children }: { children: React.ReactNode; active?: boolean }) { return <li>{children}</li>; }
function MenuButton({ tooltip, children }: { tooltip: string; children: React.ReactNode }) { return <span data-tooltip={tooltip}>{children}</span>; }
function NavMain() {
  return (
    <ul>
      {ITEMS.map((item) => (
        <MenuItem key={item.key} active={item.title === 'Home'}>
          <MenuButton tooltip={item.title}><a href={item.url}><svg /><span>{item.title}</span></a></MenuButton>
        </MenuItem>
      ))}
    </ul>
  );
}
function Toolbar() { return <div><button aria-label="Close">×</button><input placeholder="Search" defaultValue="secret typed" /></div>; }

beforeAll(async () => {
  const el = document.createElement('div'); document.body.appendChild(el);
  await act(async () => { createRoot(el).render(<main><NavMain /><Toolbar /></main>); });
});
const link = (title: string) => [...document.querySelectorAll('a')].find((a) => a.textContent === title)!;

describe('a comment on one item of a list', () => {
  it('says which one: position, key and the props that differ from the others', () => {
    const r = repeatOf(link('Help'))!;
    expect(r).toMatchObject({ index: 7, count: 9, key: 'help' });
    expect(r.props).toEqual(expect.arrayContaining([
      { component: 'MenuButton', prop: 'tooltip', value: 'Help' },
      { component: 'a', prop: 'href', value: '/help' },
    ]));
    expect(instanceText(r)).toBe('item 7 of 9 · key "help" · MenuButton.tooltip = "Help" · a.href = "/help" · MenuItem.active = "false"');
    // another item of the same list reads differently: the agent can no longer take one for the other
    expect(instanceText(repeatOf(link('Music')))).toMatch(/^item 2 of 9 · key "music"/);
  });

  it('gives the label the person sees, from the item or, for an icon, from its parent', () => {
    expect(labelOf(link('Help'))).toBe('Help');
    expect(labelOf(link('Help').querySelector('svg')!)).toBe('Help');
    expect(whereOf({ selector: '', chain: ['NavMain', 'MenuItem', 'MenuButton'], file: null, tag: 'a', label: 'Help' })).toBe('a «Help» in NavMain › MenuItem › MenuButton');
  });

  it('never takes what someone typed in a field, and names a button by its aria-label', () => {
    expect(labelOf(document.querySelector('input')!)).toBe('Search');
    expect(labelOf(document.querySelector('button')!)).toBe('Close');
    expect(repeatOf(document.querySelector('button'))).toBeNull();
  });

  it('gives no label for a region of text, nor what was typed in a textarea or an editable box', () => {
    const box = document.createElement('div');
    box.innerHTML = '<div id="t"><textarea>saved bio of the user</textarea></div><div id="c" contenteditable="true">typed by someone</div><article id="r">' + 'Long paragraph of the app. '.repeat(5) + '</article>';
    document.body.appendChild(box);
    try {
      expect(labelOf(box.querySelector('#t')!)).toBeNull();
      expect(labelOf(box.querySelector('#c')!)).toBeNull();
      expect(labelOf(box.querySelector('#r')!)).toBeNull();
    } finally { box.remove(); }
  });

  it('the copied Markdown carries it', () => {
    const md = screenMarkdown([{ id: 'a', n: 1, text: 'Move it to the first group, above Search.', status: 'open', route: '/music', where: 'a «Help» in SidebarMenu › SidebarMenuItem › SidebarMenuButton', file: 'src/components/nav-main.tsx:83', usedAt: 'src/components/nav-main.tsx:59', which: instanceText(repeatOf(link('Help'))) }]);
    expect(md).toContain('**a «Help» in SidebarMenu › SidebarMenuItem › SidebarMenuButton**');
    expect(md).toContain('This one: item 7 of 9 · key "help"');
  });
});

describe('what a list comment never takes', () => {
  it('no text typed into an editable box in any spelling, nor a hidden part', () => {
    const box = document.createElement('div');
    box.innerHTML = '<div id="a"><div contenteditable="">draft one</div></div><div id="b"><div contenteditable="plaintext-only">draft two</div></div>';
    document.body.appendChild(box);
    try {
      expect(labelOf(box.querySelector('#a')!)).toBeNull();
      expect(labelOf(box.querySelector('#b')!)).toBeNull();
    } finally { box.remove(); }
  });
});
