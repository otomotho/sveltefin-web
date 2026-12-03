/**
 * Filtres de bibliothèque, calqués sur `LibraryViewSettings.Filters` de
 * `jellyfin-web@6d967b1` (`src/types/library.ts`, `getFiltersQuery` de
 * `src/utils/items.ts`).
 *
 * Chaque champ porte le nom exact de la référence ; la conversion en paramètres
 * `getItems` est centralisée ici pour rester identique octet pour octet :
 *
 * - `Genres` → `genres`
 * - `OfficialRatings` → `officialRatings`
 * - `Tags` → `tags`
 * - `Years` → `years`
 * - `StudioIds` → `studioIds`
 * - `PersonIds` → `personIds` (extension additive : la référence n’expose pas de
 *   filtre de personnes sur ces onglets, mais `/Items` accepte ce paramètre)
 * - `VideoTypes` → `videoTypes`
 * - `Status` → `filters`
 * - `AudioLanguages` / `SubtitleLanguages` → mêmes noms
 * - `SeriesStatus` → `seriesStatus`
 * - `VideoBasicFilter` → `isHd`, `is4K`, `is3D` (règle exacte de
 *   `getVideoBasicFilter`)
 */
import type {
	ItemFilter,
	LibraryApiGetItemsRequest,
	SeriesStatus,
	VideoType
} from '../api/index.js';

export type VideoBasicFilter = 'IsSD' | 'IsHD' | 'Is4K' | 'Is3D';

export interface MediaGridFilters {
	Genres?: string[];
	Years?: number[];
	OfficialRatings?: string[];
	Tags?: string[];
	VideoBasicFilter?: VideoBasicFilter[];
	VideoTypes?: VideoType[];
	Status?: ItemFilter[];
	StudioIds?: string[];
	PersonIds?: string[];
	AudioLanguages?: string[];
	SubtitleLanguages?: string[];
	SeriesStatus?: SeriesStatus[];
}

/** Clés ordonnées : l’URL et les puces suivent toujours cet ordre. */
export const MEDIA_GRID_FILTER_KEYS = [
	'Genres',
	'Years',
	'OfficialRatings',
	'Tags',
	'VideoBasicFilter',
	'VideoTypes',
	'Status',
	'StudioIds',
	'PersonIds',
	'AudioLanguages',
	'SubtitleLanguages',
	'SeriesStatus'
] as const satisfies readonly (keyof MediaGridFilters)[];

export type MediaGridFilterKey = (typeof MEDIA_GRID_FILTER_KEYS)[number];

function hasValues<T>(values: readonly T[] | undefined): values is readonly T[] {
	return Array.isArray(values) && values.length > 0;
}

/** Sous-ensemble de `getItems` produit par `getFiltersQuery` de la référence. */
export function buildFiltersQuery(
	filters: MediaGridFilters | undefined
): Partial<LibraryApiGetItemsRequest> {
	if (!filters) return {};

	const query: Record<string, unknown> = {};

	if (hasValues(filters.Genres)) query.genres = [...filters.Genres];
	if (hasValues(filters.OfficialRatings)) query.officialRatings = [...filters.OfficialRatings];
	if (hasValues(filters.Tags)) query.tags = [...filters.Tags];
	if (hasValues(filters.Years)) query.years = [...filters.Years];
	if (hasValues(filters.StudioIds)) query.studioIds = [...filters.StudioIds];
	if (hasValues(filters.PersonIds)) query.personIds = [...filters.PersonIds];
	if (hasValues(filters.VideoTypes)) query.videoTypes = [...filters.VideoTypes];
	if (hasValues(filters.Status)) query.filters = [...filters.Status];
	if (hasValues(filters.AudioLanguages)) query.audioLanguages = [...filters.AudioLanguages];
	if (hasValues(filters.SubtitleLanguages)) {
		query.subtitleLanguages = [...filters.SubtitleLanguages];
	}
	if (hasValues(filters.SeriesStatus)) query.seriesStatus = [...filters.SeriesStatus];

	const basic = filters.VideoBasicFilter ?? [];
	let isHd: boolean | undefined;
	if (basic.includes('IsHD')) isHd = true;
	if (basic.includes('IsSD')) isHd = false;
	if (isHd !== undefined) query.isHd = isHd;
	if (basic.includes('Is4K')) query.is4K = true;
	if (basic.includes('Is3D')) query.is3D = true;

	return query as Partial<LibraryApiGetItemsRequest>;
}

export function countActiveFilters(filters: MediaGridFilters | undefined): number {
	if (!filters) return 0;
	return MEDIA_GRID_FILTER_KEYS.reduce((total, key) => total + (filters[key]?.length ?? 0), 0);
}

export function isFilterActive(filters: MediaGridFilters | undefined): boolean {
	return countActiveFilters(filters) > 0;
}

function sameList<T>(left: readonly T[] | undefined, right: readonly T[] | undefined): boolean {
	const a = left ?? [];
	const b = right ?? [];
	if (a.length !== b.length) return false;
	const values = new Set(a);
	return b.every((value) => values.has(value));
}

/** Égalité par contenu, ordre compris (l’ordre des valeurs fait l’URL et la requête). */
export function haveSameFilters(
	left: MediaGridFilters | undefined,
	right: MediaGridFilters | undefined
): boolean {
	return MEDIA_GRID_FILTER_KEYS.every((key) =>
		sameList(
			left?.[key] as readonly unknown[] | undefined,
			right?.[key] as readonly unknown[] | undefined
		)
	);
}
