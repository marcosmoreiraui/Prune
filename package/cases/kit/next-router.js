// What Next's own hooks and links read, for a case: the same in every Next app. Going somewhere does nothing.
import { createElement } from 'react';
import { RouterContext } from 'next/dist/shared/lib/router-context.shared-runtime';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { PathnameContext, SearchParamsContext, PathParamsContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime';

const nothing = () => {};
// said by prune (runtime/case-doc.ts): the case would have gone there
const go = (to) => { if (window.__pruneLeft) window.__pruneLeft(typeof to === 'string' ? to : (to && to.pathname) || ''); };
export function nextRouter(c) {
  const url = new URL(typeof c.path === 'string' && c.path.startsWith('/') ? c.path : '/', 'http://case.local');
  const params = c.params && typeof c.params === 'object' ? c.params : {};
  const query = { ...Object.fromEntries(url.searchParams), ...params };
  const app = { back: nothing, forward: nothing, refresh: nothing, push: go, replace: go, prefetch: nothing, hmrRefresh: nothing };
  const pages = { route: url.pathname, pathname: url.pathname, query, asPath: url.pathname + url.search, basePath: '', isReady: true, isFallback: false, isPreview: false, isLocaleDomain: false, push: async (to) => { go(to); return true; }, replace: async (to) => { go(to); return true; }, prefetch: async () => {}, reload: nothing, back: nothing, forward: nothing, beforePopState: nothing, events: { on: nothing, off: nothing, emit: nothing } };
  const search = new URLSearchParams(url.search);
  return function Router({ children }) {
    return createElement(RouterContext.Provider, { value: pages },
      createElement(AppRouterContext.Provider, { value: app },
        createElement(PathnameContext.Provider, { value: url.pathname },
          createElement(SearchParamsContext.Provider, { value: search },
            createElement(PathParamsContext.Provider, { value: params }, children)))));
  };
}
