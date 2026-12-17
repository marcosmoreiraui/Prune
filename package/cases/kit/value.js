// A value a file of the server makes (a database client, a session helper), for the copy a case draws. It can be
// called or read by parts, `db.user.findMany()`: each call is the case's `server` answer of that name
// ("lib/db#db.user.findMany"; a call answered with a text or a number is written as a function). What is read and has no answer is said as missing, never invented.
const answers = () => (window.__pruneCurrent && window.__pruneCurrent.server) || {};
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const raw = Symbol.for('prune.value');
const missing = (name) => { if (window.__pruneMissing) window.__pruneMissing('server ' + name); };

export const value = (name) => make(name).node;
/** what to draw where one of these was written as text: its value, or nothing and said as missing */
export const drawn = (v) => (typeof v === 'function' && v[raw] ? v[raw]() : v);

function make(name) {
  let used = false;
  const here = new Map();
  // the case wrote the whole value: it is used as it is
  const written = () => { const a = answers(); return has(a, name) && typeof a[name] !== 'function' ? { v: a[name] } : null; };
  const node = new Proxy(function () {}, {
    apply: (_, __, args) => { used = true; return window.__pruneServer(name, args); },
    construct: () => { throw new Error(`${name} runs on the server: a case cannot create one`); },
    has: (_, k) => { const w = written(); return w ? Object(w.v) === w.v && k in w.v : false; },
    get(_, k) {
      const w = written();
      if (k === raw) return () => { used = true; if (!w) missing(name); return w ? w.v : null; };
      if (w && k === Symbol.toPrimitive) return () => w.v;
      if (w) { const v = w.v == null ? undefined : w.v[k]; return typeof v === 'function' ? v.bind(w.v) : v; }
      // not a promise, nor something React draws
      if (k === 'then' || k === '$$typeof' || k === 'prototype') return undefined;
      // read as a text or a list: nothing to give
      if (typeof k === 'symbol' || k === 'toString' || k === 'valueOf' || k === 'toJSON' || k === 'length') { used = true; missing(name); if (k === Symbol.iterator) return () => [][Symbol.iterator](); if (k === 'length') return 0; return k === Symbol.toPrimitive || k === 'toString' || k === 'valueOf' || k === 'toJSON' ? () => '' : undefined; }
      used = true;
      if (!here.has(k)) here.set(k, part(`${name}.${k}`));
      return here.get(k)();
    },
  });
  // read and never called: it was data, and the case has to write it
  function part(full) {
    const own = make(full);
    return () => { own.seen(); const a = answers(); return has(a, full) && Object(a[full]) !== a[full] ? a[full] : own.node; };
  }
  // (a bundler looks at what a file exports as it loads: no case is drawn yet)
  const seen = () => { if (window.__pruneCurrent) setTimeout(() => { if (!used && !written()) missing(name); }, 50); };
  return { node, seen };
}
