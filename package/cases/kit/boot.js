// Runs inside a case's document (never in the app's page): loads the case files one by one, so one that cannot be
// built does not take the others with it, and draws the case prune asks for.
import { Component, createElement, Fragment } from 'react';
import { createRoot } from 'react-dom/client';

class Boundary extends Component {
  constructor(props) { super(props); this.state = { failed: false }; }
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(e) { this.props.onError(e); }
  render() { return this.state.failed ? null : this.props.children; }
}

const text = (e) => String((e && e.message) || e);
const str = (v) => (typeof v === 'string' ? v : '');

/** what is wrong with a case as written, or null */
export function caseProblem(c) {
  if (!c || typeof c !== 'object') return 'a case is an object with a name and a render function';
  if (!str(c.name).trim()) return 'a case needs a name';
  if (typeof c.render !== 'function') return `"${c.name}" needs a render function`;
  return null;
}

/**
 * @param {[string, () => Promise<any>][]} files the case files, each with its import
 * @param {(() => Promise<any>) | null} setup the app's providers (.prune/cases/setup), once for every case
 * @param {((c: any) => import('react').ComponentType) | null} router what the framework's router needs around a case
 * @param {string} stamp says which version of the list this is: the server looks for it in what the browser will load
 */
export async function start(files, setup, router, stamp = '') {
  const w = window;
  const broken = [];
  const cases = new Map();
  let Setup = Fragment;
  if (setup) {
    try {
      const m = await setup();
      if (typeof m.default !== 'function') throw new Error('setup needs a default export: a component that takes children');
      Setup = m.default;
    } catch (e) { broken.push({ file: 'setup', reason: text(e) }); }
  }
  for (const [file, load] of files) {
    try {
      const list = (await load()).default;
      if (!Array.isArray(list)) throw new Error('the file needs a default export: a list of cases');
      const bad = list.map(caseProblem).find(Boolean);
      if (bad) throw new Error(bad);
      cases.set(file, list);
    } catch (e) { broken.push({ file, reason: text(e) }); }
  }
  let root = null;
  w.__pruneCase = {
    stamp,
    broken,
    list: [...cases].flatMap(([file, list]) => list.map((c, index) => ({ file, index, name: c.name.trim(), group: str(c.group).trim(), look: str(c.look).trim(), path: str(c.path) }))),
    /** the answers a case wrote: prune reads them before it draws (the page's side answers the network) */
    answers(file, index) { const c = cases.get(file)?.[index]; return c ? { responses: c.responses || {}, files: c.files || {} } : null; },
    draw(file, index, onError) {
      const c = cases.get(file)?.[index];
      if (!c) throw new Error('no such case');
      w.__pruneCurrent = c;
      const Router = router ? router(c) : Fragment;
      const Body = () => c.render();
      root = createRoot(document.getElementById('prune-case'));
      root.render(createElement(Boundary, { onError: (e) => onError(text(e)) }, createElement(Router, null, createElement(Setup, null, createElement(Body)))));
    },
    clear() { if (root) root.unmount(); root = null; },
  };
  // what a piece asks of the server (a file that uses Node, or a server action): the case's own answer, or a wait
  // that prune tells apart. Never invented.
  w.__pruneServer = (name, args) => {
    const all = (w.__pruneCurrent && w.__pruneCurrent.server) || {};
    if (!Object.prototype.hasOwnProperty.call(all, name)) { if (w.__pruneMissing) w.__pruneMissing('server ' + name); return new Promise(() => {}); }
    const v = all[name];
    return new Promise((ok) => ok(typeof v === 'function' ? v(...args) : v));
  };
}
