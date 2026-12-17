// @vitest-environment jsdom
// The gate never offers a piece that draws nothing of its own: a library wrapper that adds a click
// effect to the button it gets (Ant Design's Wave inside its Button) is not what a designer points at.
import { act, cloneElement } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { drawsNothingOwn } from '../runtime/gate';
import { findComponentsByName } from '../runtime/react-internals';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

function Effect({ children }: { children: React.ReactElement }) { return cloneElement(children, { 'data-effect': '' } as any); }
function Btn({ children }: { children: React.ReactNode }) { return <Effect><button>{children}</button></Effect>; }
function Card({ children }: { children: React.ReactNode }) { return <div className="card">{children}</div>; }
function Page() { return <Card><Btn>Save</Btn></Card>; }

describe('what draws something of its own', () => {
  it('a wrapper that only passes on what it got draws nothing; the components that wrote elements do', async () => {
    const el = document.createElement('div'); document.body.appendChild(el);
    const root = createRoot(el);
    await act(async () => { root.render(<Page />); });
    const one = (n: string) => findComponentsByName(n)[0];
    expect(drawsNothingOwn(one('Effect'))).toBe(true);
    expect(drawsNothingOwn(one('Btn'))).toBe(false);
    expect(drawsNothingOwn(one('Card'))).toBe(false);
    expect(drawsNothingOwn(one('Page'))).toBe(false);
    await act(async () => root.unmount());
  });
});

describe('the component a click opens when the app uses a library as it is', () => {
  // a library: a layout row, a button with a click-effect wrapper inside, a checkbox root and indicator
  function LibWave({ children }: { children: React.ReactElement }) { return cloneElement(children, { 'data-wave': '' } as any); }
  function LibButton({ children }: { children: React.ReactNode }) { return <LibWave><button>{children}</button></LibWave>; }
  function LibInput() { return <input />; }
  function LibFlex({ children }: { children: React.ReactNode }) { return <div className="flex">{children}</div>; }
  function LibRoot({ children }: { children: React.ReactNode }) { return <span role="checkbox">{children}</span>; }
  function LibIndicator({ children }: { children: React.ReactNode }) { return <span className="ind">{children}</span>; }
  // the app: a page that writes the library's button in a row, and its own checkbox around the library's
  function SettingsPage() { return <LibFlex><LibButton>Save</LibButton><LibInput /></LibFlex>; }
  function AppCheckbox() { return <LibRoot><LibIndicator><svg /></LibIndicator></LibRoot>; }
  function FormPage() { return <div><AppCheckbox /></div>; }
  // a page with a library card around a library button, both written by the page
  function LibCard({ children }: { children: React.ReactNode }) { return <div className="card">{children}</div>; }
  function BillingPage() { return <main><h1>Billing</h1><LibCard><LibButton>Pay</LibButton></LibCard></main>; }
  const lib = '/a/node_modules/lib/index.mjs';
  const at = (name: string, file: string) => ({ id: name, name, fiber: findComponentsByName(name)[0], file: { file, absFile: file, line: 1, column: 1, library: /node_modules/.test(file) } });
  it('opens the library button the page wrote, not the page nor the wrapper inside the button', async () => {
    const { defaultIndex } = await import('../runtime/gate');
    const el = document.createElement('div'); document.body.appendChild(el);
    const root = createRoot(el);
    await act(async () => { root.render(<><SettingsPage /><FormPage /><BillingPage /></>); });
    const a = [at('LibWave', lib), at('LibButton', lib), at('LibFlex', lib), at('SettingsPage', '/a/src/settings.tsx')];
    expect(a[await defaultIndex(a)].name).toBe('LibButton');
    // the app's own checkbox around the library's stays the pick
    const b = [at('LibIndicator', lib), at('LibRoot', lib), at('AppCheckbox', '/a/src/checkbox.tsx'), at('FormPage', '/a/src/form.tsx')];
    expect(b[await defaultIndex(b)].name).toBe('AppCheckbox');
    // a library card with one library button inside, both written by the page: the click opens the button
    const pay = findComponentsByName('LibButton').find((f: any) => f.memoizedProps && f.memoizedProps.children === 'Pay');
    const c = [{ ...at('LibWave', lib), fiber: pay.child }, { ...at('LibButton', lib), fiber: pay }, at('LibCard', lib), at('BillingPage', '/a/src/billing.tsx')];
    expect(c[await defaultIndex(c)].name).toBe('LibButton');
    await act(async () => root.unmount());
  });
});

describe('what a click opens does not depend on names', () => {
  // the app: a menu link with its own look, a provider that only passes its children on, a table cell
  function SidebarMenuLink({ children }: { children: React.ReactNode }) { return <a className="menu-link" href="#">{children}</a>; }
  function ThemeProvider({ children }: { children: React.ReactNode }) { return <>{children}</>; }
  function Sidebar() { return <ThemeProvider><nav><SidebarMenuLink>Users</SidebarMenuLink></nav></ThemeProvider>; }
  function TableCell({ children }: { children: React.ReactNode }) { return <td className="cell">{children}</td>; }
  function Members() { return <table><tbody><tr><TableCell>Ana</TableCell></tr></tbody></table>; }
  const at = (name: string, file: string) => ({ id: name, name, fiber: findComponentsByName(name)[0], file: { file, absFile: file, line: 1, column: 1, library: false } });
  it('opens a component that draws its own look whatever its name, and skips one that only passes things on', async () => {
    const { defaultIndex } = await import('../runtime/gate');
    const el = document.createElement('div'); document.body.appendChild(el);
    const root = createRoot(el);
    await act(async () => { root.render(<><Sidebar /><Members /></>); });
    const a = [at('SidebarMenuLink', '/a/src/sidebar.tsx'), at('ThemeProvider', '/a/src/theme.tsx'), at('Sidebar', '/a/src/sidebar.tsx')];
    expect(a[await defaultIndex(a)].name).toBe('SidebarMenuLink');
    const b = [at('ThemeProvider', '/a/src/theme.tsx'), at('Sidebar', '/a/src/sidebar.tsx')];
    expect(b[await defaultIndex(b)].name).toBe('Sidebar');
    const c = [at('TableCell', '/a/src/table.tsx'), at('Members', '/a/src/members.tsx')];
    expect(c[await defaultIndex(c)].name).toBe('TableCell');
    await act(async () => root.unmount());
  });
});

describe('pieces that only pass on what they got, rendered', () => {
  // a library clone (asChild) whose file resolves to the line of the app that wrote the element
  function SlotClone({ children }: { children: React.ReactElement }) { return cloneElement(children, { 'data-slot': '' } as any); }
  function PopperAnchor({ children }: { children: React.ReactElement }) { return <SlotClone>{children}</SlotClone>; }
  function TooltipTrigger({ children }: { children: React.ReactElement }) { return <PopperAnchor>{children}</PopperAnchor>; }
  function Tooltip({ children }: { children: React.ReactElement }) { return <TooltipTrigger>{children}</TooltipTrigger>; }
  function NavigationItem() { return <Tooltip><a href="#">Home</a></Tooltip>; }
  function Slot({ children }: { children: React.ReactElement }) { return cloneElement(children, { 'data-dot': '' } as any); }
  function Card() { return <div className="card"><Slot><span>•</span></Slot></div>; }
  const at = (name: string, file: string) => ({ id: name, name, fiber: findComponentsByName(name)[0], file: { file, absFile: file, line: 1, column: 1, library: /node_modules/.test(file) } });
  it('a clone made by a library leads to the app component that wrote the element; one with nothing of its file further up is passed over', async () => {
    const { defaultIndex } = await import('../runtime/gate');
    const el = document.createElement('div'); document.body.appendChild(el);
    const root = createRoot(el);
    await act(async () => { root.render(<><NavigationItem /><Card /></>); });
    const lib = '/a/node_modules/@radix-ui/react-tooltip/dist/index.mjs';
    const a = [at('SlotClone', '/a/src/NavigationItem.tsx'), at('PopperAnchor', lib), at('TooltipTrigger', lib), at('Tooltip', '/a/src/Tooltip.tsx'), at('NavigationItem', '/a/src/NavigationItem.tsx')];
    expect(a[await defaultIndex(a)].name).toBe('NavigationItem');
    const b = [at('Slot', '/a/src/Dot.tsx'), at('Card', '/a/src/Card.tsx')];
    expect(b[await defaultIndex(b)].name).toBe('Card');
    await act(async () => root.unmount());
  });
});

