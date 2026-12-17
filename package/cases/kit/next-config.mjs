// The config of the project that builds the cases of a Next app: the app's own, minus what is about its routes and
// its output. It runs in a process of its own (lib/cases-runner.mjs), never in the app's.
import fs from 'node:fs';
import path from 'node:path';

const HERE = import.meta.dirname || path.dirname(new URL(import.meta.url).pathname);
const BUILD = path.dirname(HERE);
// about the app's pages and where its build goes: none of it is the cases'
const LEFT_OUT = ['headers', 'redirects', 'rewrites', 'basePath', 'distDir', 'output', 'i18n', 'trailingSlash', 'pageExtensions', 'assetPrefix', 'cacheComponents', 'instrumentationClientInject', 'exportPathMap', 'generateBuildId'];

/** webpack says what failed and in which file; whose case that is, its imports say. Next's own error page may not be
 *  ready the first time, and does not always name the case's file */
class Failures {
  apply(compiler) {
    // before Next rewrites them (its own step here drops which file a missing import was in)
    compiler.hooks.thisCompilation.tap('prune-cases', (compilation) => compilation.hooks.afterSeal.tapPromise({ name: 'prune-cases', stage: -1000 }, async () => {
      const failed = compilation.errors.map((e) => {
        let file = null;
        for (let m = e.module, i = 0; m && i < 500; m = compilation.moduleGraph.getIssuer(m), i++) {
          const at = String(m.resource || '').replace(/\\/g, '/').match(/\/\.prune\/cases\/([^/?]+)/);
          if (at && /\.cases\.|^setup\./.test(at[1])) { file = at[1]; break; }
        }
        return { file, reason: String(e.message || e) };
      });
      try { fs.writeFileSync(path.join(BUILD, 'failed.json'), JSON.stringify(failed)); } catch { /* the page still says it failed */ }
    }));
  }
}

export function casesConfig(app, { turbopack, appDir, root }) {
  return async (phase, context) => {
    let config = app;
    while (typeof config === 'function') config = await config(phase, context);
    config = { ...(config || {}) };
    for (const k of LEFT_OUT) delete config[k];
    // packages the app itself says need Node
    const external = [...(config.serverExternalPackages || []), ...((config.experimental && config.experimental.serverComponentsExternalPackages) || [])];
    const loader = { loader: path.join(HERE, 'loader.cjs'), options: { external } };
    const out = { ...config, experimental: { ...config.experimental, externalDir: true } };
    if (turbopack) {
      out.allowedDevOrigins = ['localhost', '127.0.0.1'];
      out.instrumentationClientInject = ['./entry.js'];
      out.turbopack = { ...config.turbopack, root: (config.turbopack && config.turbopack.root) || root, rules: { ...(config.turbopack && config.turbopack.rules), '*.{ts,tsx,js,jsx,mjs}': { condition: { query: '?prune-case' }, loaders: [loader] } } };
      return out;
    }
    const user = config.webpack;
    out.webpack = (wp, options) => {
      const c = (user && user(wp, options)) || wp;
      if (!options.dev || options.isServer) return c;
      c.module.rules.push({ resourceQuery: /prune-case/, enforce: 'pre', use: [loader] });
      // added by a plugin: an entry of the config would wait for `main`, which starts Next's own page
      c.plugins.push({ apply: (compiler) => new compiler.webpack.EntryPlugin(BUILD, path.join(BUILD, 'entry.js'), { name: 'prune-cases', ...(appDir ? { layer: 'app-pages-browser' } : {}) }).apply(compiler) });
      c.plugins.push(new Failures());
      return c;
    };
    return out;
  };
}
