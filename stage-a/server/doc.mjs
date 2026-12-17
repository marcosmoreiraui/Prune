// A component's .md: where it lives and its format, for the page (GET /doc) and the agent (MCP).
// prune only reads these files; the agent writes them when the designer asks on the page.
import fs from 'node:fs';
import path from 'node:path';

const MAX_DOC = 256 * 1024;
const NAME = /^[A-Za-z_$][\w$.-]{0,79}$/;

/**
 * The .md of the component named `name` defined in `absFile`, as a path inside `root`: next to its definition
 * when it is the app's, under `prune/<package>/` when it is a library's. Null when it has none.
 */
export function docPathFor(root, absFile, name) {
  if (!root || !absFile || !name || !NAME.test(name)) return null;
  const rootAbs = path.resolve(root);
  // as the page gives it: absolute, file://, a bundler's virtual path, or a path from the app root (Vite's
  // `/src/App.tsx`), the same ways the props reader takes it (props.mjs, resolveFile)
  let f = String(absFile).replace(/^file:\/\//, '').replace(/^turbopack:\/\/\/\[project\]\//, '').replace(/^webpack:\/\/[^/]*\//, '').replace(/[?#].*$/, '');
  if (!path.isAbsolute(f)) f = path.join(rootAbs, f);
  else if (!fs.existsSync(f)) {
    // from the app root, also behind the bundler's base path (`/chat/src/App.tsx` for an app served at /chat/)
    const segs = f.split(path.sep).filter(Boolean);
    for (let k = 0; k < segs.length - 1; k++) { const c = path.join(rootAbs, ...segs.slice(k)); if (fs.existsSync(c)) { f = c; break; } }
  }
  f = path.resolve(f);
  const parts = f.split(path.sep);
  const nm = parts.lastIndexOf('node_modules');
  if (nm >= 0) {
    const rest = parts.slice(nm + 1);
    const scoped = !!rest[0] && rest[0].startsWith('@');
    const pkg = rest.slice(0, scoped ? 2 : 1);
    // the file itself is not a package; a bundler's own folder of pre-built packages (`.vite`) names none
    if (rest.length <= pkg.length || pkg.some((p) => !p || p.startsWith('.'))) return null;
    return path.join(rootAbs, 'prune', ...pkg, name + '.prune.md');
  }
  const rel = path.relative(rootAbs, f);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return path.join(path.dirname(f), name + '.prune.md');
}

/** the .md at `p` (from docPathFor): its path relative to the root, and its text when it exists */
export function readDoc(root, p) {
  const rel = path.relative(path.resolve(root), p);
  if (!p.endsWith('.prune.md') || !rel || rel.startsWith('..') || path.isAbsolute(rel)) return { error: 'not a .prune.md inside the app' };
  let st = null;
  try { st = fs.statSync(p); } catch { st = null; }
  if (!st || !st.isFile()) return { path: rel, exists: false };
  // a link that leads out of the app is not read
  let real = '';
  try { real = path.relative(fs.realpathSync(root), fs.realpathSync(p)); } catch { real = '..'; }
  if (!real || real.startsWith('..') || path.isAbsolute(real)) return { path: rel, exists: false };
  if (st.size > MAX_DOC) return { path: rel, exists: true, error: 'the .md is too large' };
  try { return { path: rel, exists: true, text: fs.readFileSync(p, 'utf8') }; } catch { return { path: rel, exists: true, error: 'the .md could not be read' }; }
}

export function docRoutes(root = process.env.PRUNE_APP_ROOT) {
  if (!root) return [];
  const json = (res, status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
  return [{ method: 'GET', path: '/doc', handle: (req, res, url) => {
    // where the component is defined and its name, nothing captured
    const file = url.searchParams.get('file') || '', name = url.searchParams.get('name') || '';
    if (!file || !name || file.length > 1024 || name.length > 80) return json(res, 400, { error: 'file and name are required' });
    const p = docPathFor(root, file, name);
    if (!p) return json(res, 200, { path: null, exists: false });
    const r = readDoc(root, p);
    return json(res, r.error && !r.path ? 400 : 200, r);
  } }];
}

/** what the agent needs to write a component's .md: its format */
export const DOC_FORMAT = `A component's page in prune reads a Markdown file next to it (the path comes with each request).

# <Component name>            (optional, not shown)

Paragraphs before the first "##" are the page's description.

## <Section title>
Text: paragraphs, "- " lists, \`code\`, **bold**, *italics*. Sections show in order, after the page's own variants and examples.

### <Variant name>            (inside a section)
Optional text about the variant.

\`\`\`jsx prune background="#141414"
<Button type="primary" ghost>Ghost</Button>
\`\`\`

Rules for a variant (a fenced block with info string "jsx prune"):
- One element: the component itself, named as on the page (Button, or a namespaced Lib.Button). Literal values only: prop="text", prop={2}, prop={true}, or a bare prop (true). No functions, objects or variables.
- Props you leave out use the component's defaults. If you leave out the content, the variant keeps the content the component has in the app.
- Content: text, HTML or SVG tags in lowercase, drawn as written (an icon as <svg viewBox="0 0 24 24" width="24" height="24"><path d="..." fill="currentColor" /></svg>), or another component rendered on the app's current screen (<AddIcon />).
- background="<CSS color>" after "prune" paints the variant's cell (for a variant meant for a dark or colored surface).
- Lowercase tags allowed: span, b, i, em, strong, small, code, br and SVG shapes (svg, g, path, circle, rect, line, polygon…); no src, href, style or on… attributes on them. Up to 64 levels deep.
- A variant prune can't draw stays on the page with its reason: a prop the component doesn't have, a value set with code, another component as the root, a component that isn't on the app's screen, a tag or attribute that isn't drawn, or code prune can't read.
For a variant the designer asked for: first add it to the component's code (a new value of a prop, or a new prop, as the component already does for its other variants), then document it in the .prune.md at the given path as a variant whose props draw it. For a description or a section of text, edit only the .prune.md.`;
