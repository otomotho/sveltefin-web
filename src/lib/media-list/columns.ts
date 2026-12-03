/**
 * Colonnes de `#/list`, alignées sur les tris de la référence
 * (`list.js` → `getSortMenuOptions`) et sur les champs de `BaseItemDto`.
 */
import type { ItemSortBy } from '../api/index.js';

export type MediaListColumnId = 'name' | 'year' | 'runtime' | 'rating' | 'dateAdded';

export interface MediaListColumn {
	readonly id: MediaListColumnId;
	/** Clé du catalogue Jellyfin (libellé localisé). */
	readonly labelKey: string;
	readonly sortBy: readonly ItemSortBy[];
	readonly align: 'start' | 'end';
	/** Classe de colonne, pour masquer les colonnes secondaires en mobile. */
	readonly className: string;
}

export const MEDIA_LIST_COLUMNS: readonly MediaListColumn[] = [
	{
		id: 'name',
		labelKey: 'Name',
		sortBy: ['SortName'],
		align: 'start',
		className: 'col-name'
	},
	{
		id: 'year',
		labelKey: 'LabelYear',
		sortBy: ['ProductionYear', 'SortName'],
		align: 'end',
		className: 'col-year'
	},
	{
		id: 'runtime',
		labelKey: 'Runtime',
		sortBy: ['Runtime', 'SortName'],
		align: 'end',
		className: 'col-runtime'
	},
	{
		id: 'rating',
		labelKey: 'CommunityRating',
		sortBy: ['CommunityRating', 'SortName'],
		align: 'end',
		className: 'col-rating'
	},
	{
		id: 'dateAdded',
		labelKey: 'DateAdded',
		sortBy: ['DateCreated', 'SortName'],
		align: 'end',
		className: 'col-date'
	}
];

/** Colonne active pour un `sortBy` donné ; `null` si le tri n'est pas une colonne. */
export function columnForSort(sortBy: readonly string[]): MediaListColumn | null {
	return (
		MEDIA_LIST_COLUMNS.find(
			(column) =>
				column.sortBy.length === sortBy.length &&
				column.sortBy.every((value, index) => value === sortBy[index])
		) ?? null
	);
}
