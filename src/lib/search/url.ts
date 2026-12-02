/**
 * Écriture du paramètre `query` dans le hash de la recherche.
 *
 * La référence (`useSearchParam`) met à jour l'URL en `replace` : l'historique
 * ne reçoit pas une entrée par frappe. On conserve les autres paramètres
 * (`collectionType`, `parentId`) et on retire `query` quand le champ est vidé.
 */
export function setSearchQueryParam(hash: string, query: string): string {
	const queryIndex = hash.indexOf('?');
	const path = queryIndex >= 0 ? hash.slice(0, queryIndex) : hash;
	const params = new URLSearchParams(queryIndex >= 0 ? hash.slice(queryIndex + 1) : '');

	if (query.length === 0) params.delete('query');
	else params.set('query', query);

	const queryString = params.toString();
	return queryString.length > 0 ? `${path}?${queryString}` : path;
}
