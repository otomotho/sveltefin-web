import { describe, expect, it } from 'bun:test';
import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models';

import { NAV_ITEMS, buildNavItems, isPathActive } from '#lib/layout/nav.js';

const ANIME_ID = '11111111111111111111111111111111';
const COLLECTIONS_ID = '22222222222222222222222222222222';
const FILMS_ID = '33333333333333333333333333333333';
const GAMEPLAY_ID = '44444444444444444444444444444444';
const MUSIC_ID = '55555555555555555555555555555555';
const SERIES_ID = '66666666666666666666666666666666';
const VERTICAL_ID = '77777777777777777777777777777777';

const CUSTOM_VIEWS = [
	{
		Id: ANIME_ID,
		Name: 'Anime',
		Type: 'CollectionFolder',
		CollectionType: 'tvshows'
	},
	{
		Id: COLLECTIONS_ID,
		Name: 'Collections',
		Type: 'CollectionFolder',
		CollectionType: 'boxsets'
	},
	{
		Id: FILMS_ID,
		Name: 'Films',
		Type: 'CollectionFolder',
		CollectionType: 'movies'
	},
	{
		Id: GAMEPLAY_ID,
		Name: 'Gameplay',
		Type: 'CollectionFolder'
	},
	{
		Id: MUSIC_ID,
		Name: 'Music',
		Type: 'CollectionFolder',
		CollectionType: 'music'
	},
	{
		Id: SERIES_ID,
		Name: 'Séries TV',
		Type: 'CollectionFolder',
		CollectionType: 'tvshows'
	},
	{
		Id: VERTICAL_ID,
		Name: 'Vertical Shows',
		Type: 'CollectionFolder',
		CollectionType: 'homevideos'
	}
] satisfies BaseItemDto[];

describe('navigation principale — bibliothèques personnalisées', () => {
	it('conserve les noms custom, l’ordre du serveur et Home/Search autour', () => {
		const items = buildNavItems(CUSTOM_VIEWS);

		expect(items.map((item) => item.label ?? item.labelKey)).toEqual([
			'Home',
			'Anime',
			'Collections',
			'Films',
			'Gameplay',
			'Music',
			'Séries TV',
			'Vertical Shows',
			'Search'
		]);
		expect(items.map((item) => item.id)).toEqual([
			'home',
			`library:${ANIME_ID}`,
			`library:${COLLECTIONS_ID}`,
			`library:${FILMS_ID}`,
			`library:${GAMEPLAY_ID}`,
			`library:${MUSIC_ID}`,
			`library:${SERIES_ID}`,
			`library:${VERTICAL_ID}`,
			'search'
		]);
	});

	it('route chaque bibliothèque selon son CollectionType comme la référence', () => {
		const items = buildNavItems(CUSTOM_VIEWS);
		const hrefById = new Map(items.map((item) => [item.id, item.href]));

		expect(hrefById.get(`library:${ANIME_ID}`)).toBe(
			`#/tv?topParentId=${ANIME_ID}&collectionType=tvshows`
		);
		expect(hrefById.get(`library:${COLLECTIONS_ID}`)).toBe(
			`#/boxsets?topParentId=${COLLECTIONS_ID}&collectionType=boxsets`
		);
		expect(hrefById.get(`library:${FILMS_ID}`)).toBe(
			`#/movies?topParentId=${FILMS_ID}&collectionType=movies`
		);
		expect(hrefById.get(`library:${GAMEPLAY_ID}`)).toBe(
			`#/mixed?topParentId=${GAMEPLAY_ID}&collectionType=mixed`
		);
		expect(hrefById.get(`library:${MUSIC_ID}`)).toBe(
			`#/music?topParentId=${MUSIC_ID}&collectionType=music`
		);
		expect(hrefById.get(`library:${SERIES_ID}`)).toBe(
			`#/tv?topParentId=${SERIES_ID}&collectionType=tvshows`
		);
		expect(hrefById.get(`library:${VERTICAL_ID}`)).toBe(
			`#/homevideos?topParentId=${VERTICAL_ID}`
		);
	});

	it('garde les entrées génériques en repli quand les vues ne sont pas chargées', () => {
		const items = buildNavItems(null);

		expect(items).toEqual(NAV_ITEMS);
		expect(items.map((item) => item.labelKey)).toEqual([
			'Home',
			'Movies',
			'Shows',
			'TabMusic',
			'Search'
		]);
	});

	it('garde Home et Search quand le serveur ne renvoie aucune bibliothèque', () => {
		const items = buildNavItems([]);

		expect(items.map((item) => item.labelKey)).toEqual(['Home', 'Search']);
	});

	it('ignore les vues sans identifiant ou sans nom', () => {
		const items = buildNavItems([
			{ Name: 'Sans id', Type: 'CollectionFolder', CollectionType: 'movies' },
			{ Id: 'sans-nom', Type: 'CollectionFolder', CollectionType: 'movies' }
		] satisfies BaseItemDto[]);

		expect(items.map((item) => item.id)).toEqual(['home', 'search']);
	});

	it('distingue deux bibliothèques du même type par leur topParentId', () => {
		const items = buildNavItems(CUSTOM_VIEWS);
		const anime = items.find((item) => item.id === `library:${ANIME_ID}`)!;
		const series = items.find((item) => item.id === `library:${SERIES_ID}`)!;

		expect(isPathActive(anime, 'tv', ANIME_ID)).toBe(true);
		expect(isPathActive(series, 'tv', ANIME_ID)).toBe(false);
		expect(isPathActive(series, 'tv', SERIES_ID)).toBe(true);
		expect(isPathActive(anime, 'movies', ANIME_ID)).toBe(false);
	});

	it('marque la bibliothèque active par le chemin quand aucun topParentId n’est présent', () => {
		const items = buildNavItems(CUSTOM_VIEWS);
		const films = items.find((item) => item.id === `library:${FILMS_ID}`)!;
		const home = items.find((item) => item.id === 'home')!;
		const search = items.find((item) => item.id === 'search')!;

		expect(isPathActive(films, 'movies')).toBe(true);
		expect(isPathActive(home, 'movies')).toBe(false);
		expect(isPathActive(search, 'search')).toBe(true);
	});
});
