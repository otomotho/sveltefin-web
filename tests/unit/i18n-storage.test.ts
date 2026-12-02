import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'bun:test';

import { LOCALE_STORAGE_KEY, createI18nStore } from '#lib/i18n/index.js';

const referenceSettings = JSON.parse(
	readFileSync(
		fileURLToPath(new URL('../fixtures/jellyfin-web-settings.json', import.meta.url)),
		'utf8'
	)
) as Record<string, string>;

function seedReferenceStorage(): void {
	for (const [key, value] of Object.entries(referenceSettings)) {
		localStorage.setItem(key, value);
	}
}

describe('stockage de la langue compatible jellyfin-web', () => {
	it('utilise la clé `language` de userSettings/appSettings', () => {
		expect(LOCALE_STORAGE_KEY).toBe('language');
	});

	it('migre la langue depuis un localStorage de référence (fr-FR → fr)', async () => {
		seedReferenceStorage();

		const store = createI18nStore();
		await store.init({ languages: ['en-US'] });

		expect(store.locale).toBe('fr');
		expect(localStorage.getItem('language')).toBe('fr-FR');
		expect(localStorage.getItem('sveltefin.locale')).toBeNull();
	});

	it('écrit la locale normalisée en chaîne brute sous `language`', async () => {
		const store = createI18nStore();
		await store.setLocale('pt-BR');

		expect(localStorage.getItem('language')).toBe('pt-br');
		expect(localStorage.getItem('sveltefin.locale')).toBeNull();
	});
});
