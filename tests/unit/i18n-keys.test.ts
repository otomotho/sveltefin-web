import { describe, expect, it } from 'bun:test';

import {
	checkI18n,
	extractUsedKeys,
	findHardcodedText,
	missingKeys
} from '../../scripts/check-i18n.mjs';

describe('garde CI des clés i18n', () => {
	it('extrait les clés littérales de t() et $t(), sans confondre it()', () => {
		const source = `
			const a = i18n.t('Items');
			const b = $t("Add");
			// i18n.t('Commentée');
			/* i18n.t('Aussi commentée') */
			it('pas une clé', () => {});
			const c = split('(');
		`;

		expect(extractUsedKeys(source)).toEqual(['Items', 'Add']);
	});

	it('signale les clés absentes de en-us', () => {
		expect(missingKeys(['Items', 'Absente'], { Items: 'Items' })).toEqual(['Absente']);
	});

	it('détecte le texte en dur et ignore les expressions i18n', () => {
		expect(findHardcodedText('<p>Menu principal</p>')).toHaveLength(1);
		expect(findHardcodedText('<button aria-label="Fermer"></button>')).toHaveLength(1);
		expect(findHardcodedText("<p>{i18n.t('Menu')}</p>")).toHaveLength(0);
		expect(findHardcodedText("<button aria-label={i18n.t('Close')}></button>")).toHaveLength(0);
		expect(findHardcodedText("<script>const x = 'Menu';</script><p></p>")).toHaveLength(0);
		// Un `>` dans une expression ne doit pas produire de faux positif.
		expect(findHardcodedText('<p>{items.length > 0 ? items[0].name : ""}</p>')).toHaveLength(0);
	});

	it('valide le dépôt : 109 locales, clés connues, aucun texte en dur', () => {
		const report = checkI18n();

		expect(report.errors).toEqual([]);
		expect(report.ok).toBe(true);
		expect(report.stats.locales).toBe(109);
		expect(report.stats.keys).toBe(1949);
		expect(report.stats.appKeys).toBeGreaterThan(0);
		expect(report.stats.usedKeys).toBeGreaterThan(10);
		expect(report.stats.hardcoded).toBe(0);
	});
});
