/**
 * Domaine « médiathèques » : dossiers proposés dans les accès, chaînes, et
 * administration (ajout, retrait, renommage, scan) des dossiers virtuels.
 */
import type {
	AddVirtualFolderDto,
	CollectionType,
	BaseItemDtoQueryResult,
	CollectionTypeOptions,
	ItemCounts,
	LibraryOptions,
	LibraryOptionsResultDto,
	VirtualFolderInfo
} from '@jellyfin/sdk/lib/generated-client/models';
import type { LibraryApiGetItemCountsRequest } from '@jellyfin/sdk/lib/generated-client/api/library-api';
import { MetadataRefreshMode } from '@jellyfin/sdk/lib/generated-client/models';
import type {
	LibraryApiGetLibraryOptionsInfoRequest,
	LibraryApiGetMediaFoldersRequest
} from '@jellyfin/sdk/lib/generated-client/api/library-api';
import type { ChannelApiGetChannelsRequest } from '@jellyfin/sdk/lib/generated-client/api/channel-api';
import type { ApiContext, ApiRequestOptions } from '../types.js';
import { encodeSegment } from '../types.js';

import { lazyImport } from '../lazy-sdk.js';

const channelApiSdk = lazyImport(() => import('@jellyfin/sdk/lib/utils/api/channel-api.js'));
const libraryApiSdk = lazyImport(() => import('@jellyfin/sdk/lib/utils/api/library-api.js'));
const libraryStructureApiSdk = lazyImport(
	() => import('@jellyfin/sdk/lib/utils/api/library-structure-api.js')
);

export interface AddVirtualFolderRequest {
	readonly name: string;
	readonly collectionType?: CollectionTypeOptions;
	readonly paths: readonly string[];
	readonly refreshLibrary: boolean;
	readonly options: AddVirtualFolderDto['LibraryOptions'];
}

export interface RemoveVirtualFolderRequest {
	readonly name: string;
	readonly refreshLibrary: boolean;
}

export interface RenameVirtualFolderRequest {
	readonly name: string;
	readonly newName: string;
	readonly refreshLibrary: boolean;
}

/** `POST /Library/VirtualFolders/LibraryOptions` — options complètes d'une médiathèque. */
export interface UpdateVirtualFolderOptionsRequest {
	readonly itemId: string;
	readonly options: LibraryOptions;
}

/** `POST` / `DELETE /Library/VirtualFolders/Paths` — arborescence des chemins. */
export interface MediaPathRequest {
	readonly name: string;
	readonly path: string;
	readonly refreshLibrary: boolean;
}

/**
 * Modes du dialogue d'actualisation de la référence (`refreshdialog`) :
 * `default` = nouveaux et fichiers modifiés, `missing` = métadonnées manquantes,
 * `all` = tout remplacer.
 */
export type LibraryScanMode = 'default' | 'missing' | 'all';

export interface LibraryScanOptions {
	readonly mode?: LibraryScanMode;
	/** Uniquement en mode `all`, comme la case « remplacer les images existantes ». */
	readonly replaceAllImages?: boolean;
}

export interface LibrariesDomain {
	/** `GET /Items/Counts` — compteurs d'éléments de l'accueil admin (issue 155). */
	getItemCounts(
		params?: LibraryApiGetItemCountsRequest,
		options?: ApiRequestOptions
	): Promise<ItemCounts>;
	/** `GET /Library/MediaFolders` — médiathèques proposées dans les accès. */
	getMediaFolders(
		params?: LibraryApiGetMediaFoldersRequest,
		options?: ApiRequestOptions
	): Promise<BaseItemDtoQueryResult>;
	/** `GET /Channels` — chaînes proposées dans les accès. */
	getChannels(
		params?: ChannelApiGetChannelsRequest,
		options?: ApiRequestOptions
	): Promise<BaseItemDtoQueryResult>;
	/** `GET /Library/VirtualFolders` — médiathèques configurées. */
	getVirtualFolders(options?: ApiRequestOptions): Promise<VirtualFolderInfo[]>;
	/** `GET /Libraries/AvailableOptions` — lecteurs, fournisseurs et types disponibles. */
	getLibraryOptionsInfo(
		collectionType?: CollectionTypeOptions,
		isNewLibrary?: boolean,
		options?: ApiRequestOptions
	): Promise<LibraryOptionsResultDto>;
	/** `POST /Library/VirtualFolders/LibraryOptions` — enregistre les options complètes. */
	updateVirtualFolderOptions(
		request: UpdateVirtualFolderOptionsRequest,
		options?: ApiRequestOptions
	): Promise<void>;
	/** `POST /Library/VirtualFolders/Paths` — ajoute un chemin à une médiathèque. */
	addMediaPath(request: MediaPathRequest, options?: ApiRequestOptions): Promise<void>;
	/** `DELETE /Library/VirtualFolders/Paths` — retire un chemin d'une médiathèque. */
	removeMediaPath(request: MediaPathRequest, options?: ApiRequestOptions): Promise<void>;
	/**
	 * `POST /Library/VirtualFolders` — ajoute une médiathèque.
	 * Paramètres en query (`name`, `collectionType`, `paths`, `refreshLibrary`)
	 * et options dans le corps (`LibraryOptions`), comme le SDK officiel.
	 */
	addVirtualFolder(request: AddVirtualFolderRequest, options?: ApiRequestOptions): Promise<void>;
	/** `DELETE /Library/VirtualFolders` — retire une médiathèque (le contenu disque reste). */
	removeVirtualFolder(
		request: RemoveVirtualFolderRequest,
		options?: ApiRequestOptions
	): Promise<void>;
	/** `POST /Library/VirtualFolders/Name` — renomme une médiathèque. */
	renameVirtualFolder(
		request: RenameVirtualFolderRequest,
		options?: ApiRequestOptions
	): Promise<void>;
	/**
	 * `POST /Items/{itemId}/Refresh` — scanne une médiathèque.
	 * Modes `Default` comme la boîte de dialogue de la référence (`refreshdialog`) ;
	 * `missing` et `all` passent en `FullRefresh` avec les mêmes drapeaux.
	 */
	scanLibrary(
		itemId: string,
		scan?: LibraryScanOptions,
		options?: ApiRequestOptions
	): Promise<void>;
}

export function createLibrariesDomain({ api, run }: ApiContext): LibrariesDomain {
	return {
		getItemCounts(params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Items/Counts',
					query: params,
					send: async (signal) =>
						(await libraryApiSdk()).getLibraryApi(api).getItemCounts(params, { signal })
				},
				requestOptions
			);
		},

		getMediaFolders(params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Library/MediaFolders',
					query: params,
					send: async (signal) =>
						(await libraryApiSdk()).getLibraryApi(api).getMediaFolders(params, { signal })
				},
				requestOptions
			);
		},

		getChannels(params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Channels',
					query: params,
					send: async (signal) =>
						(await channelApiSdk()).getChannelApi(api).getChannels(params, { signal })
				},
				requestOptions
			);
		},

		getVirtualFolders(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Library/VirtualFolders',
					send: async (signal) =>
						(await libraryStructureApiSdk())
							.getLibraryStructureApi(api)
							.getVirtualFolders({ signal })
				},
				requestOptions
			);
		},

		getLibraryOptionsInfo(collectionType, isNewLibrary = false, requestOptions) {
			const params = {
				// `mixed` n'est pas une valeur du type `CollectionType` du serveur :
				// il correspond à l'absence de filtre, comme le formulaire de la référence.
				libraryContentType:
					collectionType === 'mixed' ? undefined : (collectionType as CollectionType | undefined),
				isNewLibrary
			};

			return run(
				{
					method: 'GET',
					path: '/Libraries/AvailableOptions',
					query: params,
					send: async (signal) =>
						(await libraryApiSdk())
							.getLibraryApi(api)
							.getLibraryOptionsInfo(params as LibraryApiGetLibraryOptionsInfoRequest, { signal })
				},
				requestOptions
			);
		},

		updateVirtualFolderOptions(request, requestOptions) {
			const updateLibraryOptionsDto = {
				Id: request.itemId,
				LibraryOptions: request.options
			};

			return run(
				{
					method: 'POST',
					path: '/Library/VirtualFolders/LibraryOptions',
					send: async (signal) =>
						(await libraryStructureApiSdk())
							.getLibraryStructureApi(api)
							.updateLibraryOptions({ updateLibraryOptionsDto }, { signal })
				},
				requestOptions
			);
		},

		addMediaPath(request, requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/Library/VirtualFolders/Paths',
					query: { refreshLibrary: request.refreshLibrary },
					send: async (signal) =>
						(await libraryStructureApiSdk()).getLibraryStructureApi(api).addMediaPath(
							{
								mediaPathDto: { Name: request.name, Path: request.path },
								refreshLibrary: request.refreshLibrary
							},
							{ signal }
						)
				},
				requestOptions
			);
		},

		removeMediaPath(request, requestOptions) {
			const params = {
				name: request.name,
				path: request.path,
				refreshLibrary: request.refreshLibrary
			};

			return run(
				{
					method: 'DELETE',
					path: '/Library/VirtualFolders/Paths',
					query: params,
					send: async (signal) =>
						(await libraryStructureApiSdk())
							.getLibraryStructureApi(api)
							.removeMediaPath(params, { signal })
				},
				requestOptions
			);
		},

		addVirtualFolder(request, requestOptions) {
			const query = {
				name: request.name,
				collectionType: request.collectionType,
				paths: [...request.paths],
				refreshLibrary: request.refreshLibrary
			};

			return run(
				{
					method: 'POST',
					path: '/Library/VirtualFolders',
					query,
					send: async (signal) =>
						(await libraryStructureApiSdk()).getLibraryStructureApi(api).addVirtualFolder(
							{
								name: request.name,
								collectionType: request.collectionType,
								paths: [...request.paths],
								refreshLibrary: request.refreshLibrary,
								addVirtualFolderDto: { LibraryOptions: request.options }
							},
							{ signal }
						)
				},
				requestOptions
			);
		},

		removeVirtualFolder(request, requestOptions) {
			return run(
				{
					method: 'DELETE',
					path: '/Library/VirtualFolders',
					query: { name: request.name, refreshLibrary: request.refreshLibrary },
					send: async (signal) =>
						(await libraryStructureApiSdk())
							.getLibraryStructureApi(api)
							.removeVirtualFolder(
								{ name: request.name, refreshLibrary: request.refreshLibrary },
								{ signal }
							)
				},
				requestOptions
			);
		},

		renameVirtualFolder(request, requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/Library/VirtualFolders/Name',
					query: {
						name: request.name,
						newName: request.newName,
						refreshLibrary: request.refreshLibrary
					},
					send: async (signal) =>
						(await libraryStructureApiSdk()).getLibraryStructureApi(api).renameVirtualFolder(
							{
								name: request.name,
								newName: request.newName,
								refreshLibrary: request.refreshLibrary
							},
							{ signal }
						)
				},
				requestOptions
			);
		},

		scanLibrary(itemId, scan = {}, requestOptions) {
			const mode = scan.mode ?? 'default';
			const refreshMode =
				mode === 'default' ? MetadataRefreshMode.Default : MetadataRefreshMode.FullRefresh;
			const replaceAll =
				mode === 'default'
					? {}
					: {
							replaceAllMetadata: mode === 'all',
							replaceAllImages: mode === 'all' && scan.replaceAllImages === true
						};
			const params = {
				itemId,
				metadataRefreshMode: refreshMode,
				imageRefreshMode: refreshMode,
				...replaceAll
			};

			return run(
				{
					method: 'POST',
					path: `/Items/${encodeSegment(itemId)}/Refresh`,
					query: {
						metadataRefreshMode: refreshMode,
						imageRefreshMode: refreshMode,
						...replaceAll
					},
					send: async (signal) =>
						(await libraryApiSdk()).getLibraryApi(api).refreshItem(params, { signal })
				},
				requestOptions
			);
		}
	};
}

export type { CollectionTypeOptions, ItemCounts, VirtualFolderInfo };
export type { LibraryApiGetItemCountsRequest };
export type {
	EmbeddedSubtitleOptions,
	LibraryOptions,
	LibraryOptionsResultDto
} from '@jellyfin/sdk/lib/generated-client/models';
export type { LibraryApiGetMediaFoldersRequest } from '@jellyfin/sdk/lib/generated-client/api/library-api';
export type { ChannelApiGetChannelsRequest } from '@jellyfin/sdk/lib/generated-client/api/channel-api';
