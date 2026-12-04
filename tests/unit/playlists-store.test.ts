import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import {
	createJellyfinApiClient,
	type BaseItemDto,
	type JellyfinApiClient
} from '../../src/lib/api/index.js';
import { createDetailsStore, type DetailsStore } from '../../src/lib/details/store.svelte.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const USER_ID = 'd0c5f3e7a1b24c6d8e0f2a4b6c8d0e1f';
const PLAYLIST_ID = 'playlist-1';

const playlist: BaseItemDto = {
	Id: PLAYLIST_ID,
	Name: 'Soirée mixte',
	Type: 'Playlist',
	CanDelete: true,
	ChildCount: 3
};

function item(id: string, entry: string, name: string): BaseItemDto {
	return { Id: id, PlaylistItemId: entry, Name: name, Type: 'Movie', MediaType: 'Video' };
}

interface ServerState {
	items: BaseItemDto[];
	canEdit: boolean;
	requests: string[];
	deleted: boolean;
}

function serveClient(
	state: ServerState,
	options: { failMove?: boolean; failRemove?: boolean } = {}
): JellyfinApiClient {
	server.use(
		http.get(`${JELLYFIN_ORIGIN}/Items/${PLAYLIST_ID}`, () => HttpResponse.json(playlist)),
		http.get(`${JELLYFIN_ORIGIN}/Playlists/${PLAYLIST_ID}/Items`, () => {
			state.requests.push('GET items');
			return HttpResponse.json({
				Items: state.items.map((entry) => ({ ...entry })),
				TotalRecordCount: state.items.length,
				StartIndex: 0
			});
		}),
		http.get(`${JELLYFIN_ORIGIN}/Playlists/${PLAYLIST_ID}/Users/${USER_ID}`, () =>
			HttpResponse.json({ UserId: USER_ID, CanEdit: state.canEdit })
		),
		http.post(
			`${JELLYFIN_ORIGIN}/Playlists/${PLAYLIST_ID}/Items/:entryId/Move/:newIndex`,
			({ params }) => {
				const entryId = String(params.entryId);
				const newIndex = Number(params.newIndex);
				state.requests.push(`MOVE ${entryId} ${newIndex}`);
				if (options.failMove) {
					return HttpResponse.json({ message: 'boom' }, { status: 500 });
				}

				const from = state.items.findIndex((entry) => entry.PlaylistItemId === entryId);
				if (from < 0) return HttpResponse.json({ message: 'missing' }, { status: 404 });
				const [moved] = state.items.splice(from, 1);
				state.items.splice(newIndex, 0, moved!);
				return new HttpResponse(null, { status: 204 });
			}
		),
		http.delete(`${JELLYFIN_ORIGIN}/Playlists/${PLAYLIST_ID}/Items`, ({ request }) => {
			const entryIds = new URL(request.url).searchParams.getAll('entryIds');
			state.requests.push(`REMOVE ${entryIds.join(',')}`);
			if (options.failRemove) {
				return HttpResponse.json({ message: 'boom' }, { status: 500 });
			}

			state.items = state.items.filter((entry) => !entryIds.includes(entry.PlaylistItemId ?? ''));
			return new HttpResponse(null, { status: 204 });
		}),
		http.post(`${JELLYFIN_ORIGIN}/Playlists/${PLAYLIST_ID}`, async ({ request }) => {
			const body = (await request.json()) as { Name?: string; IsPublic?: boolean };
			state.requests.push(`UPDATE ${body.Name} ${String(body.IsPublic)}`);
			if (body.Name) playlist.Name = body.Name;
			return new HttpResponse(null, { status: 204 });
		}),
		http.delete(`${JELLYFIN_ORIGIN}/Items/${PLAYLIST_ID}`, () => {
			state.requests.push('DELETE playlist');
			state.deleted = true;
			return new HttpResponse(null, { status: 204 });
		})
	);

	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'playlists-token',
		deviceInfo: { id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', name: 'Bun test' },
		retry: { maxRetries: 0, delayMs: 0 }
	});
}

function initialState(overrides: Partial<ServerState> = {}): ServerState {
	return {
		items: [
			item('movie-1', 'entry-a', 'Alpha'),
			item('movie-2', 'entry-b', 'Bravo'),
			item('movie-3', 'entry-c', 'Charlie')
		],
		canEdit: true,
		requests: [],
		deleted: false,
		...overrides
	};
}

async function loadedStore(
	state: ServerState,
	options: { failMove?: boolean; failRemove?: boolean } = {}
): Promise<DetailsStore> {
	const store = createDetailsStore({
		client: serveClient(state, options),
		userId: USER_ID,
		itemId: PLAYLIST_ID
	});
	await store.load();
	return store;
}

function playlistItems(store: DetailsStore): readonly BaseItemDto[] {
	return store.sections.find((section) => section.spec.kind === 'playlistItems')?.items ?? [];
}

function entryOrder(store: DetailsStore): string[] {
	return playlistItems(store).map((entry) => entry.PlaylistItemId ?? '');
}

describe('store détails — édition de playlist', () => {
	it('charge les permissions d’édition de la playlist', async () => {
		const state = initialState();
		const store = await loadedStore(state);

		expect(store.playlistCanEdit).toBe(true);
	});

	it('sans permission, l’édition est refusée par le store', async () => {
		const state = initialState({ canEdit: false });
		const store = await loadedStore(state);

		expect(store.playlistCanEdit).toBe(false);
		await store.movePlaylistItem('entry-a', 2);
		expect(entryOrder(store)).toEqual(['entry-a', 'entry-b', 'entry-c']);
		expect(state.requests).not.toContain('MOVE entry-a 2');
	});

	it('réordonne de façon optimiste avec l’id d’entrée, puis relit le même ordre', async () => {
		const state = initialState();
		const store = await loadedStore(state);

		await store.movePlaylistItem('entry-c', 0);

		expect(entryOrder(store)).toEqual(['entry-c', 'entry-a', 'entry-b']);
		expect(state.requests).toContain('MOVE entry-c 0');

		// Rechargement : aucune perte d'ordre, le serveur fait foi.
		await store.retrySection(
			store.sections.find((section) => section.spec.kind === 'playlistItems')!.key
		);
		expect(entryOrder(store)).toEqual(['entry-c', 'entry-a', 'entry-b']);
	});

	it('un réordonnancement refusé est annulé proprement avec un message', async () => {
		const state = initialState();
		const store = await loadedStore(state, { failMove: true });

		await store.movePlaylistItem('entry-c', 0);

		expect(entryOrder(store)).toEqual(['entry-a', 'entry-b', 'entry-c']);
		expect(store.playlistOrderError).toBe(true);
	});

	it('retire une ligne par son PlaylistItemId et restaure sa place en cas d’échec', async () => {
		const state = initialState();
		const store = await loadedStore(state, { failRemove: true });

		await store.removePlaylistItem('entry-b');

		expect(entryOrder(store)).toEqual(['entry-a', 'entry-b', 'entry-c']);
		expect(state.requests).toContain('REMOVE entry-b');
		expect(store.playlistOrderError).toBe(true);

		state.requests.length = 0;
		const okState = initialState();
		const okStore = await loadedStore(okState);
		await okStore.removePlaylistItem('entry-b');
		expect(entryOrder(okStore)).toEqual(['entry-a', 'entry-c']);
	});

	it('distingue deux lignes du même item par leur identifiant d’entrée', async () => {
		const state = initialState({
			items: [
				item('movie-1', 'entry-a', 'Alpha'),
				item('movie-1', 'entry-b', 'Alpha (bis)'),
				item('movie-2', 'entry-c', 'Bravo')
			]
		});
		const store = await loadedStore(state);

		await store.movePlaylistItem('entry-b', 0);

		expect(entryOrder(store)).toEqual(['entry-b', 'entry-a', 'entry-c']);
		expect(state.requests).toContain('MOVE entry-b 0');
	});

	it('met à jour nom et visibilité, et reflète le nom dans la page', async () => {
		const state = initialState();
		const store = await loadedStore(state);

		await store.updatePlaylistDetails({ name: 'Jazz du soir', isPublic: true });

		expect(state.requests).toContain('UPDATE Jazz du soir true');
		expect(store.item?.Name).toBe('Jazz du soir');
	});

	it('refuse un nom vide sans appeler le serveur', async () => {
		const state = initialState();
		const store = await loadedStore(state);

		await store.updatePlaylistDetails({ name: '   ' });

		expect(state.requests.some((request) => request.startsWith('UPDATE'))).toBe(false);
		expect(store.playlistOrderError).toBe(false);
	});

	it('supprime la playlist et expose l’état supprimé', async () => {
		const state = initialState();
		const store = await loadedStore(state);

		await store.deletePlaylist();

		expect(state.requests).toContain('DELETE playlist');
		expect(store.playlistDeleted).toBe(true);
	});
});
