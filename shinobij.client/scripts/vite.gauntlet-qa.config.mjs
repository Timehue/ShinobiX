import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { jutsuFxFrames } from './jutsu-fx-frames.ts';
const root = fileURLToPath(new URL('../', import.meta.url));
export default defineConfig({ root, plugins: [react(), jutsuFxFrames(root)], build: {
    outDir: '../.tmp/gauntlet-qa-dist', copyPublicDir: false,
    rollupOptions: { input: resolve(root, 'gauntlet-qa.html') },
} });
