// @vitest-environment jsdom
// A click on a piece of a library's drawing (a bar of a chart) opens the app's component that draws it, not the piece
// nor the library's bar the app wrote (the designer climbed 9 levels from «Rectangle» to the app's chart). A
// component whose file can't be told, written by library code, is the library's.
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { defaultIndex } from '../runtime/gate';
import { findComponentsByName, partOfDrawing } from '../runtime/react-internals';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// a chart library: a container, a chart that draws the <svg>, an axis and a bar that draw shapes in it
function LibContainer({ children }: { children: React.ReactNode }) { return <div className="lib-container">{children}</div>; }
function LibChart({ children }: { children: React.ReactNode }) { return <svg className="lib-chart">{children}</svg>; }
function LibAxis() { return <g className="axis"><line x1="0" x2="10" /></g>; }
function LibRect({ i }: { i: number }) { return <path className="rect" d={`M${i} 0`} />; }
function LibBar() { return <g className="bar">{[0, 1, 2].map((i) => <LibRect key={i} i={i} />)}</g>; }
// an icon library: it draws its own <svg>
function LibIcon() { return <svg className="icon"><path d="M0 0" /></svg>; }
// the app: its chart, and a page that writes a library button-like piece directly
function Overview() { return <LibContainer><LibChart><LibAxis /><LibBar /></LibChart></LibContainer>; }
function Dashboard() { return <main><h1>Sales</h1><Overview /><LibIcon /></main>; }

const lib = '/a/node_modules/charts/index.mjs';
const item = (name: string, file: string | null, fiber = findComponentsByName(name)[0]) => ({ id: name, name, fiber, file: file === null ? null : { file, absFile: file, line: 1, column: 1, library: /node_modules/.test(file) } });

describe('a click on a piece of a library\'s drawing', () => {
  it('a bar or an axis is part of the drawing; an icon is not', async () => {
    const el = document.createElement('div'); document.body.appendChild(el);
    const root = createRoot(el);
    await act(async () => { root.render(<Dashboard />); });
    expect(partOfDrawing(findComponentsByName('LibBar')[0])).toBe(true);
    expect(partOfDrawing(findComponentsByName('LibRect')[0])).toBe(true);
    expect(partOfDrawing(findComponentsByName('LibIcon')[0])).toBe(false);
    expect(partOfDrawing(findComponentsByName('LibChart')[0])).toBe(false);
    await act(async () => root.unmount());
  });
  it('opens the app\'s chart, not the library\'s bar the app wrote', async () => {
    const el = document.createElement('div'); document.body.appendChild(el);
    const root = createRoot(el);
    await act(async () => { root.render(<Dashboard />); });
    const chain = [item('LibRect', lib), item('LibBar', lib), item('LibChart', lib), item('LibContainer', lib), item('Overview', '/a/src/overview.tsx'), item('Dashboard', '/a/src/dashboard.tsx')];
    expect(chain[await defaultIndex(chain)].name).toBe('Overview');
    await act(async () => root.unmount());
  });
  it('a piece whose file can\'t be told, written by the library, is the library\'s', async () => {
    const el = document.createElement('div'); document.body.appendChild(el);
    const root = createRoot(el);
    await act(async () => { root.render(<Dashboard />); });
    // no file for the rectangle nor the bar (React kept no stack): the rectangle was written by the bar, a library's
    // when its file is known; the chart is the app's
    const chain = [item('LibRect', null), item('LibBar', lib), item('LibChart', lib), item('LibContainer', lib), item('Overview', '/a/src/overview.tsx'), item('Dashboard', '/a/src/dashboard.tsx')];
    expect(chain[await defaultIndex(chain)].name).toBe('Overview');
    expect(chain[0].file && chain[0].file.library).toBe(true);
    // an unknown one the app wrote stays the app's: Overview with no file is still the pick
    const chain2 = [item('LibRect', lib), item('LibBar', lib), item('LibChart', lib), item('LibContainer', lib), item('Overview', null), item('Dashboard', '/a/src/dashboard.tsx')];
    expect(chain2[await defaultIndex(chain2)].name).toBe('Overview');
    // an axis the app wrote, whose file can't be told (a memo that runs without a hook): a piece of the drawing
    const chain3 = [item('LibAxis', null), item('LibChart', lib), item('LibContainer', lib), item('Overview', '/a/src/overview.tsx'), item('Dashboard', '/a/src/dashboard.tsx')];
    expect(chain3[await defaultIndex(chain3)].name).toBe('Overview');
    await act(async () => root.unmount());
  });
});
