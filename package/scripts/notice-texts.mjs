// Writes package/notice-texts.mjs from the locales (locales/en.json and locales/es-AR.json): the texts of the
// note a page shows when prune can't run there, which the loader, withPrune and the Vite plugin show without
// prune's UI. One source: change the locales and run this.
//   node package/scripts/notice-texts.mjs          -> writes it
//   node package/scripts/notice-texts.mjs --check  -> exits 1 when it is not what the locales give
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PKG = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = path.resolve(PKG, '..');
export const OUT = path.join(PKG, 'notice-texts.mjs');

/** the file's text, from the locales as they are now */
export function noticeTextsSource() {
  const pick = (file) => {
    const all = JSON.parse(fs.readFileSync(path.join(ROOT, 'locales', file), 'utf8'));
    return Object.fromEntries(Object.entries(all).filter(([k]) => k.startsWith('notice.')));
  };
  const texts = { en: pick('en.json'), es: pick('es-AR.json') };
  return '// Generated from locales/en.json and locales/es-AR.json by package/scripts/notice-texts.mjs. Do not edit:\n'
    + '// change the locales and run `node package/scripts/notice-texts.mjs`.\n'
    + `export const NOTICE_TEXTS = ${JSON.stringify(texts, null, 2)};\n`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const text = noticeTextsSource();
  if (process.argv.includes('--check')) {
    const now = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
    if (now !== text) { console.error('package/notice-texts.mjs is not what the locales give: run node package/scripts/notice-texts.mjs'); process.exit(1); }
  } else fs.writeFileSync(OUT, text);
}
