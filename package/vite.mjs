// prune for Vite: `plugins: [prune(), ...]` in vite.config. Only `vite` (serve) loads prune; a build never
// does, and fails if something of prune got into it anyway.
import { NAME, findRoot, packageDir } from './lib/where.mjs';
import { markersIn, buildError } from './lib/check.mjs';
import { holdNetwork, loadPrune, noticeText, showNotice } from './loader-core.mjs';
import { NOTICE_TEXTS } from './notice-texts.mjs';

const VIRTUAL = 'virtual:prune-dev-loader';
const RESOLVED = '\0' + VIRTUAL;

/** why prune stays off in this process, or null */
export function offReason(env = process.env) {
  if (env.PRUNE === '0') return 'PRUNE=0';
  if (env.VITEST) return 'Vitest';
  if (env.STORYBOOK) return 'Storybook';
  return null;
}

export default function prune() {
  const buildCheck = {
    name: `${NAME}:build-check`,
    apply: 'build',
    generateBundle(_, bundle) {
      const hits = [];
      for (const [file, out] of Object.entries(bundle)) {
        // an asset may come as bytes (Uint8Array/Buffer): read as text too
        const text = out.type === 'chunk' ? out.code : typeof out.source === 'string' ? out.source : out.source ? Buffer.from(out.source).toString('latin1') : '';
        const m = markersIn(text);
        if (m.length) hits.push([file, m]);
      }
      if (hits.length) this.error(buildError(NAME, hits));
    },
  };
  if (offReason()) return [buildCheck];
  let url = null;
  let prunePort = null;
  let appPort = null;
  let off = false;
  // a Vite prune does not run on: said on the page too (locales: notice.vite)
  let notice = null;
  let base = '/';
  const serve = {
    name: NAME,
    apply: 'serve',
    configResolved(config) {
      // Storybook's builder runs Vite with the app's config: prune is for the app, not for stories
      if (config.plugins.some((p) => p && typeof p.name === 'string' && p.name.startsWith('storybook'))) off = true;
      base = config.base || '/';
      const major = +String((this && this.meta && this.meta.viteVersion) || '5').split('.')[0];
      if (major < 5) {
        off = true;
        const v = (this && this.meta && this.meta.viteVersion) || String(major);
        config.logger.warn(`${NAME}: needs Vite 5 or later; the app runs without prune.`);
        notice = noticeText('vite', v);
      }
    },
    async configureServer(server) {
      if (off) return;
      if (!server.httpServer) { server.config.logger.warn(`${NAME}: Vite in middleware mode (a framework or custom server) is not supported; the app runs without prune.`); return; }
      const { startPrune, loopbackOrigins } = await import('./lib/serve.mjs');
      const { pruneProxy, PREFIX } = await import('./lib/proxy.mjs');
      const listening = () => {
        const a = server.httpServer && server.httpServer.address();
        if (a && typeof a === 'object') appPort = a.port;
      };
      if (server.httpServer) { server.httpServer.once('listening', listening); listening(); }
      const r = await startPrune({ root: findRoot(server.config.root) || server.config.root, origins: () => loopbackOrigins(appPort || server.config.server.port), log: (s) => server.config.logger.warn(s), base, cases: { app: packageDir(server.config.root), kind: 'vite', vite: { root: server.config.root, configFile: server.config.configFile || false, mode: server.config.mode, cwd: process.cwd() } } });
      prunePort = r ? r.port : null;
      // the page loads prune from its own origin (see lib/proxy.mjs): a strict CSP still lets it in
      url = r ? `${base.endsWith('/') ? base : base + '/'}${PREFIX}` : null;
      server.middlewares.use(pruneProxy({ port: () => prunePort, base: () => base }));
    },
    resolveId(id) { return id === VIRTUAL ? RESOLVED : null; },
    load(id) {
      if (id !== RESOLVED) return null;
      // the app's own React, resolved from the app; the loader inlined, so Vite has no new dependency to optimize
      return [
        "import React from 'react';",
        "import ReactDOM from 'react-dom';",
        "import * as ReactDOMClient from 'react-dom/client';",
        holdNetwork.toString(),
        showNotice.toString(),
        `const TEXTS = ${JSON.stringify(NOTICE_TEXTS)};`,
        noticeText.toString(),
        loadPrune.toString(),
        `loadPrune(${JSON.stringify(url)}, React, ReactDOM, ReactDOMClient);`,
      ].join('\n');
    },
    transformIndexHtml() {
      if (notice) return [{ tag: 'script', attrs: { type: 'module' }, children: `(${showNotice.toString()})(${JSON.stringify(notice)});`, injectTo: 'body' }];
      if (!url) return [];
      return [{ tag: 'script', attrs: { type: 'module', src: `${base.endsWith('/') ? base : base + '/'}@id/__x00__${VIRTUAL}` }, injectTo: 'head' }];
    },
  };
  return [serve, buildCheck];
}

export { prune };
