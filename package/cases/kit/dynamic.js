// next/dynamic, for the copy of a file a case draws: the same component, loaded when it is drawn. Next's own needs
// the list of pieces its server keeps for each page.
import { createElement, lazy, Suspense } from 'react';

export default function dynamic(what, more) {
  const o = { ...(typeof what === 'object' && what && typeof what.then !== 'function' ? what : { loader: what }), ...more };
  const load = o.loader || o.import;
  const Piece = lazy(async () => { const m = await (typeof load === 'function' ? load() : load); return { default: m && m.default ? m.default : m }; });
  const Wait = o.loading;
  return function Dynamic(props) {
    return createElement(Suspense, { fallback: Wait ? createElement(Wait, { isLoading: true, pastDelay: true, error: null }) : null }, createElement(Piece, props));
  };
}
export const noSSR = (_, o) => dynamic(o);
