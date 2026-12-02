import { describe, expect, it } from 'bun:test';

import {
	GRID_PAGE_SIZE,
	MEDIA_GRID_ROUTES,
	buildMediaGridRequest,
	getMediaGridRoute
} from '../../src/lib/media-grid/routes.js';

const USER_ID = 'd0c5f3e7a1b24c6d8e0f2a4b6c8d0e1f';

describe('routes de grille — paramètres de la référence', () => {
	it('table route → IncludeItemTypes, Recursive et forme de carte', () => {
		expect(MEDIA_GRID_ROUTES.movies).toMatchObject({
			id: 'movies',
			viewType: 'movies',
			includeItemTypes: ['Movie'],
			recursive: true,
			shape: 'portrait'
		});
		expect(MEDIA_GRID_ROUTES.mixed).toMatchObject({
			id: 'mixed',
			viewType: 'mixed',
			includeItemTypes: ['Movie', 'Series'],
			recursive: true,
			shape: 'backdrop'
		});
		expect(MEDIA_GRID_ROUTES.homevideos).toMatchObject({
			id: 'homevideos',
			viewType: 'videos',
			includeItemTypes: ['Video'],
			recursive: true,
			shape: 'square'
		});
		expect(MEDIA_GRID_ROUTES.tv).toMatchObject({
			id: 'tv',
			titleKey: 'Shows',
			viewType: 'series',
			includeItemTypes: ['Series'],
			recursive: true,
			defaultSortBy: ['SortName'],
			shape: 'portrait'
		});
	});

	it('construit exactement la requête getItems des onglets de contenu de la référence', () => {
		const request = buildMediaGridRequest(
			MEDIA_GRID_ROUTES.movies,
			USER_ID,
			{ sortBy: ['SortName'], sortOrder: 'Ascending' },
			200
		);

		expect(request).toMatchObject({
			userId: USER_ID,
			recursive: true,
			includeItemTypes: ['Movie'],
			fields: ['MediaSourceCount', 'PrimaryImageAspectRatio'],
			imageTypeLimit: 1,
			enableImageTypes: ['Primary', 'Backdrop'],
			sortBy: ['SortName'],
			sortOrder: ['Ascending'],
			limit: GRID_PAGE_SIZE,
			startIndex: 200
		});
		expect(request.limit).toBe(100);
		expect(request).not.toHaveProperty('parentId');
		expect(request).not.toHaveProperty('enableTotalRecordCount');
	});

	it('le tri secondaire de la référence suit le tri principal', () => {
		const request = buildMediaGridRequest(
			MEDIA_GRID_ROUTES.mixed,
			USER_ID,
			{
				sortBy: ['ProductionYear', 'PremiereDate', 'SortName'],
				sortOrder: 'Descending'
			},
			0
		);

		expect(request.sortBy).toEqual(['ProductionYear', 'PremiereDate', 'SortName']);
		expect(request.sortOrder).toEqual(['Descending']);
		expect(request.includeItemTypes).toEqual(['Movie', 'Series']);
	});

	it('l’onglet Séries demande exactement les séries récursives de la référence', () => {
		const request = buildMediaGridRequest(
			MEDIA_GRID_ROUTES.tv,
			USER_ID,
			{ sortBy: ['SortName'], sortOrder: 'Ascending' },
			0
		);

		expect(request).toMatchObject({
			userId: USER_ID,
			recursive: true,
			includeItemTypes: ['Series'],
			fields: ['MediaSourceCount', 'PrimaryImageAspectRatio'],
			imageTypeLimit: 1,
			enableImageTypes: ['Primary', 'Backdrop'],
			sortBy: ['SortName'],
			sortOrder: ['Ascending'],
			limit: GRID_PAGE_SIZE,
			startIndex: 0
		});
		expect(request).not.toHaveProperty('parentId');
	});

	it('les coffrets demandent exactement les BoxSet récursifs de la référence', () => {
		expect(MEDIA_GRID_ROUTES.boxsets).toMatchObject({
			id: 'boxsets',
			titleKey: 'Collections',
			viewType: 'collections',
			includeItemTypes: ['BoxSet'],
			recursive: true,
			defaultSortBy: ['SortName'],
			shape: 'portrait'
		});
		expect(getMediaGridRoute('boxsets')).toBe(MEDIA_GRID_ROUTES.boxsets);

		const request = buildMediaGridRequest(
			MEDIA_GRID_ROUTES.boxsets,
			USER_ID,
			{ sortBy: ['SortName'], sortOrder: 'Ascending' },
			0
		);

		expect(request).toMatchObject({
			userId: USER_ID,
			recursive: true,
			includeItemTypes: ['BoxSet'],
			fields: ['MediaSourceCount', 'PrimaryImageAspectRatio'],
			imageTypeLimit: 1,
			enableImageTypes: ['Primary', 'Backdrop'],
			sortBy: ['SortName'],
			sortOrder: ['Ascending'],
			limit: GRID_PAGE_SIZE,
			startIndex: 0
		});
		expect(request).not.toHaveProperty('parentId');
	});

	it('refuse une route inconnue', () => {
		expect(getMediaGridRoute('music')).toBeNull();
	});
});
