import { defineConfig } from 'electron-vite';
import { resolve } from 'node:path';

const shared = resolve(__dirname, '../../packages/shared/src');
const gestures = resolve(__dirname, '../web/src/gestures');

export default defineConfig({
  main: {
    resolve: { alias: { '@shared': shared } },
  },
  preload: {
    resolve: { alias: { '@shared': shared } },
  },
  renderer: {
    resolve: { alias: { '@shared': shared, '@gestures': gestures } },
  },
});
