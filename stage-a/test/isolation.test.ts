// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { allowOwnOrigin, ownPrefixOf, installCellNet, installSafetyNet, resetLogs, setSafetyNet, uninstallSafetyNet, writeLog, writeOwnClipboard, writeOwnStorage } from '../runtime/isolation';

// a replica's iframe: same origin as the app, its own window
function cellWindow() {
  const iframe = document.createElement('iframe');
  document.body.appendChild(iframe);
  const win = iframe.contentWindow as Window & typeof globalThis;
  (win as any).fetch = vi.fn(async () => ({ ok: true }));
  return win;
}
const kinds = () => writeLog().map((w) => w.kind + (w.cell ? '@' + w.cell : ''));
afterEach(() => { uninstallSafetyNet(); resetLogs(); document.body.innerHTML = ''; });

describe('the net in a replica\'s own window', () => {
  it('stops a native form submit and a followed link, and records them for the cell', () => {
    const win = cellWindow();
    installCellNet(win, 'cell7');
    const doc = win.document;
    doc.body.innerHTML = '<form method="post" action="/settings"><button>Save</button></form><a href="/bookings">Go</a>';
    const submit = new win.Event('submit', { bubbles: true, cancelable: true });
    doc.querySelector('form')!.dispatchEvent(submit);
    const click = new win.MouseEvent('click', { bubbles: true, cancelable: true });
    doc.querySelector('a')!.dispatchEvent(click);
    expect(submit.defaultPrevented).toBe(true);
    expect(click.defaultPrevented).toBe(true);
    expect(kinds()).toEqual(['submit@cell7', 'link@cell7']);
  });
  it('blocks its fetch, storage, cookies and window.open', async () => {
    const win = cellWindow();
    const real = win.fetch;
    installCellNet(win, 'cell8');
    win.fetch('/api/x', { method: 'POST' });
    win.localStorage.setItem('k', 'v');
    win.document.cookie = 'session=1';
    expect(win.open('/x')).toBe(null);
    expect(real).not.toHaveBeenCalled();
    expect(win.localStorage.getItem('k')).toBe(null);
    expect(kinds()).toEqual(['fetch@cell8', 'storage@cell8', 'cookie@cell8', 'open@cell8']);
  });
});

describe('the net in the app\'s window', () => {
  it('reads the method of a Request made in another window', () => {
    const real = vi.fn(async () => ({ ok: true }));
    (window as any).fetch = real;
    const win = cellWindow();
    installSafetyNet();
    setSafetyNet(true);
    const req = { url: 'http://localhost/api/x', method: 'POST' };  // not this window's Request
    window.fetch(req as any);
    expect(real).not.toHaveBeenCalled();
    expect(kinds()).toEqual(['fetch']);
    void win;
  });
  it("lets through what prune keeps for the tab while a replica mounts or closes, and nothing else", () => {
    const keys = () => Object.keys(sessionStorage).sort();
    sessionStorage.clear();
    sessionStorage.setItem('prune:old', '1');
    installSafetyNet();
    setSafetyNet(true);
    writeOwnStorage(sessionStorage, 'prune:toolbar', 'hidden');
    writeOwnStorage(sessionStorage, 'prune:old', null);
    expect(sessionStorage.getItem('prune:toolbar')).toBe('hidden');
    expect(keys()).toEqual(['prune:toolbar']);
    expect(kinds()).toEqual([]);
    // the app's, before and after, under any key
    sessionStorage.setItem('cart', '1');
    sessionStorage.setItem('prune:toolbar', 'x');
    sessionStorage.clear();
    expect(sessionStorage.getItem('prune:toolbar')).toBe('hidden');
    expect(kinds()).toEqual(['storage', 'storage', 'storage']);
    expect(() => writeOwnStorage(sessionStorage, 'cart', '1')).toThrow();
    setSafetyNet(false);
    sessionStorage.clear();
  });
  it('with prune served on the app\'s own origin, lets prune\'s requests through and still blocks the app\'s', () => {
    const real = vi.fn(async () => ({ ok: true }));
    (window as any).fetch = real;
    allowOwnOrigin(ownPrefixOf('http://localhost:5173/__prune-dev/dist/'));
    installSafetyNet();
    setSafetyNet(true);
    window.fetch('http://localhost:5173/__prune-dev/comments', { method: 'POST' });
    window.fetch('http://localhost:5173/api/save', { method: 'POST' });
    window.fetch('http://localhost:5173/__prune-dev/../api/save', { method: 'POST' });
    expect(real).toHaveBeenCalledTimes(1);
    expect(kinds()).toEqual(['fetch', 'fetch']);
    expect(ownPrefixOf('http://localhost:3599/dist/')).toBe('http://localhost:3599/');
    allowOwnOrigin('');
  });
  it('blocks window.open while a battery is open, and lets it through after', () => {
    const open = vi.fn(() => null);
    (window as any).open = open;
    installSafetyNet();
    setSafetyNet(true);
    window.open('/x');
    setSafetyNet(false);
    window.open('/y');
    expect(open).toHaveBeenCalledTimes(1);
    expect(kinds()).toEqual(['open']);
  });
});

describe('more of the net', () => {
  it('a programmatic form.submit() in a replica is recorded and does not send', () => {
    const win = cellWindow();
    installCellNet(win, 'cell9');
    win.document.body.innerHTML = '<form method="post" action="/x"></form>';
    win.document.querySelector('form')!.submit();
    expect(kinds()).toEqual(['submit@cell9']);
  });
  it('the dev server\'s reload socket keeps sending; an app socket does not', () => {
    const sent: string[] = [];
    class FakeSocket { url: string; protocol: string; constructor(url: string, protocol = '') { this.url = url; this.protocol = protocol; } send(d: string) { sent.push(this.url + ' ' + d); } }
    (window as any).WebSocket = FakeSocket;
    installSafetyNet();
    setSafetyNet(true);
    new (window as any).WebSocket('ws://localhost:3800/', 'vite-hmr').send('ping');
    new (window as any).WebSocket('ws://localhost:3600/_next/webpack-hmr').send('ping');
    new (window as any).WebSocket('wss://api.example.com/live').send('save');
    expect(sent).toEqual(['ws://localhost:3800/ ping', 'ws://localhost:3600/_next/webpack-hmr ping']);
    expect(kinds()).toEqual(['websocket']);
  });
  it('the clipboard comes back as it was', () => {
    const real = vi.fn(async () => {});
    // like the browser's: the method lives on the prototype, not on the object
    const clip = Object.create({ writeText: real });
    Object.defineProperty(navigator, 'clipboard', { value: clip, configurable: true });
    installSafetyNet();
    setSafetyNet(true);
    navigator.clipboard.writeText('x');
    expect(real).not.toHaveBeenCalled();
    uninstallSafetyNet();
    expect(Object.prototype.hasOwnProperty.call(clip, 'writeText')).toBe(false);
    navigator.clipboard.writeText('y');
    expect(real).toHaveBeenCalledTimes(1);
  });
  it("prune's own copy goes through while a battery is open; the app's does not", async () => {
    const real = vi.fn(async () => {});
    const clip = Object.create({ writeText: real });
    Object.defineProperty(navigator, 'clipboard', { value: clip, configurable: true });
    installSafetyNet();
    setSafetyNet(true);
    await writeOwnClipboard('# Comments');
    expect(real).toHaveBeenCalledWith('# Comments');
    navigator.clipboard.writeText('app');
    expect(real).toHaveBeenCalledTimes(1);
    uninstallSafetyNet();
  });
});

