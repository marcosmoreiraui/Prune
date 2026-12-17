// prune for Next: `export default withPrune(nextConfig)` in next.config. Only `next dev` loads prune:
// Next 16.4 and later through instrumentationClientInject (webpack and Turbopack), Next 14 and 15 by adding
// the loader to the client entries of webpack in development. Any other phase gets the config as it was,
// plus a check that fails the build if something of prune got into it.
const path = require('node:path');
const { createRequire } = require('node:module');

const NAME = require('./package.json').name;
const LOADER = path.join(__dirname, 'loader.mjs');
// in a Next prune does not run on, the page still says so (locales: notice.next): only this note, no prune
const NOTICE = path.join(__dirname, 'notice.mjs');
const DEV = 'phase-development-server';
const BUILD = 'phase-production-build';

function nextVersion(dir) {
  try { return createRequire(path.join(dir, 'noop.js'))('next/package.json').version; } catch { return null; }
}
const atLeast = (v, major, minor) => {
  const [a, b] = String(v || '0').split('.').map((n) => parseInt(n, 10) || 0);
  return a > major || (a === major && b >= minor);
};

/** the app's origins, read on every request: Next sets PORT to the real port before it loads this config in
 * the process that serves the app. A process that does not know it yet allows none (no guessed 3000: another
 * app could be there); the one that knows tells the server (lib/serve.mjs) */
function nextOrigins() {
  const port = process.env.PORT;
  const list = port ? [`http://localhost:${port}`, `http://127.0.0.1:${port}`] : [];
  if (process.env.__NEXT_PRIVATE_ORIGIN) list.push(process.env.__NEXT_PRIVATE_ORIGIN.replace(/\/$/, ''));
  return list;
}

/** the loader's own imports (react, react-dom) resolve to the app's copies: with prune-dev linked rather than
 * installed (a symlink to a checkout of prune), webpack follows the link and looks for React next to prune */
function loaderResolvesFromApp(config, dir) {
  const own = (name) => { try { return path.dirname(require.resolve(`${name}/package.json`, { paths: [dir] })); } catch { return null; } };
  const alias = {};
  for (const name of ['react', 'react-dom']) { const at = own(name); if (at) alias[name] = at; }
  if (!Object.keys(alias).length) return;
  let real = LOADER;
  try { real = require('node:fs').realpathSync(LOADER); } catch { /* as is */ }
  const files = [...new Set([LOADER, real])];
  config.module = config.module || {};
  config.module.rules = config.module.rules || [];
  config.module.rules.push({ test: (f) => files.includes(f), resolve: { alias } });
}

/** prepends the loader (or the note) to the client entries of a webpack config (main for Pages, main-app for App Router) */
function addToEntries(config, first = LOADER) {
  const original = config.entry;
  config.entry = async () => {
    const entries = typeof original === 'function' ? await original() : original;
    for (const key of ['main', 'main-app']) {
      const e = entries[key];
      if (!e) continue;
      if (Array.isArray(e)) { if (!e.includes(first)) e.unshift(first); }
      else if (typeof e === 'string') entries[key] = [first, e];
      else if (e && Array.isArray(e.import)) { if (!e.import.includes(first)) e.import.unshift(first); }
    }
    return entries;
  };
}

class PruneBuildCheck {
  apply(compiler) {
    const { markersIn, buildErrorText } = checks;
    const stage = compiler.webpack && compiler.webpack.Compilation ? compiler.webpack.Compilation.PROCESS_ASSETS_STAGE_REPORT : 5000;
    compiler.hooks.thisCompilation.tap(NAME, (compilation) => {
      compilation.hooks.processAssets.tap({ name: NAME, stage }, (assets) => {
        const hits = [];
        for (const [file, source] of Object.entries(assets)) {
          let text = '';
          try { text = String(source.source()); } catch { continue; }
          const m = markersIn(text);
          if (m.length) hits.push([file, m]);
        }
        if (hits.length) compilation.errors.push(new Error(buildErrorText(hits)));
      });
    });
  }
}
// the marker list lives in lib/check.mjs (ESM); a copy here keeps this file loadable with require()
const MARKERS = ['__pruneBridge', '__pruneCase', 'PRUNE_SENTINEL_9c41', 'PRUNE_DEV_URL', `${NAME}/loader`];
const checks = {
  markersIn: (text) => MARKERS.filter((m) => text.includes(m)),
  buildErrorText: (hits) => `${NAME}: this production build carries prune (${hits.slice(0, 5).map(([f, m]) => `${f}: ${m.join(', ')}`).join('; ')}). prune must only run in development: check that nothing imports ${NAME} outside withPrune.`,
};

function withBuildCheck(config, version) {
  // Turbopack has no webpack plugins: from Next 15.4 the check runs after compiling, with either bundler
  if (atLeast(version, 15, 4)) {
    const user = config.compiler && config.compiler.runAfterProductionCompile;
    return {
      ...config,
      compiler: {
        ...config.compiler,
        async runAfterProductionCompile(meta) {
          if (user) await user(meta);
          const { scanBuild, buildError } = await import('./lib/check.mjs');
          const hits = scanBuild(meta.distDir);
          if (hits.length) throw new Error(buildError(NAME, hits));
        },
      },
    };
  }
  const userWebpack = config.webpack;
  return {
    ...config,
    webpack(wp, options) {
      const out = userWebpack ? userWebpack(wp, options) : wp;
      if (!options.dev) out.plugins.push(new PruneBuildCheck());
      return out;
    },
  };
}

// `options.nextVersion` is for tests (the app's Next is read otherwise)
function withPrune(userConfig = {}, options = {}) {
  return async function pruneConfig(phase, context) {
    const config = typeof userConfig === 'function' ? await userConfig(phase, context) : userConfig;
    const dir = process.cwd();
    const version = options.nextVersion || nextVersion(dir);
    if (phase === BUILD) return withBuildCheck(config || {}, version);
    // off as in Vite: PRUNE=0, and under Vitest or Storybook (they load next.config too)
    if (phase !== DEV || process.env.PRUNE === '0' || process.env.VITEST || process.env.STORYBOOK) return config;
    if (!atLeast(version, 14, 0)) {
      console.warn(`${NAME}: needs Next 14 or later (found ${version || 'none'}). The app runs without prune.`);
      // with webpack (Turbopack has no entries to add to), the page says it too: only a note, nothing of prune
      if (process.env.TURBOPACK) return config;
      const found = version || '?';
      // the locales' texts (loader-core.mjs, noticeText)
      const { noticeText } = await import('./loader-core.mjs');
      const env = { ...(config && config.env), PRUNE_DEV_NOTICE: JSON.stringify(noticeText('next', found)) };
      const userWebpack = config && config.webpack;
      return {
        ...config,
        env,
        webpack(wp, options) {
          const out = userWebpack ? userWebpack(wp, options) : wp;
          if (options.dev && !options.isServer) addToEntries(out, NOTICE);
          return out;
        },
      };
    }
    const inject = atLeast(version, 16, 4);
    if (!inject && process.env.TURBOPACK) {
      console.warn(atLeast(version, 16, 0)
        ? `${NAME}: Next ${version} with Turbopack can't load prune. Run "next dev --webpack", or update to Next 16.4 or later. The app runs without prune.`
        : `${NAME}: Next ${version} with Turbopack can't load prune. Run "next dev" without --turbopack, or update to Next 16.4 or later. The app runs without prune.`);
      return config;
    }
    const { startPrune } = await import('./lib/serve.mjs');
    const { findRoot } = await import('./lib/where.mjs');
    const started = await startPrune({ root: findRoot(dir) || dir, origins: nextOrigins, base: (config && config.basePath) || '', cases: { app: dir, kind: 'next', turbopack: inject && !!process.env.TURBOPACK, webpackFlag: atLeast(version, 16, 0) } });
    if (!started) return config;
    const env = { ...(config && config.env), PRUNE_DEV_URL: started.url };
    if (inject) {
      const list = (config && config.instrumentationClientInject) || [];
      return { ...config, env, instrumentationClientInject: [`${NAME}/loader`, ...list.filter((x) => x !== `${NAME}/loader`)] };
    }
    const userWebpack = config && config.webpack;
    return {
      ...config,
      env,
      webpack(wp, options) {
        const out = userWebpack ? userWebpack(wp, options) : wp;
        if (options.dev && !options.isServer) { addToEntries(out); loaderResolvesFromApp(out, dir); }
        return out;
      },
    };
  };
}

module.exports = withPrune;
module.exports.MARKERS = MARKERS;
module.exports.LOADER = LOADER;
module.exports.NOTICE = NOTICE;
module.exports.addToEntries = addToEntries;
module.exports.nextOrigins = nextOrigins;
module.exports.loaderResolvesFromApp = loaderResolvesFromApp;
module.exports.withPrune = withPrune;
module.exports.default = withPrune;
