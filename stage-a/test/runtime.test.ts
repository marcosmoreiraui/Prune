import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const dir = path.resolve(__dirname, '../runtime');
const read = (f: string) => fs.readFileSync(path.join(dir, f), 'utf8');

describe('runtime', () => {
  it('keeps captures in memory: no storage, no disk, no network writes', () => {
    for (const f of ['capture.ts', 'replica.ts', 'compare.ts', 'variants.ts', 'index.ts', 'gate.ts']) {
      const src = read(f);
      expect(src, f).not.toMatch(/localStorage|sessionStorage|indexedDB|caches\.|document\.cookie\s*=|method:\s*['"](POST|PUT|PATCH|DELETE)/);
    }
  });

  it('touches React internals only in react-internals.ts', () => {
    const internal = /__reactFiber\$|__reactContainer\$|__CLIENT_INTERNALS|\.memoizedState|\.memoizedProps|\.alternate\b|\._debugStack|\._currentValue|\.stateNode\b|\.return\b(?!\s*\()/;
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.ts') && x !== 'react-internals.ts')) {
      const lines = read(f).split('\n').filter((l) => !/^\s*\/\//.test(l));
      const hits = lines.filter((l) => internal.test(l));
      expect(hits, f).toEqual([]);
    }
  });
});

describe('which React prune runs on', () => {
  it('the verified stable versions, and a canary only by its exact measured build', async () => {
    const { supportedVersion } = await import('../runtime/react-internals');
    // 18.3.0-canary-178c267a4e-20241218: Next 14.2.x's App Router
    for (const v of ['18.2.0', '18.3.1', '19.0.0', '19.2.9', '19.3.1', '18.3.0-canary-178c267a4e-20241218', '19.3.0-canary-278794d7-20261002']) expect(supportedVersion(v), v).toBe(true);
    for (const v of ['17.0.2', '18.1.0', '18.3.0-canary-14898b6a9-20240318', '19.0.0-rc-66855b96-20241106', '19.3.0-canary-11111111-20260101', '19.1.0-rc.1', '20.0.0', '']) expect(supportedVersion(v), v).toBe(false);
  });
  it('and only when its internals are where prune looks', async () => {
    const { missingFor } = await import('../runtime/react-internals');
    const dom = { createPortal() {} }, client = { createRoot() {} };
    const r19 = { __CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE: { H: null, A: null } };
    const r18 = { __SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED: { ReactCurrentDispatcher: { current: null }, ReactCurrentOwner: { current: null }, ReactDebugCurrentFrame: {} } };
    expect(missingFor({ React: r19, ReactDOM: dom, ReactDOMClient: client, version: '19.2.9' })).toEqual([]);
    expect(missingFor({ React: r18, ReactDOM: dom, ReactDOMClient: client, version: '18.3.1' })).toEqual([]);
    // the number and the internals are checked apart
    expect(missingFor({ React: r18, ReactDOM: dom, ReactDOMClient: client, version: '19.2.9' })).toEqual([]);
    expect(missingFor({ React: {}, ReactDOM: dom, ReactDOMClient: client, version: '18.3.1' })).toEqual(['internals']);
    expect(missingFor({ React: r18, ReactDOM: dom, ReactDOMClient: client, version: '18.3.0-canary-14898b6a9-20240318' })).toEqual(['version']);
    expect(missingFor({ React: r19, ReactDOM: {}, ReactDOMClient: {}, version: '19.2.9' })).toEqual(['createRoot', 'createPortal']);
    expect(missingFor(null)).toEqual(['bridge']);
  });
  it('with no flag to run it on another one', () => {
    expect(fs.readFileSync(path.resolve(__dirname, '../ui/boot.tsx'), 'utf8')).not.toMatch(/__pruneTryUnsupported|TRY_UNSUPPORTED/);
  });
});
