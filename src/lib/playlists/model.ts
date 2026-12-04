/**
 * Décisions de l'éditeur de playlists, sans réseau ni rendu : alignées sur
 * `components/itemHelper.js` (`supportsAddingToPlaylist`, `canEditPlaylist`) et
 * `scripts/playlistViewer.js` de la référence.
 */
import type { BaseItemDto, PlaylistUserPermissions } from '../api/index.js';

/**
 * Une playlist n'est modifiable que si le serveur accorde `CanEdit` à
 * l'utilisateur courant. Une permission illisible vaut lecture seule.
 */
export function canEditPlaylist(permissions: PlaylistUserPermissions | null | undefined): boolean {
	return permissions?.CanEdit === true;
}

/**
 * `supportsAddingToPlaylist` de la référence : mêmes exclusions (programmes,
 * chaînes, timers, photos, enregistrements en cours, Live TV) et mêmes cas
 * acceptés (média, dossier, genres, artistes).
 */
export function supportsAddingToPlaylist(item: BaseItemDto | null | undefined): boolean {
	if (!item) return false;

	// `BaseItemKind` du SDK est plus étroit que la référence (Timer, SeriesTimer…).
	const type = item.Type as string | undefined;
	switch (type) {
		case 'Program':
		case 'TvChannel':
		case 'Timer':
		case 'SeriesTimer':
		case 'Playlist':
			return false;
		default:
			break;
	}
	if (item.MediaType === 'Photo') return false;
	if (type === 'Recording' && item.Status !== 'Completed') return false;
	if (item.CollectionType === 'livetv') return false;

	return Boolean(
		item.MediaType ||
		item.IsFolder ||
		type === 'Genre' ||
		type === 'MusicGenre' ||
		type === 'MusicArtist'
	);
}

/** Clé de ligne stable : deux occurrences du même média ont deux entrées. */
export function playlistItemKey(item: BaseItemDto, index: number): string {
	return item.PlaylistItemId ?? `index:${index}:${item.Id ?? ''}`;
}

/** Déplace un élément dans une liste sans muter l'original, bornes incluses. */
export function moveWithin<T>(items: readonly T[], from: number, to: number): T[] {
	if (items.length === 0) return [];
	const source = Math.max(0, Math.min(from, items.length - 1));
	const target = Math.max(0, Math.min(to, items.length - 1));
	const next = [...items];
	const [moved] = next.splice(source, 1);
	next.splice(target, 0, moved!);
	return next;
}
