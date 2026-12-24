import { defineConfig } from 'vite';

// The site is served from the custom domain root (https://kalang.space), so the
// base path stays '/'. Change to '/kalang/' only if deploying to a project page
// without a custom domain.
export default defineConfig({
  base: '/',
  build: {
    target: 'es2020',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 900,
  },
});
