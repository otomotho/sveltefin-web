import { describe, expect, it } from 'bun:test';

import {
	ActivityLogSortBy,
	LogLevel,
	SortOrder
} from '../../src/lib/api/index.js';
import {
	ACTIVITY_PAGE_SIZE,
	activityViewHref,
	buildLogEntriesQuery,
	expandedOverview,
	logLevelKey,
	logLevelTone,
	overviewText,
	pageRange,
	parseActivityView,
	sortByFor,
	type ActivityLogState
} from '../../src/lib/dashboard/activity/model.js';

function state(overrides: Partial<ActivityLogState> = {}): ActivityLogState {
	return {
		view: 'all',
		pageIndex: 0,
		sort: { id: 'date', descending: true },
		filters: {
			name: '',
			type: '',
			overview: '',
			username: '',
			severity: '',
			minDate: '',
			maxDate: ''
		},
		...overrides
	};
}

describe('modèle du journal d’activité', () => {
	it('lit la vue depuis ?useractivity= comme la référence', () => {
		expect(parseActivityView(null)).toBe('all');
		expect(parseActivityView(undefined)).toBe('all');
		expect(parseActivityView('true')).toBe('user');
		expect(parseActivityView('false')).toBe('system');
		// `toBoolean` de la référence retombe sur `false` pour tout autre valeur.
		expect(parseActivityView('1')).toBe('system');
	});

	it('construit les liens de vue partageables', () => {
		expect(activityViewHref('all')).toBe('#/dashboard/activity');
		expect(activityViewHref('user')).toBe('#/dashboard/activity?useractivity=true');
		expect(activityViewHref('system')).toBe('#/dashboard/activity?useractivity=false');
	});

	it('envoie 25 lignes, un tri et seulement les filtres remplis', () => {
		const query = buildLogEntriesQuery(state());

		expect(ACTIVITY_PAGE_SIZE).toBe(25);
		expect(query).toEqual({
			startIndex: 0,
			limit: 25,
			sortBy: [ActivityLogSortBy.DateCreated],
			sortOrder: [SortOrder.Descending]
		});
	});

	it('traduit chaque vue en HasUser et la page en StartIndex', () => {
		expect(buildLogEntriesQuery(state({ view: 'user' }))).toMatchObject({ hasUserId: true });
		expect(buildLogEntriesQuery(state({ view: 'system' }))).toMatchObject({ hasUserId: false });
		expect(buildLogEntriesQuery(state({ view: 'all' }))).not.toHaveProperty('hasUserId');
		expect(
			buildLogEntriesQuery(state({ pageIndex: 3 })).startIndex
		).toBe(75);
	});

	it('transmet les filtres de colonne de la référence', () => {
		const query = buildLogEntriesQuery(
			state({
				filters: {
					name: 'scan',
					type: 'LibraryScan',
					overview: 'films',
					username: 'Alice',
					severity: LogLevel.Warning,
					minDate: '2026-12-01',
					maxDate: '2026-12-03'
				}
			})
		);

		expect(query).toMatchObject({
			name: 'scan',
			type: 'LibraryScan',
			shortOverview: 'films',
			username: 'Alice',
			severity: LogLevel.Warning,
			minDate: '2026-12-01',
			maxDate: '2026-12-03'
		});
	});

	it('ne transmet pas SearchTerm (absent de la référence)', () => {
		const query = buildLogEntriesQuery(state({ filters: { ...state().filters, name: 'x' } }));

		expect(query).not.toHaveProperty('searchTerm');
	});

	it('mappe les colonnes triables sur les valeurs du SDK', () => {
		expect(sortByFor('date')).toBe(ActivityLogSortBy.DateCreated);
		expect(sortByFor('severity')).toBe(ActivityLogSortBy.LogSeverity);
		expect(sortByFor('name')).toBe(ActivityLogSortBy.Name);
		expect(sortByFor('type')).toBe(ActivityLogSortBy.Type);
	});

	it('colore les niveaux comme getLogLevelColor', () => {
		expect(logLevelTone(LogLevel.Information)).toBe('info');
		expect(logLevelTone(LogLevel.Warning)).toBe('warning');
		expect(logLevelTone(LogLevel.Error)).toBe('error');
		expect(logLevelTone(LogLevel.Critical)).toBe('error');
		expect(logLevelTone(LogLevel.Debug)).toBe('neutral');
		expect(logLevelKey(LogLevel.Warning)).toBe('LogLevel.Warning');
	});

	it('affiche l’aperçu court, et le complet seulement s’il diffère', () => {
		expect(overviewText({ ShortOverview: 'court', Overview: 'long' })).toBe('court');
		expect(overviewText({ Overview: 'long' })).toBe('long');
		expect(overviewText({})).toBe('');

		expect(expandedOverview({ ShortOverview: 'court', Overview: 'long' })).toBe('long');
		expect(expandedOverview({ ShortOverview: 'court' })).toBeNull();
		expect(expandedOverview({ ShortOverview: 'court', Overview: 'court' })).toBeNull();
		expect(expandedOverview({})).toBeNull();
	});

	it('formate la plage de pagination', () => {
		expect(pageRange(0, 25, 120)).toEqual({ start: 1, end: 25 });
		expect(pageRange(100, 20, 120)).toEqual({ start: 101, end: 120 });
		expect(pageRange(0, 0, 0)).toEqual({ start: 0, end: 0 });
	});
});
