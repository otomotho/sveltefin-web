import { afterEach, describe, expect, it } from 'bun:test';

import {
	RTL_LANGUAGES,
	applyDocumentDirection,
	createI18nStore,
	isRtlLocale,
	setI18nStore
} from '#lib/i18n/index.js';

afterEach(() => {
	setI18nStore(null);
	document.documentElement.removeAttribute('dir');
	document.documentElement.removeAttribute('lang');
	document.body?.removeAttribute('dir');
});

describe('sens d’écriture', () => {
	it('reconnaît les langues RTL de la référence et leurs variantes régionales', () => {
		for (const code of ['ar', 'ar-sa', 'he', 'he-il', 'fa', 'fa-ir', 'ur', 'ur-pk']) {
			expect(isRtlLocale(code), code).toBe(true);
		}
		for (const code of ['fr', 'fr-fr', 'de', 'en-us', 'ckb', 'pt-br']) {
			expect(isRtlLocale(code), code).toBe(false);
		}
		expect([...RTL_LANGUAGES].sort()).toEqual(['ar', 'fa', 'he', 'ur']);
	});

	it('pose dir et lang sur html et body comme la référence', () => {
		applyDocumentDirection(document, 'ar');

		expect(document.documentElement.getAttribute('dir')).toBe('rtl');
		expect(document.documentElement.getAttribute('lang')).toBe('ar');
		expect(document.body.getAttribute('dir')).toBe('rtl');

		applyDocumentDirection(document, 'fr-FR');

		expect(document.documentElement.getAttribute('dir')).toBe('ltr');
		expect(document.documentElement.getAttribute('lang')).toBe('fr');
	});

	it('suit le changement de locale sans rechargement', async () => {
		const store = createI18nStore();
		await store.setLocale('fr');
		expect(store.direction).toBe('ltr');
		expect(document.documentElement.getAttribute('dir')).toBe('ltr');

		await store.setLocale('ar');
		expect(store.direction).toBe('rtl');
		expect(document.documentElement.getAttribute('dir')).toBe('rtl');

		await store.setLocale('he');
		expect(store.direction).toBe('rtl');
		expect(document.documentElement.getAttribute('lang')).toBe('he');

		await store.setLocale('en-us');
		expect(store.direction).toBe('ltr');
		expect(document.documentElement.getAttribute('dir')).toBe('ltr');
	});

	it('garde une locale RTL même quand son catalogue est vide', async () => {
		const store = createI18nStore();
		await store.setLocale('ar-sa');

		expect(store.direction).toBe('rtl');
		expect(document.documentElement.getAttribute('dir')).toBe('rtl');
	});
});
