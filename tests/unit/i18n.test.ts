import { afterEach, describe, expect, it } from 'bun:test';
import { tick } from 'svelte';

import { createI18nStore, getI18nStore, setI18nStore, type Catalog } from '#lib/i18n/index.js';
import I18nWitness from '../fixtures/I18nWitness.svelte';
import { renderWithProviders } from '../helpers/render';

const previousStore = getI18nStore();

const CATALOGS: Record<string, Catalog> = {
	'en-us': {
		Known: 'Known',
		OnlyEnglish: 'English only',
		Count: '{0} items',
		Hello: 'Hello {name}',
		Items: 'Items'
	},
	fr: {
		Known: 'Connu',
		Hello: 'Bonjour {name}',
		Count: '{0} éléments'
	},
	ar: {},
	ru: {
		'Items.one': '{0} предмет',
		'Items.few': '{0} предмета',
		'Items.many': '{0} предметов'
	}
};

function makeStore() {
	const missing: string[] = [];
	const store = createI18nStore({
		loadCatalog: async (code) => CATALOGS[code] ?? {},
		onMissingKey: (key) => missing.push(key)
	});
	return { store, missing };
}

afterEach(() => {
	setI18nStore(previousStore);
	document.documentElement.removeAttribute('dir');
	document.documentElement.removeAttribute('lang');
	document.body?.removeAttribute('dir');
});

describe('store i18n', () => {
	it('négocie la préférence avant les langues du navigateur', async () => {
		const { store } = makeStore();
		await store.init({ preference: 'fr-FR', languages: ['en-US'] });

		expect(store.locale).toBe('fr');
		expect(store.ready).toBe(true);
		expect(store.t('Known')).toBe('Connu');
	});

	it('retombe sur en-us pour une clé absente de la locale active', async () => {
		const { store, missing } = makeStore();
		await store.setLocale('fr');

		expect(store.t('OnlyEnglish')).toBe('English only');
		expect(store.has('OnlyEnglish')).toBe(true);
		expect(missing).toEqual([]);
	});

	it('retourne la clé et signale une clé absente des deux dictionnaires', async () => {
		const { store, missing } = makeStore();
		await store.setLocale('fr');

		expect(store.t('Inconnue')).toBe('Inconnue');
		expect(missing).toEqual(['Inconnue']);
		expect(store.missingKeys).toEqual(['Inconnue']);
	});

	it('interpole les paramètres positionnels et nommés avec les nombres localisés', async () => {
		const { store } = makeStore();
		await store.setLocale('fr');

		const formatted = new Intl.NumberFormat('fr').format(1234.5);
		expect(store.t('Count', [1234.5])).toBe(`${formatted} éléments`);
		expect(store.t('Count', { 0: 3 })).toBe('3 éléments');
		expect(store.t('Hello', { name: 'Ada' })).toBe('Bonjour Ada');
	});

	it('applique les règles de pluriel de la langue', async () => {
		const { store } = makeStore();
		await store.setLocale('ru');

		expect(store.plural('Items', 1)).toBe('1 предмет');
		expect(store.plural('Items', 2)).toBe('2 предмета');
		expect(store.plural('Items', 5)).toBe('5 предметов');
		expect(store.plural('Items', 21)).toBe('21 предмет');
	});

	it('expose les catégories de pluriel attendues en russe et en polonais', async () => {
		const { pluralCategory } = await import('#lib/i18n/index.js');

		expect([1, 2, 5].map((n) => pluralCategory('ru', n))).toEqual(['one', 'few', 'many']);
		expect([1, 2, 5].map((n) => pluralCategory('pl', n))).toEqual(['one', 'few', 'many']);
	});

	it('recharge sans re-rendre la page et met à jour la direction', async () => {
		const { store } = makeStore();
		await store.setLocale('fr');
		setI18nStore(store);

		const view = await renderWithProviders(I18nWitness);
		expect(view.getByTestId('message')).toHaveTextContent('Connu');
		expect(view.getByTestId('direction')).toHaveTextContent('ltr');

		await store.setLocale('ar');
		await tick();

		expect(store.locale).toBe('ar');
		expect(view.getByTestId('message')).toHaveTextContent('Known');
		expect(view.getByTestId('direction')).toHaveTextContent('rtl');
	});
});
