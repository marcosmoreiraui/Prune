// prune for Vite: add `prune()` to `plugins` in vite.config. Development only.
import type { Plugin } from 'vite';

export default function prune(): Plugin[];
export { prune };
