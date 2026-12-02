import { describe, expect, it } from 'bun:test';

import type { BaseItemDto } from '../../src/lib/api/index.js';
import {
	ALBUMS_SORT_OPTIONS,
	GENRES_PAGE_SIZE,
	MUSIC_PAGE_SIZE,
	MUSIC_TABS,
	SONGS_SORT_OPTIONS,
	buildAlbumArtistsRequest,
	buildAlbumsRequest,
	buildGenreAlbumsRequest,
	buildGenresRequest,
	buildSongsRequest,
	defaultMusicTab,
	musicSortOptions,
	resolveMusicSort
} from '../../src/lib/music/model.js';
import {
	albumPlaybackRequest,
	compareTracks,
	createPlaybackRequest,
	shufflePlaybackRequest
} from '../../src/lib/music/playback.js';

const USER_ID = 'd0c5f3e7a1b24c6d8e0f2a4b6c8d0e1f';

function track(id: string, disc: number, index: number, name = id): BaseItemDto {
	return {
		Id: id,
		Name: name,
		SortName: name.toLowerCase(),
		Type: 'Audio',
		MediaType: 'Audio',
		ParentIndexNumber: disc,
		IndexNumber: index
	};
}

describe('modèle musique — onglets et tris de la référence', () => {
	it('expose les quatre onglets demandés, Albums par défaut', () => {
		expect(MUSIC_TABS.map((tab) => tab.id)).toEqual([
			'albums',
			'albumartists',
			'songs',
			'genres'
		]);
		expect(defaultMusicTab.id).toBe('albums');
		expect(MUSIC_TABS[0]).toMatchObject({
			labelKey: 'Albums',
			viewType: 'albums',
			shape: 'square',
			sortable: true,
			playable: true
		});
		expect(MUSIC_TABS[1]).toMatchObject({
			labelKey: 'HeaderAlbumArtists',
			viewType: 'albumartists',
			shape: 'square',
			sortable: false,
			playable: false
		});
		expect(MUSIC_TABS[2]).toMatchObject({
			labelKey: 'Songs',
			viewType: 'songs',
			shape: 'square',
			sortable: true,
			playable: true
		});
		expect(MUSIC_TABS[3]).toMatchObject({
			labelKey: 'Genres',
			viewType: 'genres',
			shape: 'square',
			sortable: false,
			playable: false
		});
	});

	it('reprend exactement le menu de tri des albums de SortButton', () => {
		expect(ALBUMS_SORT_OPTIONS).toEqual([
			{ id: 'name', labelKey: 'Name', sortBy: ['SortName'] },
			{ id: 'random', labelKey: 'OptionRandom', sortBy: ['Random'] },
			{ id: 'albumArtist', labelKey: 'AlbumArtist', sortBy: ['AlbumArtist', 'SortName'] },
			{
				id: 'communityRating',
				labelKey: 'OptionCommunityRating',
				sortBy: ['CommunityRating', 'SortName']
			},
			{ id: 'criticRating', labelKey: 'OptionCriticRating', sortBy: ['CriticRating', 'SortName'] },
			{
				id: 'releaseDate',
				labelKey: 'OptionReleaseDate',
				sortBy: ['ProductionYear', 'PremiereDate', 'SortName']
			},
			{ id: 'dateAdded', labelKey: 'OptionDateAdded', sortBy: ['DateCreated', 'SortName'] }
		]);
	});

	it('reprend exactement le menu de tri des morceaux de SortButton', () => {
		expect(SONGS_SORT_OPTIONS).toEqual([
			{ id: 'trackName', labelKey: 'OptionTrackName', sortBy: ['Name'] },
			{ id: 'random', labelKey: 'OptionRandom', sortBy: ['Random'] },
			{ id: 'album', labelKey: 'Album', sortBy: ['Album', 'AlbumArtist', 'SortName'] },
			{ id: 'albumArtist', labelKey: 'AlbumArtist', sortBy: ['AlbumArtist', 'Album', 'SortName'] },
			{ id: 'artist', labelKey: 'Artist', sortBy: ['Artist', 'Album', 'SortName'] },
			{ id: 'dateAdded', labelKey: 'OptionDateAdded', sortBy: ['DateCreated', 'SortName'] },
			{ id: 'datePlayed', labelKey: 'OptionDatePlayed', sortBy: ['DatePlayed', 'SortName'] },
			{ id: 'playCount', labelKey: 'OptionPlayCount', sortBy: ['PlayCount', 'SortName'] },
			{
				id: 'releaseDate',
				labelKey: 'OptionReleaseDate',
				sortBy: ['ProductionYear', 'PremiereDate', 'AlbumArtist', 'Album', 'SortName']
			},
			{
				id: 'runtime',
				labelKey: 'Runtime',
				sortBy: ['Runtime', 'AlbumArtist', 'Album', 'SortName']
			}
		]);
	});

	it('résout le tri stocké sans inventer une option inconnue', () => {
		expect(musicSortOptions('albums')).toEqual(ALBUMS_SORT_OPTIONS);
		expect(musicSortOptions('songs')).toEqual(SONGS_SORT_OPTIONS);
		expect(musicSortOptions('genres')).toEqual([]);

		expect(resolveMusicSort('albums', { sortBy: ['DateCreated', 'SortName'], sortOrder: 'Descending' }))
			.toEqual({ sortBy: ['DateCreated', 'SortName'], sortOrder: 'Descending' });
		expect(resolveMusicSort('albums', { sortBy: ['Inconnu'], sortOrder: 'Ascending' })).toEqual({
			sortBy: ['SortName'],
			sortOrder: 'Ascending'
		});
	});
});

describe('modèle musique — requêtes de la référence', () => {
	it('albums : /Items récursif, MusicAlbum, page 100, images Primary + Backdrop', () => {
		const request = buildAlbumsRequest(
			USER_ID,
			{ sortBy: ['SortName'], sortOrder: 'Ascending' },
			100
		);

		expect(request).toEqual({
			userId: USER_ID,
			recursive: true,
			includeItemTypes: ['MusicAlbum'],
			fields: ['MediaSourceCount', 'PrimaryImageAspectRatio'],
			imageTypeLimit: 1,
			enableImageTypes: ['Primary', 'Backdrop'],
			sortBy: ['SortName'],
			sortOrder: ['Ascending'],
			limit: MUSIC_PAGE_SIZE,
			startIndex: 100
		});
		expect(request).not.toHaveProperty('parentId');
	});

	it('morceaux : /Items récursif, Audio, mêmes champs et tri transmis', () => {
		const request = buildSongsRequest(
			USER_ID,
			{ sortBy: ['Album', 'AlbumArtist', 'SortName'], sortOrder: 'Descending' },
			0,
			'library-1'
		);

		expect(request).toMatchObject({
			userId: USER_ID,
			parentId: 'library-1',
			recursive: true,
			includeItemTypes: ['Audio'],
			fields: ['MediaSourceCount', 'PrimaryImageAspectRatio'],
			imageTypeLimit: 1,
			enableImageTypes: ['Primary', 'Backdrop'],
			sortBy: ['Album', 'AlbumArtist', 'SortName'],
			sortOrder: ['Descending'],
			limit: MUSIC_PAGE_SIZE,
			startIndex: 0
		});
	});

	it('artistes d’albums : /Persons sans tri (l’API ne l’accepte pas), AlbumArtist', () => {
		const request = buildAlbumArtistsRequest(USER_ID, 100);

		expect(request).toEqual({
			userId: USER_ID,
			personTypes: ['AlbumArtist'],
			fields: ['MediaSourceCount', 'PrimaryImageAspectRatio'],
			enableImageTypes: ['Primary', 'Backdrop'],
			limit: MUSIC_PAGE_SIZE,
			startIndex: 100
		});
		expect(request).not.toHaveProperty('sortBy');
		expect(request).not.toHaveProperty('parentId');
	});

	it('genres : /Genres par pages de 10, tri SortName, total désactivé', () => {
		const request = buildGenresRequest(USER_ID, 10);

		expect(request).toEqual({
			userId: USER_ID,
			includeItemTypes: ['MusicAlbum'],
			sortBy: ['SortName'],
			sortOrder: ['Ascending'],
			enableTotalRecordCount: false,
			limit: GENRES_PAGE_SIZE,
			startIndex: 10
		});
		expect(request).not.toHaveProperty('parentId');
	});

	it('genres : albums aléatoires de chaque genre, 25 maximum, total désactivé', () => {
		const request = buildGenreAlbumsRequest(USER_ID, 'genre-1', 'library-1');

		expect(request).toEqual({
			userId: USER_ID,
			parentId: 'library-1',
			sortBy: ['Random'],
			sortOrder: ['Ascending'],
			includeItemTypes: ['MusicAlbum'],
			recursive: true,
			fields: ['PrimaryImageAspectRatio', 'MediaSourceCount'],
			imageTypeLimit: 1,
			enableImageTypes: ['Primary'],
			limit: 25,
			genreIds: ['genre-1'],
			enableTotalRecordCount: false
		});
	});
});

describe('PlaybackRequest — contrat de file pour le lecteur M3', () => {
	it('prépare la playlist d’IDs dans l’ordre des pistes de l’album', () => {
		const shuffled = [track('t3', 2, 1), track('t1', 1, 1), track('t2', 1, 2)];

		const request = albumPlaybackRequest(shuffled);

		expect(request).toEqual({
			source: 'album',
			itemIds: ['t1', 't2', 't3'],
			startIndex: 0,
			shuffle: false
		});
	});

	it('ignore les items sans Id et refuse une file vide', () => {
		expect(createPlaybackRequest([{ Name: 'sans id', Type: 'Audio' }], { source: 'songs' })).toBeNull();
		expect(
			createPlaybackRequest([track('t1', 1, 1), { Name: 'sans id', Type: 'Audio' }], {
				source: 'songs'
			})
		).toEqual({
			source: 'songs',
			itemIds: ['t1'],
			startIndex: 0,
			shuffle: false
		});
	});

	it('mélange la file de façon déterministe avec une source aléatoire injectée', () => {
		const request = createPlaybackRequest(
			[track('a', 1, 1), track('b', 1, 2), track('c', 1, 3)],
			{ source: 'songs', shuffle: true }
		)!;
		const shuffled = shufflePlaybackRequest(request, () => 0);

		expect(shuffled.itemIds).toEqual(['b', 'c', 'a']);
		expect(shuffled.shuffle).toBe(true);
		expect(shuffled.source).toBe('songs');
	});

	it('compare les pistes par disque, numéro puis nom', () => {
		expect(compareTracks(track('b', 1, 2, 'B'), track('a', 1, 1, 'A'))).toBeGreaterThan(0);
		expect(compareTracks(track('b', 2, 1, 'B'), track('a', 1, 9, 'A'))).toBeGreaterThan(0);
	});
});
