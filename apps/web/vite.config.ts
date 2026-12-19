import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const apiTarget = process.env.FACMART_API_URL || 'http://127.0.0.1:4000';
const webPort = Number(process.env.WEB_PORT || 5173);

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@facmart/shared': path.resolve(__dirname, '../../packages/shared/src/index.ts'),
    },
  },
  server: {
    port: webPort,
    strictPort: false,
    proxy: {
      '/api': apiTarget,
      '/uploads': apiTarget,
      '/parts': apiTarget,
      '/health': apiTarget,
    },
  },
});
