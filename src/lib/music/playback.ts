/**
 * Contrat de file de lecture de la musique (M2).
 *
 * Le lecteur audio réel arrive en M3 : cette couche ne joue rien, elle prépare
 * la seule chose dont le lecteur ait besoin — la liste ordonnée des IDs et les
 * options de démarrage. `PlaybackRequest` est volontairement minimal et figé :
 * M3 peut le consommer sans que la page musique connaisse le lecteur.
 */
import type { BaseItemDto } from '../api/index.js';

export type PlaybackSource = 'album' | 'songs' | 'library' | 'playlist' | 'episode';

export interface PlaybackRequest {
	/** IDs de la file, dans l'ordre de lecture. */
	readonly itemIds: readonly string[];
	/** Position de départ dans la file (épisode/album, reprise). */
	readonly startIndex: number;
	/** Vrai quand la file doit être lue en ordre aléatoire. */
	readonly shuffle: boolean;
	readonly source: PlaybackSource;
}

export interface CreatePlaybackRequestOptions {
	readonly source: PlaybackSource;
	readonly shuffle?: boolean;
	readonly startIndex?: number;
}

function idsOf(items: readonly BaseItemDto[]): string[] {
	const ids: string[] = [];
	for (const item of items) {
		if (item.Id && !ids.includes(item.Id)) ids.push(item.Id);
	}
	return ids;
}

/** `null` quand la file serait vide : l'appelant ne déclenche alors rien. */
export function createPlaybackRequest(
	items: readonly BaseItemDto[],
	options: CreatePlaybackRequestOptions
): PlaybackRequest | null {
	const itemIds = idsOf(items);
	if (itemIds.length === 0) return null;

	return {
		source: options.source,
		itemIds,
		startIndex: options.startIndex ?? 0,
		shuffle: options.shuffle ?? false
	};
}

/** Ordre des pistes d'un album : disque, numéro, puis nom. */
export function compareTracks(left: BaseItemDto, right: BaseItemDto): number {
	return (
		(left.ParentIndexNumber ?? 1) - (right.ParentIndexNumber ?? 1) ||
		(left.IndexNumber ?? 0) - (right.IndexNumber ?? 0) ||
		(left.SortName ?? left.Name ?? '').localeCompare(right.SortName ?? right.Name ?? '') ||
		(left.Id ?? '').localeCompare(right.Id ?? '')
	);
}

/**
 * File d'un album : la même `Playlist` d'IDs que la référence, dans l'ordre
 * disque/piste, quel que soit l'ordre du rendu.
 */
export function albumPlaybackRequest(tracks: readonly BaseItemDto[]): PlaybackRequest | null {
	return createPlaybackRequest([...tracks].sort(compareTracks), { source: 'album' });
}

/** Fisher-Yates sur une copie ; la source aléatoire est injectable pour les tests. */
export function shufflePlaybackRequest(
	request: PlaybackRequest,
	random: () => number = Math.random
): PlaybackRequest {
	const itemIds = [...request.itemIds];

	for (let index = itemIds.length - 1; index > 0; index -= 1) {
		const swap = Math.floor(random() * (index + 1));
		const value = itemIds[index]!;
		itemIds[index] = itemIds[swap]!;
		itemIds[swap] = value;
	}

	return { ...request, itemIds, shuffle: true };
}
