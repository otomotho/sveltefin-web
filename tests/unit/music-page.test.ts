import { describe, expect, it, vi } from 'bun:test';
import { fireEvent, waitFor } from '@testing-library/svelte';
import { http, HttpResponse } from 'msw';

import { createJellyfinApiClient, type BaseItemDto } from '../../src/lib/api/index.js';
import MusicPage from '../../src/lib/music/MusicPage.svelte';
import type { PlaybackRequest } from '../../src/lib/music/playback.js';
import { createPrefsStore } from '../../src/lib/prefs/index.js';
import { memoryStorage } from '../helpers/memory-storage';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';
import { renderWithProviders } from '../helpers/render';

setupJellyfinApi();

const USER_ID = 'd0c5f3e7a1b24c6d8e0f2a4b6c8d0e1f';

function client() {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'music-token',
		deviceInfo: { id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', name: 'Bun test' },
		retry: { maxRetries: 0, delayMs: 0 }
	});
}

function album(index: number): BaseItemDto {
	return {
		Id: `album-${index}`,
		Name: `Album ${index}`,
		Type: 'MusicAlbum',
		MediaType: 'Audio',
		AlbumArtist: `Artiste ${index}`,
		ProductionYear: 2000 + index,
		ImageTags: { Primary: `album-tag-${index}` }
	};
}

function artist(index: number): BaseItemDto {
	return {
		Id: `artist-${index}`,
		Name: `Artiste ${index}`,
		Type: 'MusicArtist',
		ImageTags: { Primary: `artist-tag-${index}` }
	};
}

function song(index: number, albumIndex = 0): BaseItemDto {
	return {
		Id: `song-${index}`,
		Name: `Morceau ${index}`,
		Type: 'Audio',
		MediaType: 'Audio',
		AlbumId: `album-${albumIndex}`,
		Album: `Album ${albumIndex}`,
		AlbumArtist: `Artiste ${albumIndex}`,
		IndexNumber: index + 1,
		ParentIndexNumber: 1,
		RunTimeTicks: 1800000000,
		ImageTags: { Primary: `album-tag-${albumIndex}` }
	};
}

function genre(index: number): BaseItemDto {
	return { Id: `genre-${index}`, Name: `Genre ${index}`, Type: 'MusicGenre' };
}

function query(items: BaseItemDto[], total = items.length) {
	return { Items: items, TotalRecordCount: total, StartIndex: 0 };
}

interface Harness {
	readonly requests: URL[];
}

function harness(overrides: {
	albums?: BaseItemDto[];
	songs?: BaseItemDto[];
	artists?: BaseItemDto[];
	genres?: BaseItemDto[];
	genreAlbums?: BaseItemDto[];
	albumsError?: boolean;
}): Harness {
	const requests: URL[] = [];

	server.use(
		http.get(`${JELLYFIN_ORIGIN}/Items`, ({ request }) => {
			const url = new URL(request.url);
			requests.push(url);
			const includeTypes = url.searchParams.getAll('includeItemTypes').join(',');
			const genreIds = url.searchParams.getAll('genreIds');

			if (includeTypes === 'Audio') {
				const all = overrides.songs ?? [song(0)];
				const startIndex = Number(url.searchParams.get('startIndex') ?? '0');
				const limit = Number(url.searchParams.get('limit') ?? '100');
				return HttpResponse.json({
					Items: all.slice(startIndex, startIndex + limit),
					TotalRecordCount: all.length,
					StartIndex: startIndex
				});
			}

			if (genreIds.length > 0) {
				return HttpResponse.json(query(overrides.genreAlbums ?? [album(0)]));
			}

			if (overrides.albumsError) {
				return HttpResponse.json({ message: 'boom' }, { status: 500 });
			}

			return HttpResponse.json(query(overrides.albums ?? [album(0), album(1)]));
		}),
		http.get(`${JELLYFIN_ORIGIN}/Persons`, ({ request }) => {
			requests.push(new URL(request.url));
			return HttpResponse.json(query(overrides.artists ?? [artist(0), artist(1)]));
		}),
		http.get(`${JELLYFIN_ORIGIN}/Genres`, ({ request }) => {
			requests.push(new URL(request.url));
			return HttpResponse.json(query(overrides.genres ?? [genre(0), genre(1)]));
		})
	);

	return { requests };
}

function renderMusic(onPlaybackRequest?: (request: PlaybackRequest) => void) {
	const storage = memoryStorage();
	return renderWithProviders(MusicPage, {
		props: {
			client: client(),
			userId: USER_ID,
			prefs: createPrefsStore({ storage, userId: USER_ID }),
			storage,
			onPlaybackRequest
		}
	});
}

function lastFor(requests: URL[], pathname: string): URL {
	const matches = requests.filter((url) => url.pathname === pathname);
	return matches.at(-1)!;
}

describe('page musique — onglets et paramètres API', () => {
	it('ouvre Albums par défaut et construit la requête de la référence', async () => {
		const { requests } = harness({});
		const view = await renderMusic();

		expect(await view.findByRole('heading', { level: 1, name: 'Musiques' })).toBeInTheDocument();
		const albumsTab = view.getByRole('tab', { name: 'Albums' });
		expect(albumsTab).toHaveAttribute('aria-selected', 'true');

		const cards = await view.findAllByTestId('home-card');
		expect(cards).toHaveLength(2);
		expect(cards[0]).toHaveAttribute('href', '#/details?id=album-0');

		const request = requests[0]!;
		expect(request.searchParams.getAll('includeItemTypes')).toEqual(['MusicAlbum']);
		expect(request.searchParams.get('recursive')).toBe('true');
		expect(request.searchParams.getAll('fields')).toEqual([
			'MediaSourceCount',
			'PrimaryImageAspectRatio'
		]);
		expect(request.searchParams.getAll('enableImageTypes')).toEqual(['Primary', 'Backdrop']);
		expect(request.searchParams.getAll('sortBy')).toEqual(['SortName']);
		expect(request.searchParams.getAll('sortOrder')).toEqual(['Ascending']);
		expect(request.searchParams.get('limit')).toBe('100');
		expect(request.searchParams.get('startIndex')).toBe('0');
		expect(request.searchParams.get('userId')).toBe(USER_ID);
		expect(request.searchParams.get('parentId')).toBeNull();
	});

	it('Artistes d’albums interroge /Persons avec AlbumArtist et lie vers les détails', async () => {
		const { requests } = harness({});
		const view = await renderMusic();
		await view.findAllByTestId('home-card');

		await fireEvent.click(view.getByRole('tab', { name: /Artistes d.albums/ }));

		const cards = await view.findAllByTestId('home-card');
		expect(cards[0]).toHaveAttribute('href', '#/details?id=artist-0');
		const request = lastFor(requests, '/Persons');
		expect(request.searchParams.getAll('personTypes')).toEqual(['AlbumArtist']);
		expect(request.searchParams.get('userId')).toBe(USER_ID);
		expect(request.searchParams.getAll('fields')).toEqual([
			'MediaSourceCount',
			'PrimaryImageAspectRatio'
		]);
		expect(request.searchParams.getAll('enableImageTypes')).toEqual(['Primary', 'Backdrop']);
		expect(request.searchParams.get('limit')).toBe('100');
		expect(request.searchParams.get('startIndex')).toBe('0');
		expect(request.searchParams.get('sortBy')).toBeNull();
	});

	it('Morceaux interroge /Items Audio, liste les pistes et persiste le tri', async () => {
		const { requests } = harness({ songs: [song(0), song(1), song(2)] });
		const storage = memoryStorage();
		const view = await renderWithProviders(MusicPage, {
			props: {
				client: client(),
				userId: USER_ID,
				prefs: createPrefsStore({ storage, userId: USER_ID }),
				storage
			}
		});
		await view.findAllByTestId('home-card');

		await fireEvent.click(view.getByRole('tab', { name: 'Chansons' }));

		expect(await view.findAllByTestId('music-song')).toHaveLength(3);
		const request = lastFor(requests, '/Items');
		expect(request.searchParams.getAll('includeItemTypes')).toEqual(['Audio']);
		expect(request.searchParams.get('recursive')).toBe('true');
		expect(request.searchParams.get('limit')).toBe('100');

		await fireEvent.change(view.getByRole('combobox', { name: 'Trier' }), {
			target: { value: 'dateAdded' }
		});

		await waitFor(() =>
			expect(lastFor(requests, '/Items').searchParams.getAll('sortBy')).toEqual([
				'DateCreated',
				'SortName'
			])
		);
		expect(JSON.parse(storage.getItem('songs - null') ?? '{}')).toEqual({
			SortBy: ['DateCreated', 'SortName'],
			SortOrder: 'Ascending'
		});
	});

	it('Genres interroge /Genres puis les albums aléatoires de chaque genre', async () => {
		const { requests } = harness({ genreAlbums: [album(2)] });
		const view = await renderMusic();
		await view.findAllByTestId('home-card');

		await fireEvent.click(view.getByRole('tab', { name: 'Genres' }));

		expect(await view.findByRole('heading', { level: 2, name: 'Genre 0' })).toBeInTheDocument();
		expect(view.getByRole('heading', { level: 2, name: 'Genre 1' })).toBeInTheDocument();

		const genresRequest = lastFor(requests, '/Genres');
		expect(genresRequest.searchParams.getAll('includeItemTypes')).toEqual(['MusicAlbum']);
		expect(genresRequest.searchParams.getAll('sortBy')).toEqual(['SortName']);
		expect(genresRequest.searchParams.getAll('sortOrder')).toEqual(['Ascending']);
		expect(genresRequest.searchParams.get('enableTotalRecordCount')).toBe('false');
		expect(genresRequest.searchParams.get('limit')).toBe('10');
		expect(genresRequest.searchParams.get('startIndex')).toBe('0');

		await waitFor(() =>
			expect(requests.filter((url) => url.searchParams.getAll('genreIds').length > 0)).toHaveLength(
				2
			)
		);
		const genreRequests = requests.filter(
			(url) => url.searchParams.getAll('genreIds').length > 0
		);
		const rock = genreRequests.find((url) => url.searchParams.get('genreIds') === 'genre-0')!;
		expect(rock.searchParams.getAll('sortBy')).toEqual(['Random']);
		expect(rock.searchParams.get('recursive')).toBe('true');
		expect(rock.searchParams.get('limit')).toBe('25');
		expect(rock.searchParams.get('enableTotalRecordCount')).toBe('false');
	});

	it('pagine les morceaux avec le bouton Plus, sans doublon', async () => {
		const songs = Array.from({ length: 150 }, (_, index) => song(index));
		const { requests } = harness({ songs });
		const view = await renderMusic();
		await view.findAllByTestId('home-card');
		await fireEvent.click(view.getByRole('tab', { name: 'Chansons' }));
		await view.findAllByTestId('music-song');

		await fireEvent.click(view.getByRole('button', { name: 'Plus' }));

		await waitFor(() => expect(view.getAllByTestId('music-song')).toHaveLength(150));
		const starts = requests
			.filter((url) => url.searchParams.getAll('includeItemTypes').join(',') === 'Audio')
			.map((url) => url.searchParams.get('startIndex'));
		expect(starts).toEqual(['0', '100']);
		expect(new Set(view.getAllByTestId('music-song').map((row) => row.textContent)).size).toBe(150);
	});

	it('affiche l’état vide et l’erreur avec nouvelle tentative', async () => {
		harness({ albums: [] });
		const empty = await renderMusic();
		expect(
			await empty.findByRole('heading', {
				level: 2,
				name: "Aucun article n'est actuellement disponible."
			})
		).toBeInTheDocument();

		harness({ albumsError: true });
		const failed = await renderMusic();
		expect(await failed.findByRole('alert')).toBeInTheDocument();
	});

	it('Artistes et Genres ont aussi leurs états vides et d’erreur', async () => {
		harness({ artists: [], genres: [] });
		const view = await renderMusic();
		await view.findAllByTestId('home-card');

		await fireEvent.click(view.getByRole('tab', { name: /Artistes d.albums/ }));
		expect(
			await view.findByRole('heading', {
				level: 2,
				name: "Aucun article n'est actuellement disponible."
			})
		).toBeInTheDocument();

		await fireEvent.click(view.getByRole('tab', { name: 'Genres' }));
		expect(
			await view.findByRole('heading', {
				level: 2,
				name: /fournisseurs de métadonnées/i
			})
		).toBeInTheDocument();
	});

	it('une erreur de genres propose de réessayer', async () => {
		harness({});
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Genres`, () =>
				HttpResponse.json({ message: 'boom' }, { status: 500 })
			)
		);
		const view = await renderMusic();
		await view.findAllByTestId('home-card');

		await fireEvent.click(view.getByRole('tab', { name: 'Genres' }));

		expect(await view.findByRole('alert')).toBeInTheDocument();
	});
});

describe('page musique — préparation de la file', () => {
	it('Lire tout prépare les IDs des albums affichés', async () => {
		const onPlaybackRequest = vi.fn();
		harness({});
		const view = await renderMusic(onPlaybackRequest);
		await view.findAllByTestId('home-card');

		await fireEvent.click(view.getByRole('button', { name: 'Tout lire' }));

		expect(onPlaybackRequest).toHaveBeenCalledWith({
			source: 'library',
			itemIds: ['album-0', 'album-1'],
			startIndex: 0,
			shuffle: false
		});
		expect(await view.findByText(/File de lecture prête/)).toBeInTheDocument();
	});

	it('Aléatoire marque la file comme mélangée sans perdre d’ID', async () => {
		const onPlaybackRequest = vi.fn();
		harness({});
		const view = await renderMusic(onPlaybackRequest);
		await view.findAllByTestId('home-card');

		await fireEvent.click(view.getByRole('button', { name: 'Lecture aléatoire' }));

		const request = onPlaybackRequest.mock.calls[0]![0] as PlaybackRequest;
		expect(request.shuffle).toBe(true);
		expect(new Set(request.itemIds)).toEqual(new Set(['album-0', 'album-1']));
		expect(request.source).toBe('library');
	});

	it('dans Morceaux, la file contient les IDs des pistes', async () => {
		const onPlaybackRequest = vi.fn();
		harness({ songs: [song(0), song(1)] });
		const view = await renderMusic(onPlaybackRequest);
		await view.findAllByTestId('home-card');
		await fireEvent.click(view.getByRole('tab', { name: 'Chansons' }));
		await view.findAllByTestId('music-song');

		await fireEvent.click(view.getByRole('button', { name: 'Tout lire' }));

		expect(onPlaybackRequest).toHaveBeenCalledWith({
			source: 'songs',
			itemIds: ['song-0', 'song-1'],
			startIndex: 0,
			shuffle: false
		});
	});
});
