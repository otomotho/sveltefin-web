import { describe, expect, it } from 'bun:test';

import { parseMediaGridUrlState, setMediaGridUrlState } from '../../src/lib/media-grid/url.js';

describe('état d’URL des grilles — format', () => {
	it('lit sortBy, sortOrder, filters, startIndex et le contexte de bibliothèque', () => {
		const state = parseMediaGridUrlState(
			'#/movies?sortBy=DateCreated&sortBy=SortName&sortOrder=Descending&filters=genres%3AAction&filters=years%3A1999&startIndex=100&topParentId=lib-1&collectionType=movies'
		);

		expect(state).toEqual({
			sortBy: ['DateCreated', 'SortName'],
			sortOrder: 'Descending',
			filters: { Genres: ['Action'], Years: [1999] },
			hasFilterParam: true,
			startIndex: 100,
			nameStartsWith: null,
			topParentId: 'lib-1',
			collectionType: 'movies'
		});
	});

	it('sans paramètre, laisse le tri et les filtres à la préférence', () => {
		expect(parseMediaGridUrlState('#/movies')).toEqual({
			sortBy: null,
			sortOrder: null,
			filters: {},
			hasFilterParam: false,
			startIndex: 0,
			nameStartsWith: null,
			topParentId: null,
			collectionType: null
		});
	});

	it('un paramètre filters vide signifie « aucun filtre choisi »', () => {
		const state = parseMediaGridUrlState('#/movies?filters=');
		expect(state.filters).toEqual({});
		expect(state.hasFilterParam).toBe(true);
	});

	it('ignore les filtres inconnus, les années invalides et un startIndex négatif', () => {
		const state = parseMediaGridUrlState(
			'#/movies?filters=genres%3AAction&filters=unknown%3Ax&filters=years%3Aabc&startIndex=-5&sortOrder=Sideways'
		);

		expect(state.filters).toEqual({ Genres: ['Action'] });
		expect(state.startIndex).toBe(0);
		expect(state.sortOrder).toBeNull();
	});

	it('écrit une URL canonique en préservant les paramètres inconnus', () => {
		const next = setMediaGridUrlState(
			'#/movies?foo=bar&sortBy=SortName&startIndex=200&filters=genres%3AOld',
			{
				sortBy: ['ProductionYear', 'PremiereDate', 'SortName'],
				sortOrder: 'Descending',
				filters: { Genres: ['Action', 'Drame'], Years: [1999] },
				startIndex: 0,
				topParentId: 'lib-1',
				collectionType: 'movies'
			}
		);

		const query = new URLSearchParams(next.slice(next.indexOf('?') + 1));
		expect(query.get('foo')).toBe('bar');
		expect(query.getAll('sortBy')).toEqual(['ProductionYear', 'PremiereDate', 'SortName']);
		expect(query.get('sortOrder')).toBe('Descending');
		expect(query.getAll('filters')).toEqual(['genres:Action', 'genres:Drame', 'years:1999']);
		expect(query.get('startIndex')).toBe('0');
		expect(query.get('topParentId')).toBe('lib-1');
		expect(query.get('collectionType')).toBe('movies');
	});

	it('écrit startIndex à zéro quand la pagination est réinitialisée', () => {
		const next = setMediaGridUrlState('#/movies?startIndex=100&filters=genres%3AAction', {
			filters: {},
			startIndex: 0
		});

		const query = new URLSearchParams(next.slice(next.indexOf('?') + 1));
		expect(query.get('startIndex')).toBe('0');
		expect(query.has('filters')).toBe(true);
		expect(query.getAll('filters')).toEqual(['']);
	});

	it('produit un aller-retour exact', () => {
		const original =
			'#/movies?sortBy=DateCreated&sortBy=SortName&sortOrder=Descending&filters=genres%3AAction&filters=officialRatings%3APG-13&filters=years%3A1999&startIndex=200&topParentId=lib-1&collectionType=movies&foo=bar';
		const state = parseMediaGridUrlState(original);

		const roundTrip = setMediaGridUrlState('#/movies', {
			...state,
			filters: state.filters
		});

		expect(parseMediaGridUrlState(roundTrip)).toEqual(state);
	});
});

describe('état d’URL des grilles — filtre alphabétique', () => {
	it('lit et normalise nameStartsWith', () => {
		expect(parseMediaGridUrlState('#/movies?nameStartsWith=t').nameStartsWith).toBe('T');
		expect(parseMediaGridUrlState('#/movies?nameStartsWith=%23').nameStartsWith).toBe('#');
		expect(parseMediaGridUrlState('#/movies?nameStartsWith=ab').nameStartsWith).toBeNull();
		expect(parseMediaGridUrlState('#/movies').nameStartsWith).toBeNull();
	});

	it('écrit puis retire le paramètre sans toucher au reste', () => {
		const withAlpha = setMediaGridUrlState('#/movies?sortBy=SortName', { nameStartsWith: 'T' });
		expect(withAlpha).toBe('#/movies?sortBy=SortName&nameStartsWith=T');

		const cleared = setMediaGridUrlState(withAlpha, { nameStartsWith: null });
		expect(cleared).toBe('#/movies?sortBy=SortName');
	});
});
