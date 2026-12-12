import { describe, expect, it } from 'bun:test';
import { fireEvent, waitFor } from '@testing-library/svelte';
import { http, HttpResponse } from 'msw';

import {
	createJellyfinApiClient,
	type BaseItemDto,
	type BaseItemDtoQueryResult,
	type JellyfinApiClient
} from '../../src/lib/api/index.js';
import DetailsPage from '../../src/lib/details/DetailsPage.svelte';
import MediaGridPage from '../../src/lib/media-grid/MediaGridPage.svelte';
import { createPrefsStore } from '../../src/lib/prefs/index.js';
import { makeItem } from '../factories';
import { memoryStorage } from '../helpers/memory-storage';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';
import { renderWithProviders } from '../helpers/render';

setupJellyfinApi();

const USER_ID = 'd0c5f3e7a1b24c6d8e0f2a4b6c8d0e1f';
const PLAYLIST_ID = 'playlist-1';
const OTHER_PLAYLIST_ID = 'playlist-2';

function client(): JellyfinApiClient {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'playlists-token',
		deviceInfo: { id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', name: 'Bun test' },
		retry: { maxRetries: 0, delayMs: 0 }
	});
}

function query(items: BaseItemDto[]): BaseItemDtoQueryResult {
	return { Items: items, TotalRecordCount: items.length, StartIndex: 0 };
}

const playlist: BaseItemDto = {
	...makeItem({
		Id: PLAYLIST_ID,
		Name: 'Soirée mixte',
		Type: 'Playlist',
		ChildCount: 3,
		CanDelete: true
	}),
	MediaType: undefined
};

function entries(): BaseItemDto[] {
	return [
		{ ...makeItem({ Id: 'movie-1', Name: 'Alpha', Type: 'Movie' }), PlaylistItemId: 'entry-a' },
		{ ...makeItem({ Id: 'movie-2', Name: 'Bravo', Type: 'Movie' }), PlaylistItemId: 'entry-b' },
		{ ...makeItem({ Id: 'movie-3', Name: 'Charlie', Type: 'Movie' }), PlaylistItemId: 'entry-c' }
	];
}

interface PlaylistServer {
	items: BaseItemDto[];
	moves: string[];
	removals: string[];
	updates: string[];
	deleted: boolean;
	canEdit?: boolean;
	failMove?: boolean;
}

function servePlaylist(state: PlaylistServer): void {
	server.use(
		http.get(`${JELLYFIN_ORIGIN}/Items/${PLAYLIST_ID}`, () => HttpResponse.json(playlist)),
		http.get(`${JELLYFIN_ORIGIN}/Playlists/${PLAYLIST_ID}/Items`, () =>
			HttpResponse.json(query(state.items))
		),
		http.get(`${JELLYFIN_ORIGIN}/Playlists/${PLAYLIST_ID}/Users/${USER_ID}`, () =>
			HttpResponse.json({ UserId: USER_ID, CanEdit: state.canEdit ?? true })
		),
		http.post(
			`${JELLYFIN_ORIGIN}/Playlists/${PLAYLIST_ID}/Items/:entryId/Move/:newIndex`,
			({ params }) => {
				state.moves.push(`${params.entryId}->${params.newIndex}`);
				if (state.failMove) {
					return HttpResponse.json({ message: 'boom' }, { status: 500 });
				}
				const from = state.items.findIndex((item) => item.PlaylistItemId === params.entryId);
				const [moved] = state.items.splice(from, 1);
				state.items.splice(Number(params.newIndex), 0, moved!);
				return new HttpResponse(null, { status: 204 });
			}
		),
		http.delete(`${JELLYFIN_ORIGIN}/Playlists/${PLAYLIST_ID}/Items`, ({ request }) => {
			const entryIds = new URL(request.url).searchParams.getAll('entryIds');
			state.removals.push(entryIds.join(','));
			state.items = state.items.filter((item) => !entryIds.includes(item.PlaylistItemId ?? ''));
			return new HttpResponse(null, { status: 204 });
		}),
		http.post(`${JELLYFIN_ORIGIN}/Playlists/${PLAYLIST_ID}`, async ({ request }) => {
			const body = (await request.json()) as { Name?: string; IsPublic?: boolean };
			state.updates.push(`${body.Name ?? ''}|${String(body.IsPublic)}`);
			return new HttpResponse(null, { status: 204 });
		}),
		http.delete(`${JELLYFIN_ORIGIN}/Items/${PLAYLIST_ID}`, () => {
			state.deleted = true;
			return new HttpResponse(null, { status: 204 });
		})
	);
}

async function renderPlaylist(state: PlaylistServer) {
	servePlaylist(state);
	return renderWithProviders(DetailsPage, {
		props: { itemId: PLAYLIST_ID, client: client(), userId: USER_ID }
	});
}

function rowNames(view: Awaited<ReturnType<typeof renderPlaylist>>): string[] {
	return view.getAllByTestId('playlist-item').map((row) => row.textContent ?? '');
}

describe('page détails — édition de playlist', () => {
	it('affiche les commandes d’édition quand CanEdit est accordé', async () => {
		const state: PlaylistServer = {
			items: entries(),
			moves: [],
			removals: [],
			updates: [],
			deleted: false
		};
		const view = await renderPlaylist(state);

		expect(await view.findByTestId('details-edit-playlist')).toBeInTheDocument();
		expect(view.getByTestId('details-delete-playlist')).toBeInTheDocument();
		expect(view.getAllByTestId('playlist-drag-handle')).toHaveLength(3);
	});

	it('masque les commandes d’édition sans CanEdit', async () => {
		const state: PlaylistServer = {
			items: entries(),
			moves: [],
			removals: [],
			updates: [],
			deleted: false,
			canEdit: false
		};
		const view = await renderPlaylist(state);

		await view.findAllByTestId('playlist-item');
		expect(view.queryByTestId('details-edit-playlist')).toBeNull();
		expect(view.queryByTestId('details-delete-playlist')).toBeNull();
		expect(view.queryByTestId('playlist-remove')).toBeNull();
	});

	it('monte une ligne avec le PlaylistItemId du serveur (repli clavier)', async () => {
		const state: PlaylistServer = {
			items: entries(),
			moves: [],
			removals: [],
			updates: [],
			deleted: false
		};
		const view = await renderPlaylist(state);

		await view.findAllByTestId('playlist-item');
		await fireEvent.click(view.getByRole('button', { name: 'Monter : Charlie' }));

		await waitFor(() => expect(state.moves).toEqual(['entry-c->1']));
		const names = rowNames(view);
		expect(names[0]).toContain('Alpha');
		expect(names[1]).toContain('Charlie');
	});

	it('annule un réordonnancement refusé et affiche un message', async () => {
		const state: PlaylistServer = {
			items: entries(),
			moves: [],
			removals: [],
			updates: [],
			deleted: false,
			failMove: true
		};
		const view = await renderPlaylist(state);

		await view.findAllByTestId('playlist-item');
		await fireEvent.click(view.getByRole('button', { name: 'Monter : Charlie' }));

		await waitFor(() => expect(state.moves).toEqual(['entry-c->1']));
		const names = rowNames(view);
		expect(names[0]).toContain('Alpha');
		expect(names[2]).toContain('Charlie');
		expect(await view.findByTestId('playlist-order-error')).toHaveTextContent(
			'Le nouvel ordre n’a pas pu être enregistré'
		);
	});

	it('retire une ligne par son identifiant d’entrée', async () => {
		const state: PlaylistServer = {
			items: entries(),
			moves: [],
			removals: [],
			updates: [],
			deleted: false
		};
		const view = await renderPlaylist(state);

		await view.findAllByTestId('playlist-item');
		await fireEvent.click(
			view.getAllByRole('button', { name: 'Supprimer de la liste de lecture : Bravo' })[0]!
		);

		await waitFor(() => expect(state.removals).toEqual(['entry-b']));
		expect(rowNames(view).join(' ')).not.toContain('Bravo');
	});

	it('renomme la playlist via le dialogue prérempli', async () => {
		const state: PlaylistServer = {
			items: entries(),
			moves: [],
			removals: [],
			updates: [],
			deleted: false
		};
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Playlists/${PLAYLIST_ID}`, () =>
				HttpResponse.json({ OpenAccess: true, Shares: [], ItemIds: [] })
			)
		);
		const view = await renderPlaylist(state);

		await fireEvent.click(await view.findByTestId('details-edit-playlist'));
		const name = (await view.findByTestId('playlist-name')) as HTMLInputElement;
		expect(name.value).toBe('Soirée mixte');
		expect((view.getByRole('checkbox') as HTMLInputElement).checked).toBe(true);

		await fireEvent.input(name, { target: { value: 'Jazz du soir' } });
		await fireEvent.click(view.getByTestId('playlist-save'));

		await waitFor(() => expect(state.updates).toEqual(['Jazz du soir|true']));
		expect(
			await view.findByRole('heading', { level: 1, name: 'Jazz du soir' })
		).toBeInTheDocument();
	});

	it('supprime la playlist après confirmation et revient à la liste', async () => {
		const state: PlaylistServer = {
			items: entries(),
			moves: [],
			removals: [],
			updates: [],
			deleted: false
		};
		const view = await renderPlaylist(state);
		window.location.hash = '#/details?id=playlist-1';

		await fireEvent.click(await view.findByTestId('details-delete-playlist'));
		await fireEvent.click(view.getByTestId('confirm-delete'));

		await waitFor(() => expect(state.deleted).toBe(true));
		expect(window.location.hash).toBe('#/playlists');
	});
});

describe('page détails — ajout d’un média à une playlist', () => {
	it('ajoute un item isolé à une playlist modifiable en une requête', async () => {
		const movie: BaseItemDto = makeItem({ Id: 'movie-42', Name: 'Seul', Type: 'Movie' });
		const posts: string[] = [];
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items/movie-42`, () => HttpResponse.json(movie)),
			http.get(`${JELLYFIN_ORIGIN}/Items`, ({ request }) => {
				const url = new URL(request.url);
				if (url.searchParams.getAll('includeItemTypes').includes('Playlist')) {
					return HttpResponse.json(query([{ ...playlist, Id: OTHER_PLAYLIST_ID, Name: 'Jazz' }]));
				}
				return HttpResponse.json(query([]));
			}),
			http.get(`${JELLYFIN_ORIGIN}/Playlists/${OTHER_PLAYLIST_ID}/Users/${USER_ID}`, () =>
				HttpResponse.json({ UserId: USER_ID, CanEdit: true })
			),
			http.post(`${JELLYFIN_ORIGIN}/Playlists/${OTHER_PLAYLIST_ID}/Items`, ({ request }) => {
				const url = new URL(request.url);
				posts.push(url.searchParams.getAll('ids').join(','));
				return new HttpResponse(null, { status: 204 });
			})
		);

		const view = await renderWithProviders(DetailsPage, {
			props: { itemId: 'movie-42', client: client(), userId: USER_ID }
		});

		await fireEvent.click(await view.findByTestId('details-more'));
		await fireEvent.click(await view.findByTestId('details-add-to-playlist'));
		const select = (await view.findByTestId('add-to-playlist-select')) as HTMLSelectElement;
		await fireEvent.change(select, { target: { value: OTHER_PLAYLIST_ID } });
		await fireEvent.click(view.getByTestId('add-to-playlist-submit'));

		await waitFor(() => expect(posts).toEqual(['movie-42']));
	});
});

describe('grille — sélection multiple → ajout en un seul lot', () => {
	it('envoie une seule requête avec tous les ids sélectionnés', async () => {
		const items = [
			makeItem({ Id: 'm-1', Name: 'Un', Type: 'Movie' }),
			makeItem({ Id: 'm-2', Name: 'Deux', Type: 'Movie' }),
			makeItem({ Id: 'm-3', Name: 'Trois', Type: 'Movie' })
		];
		const batches: string[] = [];
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items`, ({ request }) => {
				const url = new URL(request.url);
				if (url.searchParams.getAll('includeItemTypes').includes('Playlist')) {
					return HttpResponse.json(query([{ ...playlist, Id: PLAYLIST_ID, Name: 'Jazz' }]));
				}
				return HttpResponse.json(query(items));
			}),
			http.get(`${JELLYFIN_ORIGIN}/Playlists/${PLAYLIST_ID}/Users/${USER_ID}`, () =>
				HttpResponse.json({ UserId: USER_ID, CanEdit: true })
			),
			http.get(`${JELLYFIN_ORIGIN}/Playlists/${PLAYLIST_ID}`, () =>
				HttpResponse.json({ OpenAccess: false, Shares: [], ItemIds: [] })
			),
			http.post(`${JELLYFIN_ORIGIN}/Playlists/${PLAYLIST_ID}/Items`, ({ request }) => {
				const ids = new URL(request.url).searchParams.getAll('ids');
				batches.push(ids.join(','));
				return new HttpResponse(null, { status: 204 });
			})
		);

		const storage = memoryStorage();
		const view = await renderWithProviders(MediaGridPage, {
			props: {
				routeId: 'movies',
				client: client(),
				userId: USER_ID,
				prefs: createPrefsStore({ storage, userId: USER_ID }),
				storage
			}
		});

		await view.findAllByTestId('media-grid-item');
		await fireEvent.click(view.getByTestId('select-mode-toggle'));
		const boxes = await view.findAllByTestId('media-grid-checkbox');
		await fireEvent.click(boxes[0]!);
		await fireEvent.click(boxes[1]!);

		await fireEvent.click(view.getByTestId('bulk-add-to-playlist'));
		const select = (await view.findByTestId('add-to-playlist-select')) as HTMLSelectElement;
		await fireEvent.change(select, { target: { value: PLAYLIST_ID } });
		await fireEvent.click(view.getByTestId('add-to-playlist-submit'));

		await waitFor(() => expect(batches).toEqual(['m-1,m-2']));
	});
});
