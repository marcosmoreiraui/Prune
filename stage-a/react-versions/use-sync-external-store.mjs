// `use-sync-external-store/shim` gives React's own hook when React has it (18 and 19). It is CommonJS and requires
// `react` by itself, past the aliases of the tests: React 19's, with the app on 18 (SWR reads it)
export { useSyncExternalStore } from 'react';
