/**
 * Écran de veille (#42), transcodé des plugins client de la référence.
 *
 * - Délai : `screensavermanager.js:15-18` (`userSettings.screensaverTime() * 1000`),
 *   défaut 180 s (`src/scripts/settings/userSettings.js:496`).
 * - Sonde : `setInterval(onInterval, 5000)` (`screensavermanager.js:141`).
 * - Pas d'écran pendant une vidéo active : `playbackManager.isPlayingVideo() &&
 *   !playbackManager.paused()` (lignes 129-131).
 * - Réveil : `click`, `mousemove`, `keydown` en capture (lignes 64-76).
 * - Choix du plugin : `backdropscreensaver` connecté, `logoscreensaver` sinon
 *   (lignes 42-62) ; `backdropScreensaverInterval` cadence le diaporama.
 */
import type { BaseItemDto } from '../api/index.js';
import { imageUrlFor, type CardImage, type ImageSize } from '../ui/media-card/image.js';

/** `screensavermanager.js:141`. */
export const SCREENSAVER_POLL_MS = 5000;

/** `userSettings.js:496` (`parseInt(...) || 180`). */
export const REFERENCE_SCREENSAVER_TIME_SECONDS = 180;

/** Identifiants des plugins de la référence. */
export const SCREENSAVER_PLUGIN_IDS = Object.freeze({
	backdrop: 'backdropscreensaver',
	logo: 'logoscreensaver'
} as const);

export type ScreensaverVariant = keyof typeof SCREENSAVER_PLUGIN_IDS;

/** Délai en millisecondes ; une valeur illisible retombe sur 180 s. */
export function screensaverDelayMs(seconds: number | null | undefined): number {
	const value = typeof seconds === 'number' && Number.isFinite(seconds) ? seconds : NaN;
	if (!(value > 0)) return REFERENCE_SCREENSAVER_TIME_SECONDS * 1000;
	return value * 1000;
}

/**
 * Plugin à afficher. Une préférence absente suit le défaut de la référence
 * (backdrop connecté, logo sinon) ; `none` ou une valeur inconnue n'affiche rien.
 */
export function pickScreensaverPlugin(
	preference: string | null | undefined,
	loggedIn: boolean
): ScreensaverVariant | null {
	const value = typeof preference === 'string' ? preference.trim() : '';
	if (value === '') return loggedIn ? 'backdrop' : 'logo';
	if (value === SCREENSAVER_PLUGIN_IDS.backdrop) return 'backdrop';
	if (value === SCREENSAVER_PLUGIN_IDS.logo) return 'logo';
	return null;
}

export interface ScreensaverDecision {
	readonly now: number;
	readonly lastActivity: number;
	readonly lastFunctional: number;
	readonly delayMs: number;
	readonly videoPlaying: boolean;
	readonly visible: boolean;
}

/** Décision pure de la sonde, identique à `onInterval` (lignes 119-137). */
export function shouldShowScreensaver(decision: ScreensaverDecision): boolean {
	if (decision.visible) return false;
	if (!(decision.delayMs > 0)) return false;
	if (decision.videoPlaying) return false;
	if (decision.now - decision.lastActivity < decision.delayMs) return false;
	if (decision.now - decision.lastFunctional < decision.delayMs) return false;
	return true;
}

/** Une image du diaporama backdrop. */
export interface BackdropSlide {
	readonly id: string;
	readonly title: string;
	readonly url: string;
}

function backdropFor(item: BaseItemDto): CardImage | null {
	const tag = item.BackdropImageTags?.[0];
	if (item.Id && tag) return { id: item.Id, type: 'Backdrop', tag };

	const parentTag = item.ParentBackdropImageTags?.[0];
	if (item.ParentBackdropItemId && parentTag) {
		return { id: item.ParentBackdropItemId, type: 'Backdrop', tag: parentTag };
	}

	return null;
}

/**
 * Items d'une requête backdrop → diaporama. Seuls les items qui ont réellement
 * une image sont retenus, comme le `slideshow` de la référence.
 */
export function backdropSlides(
	items: readonly BaseItemDto[] | null | undefined,
	baseUrl: string,
	accessToken: string | undefined,
	size: ImageSize = { width: 1920, height: 1080 }
): BackdropSlide[] {
	const slides: BackdropSlide[] = [];

	for (const item of items ?? []) {
		const image = backdropFor(item);
		if (!image) continue;

		slides.push({
			id: item.Id ?? image.id,
			title: item.Name ?? '',
			url: imageUrlFor(baseUrl, accessToken, image, size)
		});
	}

	return slides;
}
