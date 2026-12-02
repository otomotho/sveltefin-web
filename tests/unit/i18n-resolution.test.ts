import { describe, expect, it } from 'bun:test';

import {
	SUPPORTED_LOCALES,
	normalizeLocaleName,
	resolveLocale
} from '#lib/i18n/index.js';

describe('négociation de locale', () => {
	it('normalise la casse et le séparateur de la référence', () => {
		expect(normalizeLocaleName('pt_BR')).toBe('pt-br');
		expect(normalizeLocaleName('fr-FR')).toBe('fr-fr');
		expect(normalizeLocaleName('EN_us')).toBe('en-us');
	});

	it('résout la locale exacte avant la langue de base', () => {
		expect(resolveLocale('pt-BR', [])).toBe('pt-br');
		expect(resolveLocale('zh-HK', [])).toBe('zh-hk');
		expect(resolveLocale('es-419', [])).toBe('es-419');
		expect(resolveLocale('fr-FR', [])).toBe('fr');
		expect(resolveLocale('de-AT', [])).toBe('de');
	});

	it('suit l’ordre de navigator.languages', () => {
		expect(resolveLocale(null, ['de-DE', 'fr-CA', 'en-US'])).toBe('de');
		expect(resolveLocale('xx-YY', ['it-IT', 'en-US'])).toBe('it');
	});

	it('retombe sur en-us quand rien ne correspond', () => {
		expect(resolveLocale(null, [])).toBe('en-us');
		expect(resolveLocale('xx-YY', ['zz-ZZ'])).toBe('en-us');
		expect(resolveLocale('', [])).toBe('en-us');
	});

	it('n’expose que des locales supportées', () => {
		for (const code of ['fr', 'fr-fr', 'pt-br', 'zh-cn', 'ar-sa', 'en-us']) {
			expect(SUPPORTED_LOCALES.has(code), code).toBe(true);
		}
		expect(SUPPORTED_LOCALES.has('xx')).toBe(false);
	});
});
