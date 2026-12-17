// A component's data states (loading, empty, error), read from the branches of its own render with the
// app's TypeScript checker. Only a branch counts: a condition of an `if` that returns, or of a `?:` / `&&`
// that draws something, inside the component's function (not in callbacks it defines). What the condition
// reads says which state it is, by structure, never by the name of the app, the component or a prop:
// - `.length` of an array: empty. The array comes from a prop, from a data library's result, or from
//   something else (then it is named, not forced);
// - a field of a data library's result (the checker says the field is declared in that library's types):
//   the library's own API says what the field means (DATA_LIBS);
// - a prop whose type is an error (an object with `message` and `name`): error.
// A hook of a data library that suspends (`useSuspenseQuery`, SWR with `suspense: true`) or React's `use`
// leave loading and error to a parent (`Suspense`, an error boundary): they are named with that reason.
// Nothing is run; only the component's file and the types it reaches are read.

// The data libraries prune reads: their package folders and
// what each field of their query result means. Their API, not the app's names.
export const DATA_LIBS = [
  {
    lib: 'tanstack',
    packages: /\/node_modules\/(@tanstack\/(query-core|react-query)|react-query)\//,
    // isFetching is also true on a refetch with the data shown: not the first load, not read
    loading: new Set(['isLoading', 'isPending', 'isInitialLoading']),
    error: new Set(['isError', 'error', 'isLoadingError']),
    status: { field: 'status', loading: ['pending', 'loading'], error: ['error'] },
    data: 'data',
    suspends: /^useSuspense/,
  },
  {
    lib: 'swr',
    packages: /\/node_modules\/swr\//,
    // isValidating is also true on a revalidation with the data shown: not read
    loading: new Set(['isLoading']),
    error: new Set(['error']),
    status: null,
    data: 'data',
    suspends: null,
  },
];
const MAX_STATES = 12;
const MAX_NODES = 20000;

const isFnNode = (ts, n) => ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n) || ts.isMethodDeclaration(n);
const unwrap = (ts, e) => { while (e && (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isNonNullExpression(e) || (ts.isSatisfiesExpression && ts.isSatisfiesExpression(e)))) e = e.expression; return e; };
const libOfFile = (f) => DATA_LIBS.find((l) => l.packages.test(f.replace(/\\/g, '/'))) || null;

// whether an expression draws something: JSX, or text in a JSX child (`{loading ? 'Saving…' : 'Save'}`)
function draws(ts, e, inJsxChild) {
  e = unwrap(ts, e);
  if (!e) return false;
  if (ts.isJsxElement(e) || ts.isJsxSelfClosingElement(e) || ts.isJsxFragment(e)) return true;
  if (inJsxChild && (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e) || ts.isTemplateExpression(e))) return e.getText().length > 2;
  if (ts.isConditionalExpression(e)) return draws(ts, e.whenTrue, inJsxChild) || draws(ts, e.whenFalse, inJsxChild);
  if (ts.isBinaryExpression(e)) return draws(ts, e.right, inJsxChild);
  return false;
}
// a statement that ends the render with something drawn (`return <Skeleton />`), not `return null`
function returnsDrawn(ts, st) {
  let found = false;
  const visit = (n) => {
    if (found || isFnNode(ts, n)) return;
    if (ts.isReturnStatement(n) && n.expression && draws(ts, n.expression, false)) { found = true; return; }
    ts.forEachChild(n, visit);
  };
  visit(st);
  return found;
}

/** the conditions of the render's branches, in the component's own function */
function branchConditions(ts, fn, cut) {
  const out = [];
  let budget = MAX_NODES;
  const visit = (n) => {
    if (--budget < 0) { cut.truncated = true; return; }
    if (n !== fn && isFnNode(ts, n)) return;
    if (ts.isIfStatement(n) && (returnsDrawn(ts, n.thenStatement) || (n.elseStatement && returnsDrawn(ts, n.elseStatement)))) out.push(n.expression);
    else if (ts.isConditionalExpression(n)) {
      const child = n.parent && ts.isJsxExpression(n.parent) && n.parent.parent && !ts.isJsxAttribute(n.parent.parent);
      if (draws(ts, n.whenTrue, child) || draws(ts, n.whenFalse, child)) out.push(n.condition);
    } else if (ts.isBinaryExpression(n) && (n.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken || n.operatorToken.kind === ts.SyntaxKind.BarBarToken || n.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken)) {
      const child = n.parent && ts.isJsxExpression(n.parent) && n.parent.parent && !ts.isJsxAttribute(n.parent.parent);
      if (draws(ts, n.right, child)) out.push(n.left);
    }
    ts.forEachChild(n, visit);
  };
  if (fn.body) visit(fn.body);
  return out;
}

// The props parameter: `function X({ a, b })` or `function X(props)`
function propsParam(ts, fn) {
  const p = fn.parameters && fn.parameters[0];
  if (!p) return { names: new Map(), obj: null };
  const names = new Map();
  if (ts.isObjectBindingPattern(p.name)) for (const el of p.name.elements) { const key = el.propertyName || el.name; if (ts.isIdentifier(key) && ts.isIdentifier(el.name)) names.set(el.name.text, key.text); }
  return { names, obj: ts.isIdentifier(p.name) ? p.name.text : null };
}

const isErrorType = (checker, t) => {
  if (!t) return false;
  const parts = t.isUnion() ? t.types : [t];
  return parts.some((x) => { const m = x.getProperty && x.getProperty('message'), n = x.getProperty && x.getProperty('name'); return !!(m && n) && !(x.flags & 1); });
};
const isArrayType = (checker, t) => {
  if (!t) return false;
  const parts = t.isUnion() ? t.types : [t];
  return parts.some((x) => (checker.isArrayType ? checker.isArrayType(x) : false) || (checker.isTupleType && checker.isTupleType(x)));
};

/**
 * Where a value in a condition comes from:
 *   { kind: 'prop', path: ['messages'] } | { kind: 'lib', lib, field, path: [] } | { kind: 'other' }
 * `path` goes inside the value: `data.items.length` is { lib, field: 'data', path: ['items'] }.
 */
function originOf(ts, checker, fn, e, depth = 0) {
  e = unwrap(ts, e);
  if (!e || depth > 6) return { kind: 'other' };
  const pp = propsParam(ts, fn);
  if (ts.isPropertyAccessExpression(e) || ts.isElementAccessExpression(e)) {
    const name = ts.isPropertyAccessExpression(e) ? e.name.text : (e.argumentExpression && ts.isStringLiteral(e.argumentExpression) ? e.argumentExpression.text : null);
    // a field of a data library's result: its declaration is in the library's types
    if (ts.isPropertyAccessExpression(e)) {
      const sym = checker.getSymbolAtLocation(e.name);
      const lib = sym && (sym.declarations || []).map((d) => libOfFile(d.getSourceFile().fileName)).find(Boolean);
      if (lib) return { kind: 'lib', lib, field: name, path: [] };
    }
    if (!name) return { kind: 'other' };
    const inner = unwrap(ts, e.expression);
    if (ts.isIdentifier(inner) && pp.obj && inner.text === pp.obj) return { kind: 'prop', path: [name] };
    const base = originOf(ts, checker, fn, inner, depth + 1);
    return base.kind === 'other' ? base : { ...base, path: [...base.path, name] };
  }
  if (ts.isIdentifier(e)) {
    if (pp.names.has(e.text)) {
      // a prop destructured in the parameter (shadowing inside the body is not followed: the same name)
      const sym = checker.getSymbolAtLocation(e);
      const d = sym && sym.valueDeclaration;
      if (d && ts.isBindingElement(d) && d.parent && d.parent.parent === fn.parameters[0]) return { kind: 'prop', path: [pp.names.get(e.text)] };
    }
    const sym = checker.getSymbolAtLocation(e);
    const d = sym && sym.valueDeclaration;
    if (!d) return { kind: 'other' };
    // `const { data, isLoading } = useQuery(…)` (or a hook of the app that returns it): the field the
    // binding takes, looked up in the type of what it destructures
    if (ts.isBindingElement(d)) {
      const pat = d.parent;
      const decl = pat && pat.parent;
      const key = d.propertyName || d.name;
      if (ts.isObjectBindingPattern(pat) && decl && ts.isVariableDeclaration(decl) && decl.initializer && ts.isIdentifier(key)) {
        const t = checker.getTypeAtLocation(decl.initializer);
        const prop = t.getProperty(key.text) || (t.isUnion() ? t.types.map((x) => x.getProperty(key.text)).find(Boolean) : null);
        const lib = prop && (prop.declarations || []).map((x) => libOfFile(x.getSourceFile().fileName)).find(Boolean);
        if (lib) return { kind: 'lib', lib, field: key.text, path: [] };
        // `const { items } = props`
        const init = unwrap(ts, decl.initializer);
        if (ts.isIdentifier(init) && pp.obj && init.text === pp.obj) return { kind: 'prop', path: [key.text] };
      }
      return { kind: 'other' };
    }
    // `const users = data?.users ?? []`, `const isBusy = query.isLoading`: one step back
    const init = localInit(ts, fn, d);
    if (init) {
      let e2 = init;
      if (ts.isBinaryExpression(e2) && (e2.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken || e2.operatorToken.kind === ts.SyntaxKind.BarBarToken)) e2 = unwrap(ts, e2.left);
      if (ts.isPropertyAccessExpression(e2) || ts.isIdentifier(e2) || ts.isElementAccessExpression(e2) || ts.isCallExpression(e2) || ts.isArrayLiteralExpression(e2)) return originOf(ts, checker, fn, e2, depth + 1);
    }
    return { kind: 'other' };
  }
  // an array made from another without adding items (`[...alerts].sort(…).slice(0, 5)`, `rows.filter(…)`): empty
  // when that one is empty
  if (ts.isCallExpression(e)) {
    const callee = unwrap(ts, e.expression);
    if (ts.isPropertyAccessExpression(callee) && KEEPS_EMPTY.has(callee.name.text) && isArrayType(checker, nonNull(checker, checker.getTypeAtLocation(callee.expression)))) return originOf(ts, checker, fn, callee.expression, depth + 1);
    return { kind: 'other' };
  }
  if (ts.isArrayLiteralExpression(e) && e.elements.length === 1 && ts.isSpreadElement(e.elements[0])) return originOf(ts, checker, fn, e.elements[0].expression, depth + 1);
  return { kind: 'other' };
}
// array methods whose result is empty when the array is
const KEEPS_EMPTY = new Set(['sort', 'slice', 'filter', 'map', 'reverse', 'toSorted', 'toReversed', 'flat', 'flatMap']);
const nonNull = (checker, t) => (checker.getNonNullableType ? checker.getNonNullableType(t) : t);
// the initializer of a variable declared in the component's own function (not a module constant)
function localInit(ts, fn, d) {
  if (!ts.isVariableDeclaration(d) || !d.initializer || !ts.isIdentifier(d.name)) return null;
  if (d.getSourceFile() !== fn.getSourceFile() || d.pos < fn.pos || d.end > fn.end) return null;
  return unwrap(ts, d.initializer);
}

/** the states one condition reads */
function statesOfCondition(ts, checker, fn, cond) {
  const out = [];
  const follow = new Set();
  const visit = (n) => {
    n = unwrap(ts, n);
    if (!n) return;
    if (ts.isPrefixUnaryExpression(n)) return visit(n.operand);
    if (ts.isBinaryExpression(n)) {
      const op = n.operatorToken.kind;
      const eq = op === ts.SyntaxKind.EqualsEqualsEqualsToken || op === ts.SyntaxKind.EqualsEqualsToken || op === ts.SyntaxKind.ExclamationEqualsEqualsToken || op === ts.SyntaxKind.ExclamationEqualsToken;
      // `status === 'pending'`: the library's status field and the value it is compared with
      if (eq) {
        for (const [a, b] of [[n.left, n.right], [n.right, n.left]]) {
          const lit = unwrap(ts, b);
          if (lit && ts.isStringLiteral(lit)) {
            const o = originOf(ts, checker, fn, a);
            if (o.kind === 'lib' && o.lib.status && o.field === o.lib.status.field && !o.path.length) {
              if (o.lib.status.loading.includes(lit.text)) out.push({ state: 'loading', source: 'query', lib: o.lib.lib });
              else if (o.lib.status.error.includes(lit.text)) out.push({ state: 'error', source: 'query', lib: o.lib.lib });
              return;
            }
          }
        }
      }
      const K = ts.SyntaxKind;
      // && || ??: both sides are conditions
      if (op === K.AmpersandAmpersandToken || op === K.BarBarToken || op === K.QuestionQuestionToken) { visit(n.left); visit(n.right); return; }
      // a comparison counts only when it tells the state apart: `.length` against 0 (or 1), a flag against
      // true/false, data against undefined/null. `rows.length >= 0` or `q.isPending === undefined` say nothing
      const rel = op === K.GreaterThanToken || op === K.LessThanToken || op === K.GreaterThanEqualsToken || op === K.LessThanEqualsToken;
      if (!eq && !rel) return;
      for (const [a, b, aLeft] of [[n.left, n.right, true], [n.right, n.left, false]]) {
        const x = unwrap(ts, a), lit = unwrap(ts, b);
        if (!x || !lit) continue;
        if (ts.isPropertyAccessExpression(x) && x.name.text === 'length' && ts.isNumericLiteral(lit)) {
          const v = Number(lit.text);
          // the operator as read with `.length` on the left
          const o = aLeft ? op : op === K.GreaterThanToken ? K.LessThanToken : op === K.LessThanToken ? K.GreaterThanToken : op === K.GreaterThanEqualsToken ? K.LessThanEqualsToken : op === K.LessThanEqualsToken ? K.GreaterThanEqualsToken : op;
          const splits = (eq && v === 0) || (o === K.GreaterThanToken && v === 0) || (o === K.LessThanToken && v === 1) || (o === K.GreaterThanEqualsToken && v === 1) || (o === K.LessThanEqualsToken && v === 0);
          if (splits) visit(x);
          return;
        }
        if (!eq) continue;
        const isBool = lit.kind === K.TrueKeyword || lit.kind === K.FalseKeyword;
        const isNone = lit.kind === K.NullKeyword || (ts.isIdentifier(lit) && lit.text === 'undefined');
        if (isBool) { visit(x); return; }
        if (isNone) {
          const o = originOf(ts, checker, fn, x);
          if (o.kind === 'lib' && !o.path.length && (o.field === o.lib.data || o.lib.error.has(o.field))) visit(x);
          else if (o.kind === 'prop') visit(x);
          return;
        }
      }
      return;
    }
    if (ts.isCallExpression(n)) { for (const a of n.arguments) visit(a); return; }
    // `.length` of an array: empty
    if (ts.isPropertyAccessExpression(n) && n.name.text === 'length') {
      const t = checker.getTypeAtLocation(n.expression);
      if (!isArrayType(checker, nonNull(checker, t))) return;
      const o = originOf(ts, checker, fn, n.expression);
      if (o.kind === 'prop') out.push({ state: 'empty', source: 'prop', path: o.path });
      else if (o.kind === 'lib' && o.field === o.lib.data) out.push({ state: 'empty', source: 'query', lib: o.lib.lib, path: o.path });
      else out.push({ state: 'empty', source: 'other' });
      return;
    }
    // `const isLoading = vehicles.isLoading || drivers.isLoading`: the condition it is made of
    if (ts.isIdentifier(n) && !follow.has(n.text)) {
      const sym = checker.getSymbolAtLocation(n);
      const init = sym && sym.valueDeclaration && localInit(ts, fn, sym.valueDeclaration);
      if (init && (ts.isBinaryExpression(init) || ts.isPrefixUnaryExpression(init))) { follow.add(n.text); visit(init); return; }
    }
    if (ts.isPropertyAccessExpression(n) || ts.isIdentifier(n) || ts.isElementAccessExpression(n)) {
      const o = originOf(ts, checker, fn, n);
      if (o.kind === 'lib' && !o.path.length) {
        if (o.lib.loading.has(o.field)) out.push({ state: 'loading', source: 'query', lib: o.lib.lib });
        else if (o.lib.error.has(o.field)) out.push({ state: 'error', source: 'query', lib: o.lib.lib });
        // `if (!data) return <Spinner />`: no data yet
        else if (o.field === o.lib.data) out.push({ state: 'loading', source: 'query', lib: o.lib.lib });
      } else if (o.kind === 'prop' && o.path.length === 1 && isErrorType(checker, checker.getTypeAtLocation(n))) out.push({ state: 'error', source: 'prop', path: o.path });
    }
  };
  visit(cond);
  return out;
}

// hooks of a data library that suspend, and React's `use`: loading and error are a parent's
function suspended(ts, checker, fn, cut) {
  const out = [];
  let budget = MAX_NODES;
  const visit = (n) => {
    if (--budget < 0) { cut.truncated = true; return; }
    if (n !== fn && isFnNode(ts, n)) return;
    if (ts.isCallExpression(n)) {
      const callee = unwrap(ts, n.expression);
      const id = ts.isPropertyAccessExpression(callee) ? callee.name : ts.isIdentifier(callee) ? callee : null;
      let sym = id && checker.getSymbolAtLocation(id);
      if (sym && sym.flags & ts.SymbolFlags.Alias) sym = checker.getAliasedSymbol(sym);
      const decl = sym && (sym.declarations || [])[0];
      const file = decl ? decl.getSourceFile().fileName.replace(/\\/g, '/') : '';
      const lib = file && libOfFile(file);
      const name = sym ? sym.name : '';
      if (lib && lib.suspends && lib.suspends.test(name)) out.push({ lib: lib.lib });
      // SWR: `useSWR(key, fetcher, { suspense: true })`
      else if (lib && lib.lib === 'swr' && n.arguments.some((a) => ts.isObjectLiteralExpression(a) && a.properties.some((p) => ts.isPropertyAssignment(p) && p.name.getText() === 'suspense' && p.initializer.kind === ts.SyntaxKind.TrueKeyword))) out.push({ lib: 'swr' });
      // React's `use(promise)`
      // React's `use(promise)`: a context read with `use` does not suspend
      else if (name === 'use' && /\/node_modules\/(@types\/react|react)\//.test(file) && n.arguments[0] && checker.getTypeAtLocation(n.arguments[0]).getProperty('then')) out.push({ lib: 'react' });
    }
    ts.forEachChild(n, visit);
  };
  if (fn.body) visit(fn.body);
  return out;
}

/**
 * The data states of a function component: [{ state, source, lib?, path?, by? }], each once.
 * source: 'prop' (forced through the prop), 'query' (through the library's cache), 'other' (computed from
 * something prune can't set: named), 'parent' (drawn by a Suspense or an error boundary above: named).
 */
export function dataStates(ts, checker, fn) {
  if (!fn || !fn.body) return [];
  const all = [];
  const cut = { truncated: false };
  for (const c of branchConditions(ts, fn, cut)) all.push(...statesOfCondition(ts, checker, fn, c));
  for (const s of suspended(ts, checker, fn, cut)) {
    all.push({ state: 'loading', source: 'parent', lib: s.lib, by: 'suspense' });
    all.push({ state: 'error', source: 'parent', lib: s.lib, by: 'boundary' });
  }
  const seen = new Set();
  const out = [];
  for (const s of all) {
    const k = [s.state, s.source, s.lib || '', (s.path || []).join('.')].join('|');
    if (seen.has(k)) continue;
    seen.add(k);
    if (out.length >= MAX_STATES) { cut.truncated = true; break; }
    out.push(s);
  }
  // a function too long to read whole, or more states than the cap: said (statesUnread), never taken for "no more"
  if (cut.truncated) Object.defineProperty(out, 'truncated', { value: true });
  return out;
}
