// An async component (a server component) cannot be drawn in the browser as it is: its result is awaited once and
// that is drawn. Any other element goes through as React makes it.
import { createElement, Suspense, use, useState } from 'react';
import * as prod from 'react/jsx-runtime';
import { drawn } from '../value.js';

const known = new WeakMap();
const Waited = ({ result }) => use(result);
export function server(type) {
  if (typeof type !== 'function' || type.constructor.name !== 'AsyncFunction') return type;
  let wrapped = known.get(type);
  if (!wrapped) {
    wrapped = (props) => { const [result] = useState(() => type(props)); return createElement(Suspense, { fallback: null }, createElement(Waited, { result })); };
    wrapped.displayName = type.name;
    known.set(type, wrapped);
  }
  return wrapped;
}
// a value of the server written as text (`{LABELS.paid}`): React would leave it out without a word
export const given = (props) => {
  const c = props && props.children;
  if (!c || (typeof c !== 'function' && !(Array.isArray(c) && c.some((x) => typeof x === 'function')))) return props;
  return { ...props, children: Array.isArray(c) ? c.map(drawn) : drawn(c) };
};
export const Fragment = prod.Fragment;
export const jsx = (type, props, ...rest) => prod.jsx(server(type), given(props), ...rest);
export const jsxs = (type, props, ...rest) => prod.jsxs(server(type), given(props), ...rest);
