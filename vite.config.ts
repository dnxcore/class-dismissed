import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { apiPlugin } from './server/plugin.ts';

const network = process.env.VITE_NETWORK ?? 'testnet';

export default defineConfig({
  root: 'web',
  plugins: [react(), apiPlugin(network)],
  build: { outDir: '../dist', emptyOutDir: true, chunkSizeWarningLimit: 1500 },
});
