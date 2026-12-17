import { defineConfig } from 'vite';

// what runs first inside a case's document (runtime/case-frame.ts): a file apart, with nothing of prune's interface
export default defineConfig({
  build: {
    outDir: 'dist', emptyOutDir: false, sourcemap: false, minify: false,
    lib: { entry: 'runtime/case-frame.ts', name: 'pruneCaseFrame', formats: ['iife'], fileName: () => 'case-frame.js' },
  },
});
