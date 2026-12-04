/**
 * Règles d'affichage des actions utilisateur, reprises de `itemHelper` de
 * `jellyfin-web@6d967b1` (`src/components/itemHelper.js`) : une action n'est
 * proposée que pour les types que la référence accepte.
 */
import type { BaseItemDto } from '../api/index.js';

/** `itemHelper.canRate` : le favori (la « note » dans l'UI de la référence). */
export function canRate(item: BaseItemDto | null | undefined): boolean {
	return Boolean(
		item &&
			item.Type !== 'Program' &&
			item.Type !== 'CollectionFolder' &&
			item.Type !== 'UserView' &&
			item.Type !== 'Channel' &&
			item.UserData
	);
}

/**
 * « Marquer comme vu » n'est proposé que par type, comme
 * `itemHelper.canMarkPlayed` de la référence (`src/components/itemHelper.js`) :
 * vidéo (sauf chaîne TV), livre audio, séries/saisons/coffrets/dossiers, livres.
 *
 * Une **playlist** n'y figure pas : sa `MediaType` est nulle côté serveur et son
 * `Type` n'est ni dossier ni coffret, donc l'action est masquée — même si le
 * favori reste disponible (`canRate`, générique).
 */
export function canMarkPlayed(item: BaseItemDto | null | undefined): boolean {
	if (!item || item.Type === 'Program') return false;

	if (item.MediaType === 'Video') {
		if (item.Type !== 'TvChannel') return true;
	} else if (item.MediaType === 'Audio') {
		if (item.Type === 'AudioBook') return true;
	}

	return (
		item.Type === 'Series' ||
		item.Type === 'Season' ||
		item.Type === 'BoxSet' ||
		item.Type === 'Folder' ||
		item.MediaType === 'Book'
	);
}
