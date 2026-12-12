/**
 * Domaine « édition de playlists » : création, mise à jour, partage, ajout,
 * retrait et réordonnancement.
 *
 * Les lectures (`getPlaylists`, `getPlaylistItems`) restent dans le domaine
 * `collections` ; ce module ne porte que les écritures et les deux lectures de
 * l'éditeur (visibilité/partages et permissions de l'utilisateur courant).
 *
 * Tous les identifiants d'entrée (`PlaylistItemId`) sont ceux rendus par le
 * serveur : la référence les utilise pour `removeItemFromPlaylist` et
 * `moveItem`, jamais un index local.
 */
import type {
	CreatePlaylistDto,
	MediaType,
	PlaylistCreationResult,
	PlaylistDto,
	PlaylistUserPermissions,
	UpdatePlaylistDto
} from '@jellyfin/sdk/lib/generated-client/models';
import type { ApiContext, ApiRequestOptions } from '../types.js';
import { encodeSegment } from '../types.js';

import { lazyImport } from '../lazy-sdk.js';

const libraryApiSdk = lazyImport(() => import('@jellyfin/sdk/lib/utils/api/library-api.js'));
const playlistApiSdk = lazyImport(() => import('@jellyfin/sdk/lib/utils/api/playlist-api.js'));

export interface CreatePlaylistInput {
	readonly name: string;
	/** Items à ajouter à la création ; un lot, jamais un appel par item. */
	readonly itemIds?: readonly string[];
	readonly userId?: string;
	readonly isPublic?: boolean;
	readonly users?: readonly PlaylistUserPermissions[];
	readonly mediaType?: MediaType;
}

export interface UpdatePlaylistInput {
	readonly name?: string;
	readonly itemIds?: readonly string[];
	readonly isPublic?: boolean;
	/** Partages `{ UserId, CanEdit }` ; absent, les partages ne changent pas. */
	readonly users?: readonly PlaylistUserPermissions[];
}

export interface AddToPlaylistOptions extends ApiRequestOptions {
	readonly userId?: string;
	/** Position d'insertion (0 = en tête) ; absente, le serveur ajoute à la fin. */
	readonly position?: number;
}

export interface PlaylistsDomain {
	/** `POST /Playlists` — le nom est requis ; `Ids` vide est omis. */
	createPlaylist(
		input: CreatePlaylistInput,
		options?: ApiRequestOptions
	): Promise<PlaylistCreationResult>;
	/** `GET /Playlists/{id}` — visibilité et partages. */
	getPlaylist(playlistId: string, options?: ApiRequestOptions): Promise<PlaylistDto>;
	/**
	 * `GET /Playlists/{id}/Users/{userId}` — permissions de l'utilisateur.
	 * Un 404 signifie « pas d'accès » ; l'appelant décide du repli.
	 */
	getPlaylistUser(
		playlistId: string,
		userId: string,
		options?: ApiRequestOptions
	): Promise<PlaylistUserPermissions>;
	/** `POST /Playlists/{id}` — nom, visibilité et partages. */
	updatePlaylist(
		playlistId: string,
		input: UpdatePlaylistInput,
		options?: ApiRequestOptions
	): Promise<void>;
	/** `DELETE /Items/{id}` — supprime la playlist (même endpoint que la référence). */
	deletePlaylist(playlistId: string, options?: ApiRequestOptions): Promise<void>;
	/** `POST /Playlists/{id}/Items?ids=…` — un seul appel pour tout un lot. */
	addToPlaylist(
		playlistId: string,
		ids: readonly string[],
		options?: AddToPlaylistOptions
	): Promise<void>;
	/** `DELETE /Playlists/{id}/Items?entryIds=…` — ids d'entrée du serveur. */
	removeFromPlaylist(
		playlistId: string,
		entryIds: readonly string[],
		options?: ApiRequestOptions
	): Promise<void>;
	/**
	 * `POST /Playlists/{id}/Items/{entryId}/Move/{newIndex}` — `entryId` est le
	 * `PlaylistItemId` d'une ligne, `newIndex` l'index cible dans la playlist.
	 */
	movePlaylistItem(
		playlistId: string,
		playlistItemId: string,
		newIndex: number,
		options?: ApiRequestOptions
	): Promise<void>;
}

export function createPlaylistsDomain({ api, run }: ApiContext): PlaylistsDomain {
	return {
		createPlaylist(input, requestOptions) {
			const dto: CreatePlaylistDto = {
				Name: input.name,
				IsPublic: input.isPublic ?? false,
				...(input.itemIds && input.itemIds.length > 0 ? { Ids: [...input.itemIds] } : {}),
				...(input.userId ? { UserId: input.userId } : {}),
				...(input.users ? { Users: [...input.users] } : {}),
				...(input.mediaType ? { MediaType: input.mediaType } : {})
			};

			return run(
				{
					method: 'POST',
					path: '/Playlists',
					send: async (signal) =>
						(await playlistApiSdk())
							.getPlaylistApi(api)
							.createPlaylist({ createPlaylistDto: dto }, { signal })
				},
				requestOptions
			);
		},

		getPlaylist(playlistId, requestOptions) {
			return run(
				{
					method: 'GET',
					path: `/Playlists/${encodeSegment(playlistId)}`,
					send: async (signal) =>
						(await playlistApiSdk()).getPlaylistApi(api).getPlaylist({ playlistId }, { signal })
				},
				requestOptions
			);
		},

		getPlaylistUser(playlistId, userId, requestOptions) {
			return run(
				{
					method: 'GET',
					path: `/Playlists/${encodeSegment(playlistId)}/Users/${encodeSegment(userId)}`,
					send: async (signal) =>
						(await playlistApiSdk())
							.getPlaylistApi(api)
							.getPlaylistUser({ playlistId, userId }, { signal })
				},
				requestOptions
			);
		},

		updatePlaylist(playlistId, input, requestOptions) {
			const dto: UpdatePlaylistDto = {
				...(input.name !== undefined ? { Name: input.name } : {}),
				...(input.itemIds ? { Ids: [...input.itemIds] } : {}),
				...(input.isPublic !== undefined ? { IsPublic: input.isPublic } : {}),
				...(input.users ? { Users: [...input.users] } : {})
			};

			return run(
				{
					method: 'POST',
					path: `/Playlists/${encodeSegment(playlistId)}`,
					send: async (signal) =>
						(await playlistApiSdk())
							.getPlaylistApi(api)
							.updatePlaylist({ playlistId, updatePlaylistDto: dto }, { signal })
				},
				requestOptions
			);
		},

		deletePlaylist(playlistId, requestOptions) {
			return run(
				{
					method: 'DELETE',
					path: `/Items/${encodeSegment(playlistId)}`,
					send: async (signal) =>
						(await libraryApiSdk())
							.getLibraryApi(api)
							.deleteItem({ itemId: playlistId }, { signal })
				},
				requestOptions
			);
		},

		addToPlaylist(playlistId, ids, addOptions) {
			const request = {
				playlistId,
				ids: [...ids],
				...(addOptions?.userId ? { userId: addOptions.userId } : {}),
				...(addOptions?.position !== undefined ? { position: addOptions.position } : {})
			};

			return run(
				{
					method: 'POST',
					path: `/Playlists/${encodeSegment(playlistId)}/Items`,
					query: { ids: [...ids], userId: addOptions?.userId, position: addOptions?.position },
					send: async (signal) =>
						(await playlistApiSdk()).getPlaylistApi(api).addItemToPlaylist(request, { signal })
				},
				addOptions
			);
		},

		removeFromPlaylist(playlistId, entryIds, requestOptions) {
			return run(
				{
					method: 'DELETE',
					path: `/Playlists/${encodeSegment(playlistId)}/Items`,
					query: { entryIds: [...entryIds] },
					send: async (signal) =>
						(await playlistApiSdk())
							.getPlaylistApi(api)
							.removeItemFromPlaylist({ playlistId, entryIds: [...entryIds] }, { signal })
				},
				requestOptions
			);
		},

		movePlaylistItem(playlistId, playlistItemId, newIndex, requestOptions) {
			return run(
				{
					method: 'POST',
					path: `/Playlists/${encodeSegment(playlistId)}/Items/${encodeSegment(playlistItemId)}/Move/${newIndex}`,
					send: async (signal) =>
						(await playlistApiSdk())
							.getPlaylistApi(api)
							.moveItem({ playlistId, itemId: playlistItemId, newIndex }, { signal })
				},
				requestOptions
			);
		}
	};
}

export type {
	PlaylistCreationResult,
	PlaylistDto,
	PlaylistUserPermissions
} from '@jellyfin/sdk/lib/generated-client/models';
