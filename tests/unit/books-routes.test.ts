import { describe, expect, it } from 'bun:test';

import {
	GRID_PAGE_SIZE,
	MEDIA_GRID_ROUTES,
	buildMediaGridRequest
} from '../../src/lib/media-grid/routes.js';

const USER_ID = 'd0c5f3e7a1b24c6d8e0f2a4b6c8d0e1f';

describe('route livres — paramètres de la référence', () => {
	it('déclare la grille des livres avec Book et AudioBook, comme la référence', () => {
		expect(MEDIA_GRID_ROUTES.books).toMatchObject({
			id: 'books',
			titleKey: 'Books',
			viewType: 'books',
			includeItemTypes: ['Book', 'AudioBook'],
			recursive: true,
			defaultSortBy: ['SortName'],
			shape: 'portrait'
		});
	});

	it('construit exactement la requête getItems de la bibliothèque de livres', () => {
		const request = buildMediaGridRequest(
			MEDIA_GRID_ROUTES.books,
			USER_ID,
			{ sortBy: ['SortName'], sortOrder: 'Ascending' },
			0
		);

		expect(request).toMatchObject({
			userId: USER_ID,
			recursive: true,
			includeItemTypes: ['Book', 'AudioBook'],
			fields: ['MediaSourceCount', 'PrimaryImageAspectRatio'],
			imageTypeLimit: 1,
			enableImageTypes: ['Primary', 'Backdrop'],
			sortBy: ['SortName'],
			sortOrder: ['Ascending'],
			limit: GRID_PAGE_SIZE,
			startIndex: 0
		});
		expect(request.includeItemTypes).toContain('AudioBook');
		expect(request).not.toHaveProperty('parentId');
	});
});
