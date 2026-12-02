import { describe, expect, it } from 'bun:test';

import { NAV_ITEMS, isPathActive } from '#lib/layout/nav.js';

describe('navigation principale', () => {
	it('expose les cinq entrées de la référence, dans l’ordre', () => {
		expect(NAV_ITEMS.map((item) => item.label)).toEqual([
			'Accueil',
			'Films',
			'Séries',
			'Musique',
			'Recherche'
		]);
		expect(NAV_ITEMS.map((item) => item.href)).toEqual([
			'#/home',
			'#/movies',
			'#/tv',
			'#/music',
			'#/search'
		]);
	});

	it('marque Accueil actif sur la racine et sur home', () => {
		const home = NAV_ITEMS[0];

		expect(isPathActive(home, '')).toBe(true);
		expect(isPathActive(home, 'home')).toBe(true);
		expect(isPathActive(home, 'movies')).toBe(false);
	});

	it('marque la route courante active, sans confusion de préfixe', () => {
		const movies = NAV_ITEMS[1];
		const search = NAV_ITEMS[4];

		expect(isPathActive(movies, 'movies')).toBe(true);
		expect(isPathActive(movies, 'movies/42')).toBe(false);
		expect(isPathActive(search, 'search')).toBe(true);
		expect(isPathActive(search, 'tv')).toBe(false);
	});
});
