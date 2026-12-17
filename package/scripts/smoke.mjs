// Opens an app in Chrome and says whether prune loaded: the bridge to the app's React, prune's runtime and
// its gate, the script's origin, and prune's console lines. For the install checks.
//   node package/scripts/smoke.mjs http://localhost:4310 [out.json]
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const STAGE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../stage-a');
const { chromium } = createRequire(path.join(STAGE, 'package.json'))('playwright-core');
const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const [url, out] = process.argv.slice(2);
if (!url) { console.error('usage: smoke.mjs <app url> [out.json]'); process.exit(2); }

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const logs = [];
page.on('console', (m) => { if (/prune/i.test(m.text())) logs.push(`${m.type()}: ${m.text()}`); });
page.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`));
await page.goto(url, { waitUntil: 'load', timeout: 120000 });
const gate = await page.waitForFunction(() => window.__prune && window.__prune.gate, null, { timeout: 30000 }).then(() => true, () => false);
const r = await page.evaluate(() => ({
  bridge: !!window.__pruneBridge,
  react: window.__pruneBridge ? window.__pruneBridge.version : null,
  prune: !!window.__prune,
  runtime: !!(window.__prune && window.__prune.runtime),
  script: (document.querySelector('script[data-prune]') || {}).src || null,
  shadow: !!document.querySelector('prune-root'),
}));
await browser.close();
const res = { url, gate, ...r, logs };
console.log(JSON.stringify(res, null, 2));
if (out) fs.writeFileSync(out, JSON.stringify(res, null, 2) + '\n');
