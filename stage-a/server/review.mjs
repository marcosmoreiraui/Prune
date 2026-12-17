// The review of a change: when the agent finishes, it tells prune which
// components it created or changed, and the designer finds them in the Changes tab of the inbox in prune's toolbar. The agent
// sends the list (it knows what it touched); prune does not read git. Kept in memory only, like the
// comments: only the latest review, replaced by the next one. It carries names, files, routes and the
// agent's words, never anything captured from the app.

import crypto from 'node:crypto';

const MAX_ITEMS = 40;
// a path of the app, nothing more: one slash, no backslash, no space or control character (`//other.site` and
// `/\\other.site` are another origin to a browser)
const ROUTE = /^\/(?![\/\\])[^\\\s\x00-\x1f\x7f]*$/;
const NAME = /^[A-Za-z_$][\w$.-]{0,79}$/;
// a file of cases, by its name in .prune/cases
const CASES = /^[\w-][\w.-]{0,119}\.cases\.[cm]?[jt]sx?$/;
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** The review as the server keeps it, or { error } when it cannot be shown.
 * @param {any} body
 * @param {string[] | null} [written] the files in .prune/cases */
export function cleanReview(body, written = null) {
  if (!body || !Array.isArray(body.components) || !body.components.length) return { error: 'components is a non-empty list' };
  if (body.components.length > MAX_ITEMS) return { error: `at most ${MAX_ITEMS} components in one review` };
  const items = [];
  for (const c of body.components) {
    const name = str(c && c.name, 80);
    if (!NAME.test(name)) return { error: `bad component name: ${JSON.stringify(c && c.name)}` };
    const kind = c.kind === 'new' ? 'new' : 'changed';
    // where the app shows it, as paths of the app (never a query or a hash: they may carry data)
    const routes = Array.isArray(c.routes) ? c.routes.filter((r) => typeof r === 'string' && r.length <= 512).map((r) => r.replace(/[?#].*$/s, '')).filter((r) => ROUTE.test(r)).slice(0, 8) : [];
    items.push({ name, kind, file: str(c.file, 1024) || null, change: str(c.change, 300), routes: [...new Set(routes)] });
  }
  const cases = [];
  if (body.cases !== undefined && !Array.isArray(body.cases)) return { error: 'cases is a list' };
  if ((body.cases || []).length > MAX_ITEMS) return { error: `at most ${MAX_ITEMS} case files in one review` };
  for (const c of body.cases || []) {
    const file = str(c && c.file, 200).replace(/^(\.\/)?\.prune\/cases\//, '');
    if (!CASES.test(file)) return { error: `bad case file: ${JSON.stringify(c && c.file)} (a file of .prune/cases that ends in .cases.tsx)` };
    if (written && !written.includes(file)) return { error: `no .prune/cases/${file}: write it before you open the review` };
    if (cases.some((x) => x.file === file)) continue;
    const names = Array.isArray(c.components) ? c.components.map((n) => str(n, 80)).filter(Boolean) : [];
    const unknown = names.find((n) => !items.some((i) => i.name === n));
    if (unknown) return { error: `${file} says it covers ${unknown}, which is not in components` };
    cases.push({ file, components: [...new Set(names)] });
  }
  return { title: str(body.title, 200), items, cases, notListed: str(body.notListed, 500) };
}

/** a path of the app, where the app lives under one of its own (Next's basePath, Vite's base) */
const under = (route, base = '') => {
  const b = /^\/[^/]/.test(base) ? base.replace(/\/$/, '') : '';
  return !b || route === b || route.startsWith(b + '/') ? route : b + route;
};

/** the address that opens the cases: on a screen where what they show is, when the agent said which */
export function linkOf(review, app, base = '') {
  if (!app || !review.cases.length) return null;
  const shown = new Set(review.cases.flatMap((c) => c.components));
  const route = [...review.items.filter((i) => shown.has(i.name)), ...review.items].flatMap((i) => i.routes).find((r) => !/[[\]:*]/.test(r)) || '/';
  return { link: `${app}${under(route, base)}#prune-cases` };
}

export function reviewRoutes(state = { review: null }, { caseFiles, appUrl, appBase } = {}) {
  const json = (res, status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
  const readBody = (req) => new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (d) => { raw += d; if (raw.length > 64 * 1024) { reject(new Error('too large')); req.destroy(); } });
    req.on('end', () => { try { resolve(JSON.parse(raw || '{}')); } catch (e) { reject(e); } });
  });
  return [
    // from the agent, over MCP: no origin (the MCP server is not a page); a page on another origin is refused
    { method: 'POST', path: '/review', local: true, handle: async (req, res) => {
      let body;
      try { body = await readBody(req); } catch { return json(res, 400, { error: 'invalid JSON' }); }
      const r = cleanReview(body, caseFiles ? caseFiles() : null);
      if (r.error) return json(res, 400, r);
      for (const i of r.items) i.routes = i.routes.map((x) => under(x, appBase));
      // an id no other review has, even after the server restarts: the page tells a new review by it
      state.review = { id: crypto.randomUUID(), at: new Date().toISOString(), ...r };
      return json(res, 201, { ...state.review, ...(linkOf(state.review, appUrl && appUrl(), appBase) || {}) });
    } },
    // the page asks for it (it polls while the app is open); the agent may read it back
    { method: 'GET', path: '/review', local: true, handle: (req, res) => json(res, 200, state.review) },
  ];
}
