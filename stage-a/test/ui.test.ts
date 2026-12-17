import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { t, setLocale } from '../ui/i18n';
import en from '../../locales/en.json';
import es from '../../locales/es-AR.json';
// @ts-ignore plain ESM script
import { buildTokens } from '../scripts/gen-tokens.mjs';

const stage = path.resolve(__dirname, '..');
const tokensJson = JSON.parse(fs.readFileSync(path.resolve(stage, 'ui/styles/tokens.json'), 'utf8'));

describe('t()', () => {
  it('interpolates named variables and keeps unknown ones', () => {
    expect(t('pin.label', { n: 3 })).toBe('Comment 3');
    expect(t('pin.label')).toBe('Comment {n}');
  });
  it('picks plural forms with #', () => {
    expect(t('battery.ex.same', { n: 1 })).toBe('1 more use looks like the one at the top');
    expect(t('battery.ex.same', { n: 4 })).toBe('4 more uses look like the one at the top');
  });
  it('speaks es-AR when set, with no text left pending', () => {
    setLocale('es-AR');
    expect(t('composer.add')).toBe('Comentar');
    setLocale('en');
  });
  it('returns the key for a missing text', () => {
    expect(t('nope' as never)).toBe('nope');
  });
});

describe('catalogs', () => {
  it('es-AR has the same keys and placeholders as en', () => {
    const rest = es as Record<string, string>;
    expect(Object.keys(rest).sort()).toEqual(Object.keys(en).sort());
    const ph = (s: string) => (s.match(/\{\w+/g) || []).sort();
    for (const k of Object.keys(en)) expect(ph(rest[k])).toEqual(ph((en as Record<string, string>)[k]));
  });
  it('no visible text is written in a component', () => {
    const files: string[] = [];
    const walk = (d: string) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) { if (e.name !== 'arc') walk(f); } else if (f.endsWith('.tsx') && !f.endsWith('Sample.tsx')) files.push(f); } };
    walk(path.join(stage, 'ui'));
    const offenders: string[] = [];
    for (const f of files) {
      const src = fs.readFileSync(f, 'utf8');
      // JSX text with letters between tags, and literal accessible names
      for (const m of src.matchAll(/(?<![=\-])>\s*([A-Za-z][A-Za-z ,.'!?]{2,})\s*</g)) offenders.push(`${path.basename(f)}: ${m[1]}`);
      for (const m of src.matchAll(/\b(aria-label|title|placeholder|label)="([^"]*[A-Za-z]{3,}[^"]*)"/g)) offenders.push(`${path.basename(f)}: ${m[1]}="${m[2]}"`);
    }
    expect(offenders).toEqual([]);
  });
});

describe('tokens', () => {
  const css: string = buildTokens(tokensJson);
  it('matches the generated file', () => {
    expect(fs.readFileSync(path.join(stage, 'ui/styles/tokens.css'), 'utf8')).toBe(css);
  });
  it('every variable carries the --pr- prefix', () => {
    const names = [...css.matchAll(/^\s*(--[\w-]+):/gm)].map((m) => m[1]);
    expect(names.length).toBeGreaterThan(40);
    expect(names.filter((n) => !n.startsWith('--pr-'))).toEqual([]);
  });
  it('light and dark define the same colors and shadows', () => {
    const block = (sel: string) => { const i = css.indexOf(sel); return css.slice(i, css.indexOf('}', i)); };
    const keys = (b: string) => [...b.matchAll(/(--pr-[\w-]+):/g)].map((m) => m[1]).sort();
    const host = keys(block(':host {'));
    const dark = keys(block('.pr-root[data-theme="dark"]'));
    for (const k of dark) expect(host).toContain(k);
    expect(dark.length).toBe(tokensJson.color.tokens.length + tokensJson.shadow.tokens.length);
  });
  it('no theme-derived variable is declared on :host (var() would freeze the light values)', () => {
    const hostBlock = css.slice(css.indexOf(':host {'), css.indexOf('}', css.indexOf(':host {')));
    expect(hostBlock).not.toMatch(/--pr-(focus|hover-strong)\s*:/);
  });
});
