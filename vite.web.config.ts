/*
 * Standalone web build: the same game with no Reddit, for any browser.
 * Output in dist/web, deployed to GitHub Pages.
 */
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  root: fileURLToPath(new URL('./src/client', import.meta.url)),
  base: './',
  plugins: [react()],
  define: { __DC_WEB__: 'true' },
  resolve: {
    alias: {
      '@devvit/web/client': fileURLToPath(new URL('./src/client/web/devvitShim.ts', import.meta.url)),
    },
  },
  build: {
    outDir: fileURLToPath(new URL('./dist/web', import.meta.url)),
    emptyOutDir: true,
    rollupOptions: { input: { index: fileURLToPath(new URL('./src/client/index.html', import.meta.url)) } },
  },
});
