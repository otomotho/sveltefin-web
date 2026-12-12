import { describe, expect, it } from 'bun:test';

import { pageTitle, routeTitleKey } from '../../src/lib/router/page-title.svelte.js';

describe('titre du document', () => {
	it('associe une clé i18n aux écrans connus', () => {
		expect(routeTitleKey('home')).toBe('Home');
		expect(routeTitleKey('details')).toBe('App.PageTitle.ItemDetails');
		expect(routeTitleKey('video')).toBe('App.PageTitle.Player');
		expect(routeTitleKey('inconnu')).toBeNull();
		expect(routeTitleKey(null)).toBeNull();
	});

	it('pose le nom de l’item puis le retire', () => {
		pageTitle.clear();
		expect(pageTitle.item).toBeNull();

		pageTitle.set('  Dune: Part Two  ');
		expect(pageTitle.item).toBe('Dune: Part Two');

		// Un titre vide ne devient jamais un titre d'onglet.
		pageTitle.set('   ');
		expect(pageTitle.item).toBeNull();

		pageTitle.set('Severance');
		pageTitle.clear();
		expect(pageTitle.item).toBeNull();
	});
});
