/**
 * Requête de la vue liste générique (`#/list`).
 *
 * Calquée sur `getItems` de `src/apps/legacy/controllers/list.js` :
 *
 * - avec un dossier (`parentId`) : enfants directs (`Recursive: false`) ;
 * - avec un type (`?type=Movie`) : tout le catalogue de ce type (`Recursive: true`) ;
 * - sans l'un ni l'autre : tout le catalogue (`Recursive: true`).
 *
 * `Path` n'est jamais demandé : l'écran ne doit exposer aucun chemin absolu
 * serveur, même quand le serveur le renvoie par défaut.
 */
import type {
	BaseItemKind,
	ItemFields,
	ImageType,
	LibraryApiGetItemsRequest
} from '../api/index.js';
import { buildFiltersQuery, type MediaGridFilters } from '../media-grid/filters.js';
import { GRID_PAGE_SIZE, type MediaGridSort } from '../media-grid/routes.js';

/** Champs nécessaires aux colonnes (durée, note, date d'ajout) et aux cartes. */
export const MEDIA_LIST_FIELDS: readonly ItemFields[] = [
	'DateCreated',
	'MediaSourceCount',
	'PrimaryImageAspectRatio'
];

export const MEDIA_LIST_IMAGE_TYPES: readonly ImageType[] = ['Primary', 'Backdrop'];

export interface MediaListQuery {
	readonly parentId?: string | null;
	readonly type?: string | null;
}

export function buildMediaListRequest(
	query: MediaListQuery,
	userId: string,
	sort: MediaGridSort,
	startIndex: number,
	filters?: MediaGridFilters
): LibraryApiGetItemsRequest {
	const request: LibraryApiGetItemsRequest = {
		userId,
		fields: [...MEDIA_LIST_FIELDS],
		imageTypeLimit: 1,
		enableImageTypes: [...MEDIA_LIST_IMAGE_TYPES],
		...buildFiltersQuery(filters),
		sortBy: [...sort.sortBy],
		sortOrder: [sort.sortOrder],
		limit: GRID_PAGE_SIZE,
		startIndex
	};

	if (query.parentId) {
		return { ...request, parentId: query.parentId, recursive: false };
	}

	if (query.type) {
		return { ...request, recursive: true, includeItemTypes: [query.type as BaseItemKind] };
	}

	return { ...request, recursive: true };
}
