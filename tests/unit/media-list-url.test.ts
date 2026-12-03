import { describe, expect, it } from 'bun:test';

import {
	parseMediaListUrlState,
	setMediaListUrlState
} from '../../src/lib/media-list/url.js';

describe('état d’URL de la vue liste (#29)', () => {
	it('relit parentId, type, tri, filtres, page et vue', () => {
		const state = parseMediaListUrlState(
			'#/list?parentId=folder-1&type=Movie&sortBy=ProductionYear&sortBy=SortName&sortOrder=Descending&filters=genres%3AAction&startIndex=100&view=grid'
		);

		expect(state).toEqual({
			parentId: 'folder-1',
			type: 'Movie',
			view: 'grid',
			sortBy: ['ProductionYear', 'SortName'],
			sortOrder: 'Descending',
			filters: { Genres: ['Action'] },
			hasFilterParam: true,
			startIndex: 100
		});
	});

	it('sans paramètres : liste par défaut, aucun tri', () => {
		expect(parseMediaListUrlState('#/list')).toEqual({
			parentId: null,
			type: null,
			view: null,
			sortBy: null,
			sortOrder: null,
			filters: {},
			hasFilterParam: false,
			startIndex: 0
		});
	});

	it('ignore une vue inconnue', () => {
		expect(parseMediaListUrlState('#/list?view=weird').view).toBeNull();
	});

	it('écrit et retire les champs sans perdre les paramètres inconnus', () => {
		const hash = setMediaListUrlState('#/list?keep=1&parentId=old', {
			parentId: 'new',
			type: 'Series',
			view: 'grid',
			sortBy: ['DateCreated', 'SortName'],
			sortOrder: 'Descending',
			filters: {},
			startIndex: 200
		});

		const params = new URLSearchParams(hash.split('?')[1]);
		expect(params.get('keep')).toBe('1');
		expect(params.get('parentId')).toBe('new');
		expect(params.get('type')).toBe('Series');
		expect(params.get('view')).toBe('grid');
		expect(params.getAll('sortBy')).toEqual(['DateCreated', 'SortName']);
		expect(params.get('sortOrder')).toBe('Descending');
		expect(params.getAll('filters')).toEqual(['']);
		expect(params.get('startIndex')).toBe('200');

		const cleared = setMediaListUrlState(hash, {
			parentId: null,
			type: null,
			view: null,
			sortBy: []
		});
		const clearedParams = new URLSearchParams(cleared.split('?')[1]);
		expect(clearedParams.has('parentId')).toBe(false);
		expect(clearedParams.has('type')).toBe(false);
		expect(clearedParams.has('view')).toBe(false);
		expect(clearedParams.has('sortBy')).toBe(false);
	});
});
