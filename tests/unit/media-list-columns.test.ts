import { describe, expect, it } from 'bun:test';

import {
	MEDIA_LIST_COLUMNS,
	columnForSort
} from '../../src/lib/media-list/columns.js';
import { formatAddedDate, formatRuntimeTicks } from '../../src/lib/media-list/format.js';

describe('colonnes de la vue liste', () => {
	it('expose les cinq colonnes demandées, dans l’ordre de la référence', () => {
		expect(MEDIA_LIST_COLUMNS.map((column) => column.id)).toEqual([
			'name',
			'year',
			'runtime',
			'rating',
			'dateAdded'
		]);
		expect(MEDIA_LIST_COLUMNS.map((column) => column.labelKey)).toEqual([
			'Name',
			'LabelYear',
			'Runtime',
			'CommunityRating',
			'DateAdded'
		]);
		expect(columnForSort(['SortName'])?.id).toBe('name');
		expect(columnForSort(['ProductionYear', 'SortName'])?.id).toBe('year');
		expect(columnForSort(['Runtime', 'SortName'])?.id).toBe('runtime');
		expect(columnForSort(['CommunityRating', 'SortName'])?.id).toBe('rating');
		expect(columnForSort(['DateCreated', 'SortName'])?.id).toBe('dateAdded');
	});

	it('le tri « dossiers d’abord » de la référence n’active aucune colonne', () => {
		expect(columnForSort(['IsFolder', 'SortName'])).toBeNull();
		expect(columnForSort([])).toBeNull();
	});
});

describe('formats de la vue liste', () => {
	it('durée : même découpage que `getDisplayRunningTime`', () => {
		expect(formatRuntimeTicks(72_000_000_000)).toBe('2:00:00');
		expect(formatRuntimeTicks(72_500_000_000)).toBe('2:00:50');
		expect(formatRuntimeTicks(6_000_000_000)).toBe('10:00');
		expect(formatRuntimeTicks(650_000_000)).toBe('1:05');
		expect(formatRuntimeTicks(0)).toBe('0:00');
		expect(formatRuntimeTicks(null)).toBe('');
		expect(formatRuntimeTicks(undefined)).toBe('');
	});

	it('date ajoutée : locale ou vide, jamais « Invalid Date »', () => {
		expect(formatAddedDate('2024-01-02T00:00:00.0000000Z')).toBe('02/01/2024');
		expect(formatAddedDate(undefined)).toBe('');
		expect(formatAddedDate('pas-une-date')).toBe('');
	});
});
