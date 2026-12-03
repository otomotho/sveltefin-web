/**
 * Helpers purs de l'OSD vidéo (#37), alignés sur `jellyfin-web@6d967b1`.
 *
 * Référence :
 * - masquage automatique : `src/apps/legacy/controllers/playback/video/index.js:296-298`
 *   (`osdHideTimeout = setTimeout(hideOsd, 3e3)`) → `OSD_HIDE_DELAY_MS = 3000` ;
 * - curseur masqué : `hideOsd()` appelle `mouseManager.hideCursor()` (ligne 285) ;
 * - marqueurs de chapitres : `nowPlayingPositionSlider.getMarkerInfo` (lignes 1958-1964) ;
 * - vignettes trickplay : `updateTrickplayBubbleHtml` (lignes 1482-1562) et le choix de
 *   résolution `item.Trickplay[mediaSourceId]` ≤ 20 % de la largeur d'écran (lignes 141-160) ;
 * - courbe de volume : `htmlVideoPlayer/plugin.js:2203` (`volume = (val / 100) ** 3`) et
 *   2210 (`val = cbrt(volume) * 100`) ;
 * - vitesses : `getSupportedPlaybackRates` (lignes 2160-2192).
 *
 * Aucun accès DOM ici : le composant et le contrôleur fournissent l'état.
 */
import type { ChapterInfo, TrickplayInfoDto } from '../api/index.js';

/**
 * Délai de masquage de la référence :
 * `jellyfin-web@6d967b1`, `src/apps/legacy/controllers/playback/video/index.js:297`
 * (`osdHideTimeout = setTimeout(hideOsd, 3e3);`).
 */
export const OSD_HIDE_DELAY_MS = 3000;

/** Seuil de déplacement souris de la référence (lignes 420-422) : 10 px. */
export const POINTER_MOVE_THRESHOLD_PX = 10;

/** Pas du volume au clavier, en points de la courbe (`volumeUp`, ligne 2215). */
export const VOLUME_STEP_PERCENT = 2;

/** Durée du clic différé qui distingue lecture/pause du double-clic plein écran. */
export const CLICK_DELAY_MS = 300;

/** `getSupportedPlaybackRates` de `htmlVideoPlayer/plugin.js` (lignes 2160-2192). */
export const PLAYBACK_RATES: readonly number[] = Object.freeze([
	0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3, 3.5, 4
]);

/** Durée d'affichage « m:ss » ou « h:mm:ss » ; `0:00` pour une valeur inutilisable. */
export function formatPlaybackTime(seconds: number | null | undefined): string {
	if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return '0:00';

	const total = Math.floor(seconds);
	const hours = Math.floor(total / 3600);
	const minutes = Math.floor((total % 3600) / 60);
	const secs = total % 60;

	if (hours > 0) {
		return `${hours}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
	}
	return `${minutes}:${String(secs).padStart(2, '0')}`;
}

/** Pourcentage borné 0-100, `0` quand le total est inutilisable. */
export function percentOf(value: number | null | undefined, total: number | null | undefined): number {
	if (value == null || total == null) return 0;
	if (!Number.isFinite(value) || !Number.isFinite(total) || total <= 0) return 0;
	return Math.min(100, Math.max(0, (value / total) * 100));
}

export interface ChapterMarker {
	readonly index: number;
	readonly name: string;
	readonly startTicks: number;
	/** Position en pourcentage 0-100. */
	readonly percent: number;
}

/**
 * Marqueurs de chapitres de la barre de progression :
 * `getMarkerInfo` divise `StartPositionTicks` par `RunTimeTicks` (lignes 1958-1964).
 */
export function chapterMarkers(
	chapters: readonly ChapterInfo[] | null | undefined,
	runTimeTicks: number | null | undefined
): ChapterMarker[] {
	if (!chapters || chapters.length === 0) return [];
	if (runTimeTicks == null || !Number.isFinite(runTimeTicks) || runTimeTicks <= 0) return [];

	return chapters
		.map((chapter, index) => {
			const startTicks = chapter.StartPositionTicks ?? 0;
			return {
				index,
				name: chapter.Name ?? '',
				startTicks,
				percent: percentOf(startTicks, runTimeTicks)
			};
		})
		.filter((marker) => Number.isFinite(marker.startTicks));
}

export interface TrickplayChoice {
	readonly width: number;
	readonly info: TrickplayInfoDto;
}

/**
 * Meilleure résolution de trickplay ≤ `maxWidth`, comme la référence
 * (`video/index.js:141-160`) : la plus grande largeur sous le plafond.
 */
export function pickTrickplayInfo(
	sources: Readonly<Record<string, TrickplayInfoDto>> | null | undefined,
	maxWidth: number
): TrickplayChoice | null {
	if (!sources) return null;

	let best: TrickplayChoice | null = null;
	for (const [key, info] of Object.entries(sources)) {
		const width = info.Width ?? Number.parseInt(key, 10);
		if (!Number.isFinite(width) || width <= 0) continue;
		if (width > maxWidth) continue;
		if (!best || width > best.width) best = { width, info };
	}

	if (best) return best;

	// Aucune résolution sous le plafond : la plus petite disponible, pour ne jamais
	// refuser une vignette fournie par le serveur.
	for (const [key, info] of Object.entries(sources)) {
		const width = info.Width ?? Number.parseInt(key, 10);
		if (!Number.isFinite(width) || width <= 0) continue;
		if (!best || width < best.width) best = { width, info };
	}

	return best;
}

export interface TrickplayTile {
	/** Fichier Jellyfin `Trickplay/{width}/{index}.jpg`. */
	readonly index: number;
	readonly offsetX: number;
	readonly offsetY: number;
}

/**
 * Découpe d'une planche de vignettes, formule exacte de
 * `updateTrickplayBubbleHtml` (`video/index.js:1530-1541`).
 */
export function trickplayTile(info: TrickplayInfoDto, positionSeconds: number): TrickplayTile {
	const interval = info.Interval && info.Interval > 0 ? info.Interval : 10_000;
	const tileWidth = info.TileWidth && info.TileWidth > 0 ? info.TileWidth : 1;
	const tileHeight = info.TileHeight && info.TileHeight > 0 ? info.TileHeight : 1;
	const width = info.Width ?? 0;
	const height = info.Height ?? 0;

	const currentMs = Math.max(0, positionSeconds) * 1000;
	const currentTile = Math.floor(currentMs / interval);
	const tileSize = tileWidth * tileHeight;
	const tileOffset = currentTile % tileSize;
	const index = Math.floor(currentTile / tileSize);

	return {
		index,
		offsetX: -((tileOffset % tileWidth) * width) || 0,
		offsetY: -(Math.floor(tileOffset / tileWidth) * height) || 0
	};
}

/**
 * URL de la planche de vignettes : `api.getUri('Videos/{id}/Trickplay/{width}/{index}.jpg',
 * { ApiKey, MediaSourceId })` (lignes 1545-1548).
 */
export function trickplayUrl(
	baseUrl: string,
	itemId: string,
	mediaSourceId: string | null | undefined,
	width: number,
	index: number,
	accessToken: string | null | undefined
): string {
	const root = baseUrl.replace(/\/$/, '');
	const params = new URLSearchParams();
	if (accessToken) params.set('ApiKey', accessToken);
	if (mediaSourceId) params.set('MediaSourceId', mediaSourceId);
	const query = params.toString();
	return `${root}/Videos/${encodeURIComponent(itemId)}/Trickplay/${width}/${index}.jpg${
		query ? `?${query}` : ''
	}`;
}

/** Volume natif (0-1) depuis la position du curseur (0-100), courbe cubique. */
export function sliderToVolume(percent: number | null | undefined): number {
	if (percent == null || !Number.isFinite(percent)) return 0;
	return Math.min(1, Math.max(0, (percent / 100) ** 3));
}

/** Position du curseur (0-100) depuis le volume natif, racine cubique. */
export function volumeToSlider(volume: number | null | undefined): number {
	if (volume == null || !Number.isFinite(volume)) return 0;
	return Math.min(100, Math.max(0, Math.cbrt(Math.min(1, Math.max(0, volume))) * 100));
}

/** Chapitre actif à une position, pour le libellé de la bulle trickplay. */
export function chapterAt(
	chapters: readonly ChapterInfo[] | null | undefined,
	positionTicks: number
): ChapterInfo | null {
	let current: ChapterInfo | null = null;
	for (const chapter of chapters ?? []) {
		if (positionTicks < (chapter.StartPositionTicks ?? 0)) break;
		current = chapter;
	}
	return current;
}

/** Chapitre suivant dont le début est strictement après la position. */
export function nextChapterTicks(
	chapters: readonly ChapterInfo[] | null | undefined,
	positionTicks: number
): number | null {
	let best: number | null = null;
	for (const chapter of chapters ?? []) {
		const start = chapter.StartPositionTicks ?? 0;
		if (start <= positionTicks) continue;
		if (best === null || start < best) best = start;
	}
	return best;
}

/**
 * Début du chapitre courant, ou `0` dans le premier chapitre : la référence
 * rembobine au précédent chapitre (`previousChapter`, playbackmanager.js:3984).
 */
export function previousChapterTicks(
	chapters: readonly ChapterInfo[] | null | undefined,
	positionTicks: number
): number | null {
	if (!chapters || chapters.length === 0) return null;

	let previous: number | null = null;
	for (const chapter of chapters) {
		const start = chapter.StartPositionTicks ?? 0;
		if (start < positionTicks - 2_000_000) {
			previous = start;
			continue;
		}
		break;
	}

	return previous;
}
