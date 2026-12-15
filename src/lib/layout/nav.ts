// Navigation principale du shell.
//
// Les bibliothèques viennent de `GET /UserViews?userId=…` (référence
// `jellyfin-web@0a580ce`, `src/hooks/api/useUserViews.ts` et
// `src/apps/modern/components/AppToolbar/userViews/UserViewNav.tsx`) : noms
// personnalisés du serveur, ordre des vues, route dérivée du `CollectionType`.
// `Home` et `Search` encadrent la liste ; les entrées génériques restent le
// repli tant que les vues ne sont pas chargées ou si l'API échoue.
import type { BaseItemDto } from '../api/index.js';
import { itemHref } from '../router/item-route.js';

export interface NavItem {
	readonly id: string;
	readonly labelKey?: string;
	readonly label?: string;
	readonly href: string;
	readonly path: string;
	readonly libraryId?: string;
}

export const HOME_NAV_ITEM: NavItem = {
	id: 'home',
	labelKey: 'Home',
	href: '#/home',
	path: 'home'
};

export const SEARCH_NAV_ITEM: NavItem = {
	id: 'search',
	labelKey: 'Search',
	href: '#/search',
	path: 'search'
};

export const NAV_ITEMS: readonly NavItem[] = [
	HOME_NAV_ITEM,
	{ id: 'movies', labelKey: 'Movies', href: '#/movies', path: 'movies' },
	{ id: 'tv', labelKey: 'Shows', href: '#/tv', path: 'tv' },
	{ id: 'music', labelKey: 'TabMusic', href: '#/music', path: 'music' },
	SEARCH_NAV_ITEM
];

function pathFromHref(href: string): string {
	const withoutHash = href.startsWith('#/') ? href.slice(2) : href.replace(/^#/, '');
	const queryIndex = withoutHash.indexOf('?');
	return queryIndex >= 0 ? withoutHash.slice(0, queryIndex) : withoutHash;
}

function libraryNavItem(view: BaseItemDto): NavItem | null {
	const id = view.Id;
	const name = view.Name;
	if (typeof id !== 'string' || id.length === 0) return null;
	if (typeof name !== 'string' || name.length === 0) return null;

	const href = itemHref(view);
	return {
		id: `library:${id}`,
		label: name,
		href,
		path: pathFromHref(href),
		libraryId: id
	};
}

/**
 * Construit la navigation principale à partir des vues utilisateur du serveur.
 * `null` = vues pas encore chargées ou en échec → repli générique historique.
 */
export function buildNavItems(views: readonly BaseItemDto[] | null): readonly NavItem[] {
	if (views === null) return NAV_ITEMS;

	const libraries = views.flatMap((view) => {
		const item = libraryNavItem(view);
		return item ? [item] : [];
	});

	return [HOME_NAV_ITEM, ...libraries, SEARCH_NAV_ITEM];
}

/**
 * Vrai quand l'entrée correspond au chemin normalisé courant. La racine (`''`)
 * est l'accueil, que le routeur canonicalise ensuite vers `#/home`.
 *
 * Deux bibliothèques peuvent partager le même `CollectionType` (donc le même
 * chemin) : quand l'URL porte un `topParentId`/`parentId`, seule la vue de cet
 * identifiant est active, comme `currentUserView` dans la référence.
 */
export function isPathActive(
	item: NavItem,
	currentPath: string,
	currentParentId: string | null = null
): boolean {
	if (item.id === 'home') return currentPath === '' || currentPath === 'home';
	if (currentPath !== item.path) return false;

	if (item.libraryId && currentParentId) {
		return item.libraryId === currentParentId;
	}

	return true;
}
