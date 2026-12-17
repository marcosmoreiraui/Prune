// prune can't run in a Next before 14 or a Vite before 5: the page says so with a note (the rest in
// cant-run-notice.test.tsx). The texts are the locales' (notice.*).
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import en from '../../locales/en.json';
import es from '../../locales/es-AR.json';
import prunePlugin from '../../package/vite.mjs';

const nextCjs: any = createRequire(__filename)('../../package/next.cjs');
const fill = (s: string, found: string, needed: string) => s.replace('{found}', found).replace('{needed}', needed);

describe('prune can\'t run here: said on the page', () => {
  it('Next before 14 with webpack: only the note goes in the client entries, with its text', async () => {
    const vt = process.env.VITEST; delete process.env.VITEST;
    const warn = console.warn; console.warn = () => {};
    let c: any;
    try { c = await nextCjs.withPrune({ env: { A: '1' } }, { nextVersion: '13.5.6' })('phase-development-server', {}); }
    finally { console.warn = warn; process.env.VITEST = vt; }
    const text = JSON.parse(c.env.PRUNE_DEV_NOTICE);
    expect(text).toEqual({ en: fill(en['notice.next'], '13.5.6', '14 or later'), es: fill(es['notice.next'], '13.5.6', '14 o posterior'), close: { en: en['notice.close'], es: es['notice.close'] } });
    expect(c.env.PRUNE_DEV_URL).toBeUndefined();
    const wp = c.webpack({ entry: { main: ['./app.js'] } }, { dev: true, isServer: false });
    const entries = await wp.entry();
    expect(entries.main).toEqual([nextCjs.NOTICE, './app.js']);
  });
  it('Vite before 5: the page gets only the note', () => {
    const vt = process.env.VITEST; delete process.env.VITEST;
    const [serve] = prunePlugin() as any[];
    process.env.VITEST = vt;
    serve.configResolved.call({ meta: { viteVersion: '4.5.3' } }, { plugins: [], base: '/', logger: { warn() {} } });
    const tags = serve.transformIndexHtml();
    expect(tags).toHaveLength(1);
    expect(tags[0].children).toContain(JSON.stringify(fill(en['notice.vite'], '4.5.3', '5 or later')));
    expect(tags[0].children).toContain(JSON.stringify(fill(es['notice.vite'], '4.5.3', '5 o posterior')));
  });
  it('the texts are the locales\' (package/notice-texts.mjs is generated from them, never copied by hand)', async () => {
    const { noticeTextsSource, OUT } = await import('../../package/scripts/notice-texts.mjs');
    expect(fs.readFileSync(OUT, 'utf8')).toBe(noticeTextsSource());
  });
  it('Vite: the loader put in the page as source runs on its own and shows the note on an old React', () => {
    const vt = process.env.VITEST; delete process.env.VITEST;
    const [serve] = prunePlugin() as any[];
    process.env.VITEST = vt;
    const src: string = serve.load(serve.resolveId('virtual:prune-dev-loader'));
    expect(src).toBeTruthy();
    // without the imports (the app's React): the rest is plain functions
    const body = src.split('\n').filter((l) => !/^import /.test(l) && !/^loadPrune\(/.test(l)).join('\n');
    const run = new Function('window', 'document', 'console', body + '\nreturn { loadPrune, noticeText };');
    const fns = run({}, { querySelector: () => null }, { warn() {} });
    expect(fns.noticeText('react', '17.0.2').en).toBe(fill(en['notice.react'], '17.0.2', '18 or 19'));
    expect(fns.noticeText('react', '17.0.2').close.es).toBe(es['notice.close']);
  });
});
