import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { englishBootCopy } from '../scripts/english-boot-copy.mjs';
export default defineConfig({
  plugins: [react(), englishBootCopy()],
  define: { 'process.env.NODE_ENV': '"development"' },
  build: { ssr: 'test/loan-execution-probe.jsx', outDir: 'test/.out/loan', emptyOutDir: true,
    rollupOptions: { output: { format: 'es' } } }
});
