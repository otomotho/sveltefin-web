/**
 * Barre now-playing (#49) — logique pure de la référence.
 *
 * Les lignes de texte reprennent `getItemTextLines`
 * (`jellyfin-web@6d967b1`, `src/apps/legacy/features/playback/utils/itemText.ts`) :
 * pour un morceau, l'album devient la ligne principale et la piste la ligne
 * secondaire ; pour un épisode, saison et numéro préfixent le titre. La barre
 * affiche exactement cet ordre, sans réinterprétation.
 *
 * La progression est exprimée en ticks Jellyfin (100 ns). Toutes les
 * conversions bornent leur résultat : un `RunTimeTicks` absent (direct) vaut
 * une barre à zéro plutôt qu'un pourcentage invalide.
 */
import type { BaseItemDto } from '../api/index.js';
import { cardImage, type CardImage } from '../ui/media-card/image.js';
import type { AudioStatus } from './audio-player.js';

/** Seuil du bouton précédent de la référence (`nowPlayingBar.js:193`). */
export const RESTART_THRESHOLD_TICKS = 5 * 10_000_000;

/**
 * La barre n'existe que pendant une session audio réelle : une file restaurée
 * au rechargement (statut `idle`) n'affiche rien, comme la référence qui ne
 * persiste pas sa file.
 */
export function isNowPlayingVisible(
	status: AudioStatus,
	currentItemId: string | null
): boolean {
	if (!currentItemId) return false;
	return status === 'loading' || status === 'playing' || status === 'paused';
}

export function nowPlayingTextLines(
	item: BaseItemDto | null | undefined,
	isYearIncluded = true
): string[] | null {
	let line1 = item?.Name;

	if (item?.MediaType === 'Video') {
		if (item.IndexNumber != null) line1 = `${item.IndexNumber} - ${line1 ?? ''}`;
		if (item.ParentIndexNumber != null) line1 = `${item.ParentIndexNumber}.${line1 ?? ''}`;
	}

	let line2: string | null | undefined;

	if (item?.ArtistItems?.length) {
		line2 = item.ArtistItems.map((artist) => artist.Name).filter(Boolean).join(', ');
	} else if (item?.Artists?.length) {
		line2 = item.Artists.filter(Boolean).join(', ');
	} else if (item?.SeriesName || item?.Album) {
		line2 = line1;
		line1 = item.SeriesName || item.Album;
	} else if (item?.ProductionYear && isYearIncluded) {
		line2 = String(item.ProductionYear);
	}

	if (!line1) return null;

	const lines = [line1];
	if (line2) lines.push(line2);
	return lines;
}

/**
 * Pochette de la barre. Une piste n'a pas d'image propre : la référence
 * (`getImageUrl`) retombe sur l'image parente. On garde la même cascade que
 * les cartes, puis l'album, que les DTO de piste portent en `AlbumId` +
 * `AlbumPrimaryImageTag`.
 */
export function nowPlayingCover(item: BaseItemDto | null | undefined): CardImage | null {
	if (!item) return null;

	const image = cardImage(item, 'square');
	if (image) return image;

	if (item.AlbumId && item.AlbumPrimaryImageTag) {
		return { id: item.AlbumId, type: 'Primary', tag: item.AlbumPrimaryImageTag };
	}

	return null;
}

/** Pourcentage 0–100 d'une position dans une durée, borné. */
export function percentFromTicks(positionTicks: number, durationTicks: number): number {
	if (!Number.isFinite(positionTicks) || !Number.isFinite(durationTicks) || durationTicks <= 0) {
		return 0;
	}

	return Math.min(100, Math.max(0, (positionTicks / durationTicks) * 100));
}

/** Position en ticks depuis un pourcentage 0–100, bornée à la durée. */
export function ticksFromPercent(percent: number, durationTicks: number): number {
	if (!Number.isFinite(percent) || !Number.isFinite(durationTicks) || durationTicks <= 0) {
		return 0;
	}

	return Math.round((Math.min(100, Math.max(0, percent)) / 100) * durationTicks);
}

/**
 * Clic sur « précédent » : revient au début de la piste si on est au-delà de
 * 5 s ou sur la première piste, sinon passe à la précédente (référence,
 * `nowPlayingBar.js:190-199`).
 */
export function shouldRestartTrack(positionTicks: number, queueIndex: number): boolean {
	return positionTicks >= RESTART_THRESHOLD_TICKS || queueIndex <= 0;
}
