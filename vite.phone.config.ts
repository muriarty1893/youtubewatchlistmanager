// Builds the phone app (src/phone) into dist/phone; the hub serves it. Not part of the extension.
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  root: resolve(import.meta.dirname, 'src/phone'),
  base: './',
  plugins: [react()],
  build: {
    outDir: resolve(import.meta.dirname, 'dist/phone'),
    emptyOutDir: true,
  },
});
