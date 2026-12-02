import { describe, expect, it } from 'bun:test';

import {
	libraryViewPref,
	prefs,
	resolveCustomPref,
	type LibraryViewSettings
} from '../../src/lib/prefs/index.js';
import { memoryStorage } from '../helpers/memory-storage';

describe('préférence de vue de bibliothèque', () => {
	it('utilise la clé exacte de la référence, sans préfixe utilisateur', () => {
		const pref = libraryViewPref('movies', null, ['SortName']);
		expect(pref.key).toBe('movies - null');
		expect(pref.scope).toBe('app');
		expect(pref.target).toBe('none');
		expect(prefs.libraryView).toBe(libraryViewPref);
		expect(resolveCustomPref('movies - null')).toBeNull();
	});

	it('lit le défaut, un objet valide et retombe sur le défaut si illisible', () => {
		const pref = libraryViewPref('videos', null, ['SortName']);
		const fallback: LibraryViewSettings = { SortBy: ['SortName'], SortOrder: 'Ascending' };

		expect(pref.read(null)).toEqual(fallback);
		expect(pref.read('{')).toEqual(fallback);
		expect(pref.read('{"SortBy":["DateCreated","SortName"],"SortOrder":"Descending"}')).toEqual({
			SortBy: ['DateCreated', 'SortName'],
			SortOrder: 'Descending'
		});
		expect(pref.read('{"SortBy":[],"SortOrder":"sideways"}')).toEqual(fallback);
	});

	it('persiste le tri avec le format JSON de la référence', () => {
		const pref = libraryViewPref('movies', null, ['SortName']);
		const storage = memoryStorage();

		storage.setItem(
			pref.key,
			pref.write({ SortBy: ['CommunityRating', 'SortName'], SortOrder: 'Descending' })
		);

		expect(storage.getItem('movies - null')).toBe(
			'{"SortBy":["CommunityRating","SortName"],"SortOrder":"Descending"}'
		);
		expect(pref.read(storage.getItem('movies - null'))).toEqual({
			SortBy: ['CommunityRating', 'SortName'],
			SortOrder: 'Descending'
		});
	});

	it('persiste les filtres avec le tri, et les oublie quand ils sont vides', () => {
		const pref = libraryViewPref('movies', null, ['SortName']);

		expect(
			pref.read(
				pref.write({
					SortBy: ['SortName'],
					SortOrder: 'Ascending',
					Filters: { Genres: ['Action'], Years: [1999] }
				})
			)
		).toEqual({
			SortBy: ['SortName'],
			SortOrder: 'Ascending',
			Filters: { Genres: ['Action'], Years: [1999] }
		});

		expect(JSON.parse(pref.write({ SortBy: ['SortName'], SortOrder: 'Ascending' }))).toEqual({
			SortBy: ['SortName'],
			SortOrder: 'Ascending'
		});
	});
});
