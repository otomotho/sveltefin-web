// Version de l'app shell mise en cache par le service worker.
//
// Deux builds distincts produisent deux versions distinctes (hash du contenu), donc deux
// noms de cache. À l'activation, seule la version courante survit : un onglet ne peut pas
// mélanger assets v1 et index v2.

export const SW_CACHE_PREFIX = 'sveltefin-shell-';

export function cacheNameFor(version: string): string {
	return `${SW_CACHE_PREFIX}${version}`;
}

export function isShellCacheName(name: string): boolean {
	return name.startsWith(SW_CACHE_PREFIX);
}

export function versionFromCacheName(name: string): string | null {
	if (!isShellCacheName(name)) return null;

	const version = name.slice(SW_CACHE_PREFIX.length);
	return version.length > 0 ? version : null;
}

/** Caches du shell à supprimer quand `currentVersion` prend la main. */
export function staleCaches(names: readonly string[], currentVersion: string): string[] {
	const keep = cacheNameFor(currentVersion);
	return names.filter((name) => isShellCacheName(name) && name !== keep);
}
