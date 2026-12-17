// Every place the app's code writes a component (`<Button variant="ghost">Save</Button>`), read from the
// source with the app's TypeScript parser: no checker, nothing run. For the documentation page's
// Examples: what each use sets (literal values only; anything computed is named, not guessed) and what
// it holds (text, other elements, or something computed).

/** @typedef {{ file: string, line: number, owner: string, props: Record<string, string | number | boolean>, dynamic: string[], spread: boolean, children: { text: string | null, elements: string[], dynamic: boolean, parts: ({ text: string } | { element: string, from?: string, fromFile?: string, fromRel?: string, holds?: boolean } | { computed: true, code?: string, jsx?: boolean })[], fromParent?: boolean } }} Usage */
// fromParent: the content is not written inside the use: it comes from the element around it or through an element
// passed in a prop

const upper = (s) => !!s && /^[A-Z]/.test(s);

// the component (or function) the JSX sits in: the nearest upper-case function or variable around it
function ownerName(ts, node) {
  for (let n = node.parent; n; n = n.parent) {
    if (ts.isFunctionDeclaration(n) && n.name && upper(n.name.text)) return n.name.text;
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && upper(n.name.text)) return n.name.text;
    if (ts.isClassDeclaration(n) && n.name) return n.name.text;
  }
  return '';
}

function literal(ts, e) {
  if (!e) return { ok: false };
  if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return { ok: true, v: e.text };
  if (ts.isNumericLiteral(e)) return { ok: true, v: Number(e.text) };
  if (e.kind === ts.SyntaxKind.TrueKeyword) return { ok: true, v: true };
  if (e.kind === ts.SyntaxKind.FalseKeyword) return { ok: true, v: false };
  if (ts.isPrefixUnaryExpression(e) && e.operator === ts.SyntaxKind.MinusToken && ts.isNumericLiteral(e.operand)) return { ok: true, v: -Number(e.operand.text) };
  if (ts.isParenthesizedExpression(e)) return literal(ts, e.expression);
  return { ok: false };
}

// what the code writes for something computed, as written, on one line (the page shows it whole where it is cut)
// whether something computed builds elements (an icon chosen by state) rather than text
const hasJsx = (ts, n) => { let found = false; const v = (x) => { if (found) return; if (ts.isJsxElement(x) || ts.isJsxSelfClosingElement(x) || ts.isJsxFragment(x)) { found = true; return; } ts.forEachChild(x, v); }; v(n); return found; };
const codeOf = (n, sf) => n.getText(sf).replace(/\s+/g, ' ').trim();
const tagText = (ts, t) => (ts.isIdentifier(t) ? t.text : ts.isPropertyAccessExpression(t) ? t.getText() : '');

// where a file imports each name it uses as a tag from: the module specifier (`lucide-react`, `@/components/x`),
// so the page draws that element with the same component and not another one with the same name
function importsOf(ts, sf) {
  const out = new Map();
  // a component declared in the file itself comes from the file (marked with the empty specifier)
  for (const st of sf.statements) {
    const name = (ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st)) && st.name ? st.name.text : null;
    if (name) out.set(name, '');
    if (ts.isVariableStatement(st)) for (const d of st.declarationList.declarations) if (ts.isIdentifier(d.name)) out.set(d.name.text, '');
  }
  for (const st of sf.statements) {
    if (!ts.isImportDeclaration(st) || !st.importClause || !ts.isStringLiteral(st.moduleSpecifier)) continue;
    const spec = st.moduleSpecifier.text, c = st.importClause;
    if (c.name) out.set(c.name.text, spec);
    const nb = c.namedBindings;
    if (nb && ts.isNamespaceImport(nb)) out.set(nb.name.text, spec);
    else if (nb) for (const el of nb.elements) out.set(el.name.text, spec);
  }
  return out;
}

function describeUse(ts, sf, el, rel, imports, resolve, drawnAs) {
  const open = ts.isJsxElement(el) ? el.openingElement : el;
  const props = {}, dynamic = [];
  let spread = false;
  for (const a of open.attributes.properties) {
    if (ts.isJsxSpreadAttribute(a)) { spread = true; continue; }
    const k = a.name.getText(sf);
    if (!a.initializer) { props[k] = true; continue; }
    if (ts.isStringLiteral(a.initializer)) { props[k] = a.initializer.text; continue; }
    const l = ts.isJsxExpression(a.initializer) ? literal(ts, a.initializer.expression) : { ok: false };
    if (l.ok) props[k] = l.v; else dynamic.push(k);
  }
  const children = readChildren(ts, sf, ts.isJsxElement(el) ? el.children : [], imports, resolve);
  // only through a prop an element is drawn as (`render`), never a slot that shows it next to the rest (`icon`, a
  // layout's `cta`): the prop's type says which (drawnAs), and with no type to tell, nothing is put in
  // written with nothing inside as the value of another element's prop (`<Trigger render={<Button />}>Save</Trigger>`):
  // that element puts its own content in it, so what it holds is the content of that element. With none written
  // but props spread in (`<Close render={<Button />} {...props} />`), the content comes through them: computed
  // the other way round: nothing inside, and one of its own props is an element with nothing inside that takes props
  // through a spread (`<Button render={<a {...props} />} />`): the content comes through that spread, computed
  const inner = !children.parts.length && open.attributes.properties.map((a) => (ts.isJsxAttribute(a) && a.initializer && ts.isJsxExpression(a.initializer) ? unwrap(ts, a.initializer.expression) : null))
    .find((e) => e && ts.isJsxSelfClosingElement(e) && e.attributes.properties.some((x) => ts.isJsxSpreadAttribute(x)) && drawnAs(e));
  if (inner) {
    const sp = inner.attributes.properties.find((a) => ts.isJsxSpreadAttribute(a));
    Object.assign(children, { dynamic: true, parts: [{ computed: true, code: '...' + codeOf(sp.expression, sf) }], fromParent: true });
  }
  if (!children.parts.length) {
    const host = hostOf(ts, el), takes = host && (ts.isJsxElement(host) || host.attributes.properties.some((a) => ts.isJsxSpreadAttribute(a))) && drawnAs(el);
    if (takes && ts.isJsxElement(host)) {
      const from = readChildren(ts, sf, host.children, imports, resolve);
      if (from.parts.length) Object.assign(children, from, { fromParent: true });
    } else if (takes) {
      const sp = host.attributes.properties.find((a) => ts.isJsxSpreadAttribute(a));
      Object.assign(children, { dynamic: true, parts: [{ computed: true, code: '...' + codeOf(sp.expression, sf) }], fromParent: true });
    }
  }
  const line = sf.getLineAndCharacterOfPosition(open.getStart(sf)).line + 1;
  return { file: rel, line, owner: ownerName(ts, el), props, dynamic, spread, children };
}

const unwrap = (ts, e) => { while (e && ts.isParenthesizedExpression(e)) e = e.expression; return e; };

// the element whose prop a JSX element is the value of (`render={<Button />}`), whatever the prop's name
function hostOf(ts, el) {
  let n = el.parent;
  while (n && ts.isParenthesizedExpression(n)) n = n.parent;
  if (!n || !ts.isJsxExpression(n) || !n.parent || !ts.isJsxAttribute(n.parent)) return null;
  const open = n.parent.parent && n.parent.parent.parent; // JsxAttribute -> JsxAttributes -> opening or self-closing element
  if (!open) return null;
  if (ts.isJsxSelfClosingElement(open)) return open;
  if (ts.isJsxOpeningElement(open) && open.parent && ts.isJsxElement(open.parent)) return open.parent;
  return null;
}

// what a JSX element holds, in order: text, other elements (and where they come from), what the code computes
function readChildren(ts, sf, nodes, imports, resolve) {
  const children = { text: null, elements: [], dynamic: false, parts: [] };
  {
    const texts = [];
    for (const c of nodes) {
      if (ts.isJsxText(c)) { const t = c.text.replace(/\s+/g, ' ').trim(); if (t) { texts.push(t); children.parts.push({ text: t }); } }
      else if (ts.isJsxExpression(c)) {
        if (!c.expression) continue;
        const l = literal(ts, c.expression);
        if (l.ok && typeof l.v === 'string') { texts.push(l.v); children.parts.push({ text: l.v }); } else { children.dynamic = true; children.parts.push({ computed: true, code: codeOf(c.expression, sf), ...(hasJsx(ts, c.expression) ? { jsx: true } : {}) }); }
      } else if (ts.isJsxElement(c) || ts.isJsxSelfClosingElement(c)) {
        const tag = tagText(ts, (ts.isJsxElement(c) ? c.openingElement : c).tagName) || 'element';
        // whether it holds something of its own (a <div> with text and icons inside): not read here
        const holds = ts.isJsxElement(c) && c.children.some((k) => !(ts.isJsxText(k) && !k.text.trim()));
        children.elements.push(tag);
        const spec = imports && imports.get(tag.split('.')[0]);
        // and the file it resolves to, when it does (the page matches the element's component by it); one declared
        // in this file comes from this file
        const fromFile = spec === '' ? sf.fileName : spec && resolve ? resolve(spec) : null;
        // and, for a file of the app, its path from the app's root (a source map may give the page that form)
        const fromRel = fromFile && resolve && resolve.root && fromFile.startsWith(resolve.root + '/') && !fromFile.includes('/node_modules/') ? fromFile.slice(resolve.root.length + 1) : null;
        children.parts.push({ element: tag, ...(spec != null ? { from: spec || '.' } : {}), ...(fromFile ? { fromFile } : {}), ...(fromRel ? { fromRel } : {}), ...(holds ? { holds: true } : {}) });
      } else if (ts.isJsxFragment(c)) { children.dynamic = true; children.parts.push({ computed: true, code: codeOf(c, sf), jsx: true }); }
    }
    if (texts.length) children.text = texts.join(' ');
  }
  return children;
}

/**
 * The uses of a component in one parsed file. `bindings` are the names the file knows it by (`Button`,
 * an alias, or `Ui.Button` through a namespace import). `drawnAs(element)` says whether the prop an element is the
 * value of is one its owner is drawn as (Base UI's `render`); without it, none is.
 * @returns {Usage[]}
 */
export function usesIn(ts, sf, bindings, rel, resolve = null, drawnAs = () => false) {
  const out = [];
  const imports = importsOf(ts, sf);
  const visit = (n) => {
    if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n)) {
      const open = ts.isJsxElement(n) ? n.openingElement : n;
      if (bindings.has(tagText(ts, open.tagName))) out.push(describeUse(ts, sf, n, rel, imports, resolve, drawnAs));
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

/**
 * The names a file imports a component by, given where each import resolves: `matches(resolved,
 * importedName)` says whether an import is the component. Namespace imports give `Ns.Name`.
 */
export function bindingsOf(ts, sf, resolve, matches, name) {
  const out = new Set();
  for (const st of sf.statements) {
    if (!ts.isImportDeclaration(st) || !st.importClause || !ts.isStringLiteral(st.moduleSpecifier)) continue;
    if (st.importClause.isTypeOnly) continue;
    const resolved = resolve(st.moduleSpecifier.text);
    if (!resolved) continue;
    const c = st.importClause;
    if (c.name && matches(resolved, 'default')) out.add(c.name.text);
    const nb = c.namedBindings;
    if (!nb) continue;
    if (ts.isNamespaceImport(nb)) { if (matches(resolved, name)) out.add(nb.name.text + '.' + name); continue; }
    for (const el of nb.elements) {
      if (el.isTypeOnly) continue;
      const imported = (el.propertyName || el.name).text;
      if (matches(resolved, imported)) out.add(el.name.text);
    }
  }
  return out;
}
