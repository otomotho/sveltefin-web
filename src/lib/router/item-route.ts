/**
 * Route d'un item, alignée sur `appRouter.getRouteUrl` de la référence
 * (`jellyfin-web@0a580ce`, `src/components/router/appRouter.js`).
 *
 * Une bibliothèque (`CollectionFolder` avec `CollectionType`) s'ouvre sur **sa
 * vue** (`#/movies`, `#/tv`, …) avec `topParentId`, jamais sur `#/details` :
 * sinon on obtient la fiche du dossier (hero + boutons Play/Favoris) **sans
 * aucune grille d'items**, alors que l'utilisateur attend ses films.
 */

/** `CollectionType` → segment de vue, exactement comme la référence. */
const COLLECTION_VIEWS: Readonly<Record<string, string>> = {
	movies: 'movies',
	tvshows: 'tv',
	music: 'music',
	books: 'books',
	musicvideos: 'musicvideos',
	boxsets: 'boxsets',
	playlists: 'playlists'
};

export interface ItemRouteInfo {
	readonly Id?: string | null;
	readonly Type?: string | null;
	readonly CollectionType?: string | null;
}

export function itemHref(item: ItemRouteInfo | null | undefined): string {
	const id = item?.Id;
	if (!id) return '#/';

	const encoded = encodeURIComponent(id);
	const collectionType = item?.CollectionType ?? null;

	// Cas particuliers de la référence : `livetv` et `homevideos` n'ont pas le
	// même jeu de paramètres que les autres vues.
	if (collectionType === 'livetv') return '#/livetv?collectionType=livetv';
	if (collectionType === 'homevideos') return `#/homevideos?topParentId=${encoded}`;

	const view = collectionType ? COLLECTION_VIEWS[collectionType] : undefined;
	if (view && collectionType) {
		return `#/${view}?topParentId=${encoded}&collectionType=${encodeURIComponent(collectionType)}`;
	}

	// Une bibliothèque sans type connu s'ouvre en vue mixte.
	if (!collectionType && item?.Type === 'CollectionFolder') {
		return `#/mixed?topParentId=${encoded}&collectionType=mixed`;
	}

	return `#/details?id=${encoded}`;
}
