import { defineConfig } from 'vite';
import { resolve } from 'node:path';

export default defineConfig({
  build: {
    rollupOptions: {
      input: {
        site: resolve(import.meta.dirname, 'index.html'),
        calisan: resolve(import.meta.dirname, 'calisan/index.html'),
        yonetim: resolve(import.meta.dirname, 'yonetim/index.html'),
      },
    },
  },
});
