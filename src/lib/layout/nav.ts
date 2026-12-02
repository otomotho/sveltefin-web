// Navigation principale du shell.
//
// Les cinq entrées correspondent à la navigation utilisateur de la référence
// (Accueil, bibliothèques Films / Séries / Musique, Recherche). Les liens sont des
// hashs résolus par le routeur (#3), jamais des URLs réelles. Les libellés sont des clés
// des catalogues Jellyfin (`Home`, `Movies`, `Shows`, `TabMusic`, `Search`).

export interface NavItem {
	readonly id: 'home' | 'movies' | 'tv' | 'music' | 'search';
	readonly labelKey: string;
	readonly href: string;
	readonly path: string;
}

export const NAV_ITEMS: readonly NavItem[] = [
	{ id: 'home', labelKey: 'Home', href: '#/home', path: 'home' },
	{ id: 'movies', labelKey: 'Movies', href: '#/movies', path: 'movies' },
	{ id: 'tv', labelKey: 'Shows', href: '#/tv', path: 'tv' },
	{ id: 'music', labelKey: 'TabMusic', href: '#/music', path: 'music' },
	{ id: 'search', labelKey: 'Search', href: '#/search', path: 'search' }
];

/**
 * Vrai quand l'entrée correspond au chemin normalisé courant. La racine (`''`)
 * est l'accueil, que le routeur canonicalise ensuite vers `#/home`.
 */
export function isPathActive(item: NavItem, currentPath: string): boolean {
	if (item.id === 'home') return currentPath === '' || currentPath === 'home';
	return currentPath === item.path;
}
