/**
 * Requête item minimale pour le préchargement d'une fiche.
 *
 * Vit ici parce que tout HTTP part de `src/lib/api/` (règle ESLint) ; ce
 * n'est **pas** un client : un seul GET, sans axios ni domaines. La fiche
 * construit ensuite son client complet pour le reste de ses appels.
 */
import type { BaseItemDto } from './types.js';

/**
 * `GET /Items/{id}` avec l'en-tête de la référence. Le jeton identifie
 * l'utilisateur, donc `UserData` (favori, vu) est présent comme avec le client.
 */
export async function fetchItemForPrefetch(
	baseUrl: string,
	token: string,
	itemId: string,
	userId: string | null
): Promise<BaseItemDto> {
	const query = userId ? `?userId=${encodeURIComponent(userId)}` : '';
	const response = await fetch(
		`${baseUrl.replace(/\/+$/, '')}/Items/${encodeURIComponent(itemId)}${query}`,
		{
			headers: { Authorization: `MediaBrowser Token="${token}"` },
			credentials: 'omit'
		}
	);

	if (!response.ok) {
		throw new Error(`préchargement refusé (${response.status})`);
	}

	return (await response.json()) as BaseItemDto;
}
