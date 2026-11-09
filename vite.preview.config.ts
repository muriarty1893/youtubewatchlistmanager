// Builds the clickable preview (src/dev/preview.html) into .output/preview. Not part of the extension.
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  root: resolve(import.meta.dirname, 'src/dev'),
  base: './',
  plugins: [react()],
  build: {
    outDir: resolve(import.meta.dirname, '.output/preview'),
    emptyOutDir: true,
    rollupOptions: { input: resolve(import.meta.dirname, 'src/dev/preview.html') },
  },
});
