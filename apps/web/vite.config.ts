import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// Podgląd buildu (vite preview, testy e2e) z tymi samymi nagłówkami co Azure (CSP itd.).
const swa = JSON.parse(
  readFileSync(new URL('./public/staticwebapp.config.json', import.meta.url), 'utf8'),
) as { globalHeaders: Record<string, string> };

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: {
    port: 5173,
    // Lokalnie API działa na :7071 (Functions lub serwer deweloperski); ten sam origin co w produkcji.
    proxy: { '/api': process.env.API_PROXY_TARGET ?? 'http://localhost:7071' },
  },
  preview: { headers: swa.globalHeaders },
  build: { sourcemap: false },
  test: { environment: 'jsdom', setupFiles: ['./test/setup.ts'] },
});
