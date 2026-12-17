// How a case is written, for the agent: the MCP's case_format gives it, as doc_format does for the .md.
export const CASE_FORMAT = `A case is one situation of a screen, drawn in prune with made-up data: a payment whose check failed, an empty list, a long name.

When: the change touches a screen, a panel or a dialog that looks different with other data, permissions or network answers. A small piece, or a change of one colour or size, goes without cases.
Which: what you changed, plus the awkward situations that screen really has (empty, loading, an error, no permission, long texts). Not the variants of a component's props: its page has them.

Write .prune/cases/<screen>.cases.tsx, in the app's folder (git does not see .prune/):

import { OrderDetail } from '@/components/order-detail';

export default [{
  group: 'Payments',
  name: 'The check failed',
  look: 'It says it could not find out, not that nothing is owed.',
  path: '/orders/A1',
  render: () => <OrderDetail id="A1" />,
  responses: { 'GET /api/orders/:id': { status: 502 } },
}];

- name: the situation in the product's words, in the language the designer speaks. group: optional, to keep related ones together.
- look: one short line on what to check. The designer reads it beside the case. No verdict of yours.
- render: the app's real component, imported from the app. Never a copy of it. A panel or a dialog goes inside the drawer or modal the app opens it in, already open.
- The app's own styles, fonts and theme are there already: a case does not import them.
- path: the address the component believes it is at (optional).
- responses: 'METHOD /path' with :name and *, and a query when it matters; the most exact one wins. An answer is { json }, { text } or a function of the request, with status, headers, delay, pending: true (it never answers) or offline: true. No request leaves a case: one with no answer here is blocked and shown as missing.
- server: for what runs on the server, by file and function: { 'lib/orders#getOrders': [...] }. cookies, headers and params: what a server component or Next's router reads.
- An app that gets its data from a module of its own, with no request: render the part that takes the data as props, and pass it.
- An app with a demo of its own that answers before the network (a mock API in memory): turn it off in setup, or every case shows the demo's data and not yours. prune says it when no answer of a case was asked for.
- files: a picture or a document for an address: { '/receipt.jpg': 'photo', '/bill.pdf': 'pdf' }, or a data: address.

.prune/cases/setup.tsx (optional, one for the whole app): its default export is a component that takes children and wraps them in the providers the app needs (theme, query client, translations). prune puts Next's router; another one (React Router, TanStack Router) goes here, started in memory at location.pathname, which is the case's path. If it exists, read it before you change it.

The data is always invented. Never copy it from the app, its database, its logs or a real person. Ids the code needs to find something in a fixed list of its own (a menu, the countries) can be the real ones.
Then call open_review with the files: prune builds them and says which one does not load. One that loads can still fail when it is drawn: if you have a browser, open the link and look. Your looking does not mark a case as viewed for the designer.`;
