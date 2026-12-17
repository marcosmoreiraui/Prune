import { realpathSync } from 'node:fs';
import { defineConfig } from 'vitest/config';
// node_modules may be a link to another checkout's (a git worktree): its real folder may be read
export default defineConfig({
  server: { fs: { allow: ['.', realpathSync('node_modules')] } },
  test: { include: ['test/**/*.test.ts', 'test/**/*.test.tsx'], environment: 'node' },
});
