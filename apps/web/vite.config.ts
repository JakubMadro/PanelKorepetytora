import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: {
    port: 5173,
    // Lokalnie API działa na :7071 (Functions lub serwer deweloperski); ten sam origin co w produkcji.
    proxy: { '/api': process.env.API_PROXY_TARGET ?? 'http://localhost:7071' },
  },
  build: { sourcemap: false },
  test: { environment: 'jsdom', setupFiles: ['./test/setup.ts'] },
});
