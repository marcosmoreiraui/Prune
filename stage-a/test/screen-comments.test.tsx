// @vitest-environment jsdom
// Comments on the app's screen: from the app itself, without a component's page. In
// comment mode prune's layer takes the pointer (the app gets no event), the comment carries the route, the
// selector and the components around the spot, the marked element's label and nothing else of the app's text, and the pin follows the status the
// agent sets over MCP.
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setServer } from '../canvas/comments';
import { createHost } from '../ui/host';
import { mountUi } from '../ui/mount';
import { ScreenComments, cornerOf, placeOf, screenComments, screenMarkdown, shortWhere } from '../ui/ScreenComments';
import { appElementAt, fractionIn, selectorOf } from '../ui/screen-target';
import { undo } from '../ui/undo';
import { findComponentsByName, framesWrittenBy } from '../runtime/react-internals';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
// the host's fonts are files the bundle inlines; here they are just names
vi.mock('@fontsource-variable/inter/files/inter-latin-opsz-normal.woff2?url', () => ({ default: 'inter.woff2' }));
vi.mock('@fontsource-variable/geist-mono/files/geist-mono-latin-wght-normal.woff2?url', () => ({ default: 'mono.woff2' }));

function Toolbar() { return <section><button data-testid="save">Save Ada's invoice</button><span>Total 1,234</span></section>; }
function Page() { return <main id="page"><h1>Invoices</h1><Toolbar /></main>; }

const posts: any[] = [];
let serverList: any[] = [];
const actions: [string | undefined, string][] = [];
let failNext = false;
beforeAll(() => {
  // jsdom has no layout: elementsFromPoint is the browser's; a constructed sheet is enough for the host
  if (!(document as any).elementsFromPoint) (document as any).elementsFromPoint = () => [];
  if (!(globalThis as any).CSSStyleSheet?.prototype?.replaceSync) (globalThis as any).CSSStyleSheet = class { replaceSync() {} };
  if (!(globalThis as any).ResizeObserver) (globalThis as any).ResizeObserver = class { observe() {} disconnect() {} };
  setServer('http://prune.test/dist/');
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (init && init.method === 'POST' && /\/comments\/(done|delete)$/.test(url)) {
      const body = JSON.parse(String(init.body));
      if (failNext) { failNext = false; return new Response('{}', { status: 500 }); }
      actions.push([url.split('/').pop(), body.id]);
      return new Response(JSON.stringify({ id: body.id }), { status: 200 });
    }
    if (init && init.method === 'POST') {
      const body = JSON.parse(String(init.body));
      posts.push(body);
      const c = { ...body, id: 'srv-' + posts.length, n: posts.length, status: 'open', route: body.route.replace(/[?#].*$/, '') };
      serverList.push(c);
      return new Response(JSON.stringify(c), { status: 201 });
    }
    return new Response(JSON.stringify(serverList), { status: 200 });
  }));
});
afterEach(() => { screenComments.reset(); undo.reset(); try { sessionStorage.clear(); } catch { /* none */ } });

const flush = async () => { for (let i = 0; i < 5; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };

describe('the spot under the pointer', () => {
  it("the line that wrote it: the element's own, in the component that wrote it, not where that component starts", async () => {
    const el = document.createElement('div'); document.body.appendChild(el);
    await act(async () => { createRoot(el).render(<Page />); });
    const button = el.querySelector('[data-testid="save"]')!;
    const toolbar = findComponentsByName('Toolbar')[0];
    const frames = framesWrittenBy(button, toolbar);
    expect(frames[0]).toMatch(/Toolbar/);
    // the heading Page wrote is not Toolbar's
    expect(framesWrittenBy(el.querySelector('h1')!, toolbar)).toEqual([]);
    expect(framesWrittenBy(el.querySelector('h1')!, findComponentsByName('Page')[0])[0]).toMatch(/Page/);
  });
  it('skips prune and reads the app without changing its styles', () => {
    const app = document.createElement('div'); app.innerHTML = '<p id="x">hi</p>'; document.body.appendChild(app);
    const prune = document.createElement('prune-root');
    document.body.appendChild(prune);
    const sheets = document.adoptedStyleSheets;
    vi.spyOn(document as any, 'elementsFromPoint').mockReturnValue([prune, app.firstElementChild, app, document.body, document.documentElement]);
    expect(appElementAt(1, 1)).toBe(app.firstElementChild);
    expect(document.adoptedStyleSheets).toBe(sheets);
    (document as any).elementsFromPoint.mockReturnValue([prune, document.body]);
    expect(appElementAt(1, 1)).toBeNull();
  });
  it('a selector from the document that finds the element again, without its text', () => {
    document.body.innerHTML = '<div><ul><li>a</li><li><b>Ada</b></li></ul></div><div id="r1:"><i data-testid="go">x</i></div>';
    const b = document.querySelector('b')!;
    const sel = selectorOf(b);
    expect(sel).toBe('body > div:nth-of-type(1) > ul > li:nth-of-type(2) > b');
    expect(document.querySelector(sel)).toBe(b);
    // no id or test id: any of them can be the app's data, and a test id can repeat
    expect(selectorOf(document.querySelector('i')!)).toBe('body > div:nth-of-type(2) > i');
    document.body.innerHTML = '<section id="invoice-12345"><p data-testid="row-Alice">x</p><p data-testid="row-Alice">y</p></section>';
    const second = document.querySelectorAll('p')[1];
    expect(selectorOf(second)).toBe('body > section > p:nth-of-type(2)');
    expect(document.querySelector(selectorOf(second))).toBe(second);
    expect(sel).not.toContain('Ada');
  });
  it('a point inside a box as fractions', () => {
    expect(fractionIn(30, 15, { x: 10, y: 10, width: 40, height: 10 })).toEqual([0.5, 0.5]);
    expect(fractionIn(-5, 99, { x: 0, y: 0, width: 10, height: 10 })).toEqual([0, 1]);
  });
});

describe('commenting on the screen', () => {
  it('in comment mode the app gets no event; the comment carries the route, where and the file, not the app\'s text', async () => {
    document.body.innerHTML = '';
    history.replaceState(null, '', '/invoices/7?email=ada@example.com#top');
    const appEl = document.createElement('div'); document.body.appendChild(appEl);
    await act(async () => { createRoot(appEl).render(<Page />); });
    const button = document.querySelector('[data-testid="save"]')!;
    // jsdom has no layout: the button's box, so the pin has somewhere to go
    button.getBoundingClientRect = () => ({ left: 100, top: 40, width: 80, height: 32, right: 180, bottom: 72, x: 100, y: 40, toJSON() {} }) as DOMRect;
    const appEvents: string[] = [];
    for (const type of ['pointerdown', 'mousedown', 'click', 'pointermove', 'mousemove', 'mouseover', 'keydown']) document.addEventListener(type, () => appEvents.push(type));

    const host = createHost('');
    const ui = mountUi(host);
    await act(async () => { ui.render(<ScreenComments />); });
    const q = (s: string) => host.shadow.querySelector(s) as HTMLElement;
    const toggle = q('[data-prune-screen-toggle]');
    expect(toggle).toBeTruthy();
    await act(async () => { toggle.click(); });
    const layer = q('[data-prune-screen-layer]');
    expect(layer).toBeTruthy();
    expect(host.shadow.activeElement).toBe(layer);

    vi.spyOn(document as any, 'elementsFromPoint').mockReturnValue([host.element, button, button.parentElement, document.body]);
    await act(async () => { layer.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, composed: true, clientX: 120, clientY: 50 })); });
    await act(async () => { for (const type of ['mousemove', 'mouseover']) layer.dispatchEvent(new MouseEvent(type, { bubbles: true, composed: true, clientX: 120, clientY: 50 })); });
    await act(async () => { layer.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, clientX: 120, clientY: 50 })); });
    await flush();
    const textarea = q('textarea') as HTMLTextAreaElement;
    expect(textarea).toBeTruthy();
    // the composer says where, short: the nearest component and the element's text; the
    // agent still gets the tag and every component (where, below)
    expect(q('[title]').getAttribute('title')).toBe("Toolbar · “Save Ada's invoice”");
    // the pin being written shows the number the comment keeps, on its element's corner, not on its text
    expect(q('[data-screen-pin] [aria-label="Comment 1"]').style.left).toBe('174px');
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(textarea, 'More space here');
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const addButton = Array.from(host.shadow.querySelectorAll('button')).find((b) => b.textContent === 'Add comment')!;
    await act(async () => { addButton.click(); });
    await flush();

    expect(appEvents).toEqual([]);
    expect(posts).toHaveLength(1);
    const sent = posts[0];
    expect(sent).toMatchObject({ kind: 'screen', route: '/invoices/7', selector: 'body > div > main > section > button', where: "button «Save Ada's invoice» in Page › Toolbar", chain: ['Page', 'Toolbar'], text: 'More space here' });
    const wire = JSON.stringify(sent);
    // the marked element's own label goes (the items of a menu were otherwise the same comment);
    // nothing else of the screen, nor the query or the hash of the address
    for (const secret of ['1,234', 'ada@example.com', 'top']) expect(wire).not.toContain(secret);
    // the label goes only in where (and the composer's line), in no other field
    expect(JSON.stringify({ ...sent, where: '', caseLabel: '' })).not.toContain('Ada');
    // the mode stays on with the comment sent; the pin stays on the spot, numbered by the server
    expect(q('[data-prune-screen-layer]')).toBeTruthy();
    expect(q('textarea')).toBeNull();
    expect(screenComments.all()).toMatchObject([{ id: 'srv-1', n: 1, status: 'open', route: '/invoices/7' }]);
    // on the element's top right corner, not where the click was: the pin never covers the text
    expect(placeOf(screenComments.all()[0])).toEqual({ x: 174, y: 40 });
    expect(sent.point).toEqual([0.25, 0.313]);

    // the agent resolves it over MCP: the next pull turns the pin green, with its note
    serverList[0] = { ...serverList[0], status: 'resolved', note: 'More padding' };
    screenComments.merge(serverList);
    expect(screenComments.all()[0]).toMatchObject({ status: 'resolved', note: 'More padding' });
    await act(async () => { ui.render(<ScreenComments />); });
    expect(q('[aria-label="Comment 1"]').dataset.status).toBe('resolved');
    ui.unmount(); host.destroy();
  });

  it('the whole screen: picked in the composer, its pin waits in the corner; opening the list turns the mode off', async () => {
    document.body.innerHTML = '<main><p>Hello</p></main>';
    history.replaceState(null, '', '/');
    posts.length = 0; serverList = [];
    const host = createHost('');
    const ui = mountUi(host);
    await act(async () => { ui.render(<ScreenComments />); });
    const q = (s: string) => host.shadow.querySelector(s) as HTMLElement;
    await act(async () => { q('[data-prune-screen-toggle]').click(); });
    // nothing of the app under the point (a modal locked the page, or the bare background): the whole screen
    vi.spyOn(document as any, 'elementsFromPoint').mockReturnValue([host.element, document.body, document.documentElement]);
    await act(async () => { q('[data-prune-screen-layer]').dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, clientX: 50, clientY: 50 })); });
    expect(q('[title]').getAttribute('title')).toBe('Whole screen');
    const textarea = q('textarea') as HTMLTextAreaElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(textarea, 'Too dense overall');
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => { textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', metaKey: true, bubbles: true })); });
    await flush();
    expect(posts[0]).toMatchObject({ kind: 'screen', route: '/', where: 'whole screen', selector: '' });
    expect(posts[0].point).toBeUndefined();
    // no spot to pin it on: it is in the list, under Comments (1); the toolbar keeps its buttons
    expect(q('[data-screen-pin] [aria-label="Comment 1"]')).toBeNull();
    expect(q('[data-prune-screen-list]').getAttribute('aria-label')).toBe('Comments (1)');
    await act(async () => { q('[data-prune-screen-list]').click(); });
    expect(q('[data-screen-list] [data-prune-comment]').textContent).toContain('Too dense overall');
    // the list opened turns the mode off: one thing at a time
    expect(q('[data-prune-screen-layer]')).toBeNull();
    expect(q('[data-prune-screen-toggle]').getAttribute('aria-pressed')).toBe('false');
    ui.unmount(); host.destroy();
  });

  it('after a reload, the comments the server has come back on their route', async () => {
    await flush();
    screenComments.reset();
    document.body.innerHTML = '<main><button data-testid="save">x</button></main>';
    screenComments.merge([{ id: 'a', kind: 'screen', n: 1, text: 'Bigger', route: '/', selector: '[data-testid="save"]', point: [0.5, 0.5], status: 'read' }, { id: 'b', n: 2, text: 'on a case', route: '/' } as any]);
    expect(screenComments.all()).toHaveLength(1);
    expect(screenComments.all()[0]).toMatchObject({ id: 'a', status: 'read' });
  });

  it('a navigation inside the app (no reload) shows the pins of the new route, and the old ones again on the way back', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval'] });
    try {
      screenComments.reset();
      document.body.innerHTML = '<main><button data-testid="save">x</button></main>';
      const b = document.querySelector('button')!;
      b.getBoundingClientRect = () => ({ left: 10, top: 10, width: 20, height: 20, right: 30, bottom: 30, x: 10, y: 10, toJSON() {} }) as DOMRect;
      history.replaceState(null, '', '/a');
      const host = createHost('');
      const ui = mountUi(host);
      await act(async () => { ui.render(<ScreenComments />); });
      screenComments.merge([{ id: 'on-b', kind: 'screen', n: 1, text: 'Bigger', route: '/b', selector: 'body > main > button', point: [0.5, 0.5], status: 'open' }]);
      const pin = () => host.shadow.querySelector('[aria-label="Comment 1"]');
      await act(async () => { vi.advanceTimersByTime(400); });
      expect(pin()).toBeNull();
      history.pushState(null, '', '/b');
      await act(async () => { vi.advanceTimersByTime(400); });
      expect(pin()).toBeTruthy();
      history.pushState(null, '', '/a');
      await act(async () => { vi.advanceTimersByTime(400); });
      expect(pin()).toBeNull();
      history.pushState(null, '', '/b');
      await act(async () => { vi.advanceTimersByTime(400); });
      expect(pin()).toBeTruthy();
      ui.unmount(); host.destroy();
    } finally { vi.useRealTimers(); }
  });

  it("a comment prune's server did not take says so, not sent", async () => {
    screenComments.reset();
    screenComments.add({ id: 'local-1', n: 1, text: 'x', status: 'open', route: location.pathname, whole: true, local: true }, null);
    const host = createHost('');
    const ui = mountUi(host);
    await act(async () => { ui.render(<ScreenComments />); });
    await act(async () => { (host.shadow.querySelector('[data-prune-screen-list]') as HTMLElement).click(); });
    await act(async () => { (host.shadow.querySelector('[data-screen-list] [data-prune-comment] button') as HTMLElement).click(); });
    const card = host.shadow.querySelector('[data-screen-card]')!;
    expect(card.textContent).toContain("Not sent: prune's server is not running");
    expect(card.textContent).not.toContain('Waiting for the agent');
    ui.unmount(); host.destroy();
  });
});

// the toolbar's list of every comment: open it, and the item of comment n
const openList = async (host: { shadow: ShadowRoot }) => { await act(async () => { (host.shadow.querySelector('[data-prune-screen-list]') as HTMLElement).click(); }); };
const itemOf = (host: { shadow: ShadowRoot }, id: string) => host.shadow.querySelector(`[data-screen-list] [data-prune-comment="${id}"]`) as HTMLElement;

describe('the toolbar keeps its length (one «Comments (n)» instead of icons that come and go)', () => {
  it('Comment, Comments (n) and nothing else of the comments, whatever there is; copy and hide pins are in the list', async () => {
    document.body.innerHTML = '';
    serverList = [];
    history.replaceState(null, '', '/invoices/7');
    const host = createHost('');
    const ui = mountUi(host);
    await act(async () => { ui.render(<ScreenComments />); });
    const buttons = () => [...host.shadow.querySelectorAll('[data-prune-toolbar] > button, [data-prune-toolbar] > * > button')].map((b) => b.getAttribute('aria-label') || b.textContent);
    // none to do: no number
    expect(buttons()).toEqual(['Comment', 'Comments']);
    expect(host.shadow.querySelector('[data-prune-screen-list] [class*="count"]')).toBeNull();
    // nothing to list: the button stays, and opens nothing
    expect(host.shadow.querySelector('[data-prune-screen-list]')!.getAttribute('aria-disabled')).toBe('true');
    await openList(host);
    expect(host.shadow.querySelector('[data-screen-list]')).toBeNull();

    const spot = document.createElement('button'); document.body.appendChild(spot);
    spot.getBoundingClientRect = () => ({ left: 10, top: 40, width: 40, height: 20, right: 50, bottom: 60, x: 10, y: 40, toJSON() {} }) as DOMRect;
    await act(async () => {
      screenComments.add({ id: 'a', n: 1, text: 'Bigger', status: 'open', route: '/invoices/7', selector: 'body > button', point: [0.5, 0.5], where: 'button in Page', file: 'src/Page.tsx', chain: ['Page'] }, spot);
      screenComments.add({ id: 'b', n: 2, text: 'Darker\nplease', status: 'open', route: '/other', whole: true }, null);
      screenComments.add({ id: 'c', n: 3, text: 'Done already', status: 'resolved', route: '/other', whole: true }, null);
    });
    // an icon alone, as every button of the toolbar: its name has the number, which counts the ones still to do, not the one already resolved
    expect(buttons()).toEqual(['Comment', 'Comments (2)']);
    expect(host.shadow.querySelector('[data-prune-screen-list]')!.textContent).toBe('');
    const written: string[] = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (x: string) => { written.push(x); } } });
    await openList(host);
    // pressed while its list is open, as Changes
    expect(host.shadow.querySelector('[data-prune-screen-list]')!.getAttribute('aria-expanded')).toBe('true');
    const q = (sel: string) => host.shadow.querySelector(sel) as HTMLElement;
    await act(async () => { q('[data-prune-screen-copy]').click(); });
    await flush();
    expect(written).toEqual([screenMarkdown(screenComments.all())]);
    expect(q('[data-prune-screen-copy]').textContent).toBe('Copied');
    const pins = () => host.shadow.querySelectorAll('[data-screen-pin] button').length;
    expect(pins()).toBe(1);
    await act(async () => { q('[data-prune-screen-pins-toggle]').click(); });
    expect(pins()).toBe(0);
    expect(q('[data-prune-screen-pins-toggle]').textContent).toBe('Show pins');
    // commenting brings them back: a new pin must not vanish
    await act(async () => { q('[data-prune-screen-toggle]').click(); });
    expect(pins()).toBe(1);
    ui.unmount(); host.destroy();
  });

  it('lists every comment by screen, named by its title when this page saw it, and «Home (/)», never a bare «/»', async () => {
    document.body.innerHTML = '';
    screenComments.reset();
    history.replaceState(null, '', '/');
    document.title = 'Acme · Dashboard';
    const host = createHost('');
    const ui = mountUi(host);
    await act(async () => { ui.render(<ScreenComments />); });
    await flush();
    // the app goes to another screen without a reload: the first one's title is known
    history.pushState(null, '', '/users');
    document.title = 'Acme · Users';
    await act(async () => { await new Promise((r) => setTimeout(r, 350)); });
    await act(async () => {
      screenComments.add({ id: 'h', n: 1, text: 'Here', status: 'open', route: '/users', whole: true }, null);
      screenComments.add({ id: 'o1', n: 2, text: 'Move it up', status: 'open', route: '/', whole: true }, null);
      screenComments.add({ id: 'o2', n: 3, text: 'Bigger', status: 'read', route: '/payments', where: "button «Pay» in Page › Checkout", selector: 'body > b', point: [0, 0] }, null);
    });
    await openList(host);
    const list = host.shadow.querySelector('[data-screen-list]')!;
    const groups = [...list.querySelector('ul')!.children].map((g) => (g.firstElementChild as HTMLElement).textContent);
    // this screen is «This screen» alone; another by its title only when it differs from this one's
    expect(groups).toEqual(['This screen', 'Acme · DashboardHome (/)', '/payments']);
    const links = [...list.querySelectorAll('[data-prune-screen-goto]')].map((a) => a.getAttribute('href'));
    expect(links).toEqual(['/', '/payments']);
    // each item says what and where, short, and its status in words that promise nothing
    expect(itemOf(host, 'o2').textContent).toContain('Checkout · “Pay”');
    expect(itemOf(host, 'o2').textContent).toContain('Read by the agent');
    expect(itemOf(host, 'o1').textContent).toContain('Waiting for the agent');
    // an item of another screen takes the app there and opens it once there (prune's own key, for the tab)
    await act(async () => { (itemOf(host, 'o2').querySelector('button') as HTMLElement).click(); });
    expect(sessionStorage.getItem('prune:open-comment')).toBe('o2');
    ui.unmount(); host.destroy();
    // the app is on that screen now: the card opens by itself, and the key is gone
    history.replaceState(null, '', '/payments');
    const again = createHost('');
    const ui2 = mountUi(again);
    await act(async () => { ui2.render(<ScreenComments />); });
    await flush();
    expect(again.shadow.querySelector('[data-screen-card]')!.textContent).toContain('Bigger');
    expect(sessionStorage.getItem('prune:open-comment')).toBeNull();
    ui2.unmount(); again.destroy();
    document.title = '';
  });
});

describe('the designer marks a comment done or deletes it, with Undo', () => {
  it('from the pin\'s card: done turns it green and out of the copy; delete takes it away at once, on the server once Undo\'s time is up', async () => {
    document.body.innerHTML = '';
    serverList = []; actions.length = 0;
    screenComments.reset(); undo.reset();
    history.replaceState(null, '', '/invoices/7');
    screenComments.add({ id: 'x', n: 1, text: 'Smaller', status: 'open', route: '/invoices/7', whole: true }, null);
    screenComments.add({ id: 'y', n: 2, text: 'Bolder', status: 'read', route: '/invoices/7', whole: true }, null);
    const host = createHost('');
    const ui = mountUi(host);
    await act(async () => { ui.render(<ScreenComments />); });
    await flush();
    const q = (s: string) => host.shadow.querySelector(s) as HTMLElement;
    const card = () => q('[data-screen-card]');

    await openList(host);
    await act(async () => { (itemOf(host, 'x').querySelector('button') as HTMLElement).click(); });
    await act(async () => { (card().querySelector('[data-prune-comment-done]') as HTMLElement).click(); });
    await flush();
    expect(actions).toEqual([['done', 'x']]);
    expect(screenComments.all().find((c) => c.id === 'x')).toMatchObject({ status: 'resolved', doneBy: 'designer' });
    expect(card().textContent).toContain('Marked as done');
    expect(card().querySelector('[data-prune-comment-done]')).toBeNull();
    expect(screenMarkdown(screenComments.all())).not.toContain('Smaller');

    // delete from the list: gone from view at once, nothing sent yet, «Comment 2 deleted · Undo»
    await openList(host);
    await act(async () => { (itemOf(host, 'y').querySelector('[data-prune-comment-delete]') as HTMLElement).click(); });
    await flush();
    expect(screenComments.all().map((c) => c.id)).toEqual(['x']);
    expect(actions).toEqual([['done', 'x']]);
    expect(q('[data-prune-undo]').textContent).toContain('Comment 2 deleted');
    // the next pin's number does not take the deleted one's while it can come back
    expect(screenComments.nextN()).toBe(3);
    await act(async () => { q('[data-prune-undo-button]').click(); });
    expect(screenComments.all().map((c) => c.id)).toEqual(['x', 'y']);
    expect(q('[data-prune-undo]')).toBeNull();

    // deleted again and let go: the server is told (the list stayed open)
    await act(async () => { (itemOf(host, 'y').querySelector('[data-prune-comment-delete]') as HTMLElement).click(); });
    await act(async () => { undo.flush(); });
    await flush();
    expect(actions).toEqual([['done', 'x'], ['delete', 'y']]);
    expect(screenComments.all().map((c) => c.id)).toEqual(['x']);
    ui.unmount(); host.destroy();
  });

  it('a delete prune\'s server does not take puts the comment back and says so; a «done» it does not take changes nothing', async () => {
    document.body.innerHTML = '';
    serverList = []; actions.length = 0;
    screenComments.reset(); undo.reset();
    screenComments.add({ id: 'z', n: 1, text: 'Wider', status: 'open', route: location.pathname, whole: true }, null);
    const host = createHost('');
    const ui = mountUi(host);
    await act(async () => { ui.render(<ScreenComments />); });
    await flush();
    const q = (s: string) => host.shadow.querySelector(s) as HTMLElement;
    await openList(host);
    failNext = true;
    await act(async () => { (itemOf(host, 'z').querySelector('[data-prune-comment-done]') as HTMLElement).click(); });
    await flush();
    expect(screenComments.all()[0].status).toBe('open');
    expect(itemOf(host, 'z').querySelector('[data-prune-comment-failed]')).toBeTruthy();

    await act(async () => { (itemOf(host, 'z').querySelector('[data-prune-comment-delete]') as HTMLElement).click(); });
    failNext = true;
    await act(async () => { undo.flush(); });
    await flush();
    expect(screenComments.all().map((c) => c.id)).toEqual(['z']);
    expect(q('[data-prune-undo]').textContent).toContain("Comment 1 wasn't deleted");
    ui.unmount(); host.destroy();
  });

  it('after a reload, one the designer marked done still says so', () => {
    screenComments.reset();
    screenComments.merge([{ id: 'r', kind: 'screen', n: 1, text: 'Tighter', status: 'resolved', route: '/a', doneBy: 'designer' } as any]);
    expect(screenComments.all()[0]).toMatchObject({ status: 'resolved', doneBy: 'designer' });
  });
});

describe("prune's server restarted (the comments live in its memory)", () => {
  it('keeps the ones the new run lost, says so on the toolbar and copies them as Markdown; one deleted in another tab just goes', async () => {
    document.body.innerHTML = '';
    screenComments.reset(); undo.reset();
    history.replaceState(null, '', '/a');
    screenComments.merge([
      { id: 'k1', kind: 'screen', n: 1, text: 'Keep me', route: '/a', status: 'open' },
      { id: 'k2', kind: 'screen', n: 2, text: 'Gone elsewhere', route: '/a', status: 'open' },
    ] as any, undefined, 'run-1');
    // the same run without k2: another tab deleted it
    screenComments.merge([{ id: 'k1', kind: 'screen', n: 1, text: 'Keep me', route: '/a', status: 'open' }] as any, undefined, 'run-1');
    expect(screenComments.all().map((c) => c.id)).toEqual(['k1']);
    // a new run, empty: k1 was lost with the old run's memory, and stays here
    screenComments.merge([], undefined, 'run-2');
    expect(screenComments.all()).toMatchObject([{ id: 'k1', lost: true }]);

    const written: string[] = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (x: string) => { written.push(x); } } });
    const host = createHost('');
    const ui = mountUi(host);
    await act(async () => { ui.render(<ScreenComments />); });
    const q = (s: string) => host.shadow.querySelector(s) as HTMLElement;
    expect(q('[data-prune-lost]').textContent).toContain("1 comment lost when prune's server restarted");
    await act(async () => { q('[data-prune-lost-copy]').click(); });
    await flush();
    expect(written[0]).toContain('Keep me');
    await openList(host);
    expect(itemOf(host, 'k1').textContent).toContain("Lost when prune's server restarted");
    // nothing to mark done on a server that does not have it
    expect(itemOf(host, 'k1').querySelector('[data-prune-comment-done]')).toBeNull();
    ui.unmount(); host.destroy();
  });
});

describe('small things of the list', () => {
  it('the composer names the spot by its component and its text, short', () => {
    expect(shortWhere({ tag: 'div', label: '$45,231.89', chain: ['Dashboard', 'TabsContent', 'Card'], selector: '', file: null })).toBe('Card · “$45,231.89”');
    expect(shortWhere({ tag: 'div', label: 'A label far longer than anything a composer line should show', chain: ['Card'], selector: '', file: null })).toBe('Card · “A label far longer than…”');
    expect(shortWhere({ tag: 'svg', label: null, chain: ['Chart'], selector: '', file: null })).toBe('Chart');
    expect(shortWhere({ tag: 'p', label: 'Hi', chain: [], selector: '', file: null })).toBe('“Hi”');
    expect(shortWhere({ tag: 'p', label: null, chain: [], selector: '', file: null })).toBe('p');
  });

  it('a pin goes on its element\'s top right corner, inside the window, never over its text', () => {
    expect(cornerOf({ left: 100, top: 40, width: 80 })).toEqual({ x: 174, y: 40 });
    // at the window's right edge and top: still all of it on the screen
    expect(cornerOf({ left: innerWidth - 20, top: 0, width: 40 })).toEqual({ x: innerWidth - 32, y: 32 });
  });

  it('the toolbar\'s lift is measured on the toolbar, not with the Select hint beside it: entering Select does not make it jump', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval'] });
    const fab = document.createElement('div');
    const real = window.getComputedStyle.bind(window);
    const style = vi.spyOn(window, 'getComputedStyle').mockImplementation(((el: Element) => (el === fab ? { ...real(el), position: 'fixed' } : real(el))) as any);
    fab.getBoundingClientRect = () => ({ x: 600, y: 700, left: 600, top: 700, right: 640, bottom: 740, width: 40, height: 40, toJSON() {} }) as DOMRect;
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
    Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true });
    // the app's button sits left of the toolbar, under where the hint shows
    const points = vi.spyOn(document as any, 'elementsFromPoint').mockImplementation(((x: number) => (x < 700 ? [fab, document.body] : [document.body])) as any);
    const proto = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const toolbar = this.hasAttribute('data-prune-toolbar');
      const w = toolbar ? 100 : 700;
      return { x: 1280 - 16 - w, y: 740, left: 1280 - 16 - w, top: 740, right: 1264, bottom: 784, width: w, height: 44, toJSON() {} } as DOMRect;
    });
    try {
      const host = createHost('');
      const ui = mountUi(host);
      await act(async () => { ui.render(<ScreenComments hint="Click for menu · Double-click to open" />); });
      await act(async () => { vi.advanceTimersByTime(1100); });
      const corner = (host.shadow.querySelector('[data-prune-toolbar]') as HTMLElement).parentElement!;
      expect(corner.style.bottom).toBe('');
      ui.unmount(); host.destroy();
    } finally { vi.useRealTimers(); style.mockRestore(); points.mockRestore(); proto.mockRestore(); }
  });

  it('a delete waiting for Undo is sent when the page goes away, so it is not lost', async () => {
    undo.reset();
    const commits: (boolean | undefined)[] = [];
    undo.schedule({ n: 4, commit: async (leaving) => { commits.push(leaving); }, restore: () => {} });
    window.dispatchEvent(new Event('pagehide'));
    await Promise.resolve();
    expect(commits).toEqual([true]);
    expect(undo.get().pending).toBeNull();
  });
});
