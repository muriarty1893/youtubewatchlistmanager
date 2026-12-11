// Bundles the hub (src/hub/main.ts) into one Node file, dist/hub/hub.mjs. Not part of the extension.
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    ssr: resolve(import.meta.dirname, 'src/hub/main.ts'),
    outDir: resolve(import.meta.dirname, 'dist/hub'),
    emptyOutDir: true,
    target: 'node22',
    rollupOptions: { output: { entryFileNames: 'hub.mjs', format: 'es' } },
  },
});
