import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  // GitHub Pages serves the site from /<repository>/; the deploy job sets this.
  base: process.env.BASE_PATH ?? '/',
  plugins: [react()],
  worker: { format: 'es' },
  // Dependencies only the workers import are found late, and optimising them
  // then reloads the page in dev (losing what's being typed): pre-bundle them.
  optimizeDeps: { include: ['inkjs/full'] },
});
