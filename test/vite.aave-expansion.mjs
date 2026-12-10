import { defineConfig } from 'vite';
export default defineConfig({
  define: { 'process.env.NODE_ENV': '"development"' },
  build: {
    ssr: 'test/aave-expansion-fork-adapter.mjs', outDir: 'test/.out/aave-expansion', emptyOutDir: true,
    rollupOptions: { output: { format: 'es' } }
  }
});
