// Preload Bun uniquement : happy-dom + transform Svelte + matchers jest-dom.
// bun-plugin-svelte 0.0.6 est un plugin de bundler Bun ; Bun.plugin() est le seul moyen
// de l'utiliser sous `bun test` (cf. ADR-0002 et bench/toolchain/test/bun-preload.ts).
import { plugin } from 'bun';
import { afterEach, beforeEach, expect } from 'bun:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import * as matchers from '@testing-library/jest-dom/matchers';
import { SveltePlugin } from 'bun-plugin-svelte';

GlobalRegistrator.register();

// bun-plugin-svelte compile les <style> scoped en modules CSS virtuels du namespace
// `bun-svelte`, mais `onLoad` de Bun n'accepte pas le loader `css` sous `bun test`.
// Un chargeur enregistré avant le plugin neutralise ces modules en JS vide : le scoping
// reste produit par le build/dev, et le CSS est couvert par Playwright.
const sveltePlugin = SveltePlugin({
	forceSide: 'client',
	development: true
});

plugin({
	name: 'bun-svelte-empty-css',
	setup(build) {
		build.onLoad({ filter: /\.css$/, namespace: 'bun-svelte' }, () => ({
			contents: '',
			loader: 'js'
		}));
		sveltePlugin.setup(build);
	}
});

// Import après plugin() : sinon les modules .svelte.js de Testing Library sont chargés
// avant que bun-plugin-svelte puisse compiler leurs runes.
const { cleanup } = await import('@testing-library/svelte');

// Locale française par défaut des tests : les composants du shell passent désormais par
// t(), et les assertions existantes décrivent l'interface française de la référence.
const { createI18nStore, setI18nStore } = await import('#lib/i18n/index.js');
const testI18n = createI18nStore();
await testI18n.setLocale('fr', { persist: false });
setI18nStore(testI18n);

// Le store userdata (#43) est un singleton de page : une instance configurée
// par un test ne doit pas fuir vers le rendu suivant.
const { setUserDataStore } = await import('#lib/userdata/store.svelte.js');

expect.extend(matchers);

// happy-dom annonce une préférence clair par défaut : les tests fixent le système sombre.
beforeEach(() => {
	// Chaque test part d'une URL sans hash : les écrans qui lisent `location.hash`
	// (connexion, grilles) ne dépendent pas de l'ordre des fichiers de test.
	window.location.hash = '';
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
	setUserDataStore(null);
});
