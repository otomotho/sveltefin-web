import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

// SvelteKit 3 no longer reads svelte.config.js: kit options (adapter,
// fallback) are passed to the sveltekit() Vite plugin directly.
export default defineConfig({
  plugins: [
    sveltekit({
      adapter: adapter({ fallback: 'index.html' })
    })
  ]
});
