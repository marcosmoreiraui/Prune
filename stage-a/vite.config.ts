import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// prune ships as one self-contained IIFE (its own React, CSS inlined as strings for the shadow root).
// The app's React is never bundled: the runtime gets it from the dev-only loader (window.__pruneBridge).
export default defineConfig({
  plugins: [
    react(),
    // Radix compares focus with document.activeElement, which inside a shadow root is always the host:
    // keyboard navigation of prune's menus would never move. Inside prune's bundle only, read the
    // deepest active element instead.
    {
      name: 'prune-radix-shadow-focus',
      transform(code: string, id: string) {
        if (!/node_modules\/@radix-ui\//.test(id) || !/(?<![.\w])document\.activeElement/.test(code)) return null;
        return code.replace(/(?<![.\w])document\.activeElement/g, '__pruneDeepActive()')
          + '\nfunction __pruneDeepActive() { let a = document.activeElement; while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement; return a; }\n';
      },
    },
  ],
  resolve: { alias: { '@': __dirname, '@radix-ui/react-focus-guards': __dirname + '/ui/arc/lib/focus-guards-noop.ts' } },
  css: { modules: { generateScopedName: 'pr-[name]-[local]-[hash:base64:4]' } },
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: true,
    minify: false,
    lib: { entry: 'entry.ts', name: 'prune', formats: ['iife'], fileName: () => 'prune.js', cssFileName: 'prune' },
    cssCodeSplit: false,
  },
});
