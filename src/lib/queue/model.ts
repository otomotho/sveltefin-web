/**
 * Modèle de la page file de lecture (#47).
 *
 * La référence (`jellyfin-web@6d967b1`) affiche sa file avec
 * `components/listview` et décrit chaque média avec `getItemTextLines`
 * (`src/apps/legacy/features/playback/utils/itemText.ts`) : une ligne
 * principale et une ligne secondaire, quel que soit le type (audio ou vidéo).
 * `queueItemLines` reprend exactement cette règle, sans HTML.
 *
 * `QueuePageEngine` est la surface minimale de la session que la page pilote :
 * le moteur audio réel (`getAudioEngine()`) la satisfait structurellement.
 * La page ne crée aucun élément média.
 */
import type { BaseItemDto } from '../api/index.js';
import type { PlaybackQueue } from '../playback/playback-queue.svelte.js';

export interface QueuePageEngine {
	readonly queue: PlaybackQueue;
	readonly status: string;
	play(): void;
	pause(): void;
	stop(): void;
}

/**
 * Lignes de texte d'un élément de la file, comme `getItemTextLines` :
 * - vidéo : `saison.épisode - titre` en ligne principale ;
 * - artistes → ligne secondaire ;
 * - à défaut, série ou album prend la première ligne et le titre passe dessous ;
 * - sinon année de production en ligne secondaire.
 */
export function queueItemLines(item: BaseItemDto | null | undefined): string[] {
	if (!item) return [];

	let line1 = item.Name ?? '';
	if (item.MediaType === 'Video') {
		if (item.IndexNumber != null) line1 = `${item.IndexNumber} - ${line1}`;
		if (item.ParentIndexNumber != null) line1 = `${item.ParentIndexNumber}.${line1}`;
	}

	let line2: string | null = null;
	if (item.ArtistItems?.length) {
		line2 = item.ArtistItems.map((artist) => artist.Name ?? '').join(', ');
	} else if (item.Artists?.length) {
		line2 = item.Artists.join(', ');
	} else if (item.SeriesName || item.Album) {
		line2 = line1;
		line1 = item.SeriesName || item.Album || '';
	} else if (item.ProductionYear) {
		line2 = String(item.ProductionYear);
	}

	if (!line1) return [];
	return line2 ? [line1, line2] : [line1];
}

/** Comportement de défilement vers l'élément courant, `prefers-reduced-motion`. */
export function scrollBehavior(prefersReducedMotion: boolean): ScrollBehavior {
	return prefersReducedMotion ? 'auto' : 'smooth';
}
