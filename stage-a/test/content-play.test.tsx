// @vitest-environment jsdom
// The page's text and the playground's content: the opened use's written text becomes the page's word
// in every case made from it, and a text slot can take an icon the app draws on the page.
import * as React from 'react';
import * as ReactDOMClient from 'react-dom/client';
import { act } from 'react';
import { describe, expect, it } from 'vitest';
import { contentValue, pagePropsOf, playCase, setPageContent, setPageText, textSlotsOf, withText } from '../runtime/variants';
import { contentLabel, playCount } from '../canvas/Playground';
import { iconsOnPage } from '../runtime/react-internals';

const moment = (props: any, options: any = {}) => ({ id: 'm-' + Math.random(), props, options }) as any;

describe('the page text', () => {
  it('finds the slots that hold written text, by what they hold', () => {
    const icon = React.createElement('svg');
    expect(textSlotsOf(moment({ children: 'Download', variant: 'outline' }))).toEqual(['children']);
    expect(textSlotsOf(moment({ children: [icon, ' ', 'Download'] }))).toEqual(['children']);
    expect(textSlotsOf(moment({ children: icon }))).toEqual([]);
    expect(textSlotsOf(moment({ children: 3 }))).toEqual([]);
    // a node prop of the type with text; a plain string prop (a placeholder) is not a slot
    expect(textSlotsOf(moment({ label: 'Name', placeholder: 'Type' }, { label: { node: true, values: [], from: 'type' }, placeholder: { values: [], from: 'type' } }))).toEqual(['label']);
  });
  it('puts one word where the text was, keeping the elements', () => {
    const icon = React.createElement('svg', { key: 'i' });
    expect(withText('Download now', 'Text')).toBe('Text');
    expect(withText([icon, ' ', 'Download', ' ', 'now'], 'Text')).toEqual([icon, 'Text']);
    expect(withText(icon, 'Text')).toBe(icon);
    // the spaces around what stays; text one level down (a .map) counts
    expect(withText(['Hello ', 3, ' items'], 'Text')).toEqual(['Text ', 3]);
    expect(withText([icon, ' Save'], 'Text')).toEqual([icon, ' Text']);
    expect(withText([['a', 'b'], icon], 'Text')).toEqual(['Text', icon]);
    expect(textSlotsOf(moment({ children: [['a', 'b'], icon] }))).toEqual(['children']);
  });
  it('puts the playground content on the main example, and ignores a values pick for it', () => {
    const icon = React.createElement('svg', { key: 'prune-icon' });
    const m: any = { ...moment({ children: 'Download', size: 'sm' }), branches: [], play: [{ prop: 'children', kind: 'content', values: [], current: 0 }] };
    const c = playCase(m, { children: 0 }, { children: { text: 'Save', mode: 'iconText', icon: 0 } }, [icon])!;
    const set = [c.variant.at!, ...(c.variant.more || [])].filter((x) => x.path[0] === 'children');
    expect(set.length).toBe(1);
    expect(set[0].fn(undefined)).toEqual([icon, 'Save']);
    // an icon index the page no longer has: the text alone
    const d = playCase(m, {}, { children: { text: 'Save', mode: 'icon', icon: 5 } }, [icon])!;
    expect(d.variant.at!.fn(undefined)).toBe('Save');
  });
  it('says the content for a comment and counts its cells', () => {
    expect(contentLabel({ text: 'Save', mode: 'text', icon: 0 }, ['Download'])).toBe('“Save”');
    expect(contentLabel({ text: 'Save', mode: 'iconText', icon: 0 }, ['Download'])).toBe('icon Download + “Save”');
    expect(contentLabel({ text: 'Save', mode: 'icon', icon: 0 }, [''])).toBe('icon Unnamed icon');
    const controls: any[] = [{ prop: 'size', kind: 'values' }, { prop: 'children', kind: 'content', icon: true }, { prop: 'title', kind: 'content' }];
    expect(playCount(controls, [])).toBe(3);
    // the icon cells only where one is offered
    expect(playCount(controls, ['Download'])).toBe(5);
  });
  it('draws the opened use with the page word only when the page asks for it', () => {
    const m = moment({ children: 'Download', size: 'sm' });
    expect(pagePropsOf(m)).toBe(m.props);
    setPageText(m.id, 'Text');
    expect(pagePropsOf(m)).toEqual({ children: 'Text', size: 'sm' });
    expect(m.props.children).toBe('Download');
    setPageText(m.id, null);
    expect(pagePropsOf(m)).toBe(m.props);
  });
  it('puts the playground\'s content in every case made from the opened use, in its content slots only', () => {
    const icon = React.createElement('svg', { key: 'i' });
    const m = moment({ children: [icon, 'Download'], title: 'x', size: 'sm' });
    m.play = [{ prop: 'children', kind: 'content', values: [], current: 0 }, { prop: 'size', kind: 'values', values: ['sm', 'lg'], current: 0 }];
    setPageText(m.id, 'Text');
    setPageContent(m.id, { children: 'Save', size: 'lg', title: 'y' });
    // the slot takes the designer's content over the page word; a prop that is not a content slot is not touched
    expect(pagePropsOf(m)).toEqual({ children: 'Save', title: 'x', size: 'sm' });
    // the plan made again (a slot holding an icon is a 'slot' control there): still a slot
    m.play = [{ prop: 'children', kind: 'slot', values: [], current: 0 }];
    expect(pagePropsOf(m).children).toBe('Save');
    setPageContent(m.id, null);
    expect(pagePropsOf(m)).toEqual({ children: [icon, 'Text'], title: 'x', size: 'sm' });
    setPageText(m.id, null);
    // content alone, with no page word
    setPageContent(m.id, { children: icon });
    expect(pagePropsOf(m).children).toBe(icon);
    setPageContent(m.id, {});
    expect(pagePropsOf(m)).toBe(m.props);
  });
  it('builds a slot from a content pick', () => {
    const icon = React.createElement('svg', { key: 'prune-icon' });
    expect(contentValue({ text: 'Save', mode: 'text', icon: 0 }, icon)).toBe('Save');
    expect(contentValue({ text: 'Save', mode: 'iconText', icon: 0 }, icon)).toEqual([icon, 'Save']);
    expect(contentValue({ text: 'Save', mode: 'icon', icon: 0 }, icon)).toBe(icon);
    // no icon on the page: the text
    expect(contentValue({ text: 'Save', mode: 'icon', icon: 0 }, undefined)).toBe('Save');
  });
});

describe("the app's icons", () => {
  it('finds each icon component once, the outermost one, wherever it is drawn', async () => {
    const Inner = React.forwardRef<SVGSVGElement, any>((p, ref) => React.createElement('svg', { ref, width: 16, height: 16, className: p.className }));
    Inner.displayName = 'Icon';
    const Download = React.forwardRef<SVGSVGElement, any>((p, ref) => React.createElement(Inner, { ...p, ref }));
    Download.displayName = 'Download';
    const Wrapped = () => React.createElement('span', { className: 'anticon' }, React.createElement('svg', { width: 14, height: 14 }));
    const Button = (p: any) => React.createElement('button', null, p.children);
    const Chart = () => React.createElement('svg', { width: 600, height: 300 });
    // wrappers that get the icon as children (a tooltip, a slot) are not the icon
    const Tooltip = (p: any) => React.Children.only(p.children);
    const Slot = (p: any) => React.createElement('span', null, p.children);
    const App = () => React.createElement('div', null,
      React.createElement(Button, null, React.createElement(Download, { className: 'size-4' }), 'Download'),
      React.createElement(Download, { className: 'size-5' }),
      React.createElement(Wrapped),
      React.createElement(Tooltip, { title: 'x' }, React.createElement(Download, { className: 'size-3' })),
      React.createElement(Slot, null, React.createElement('svg', { width: 12, height: 12 })),
      React.createElement(Chart));
    const el = document.createElement('div');
    document.body.appendChild(el);
    const root = ReactDOMClient.createRoot(el);
    await act(async () => { root.render(React.createElement(App)); });
    for (const svg of Array.from(el.querySelectorAll('svg'))) {
      const w = Number(svg.getAttribute('width')), h = Number(svg.getAttribute('height'));
      svg.getBoundingClientRect = () => ({ width: w, height: h, x: 0, y: 0, top: 0, left: 0, right: w, bottom: h, toJSON() {} }) as DOMRect;
    }
    const found = iconsOnPage(document, () => false);
    expect(found.map((i) => i.name)).toEqual(['Download', 'Wrapped']);
    expect(found[0].props).toEqual({ className: 'size-4' });
    // prune's own nodes are left out
    expect(iconsOnPage(document, () => true)).toEqual([]);
    await act(async () => { root.unmount(); });
    el.remove();
  });
  it("finds Ant's and MUI's icons by their own names, two of each (their real layers)", async () => {
    // Ant: DownloadOutlined (forwardRef) → AntdIcon → <span role="img" class="anticon"> → IconBase → <svg>
    const IconBase = (p: any) => React.createElement('svg', { width: '1em', height: '1em', 'data-icon': p.icon });
    const AntdIcon = React.forwardRef<HTMLSpanElement, any>((p, ref) => React.createElement('span', { ref, role: 'img', 'aria-label': p.icon, className: 'anticon' }, React.createElement(IconBase, { icon: p.icon })));
    AntdIcon.displayName = 'AntdIcon';
    const antIcon = (name: string) => { const C = React.forwardRef<HTMLSpanElement, any>((p, ref) => React.createElement(AntdIcon, { ...p, ref, icon: name })); C.displayName = name; return C; };
    const DownloadOutlined = antIcon('DownloadOutlined'), SearchOutlined = antIcon('SearchOutlined');
    // MUI: memo(forwardRef(DeleteIcon)) → SvgIcon (forwardRef) → SvgIconRoot (a styled forwardRef) → <svg>
    const SvgIconRoot = React.forwardRef<SVGSVGElement, any>((p, ref) => React.createElement('svg', { ref, width: 24, height: 24, className: 'MuiSvgIcon-root' }, p.children));
    const SvgIcon = React.forwardRef<SVGSVGElement, any>((p, ref) => React.createElement(SvgIconRoot, { ref }, p.children));
    const muiIcon = (name: string, d: string) => { const C = React.forwardRef<SVGSVGElement, any>((p, ref) => React.createElement(SvgIcon, { ...p, ref }, React.createElement('path', { d }))); C.displayName = name; return React.memo(C); };
    const DeleteIcon = muiIcon('DeleteIcon', 'M1'), AddIcon = muiIcon('AddIcon', 'M2');
    // an icon button is not an icon: the climb stops at the <button>
    const IconButton = (p: any) => React.createElement('button', { onClick: () => {} }, React.createElement(AddIcon));
    const App = () => React.createElement('div', null,
      React.createElement(DownloadOutlined), React.createElement(SearchOutlined), React.createElement(DownloadOutlined),
      React.createElement(DeleteIcon), React.createElement(IconButton));
    const el = document.createElement('div');
    document.body.appendChild(el);
    const root = ReactDOMClient.createRoot(el);
    await act(async () => { root.render(React.createElement(App)); });
    for (const svg of Array.from(el.querySelectorAll('svg'))) svg.getBoundingClientRect = () => ({ width: 16, height: 16, x: 0, y: 0, top: 0, left: 0, right: 16, bottom: 16, toJSON() {} }) as DOMRect;
    expect(iconsOnPage(document, () => false).map((i) => i.name)).toEqual(['DownloadOutlined', 'SearchOutlined', 'DeleteIcon', 'AddIcon']);
    await act(async () => { root.unmount(); });
    el.remove();
  });
});

