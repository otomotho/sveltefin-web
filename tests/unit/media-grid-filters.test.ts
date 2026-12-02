import { describe, expect, it } from 'bun:test';

import {
	buildFiltersQuery,
	countActiveFilters,
	haveSameFilters,
	isFilterActive,
	removeFilterValue,
	type MediaGridFilters
} from '../../src/lib/media-grid/filters.js';
import {
	MEDIA_GRID_ROUTES,
	buildMediaGridRequest
} from '../../src/lib/media-grid/routes.js';

const USER_ID = 'd0c5f3e7a1b24c6d8e0f2a4b6c8d0e1f';

describe('filtres de grille — paramètres de la référence', () => {
	it('traduit chaque filtre en paramètre getItems de la référence', () => {
		const filters: MediaGridFilters = {
			Genres: ['Action', 'Drame'],
			OfficialRatings: ['PG-13'],
			Tags: ['noir'],
			Years: [1999, 2003],
			StudioIds: ['studio-1'],
			PersonIds: ['person-1'],
			VideoTypes: ['BluRay', 'Dvd'],
			Status: ['IsFavorite'],
			AudioLanguages: ['eng'],
			SubtitleLanguages: ['fra'],
			SeriesStatus: ['Continuing'],
			VideoBasicFilter: ['IsHD', 'Is4K', 'Is3D']
		};

		expect(buildFiltersQuery(filters)).toEqual({
			genres: ['Action', 'Drame'],
			officialRatings: ['PG-13'],
			tags: ['noir'],
			years: [1999, 2003],
			studioIds: ['studio-1'],
			personIds: ['person-1'],
			videoTypes: ['BluRay', 'Dvd'],
			filters: ['IsFavorite'],
			audioLanguages: ['eng'],
			subtitleLanguages: ['fra'],
			seriesStatus: ['Continuing'],
			isHd: true,
			is4K: true,
			is3D: true
		});
	});

	it('reproduit la priorité IsHD/IsSD de getVideoBasicFilter', () => {
		expect(buildFiltersQuery({ VideoBasicFilter: ['IsHD'] }).isHd).toBe(true);
		expect(buildFiltersQuery({ VideoBasicFilter: ['IsSD'] }).isHd).toBe(false);
		expect(buildFiltersQuery({ VideoBasicFilter: ['IsHD', 'IsSD'] }).isHd).toBe(false);
		expect(buildFiltersQuery({ VideoBasicFilter: ['Is4K'] })).toEqual({ is4K: true });
	});

	it('n’ajoute aucun paramètre quand aucun filtre n’est actif', () => {
		expect(buildFiltersQuery({})).toEqual({});
		expect(buildFiltersQuery(undefined)).toEqual({});
	});

	it('fusionne filtres et parentId dans la requête getItems', () => {
		const request = buildMediaGridRequest(
			MEDIA_GRID_ROUTES.movies,
			USER_ID,
			{ sortBy: ['SortName'], sortOrder: 'Ascending' },
			0,
			{ Genres: ['Action'], Years: [1999] },
			'library-1'
		);

		expect(request).toMatchObject({
			userId: USER_ID,
			parentId: 'library-1',
			recursive: true,
			includeItemTypes: ['Movie'],
			genres: ['Action'],
			years: [1999],
			startIndex: 0
		});
	});

	it('compte les valeurs actives et sait retirer une valeur', () => {
		const filters: MediaGridFilters = {
			Genres: ['Action', 'Drame'],
			Years: [1999]
		};

		expect(countActiveFilters(filters)).toBe(3);
		expect(isFilterActive(filters)).toBe(true);
		expect(countActiveFilters({})).toBe(0);
		expect(isFilterActive({})).toBe(false);

		const withoutAction = removeFilterValue(filters, 'Genres', 'Action');
		expect(withoutAction.Genres).toEqual(['Drame']);
		expect(haveSameFilters(withoutAction, { Genres: ['Drame'], Years: [1999] })).toBe(true);
		expect(removeFilterValue({ Genres: ['Action'] }, 'Genres', 'Action')).not.toHaveProperty('Genres');
		expect(haveSameFilters({ Genres: ['Action', 'Drame'] }, { Genres: ['Drame', 'Action'] })).toBe(
			true
		);
	});
});
