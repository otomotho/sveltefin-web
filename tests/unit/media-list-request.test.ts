import { describe, expect, it } from 'bun:test';

import { GRID_PAGE_SIZE } from '../../src/lib/media-grid/routes.js';
import {
	buildMediaListRequest,
	MEDIA_LIST_FIELDS
} from '../../src/lib/media-list/request.js';

const USER_ID = 'd0c5f3e7a1b24c6d8e0f2a4b6c8d0e1f';
const FOLDER_ID = 'folder-4f6e8a0b2c4d6e8f0a2b4c6d8e0f2a4b';

describe('requête de la vue liste', () => {
	it('dans un dossier : ParentId, non récursif, sans chemin serveur', () => {
		const request = buildMediaListRequest(
			{ parentId: FOLDER_ID, type: null },
			USER_ID,
			{ sortBy: ['SortName'], sortOrder: 'Ascending' },
			0
		);

		expect(request).toMatchObject({
			userId: USER_ID,
			parentId: FOLDER_ID,
			recursive: false,
			fields: [...MEDIA_LIST_FIELDS],
			imageTypeLimit: 1,
			enableImageTypes: ['Primary', 'Backdrop'],
			sortBy: ['SortName'],
			sortOrder: ['Ascending'],
			limit: GRID_PAGE_SIZE,
			startIndex: 0
		});
		expect(request).not.toHaveProperty('includeItemTypes');
		expect(request.fields).not.toContain('Path');
	});

	it('avec un type : IncludeItemTypes récursif comme `list.js`', () => {
		const request = buildMediaListRequest(
			{ parentId: null, type: 'Movie' },
			USER_ID,
			{ sortBy: ['ProductionYear', 'SortName'], sortOrder: 'Descending' },
			100
		);

		expect(request).toMatchObject({
			recursive: true,
			includeItemTypes: ['Movie'],
			sortBy: ['ProductionYear', 'SortName'],
			sortOrder: ['Descending'],
			startIndex: 100
		});
		expect(request).not.toHaveProperty('parentId');
	});

	it('sans dossier ni type : tout le catalogue récursif', () => {
		const request = buildMediaListRequest(
			{ parentId: null, type: null },
			USER_ID,
			{ sortBy: ['SortName'], sortOrder: 'Ascending' },
			0
		);

		expect(request.recursive).toBe(true);
		expect(request).not.toHaveProperty('includeItemTypes');
		expect(request).not.toHaveProperty('parentId');
	});

	it('les filtres de #29 passent par le même constructeur', () => {
		const request = buildMediaListRequest(
			{ parentId: FOLDER_ID, type: null },
			USER_ID,
			{ sortBy: ['SortName'], sortOrder: 'Ascending' },
			0,
			{ Genres: ['Action'], Years: [1999] }
		);

		expect(request.genres).toEqual(['Action']);
		expect(request.years).toEqual([1999]);
	});
});
