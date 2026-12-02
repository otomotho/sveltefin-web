// Preload Bun uniquement : happy-dom + transform Svelte + matchers jest-dom.
// bun-plugin-svelte 0.0.6 est un plugin de bundler Bun ; Bun.plugin() est le seul moyen
// de l'utiliser sous `bun test` (cf. ADR-0002 et bench/toolchain/test/bun-preload.ts).
import { plugin } from 'bun';
import { afterEach, beforeEach, expect } from 'bun:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import * as matchers from '@testing-library/jest-dom/matchers';
import { SveltePlugin } from 'bun-plugin-svelte';

GlobalRegistrator.register();

plugin(
	SveltePlugin({
		forceSide: 'client',
		development: true
	})
);

// Import après plugin() : sinon les modules .svelte.js de Testing Library sont chargés
// avant que bun-plugin-svelte puisse compiler leurs runes.
const { cleanup } = await import('@testing-library/svelte');

expect.extend(matchers);

// happy-dom annonce une préférence clair par défaut : les tests fixent le système sombre.
beforeEach(() => {
	window.matchMedia = ((query: string) => ({
		matches: false,
		media: query,
		onchange: null,
		addListener: () => {},
		removeListener: () => {},
		addEventListener: () => {},
		removeEventListener: () => {},
		dispatchEvent: () => false
	})) as unknown as typeof window.matchMedia;
});

afterEach(() => {
	cleanup();
	document.documentElement.removeAttribute('data-theme');
	localStorage.clear();
});
