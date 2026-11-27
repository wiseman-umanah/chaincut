import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const shared = fileURLToPath(new URL('../shared', import.meta.url));
const API = process.env.API_URL || 'http://localhost:4000';

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@shared': shared } },
  server: {
    port: 5173,
    fs: { allow: ['.', shared] },
    proxy: {
      '/api': API,
      '/files': API,
      '/.well-known': API,
    },
  },
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
});
