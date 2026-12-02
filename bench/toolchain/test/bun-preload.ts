// Bun-only preload: happy-dom globals + Svelte component transform.
// bun-plugin-svelte 0.0.6 is a Bun *bundler* plugin; registering it through
// Bun.plugin() is the only way to try it under `bun test`.
import { plugin } from 'bun';
import { SveltePlugin } from 'bun-plugin-svelte';
import { GlobalRegistrator } from '@happy-dom/global-registrator';

GlobalRegistrator.register();

plugin(
  SveltePlugin({
    forceSide: 'client',
    development: true
  })
);
