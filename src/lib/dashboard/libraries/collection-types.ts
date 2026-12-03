// Types de contenu d'une médiathèque, dans l'ordre de `collectionTypeOptions`
// de la référence (`jellyfin-web@6d967b1`). La valeur vide correspond à une
// médiathèque mixte : le serveur reçoit alors `collectionType` absent.

export interface CollectionTypeOption {
	readonly value: string;
	readonly labelKey: string;
}

export const COLLECTION_TYPES: readonly CollectionTypeOption[] = [
	{ value: '', labelKey: 'MixedMoviesShows' },
	{ value: 'movies', labelKey: 'Movies' },
	{ value: 'music', labelKey: 'TabMusic' },
	{ value: 'tvshows', labelKey: 'Shows' },
	{ value: 'books', labelKey: 'Books' },
	{ value: 'homevideos', labelKey: 'HomeVideosPhotos' },
	{ value: 'musicvideos', labelKey: 'MusicVideos' },
	{ value: 'mixed', labelKey: 'MixedMoviesShows' }
];

/** Clé i18n du type, `Other` pour un type inconnu (comme la carte de la référence). */
export function collectionTypeLabelKey(value: string | null | undefined): string {
	if (value === null || value === undefined) return 'Other';

	return COLLECTION_TYPES.find((type) => type.value === value)?.labelKey ?? 'Other';
}
