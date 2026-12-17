// @vitest-environment jsdom
// The component page's bar: the page's sections, to go to one, the one in view
// marked, and those that don't fit faded at the edge; the component's name always, its file cut in the middle.
import * as ReactDOMClient from 'react-dom/client';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TopBar, splitPath } from '../ui/components/Battery';

let root: ReactDOMClient.Root | null = null;
const host = document.createElement('div');
document.body.appendChild(host);
afterEach(() => { act(() => root?.unmount()); root = null; });
const draw = (el: React.ReactElement) => { root = ReactDOMClient.createRoot(host); act(() => root!.render(el)); };

describe('TopBar', () => {
  it('lists the sections, marks the one in view and goes to the one clicked', () => {
    const go = vi.fn();
    draw(<TopBar name="Button" file="src/button.tsx" onClose={() => {}} sections={[{ id: 'a', text: 'Variant' }, { id: 'b', text: 'Size' }]} active="b" onSection={go} />);
    const bs = [...host.querySelectorAll('nav button')] as HTMLButtonElement[];
    expect(bs.map((b) => b.textContent)).toEqual(['Variant', 'Size']);
    expect(bs[1].getAttribute('aria-current')).toBe('location');
    expect(bs[0].hasAttribute('aria-current')).toBe(false);
    act(() => bs[0].click());
    expect(go).toHaveBeenCalledWith('a');
  });
  it('has no list for one section or none', () => {
    draw(<TopBar name="Button" file="src/button.tsx" onClose={() => {}} sections={[{ id: 'a', text: 'Variant' }]} />);
    expect(host.querySelector('nav')).toBeNull();
  });
  it('says the name always, and the file cut in the middle: its name whole, its folders first to go', () => {
    draw(<TopBar name="Button" file="src/components/ui/button.tsx" onClose={() => {}} />);
    const spans = [...host.querySelectorAll('header span')];
    expect(host.querySelector('header h1')!.textContent).toBe('Button');
    const file = spans.find((s) => s.getAttribute('title') === 'src/components/ui/button.tsx')!;
    expect([...file.children].map((c) => c.textContent)).toEqual(['src/components/ui/', 'button.tsx']);
    expect(splitPath('button.tsx')).toEqual({ dir: '', base: 'button.tsx' });
  });
  it('marks the edges where more sections are than fit, and scrolls the one in view into the bar', () => {
    const sections = Array.from({ length: 8 }, (_, i) => ({ id: String(i), text: 'Section ' + i }));
    draw(<TopBar name="Button" onClose={() => {}} sections={sections} active="0" />);
    const nav = host.querySelector('nav') as HTMLElement;
    // jsdom lays nothing out: a bar 100 px wide with 800 px of links, each 100 px from the bar's start
    Object.defineProperty(nav, 'clientWidth', { configurable: true, value: 100 });
    Object.defineProperty(nav, 'scrollWidth', { configurable: true, value: 800 });
    [...nav.querySelectorAll('button')].forEach((b, i) => { Object.defineProperty(b, 'offsetLeft', { configurable: true, value: i * 100 }); Object.defineProperty(b, 'offsetWidth', { configurable: true, value: 100 }); });
    act(() => root!.render(<TopBar name="Button" onClose={() => {}} sections={sections} active="5" />));
    expect(nav.scrollLeft).toBe(524);
    expect(nav.hasAttribute('data-more-start')).toBe(true);
    expect(nav.hasAttribute('data-more-end')).toBe(true);
  });
});
