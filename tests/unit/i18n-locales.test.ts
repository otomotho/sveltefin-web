import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'bun:test';

import {
	FALLBACK_LOCALE,
	LOCALE_FILES,
	createI18nStore,
	loadCatalog,
	loadLocaleFile
} from '#lib/i18n/index.js';

const enUs = JSON.parse(
	readFileSync(fileURLToPath(new URL('../../src/strings/en-us.json', import.meta.url)), 'utf8')
) as Record<string, string>;

const PROBE_KEY = 'AccessRestrictedTryAgainLater';
const PROBE_VALUE = 'Access is currently restricted. Please try again later.';

describe('catalogues de référence', () => {
	it('embarque les 109 fichiers de la référence', () => {
		expect(LOCALE_FILES).toHaveLength(109);
		expect(new Set(LOCALE_FILES.map((entry) => entry.code)).size).toBeLessThanOrEqual(109);
		expect(LOCALE_FILES.some((entry) => entry.code === 'en-us')).toBe(true);
		expect(FALLBACK_LOCALE).toBe('en-us');
	});

	it('ne contient que des clés et des valeurs connues de en-us', async () => {
		const enKeys = new Set(Object.keys(enUs));

		for (const entry of LOCALE_FILES) {
			const catalog = await loadLocaleFile(entry.file);
			expect(catalog, entry.file).toBeTypeOf('object');

			for (const [key, value] of Object.entries(catalog)) {
				expect(enKeys.has(key), `${entry.file} : clé inconnue ${key}`).toBe(true);
				expect(value.trim().length, `${entry.file} : ${key} vide`).toBeGreaterThan(0);
			}
		}
	}, 20_000);

	it('rend une clé connue dans chacune des 109 locales, sans écran vide', async () => {
		for (const entry of LOCALE_FILES) {
			const store = createI18nStore();
			await store.setLocale(entry.code);

			expect(store.ready, entry.file).toBe(true);
			expect(store.has(PROBE_KEY), entry.file).toBe(true);
			expect(store.t(PROBE_KEY).length, entry.file).toBeGreaterThan(0);
		}
	}, 20_000);

	it('traduit réellement et retombe sur en-us pour les catalogues vides', async () => {
		const fr = createI18nStore();
		await fr.setLocale('fr');
		expect(fr.t(PROBE_KEY)).not.toBe(PROBE_VALUE);
		expect(fr.t(PROBE_KEY)).toContain('restreint');

		// Cinq fichiers de la référence sont des objets vides (ar_SA, ch, km, ky, nds) :
		// la locale reste sélectionnable et affiche en-us, jamais une clé brute.
		const emptyReference = createI18nStore();
		await emptyReference.setLocale('ar-sa');
		expect(await loadCatalog('ar-sa')).toEqual({});
		expect(emptyReference.t(PROBE_KEY)).toBe(PROBE_VALUE);
		expect(emptyReference.direction).toBe('rtl');
	});

	it('charge en-us comme secours et ne l’inclut pas deux fois', async () => {
		const catalog = await loadCatalog('en-us');
		expect(catalog[PROBE_KEY]).toBe(PROBE_VALUE);

		const normalized = await loadCatalog('en_US');
		expect(normalized).toEqual(catalog);
	});
});
