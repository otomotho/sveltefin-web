/**
 * Domaine « médiathèques » : dossiers proposés dans les accès, chaînes, et
 * administration (ajout, retrait, renommage, scan) des dossiers virtuels.
 */
import type {
	AddVirtualFolderDto,
	BaseItemDtoQueryResult,
	CollectionTypeOptions,
	ItemCounts,
	VirtualFolderInfo
} from '@jellyfin/sdk/lib/generated-client/models';
import type { LibraryApiGetItemCountsRequest } from '@jellyfin/sdk/lib/generated-client/api/library-api';
import { MetadataRefreshMode } from '@jellyfin/sdk/lib/generated-client/models';
import type { LibraryApiGetMediaFoldersRequest } from '@jellyfin/sdk/lib/generated-client/api/library-api';
import type { ChannelApiGetChannelsRequest } from '@jellyfin/sdk/lib/generated-client/api/channel-api';
import {
	getChannelApi,
	getLibraryApi,
	getLibraryStructureApi
} from '@jellyfin/sdk/lib/utils/api/index.js';
import type { ApiContext, ApiRequestOptions } from '../types.js';
import { encodeSegment } from '../types.js';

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
	/**
	 * `POST /Library/VirtualFolders` — ajoute une médiathèque.
	 * Paramètres en query (`name`, `collectionType`, `paths`, `refreshLibrary`)
	 * et options dans le corps (`LibraryOptions`), comme le SDK officiel.
	 */
	addVirtualFolder(
		request: AddVirtualFolderRequest,
		options?: ApiRequestOptions
	): Promise<void>;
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
	 * Modes `Default` comme la boîte de dialogue de la référence (`refreshdialog`).
	 */
	scanLibrary(itemId: string, options?: ApiRequestOptions): Promise<void>;
}

export function createLibrariesDomain({ api, run }: ApiContext): LibrariesDomain {
	return {
		getItemCounts(params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Items/Counts',
					query: params,
					send: (signal) => getLibraryApi(api).getItemCounts(params, { signal })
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
					send: (signal) => getLibraryApi(api).getMediaFolders(params, { signal })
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
					send: (signal) => getChannelApi(api).getChannels(params, { signal })
				},
				requestOptions
			);
		},

		getVirtualFolders(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Library/VirtualFolders',
					send: (signal) => getLibraryStructureApi(api).getVirtualFolders({ signal })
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
					send: (signal) =>
						getLibraryStructureApi(api).addVirtualFolder(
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
					send: (signal) =>
						getLibraryStructureApi(api).removeVirtualFolder(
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
					send: (signal) =>
						getLibraryStructureApi(api).renameVirtualFolder(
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

		scanLibrary(itemId, requestOptions) {
			return run(
				{
					method: 'POST',
					path: `/Items/${encodeSegment(itemId)}/Refresh`,
					query: {
						metadataRefreshMode: MetadataRefreshMode.Default,
						imageRefreshMode: MetadataRefreshMode.Default
					},
					send: (signal) =>
						getLibraryApi(api).refreshItem(
							{
								itemId,
								metadataRefreshMode: MetadataRefreshMode.Default,
								imageRefreshMode: MetadataRefreshMode.Default
							},
							{ signal }
						)
				},
				requestOptions
			);
		}
	};
}

export type { CollectionTypeOptions, ItemCounts, VirtualFolderInfo };
export type { LibraryApiGetItemCountsRequest };
export type { LibraryApiGetMediaFoldersRequest } from '@jellyfin/sdk/lib/generated-client/api/library-api';
export type { ChannelApiGetChannelsRequest } from '@jellyfin/sdk/lib/generated-client/api/channel-api';
