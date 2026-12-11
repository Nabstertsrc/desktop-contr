import { defineConfig } from 'electron-vite';
import { resolve } from 'node:path';

const shared = resolve(__dirname, '../../packages/shared/src');

export default defineConfig({
  main: {
    resolve: { alias: { '@shared': shared } },
  },
  preload: {
    resolve: { alias: { '@shared': shared } },
  },
  renderer: {
    resolve: { alias: { '@shared': shared } },
  },
});
