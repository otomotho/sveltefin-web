/**
 * Qualité de lecture choisie par l'utilisateur, lue via `$lib/prefs`.
 *
 * Les clés et les défauts sont ceux de `jellyfin-web@6d967b1`
 * (`appSettings.maxStreamingBitrate` / `enableAutomaticBitrateDetection`) :
 * l'audio en réseau local est verrouillé à 150 Mbit/s, la vidéo part de
 * 1,5 Mbit/s et de la détection automatique.
 */
import type { BitrateMediaType, PrefsStore } from '../prefs/index.js';
import { prefs } from '../prefs/index.js';

export interface PlaybackQualityRequest {
	readonly mediaType: BitrateMediaType;
	readonly isInNetwork: boolean;
}

export interface PlaybackQualityPreferences {
	readonly maxStreamingBitrate: number;
	readonly enableAutomaticBitrateDetection: boolean;
}

/** Lit les deux préférences de qualité de la référence. */
export function readPlaybackQuality(
	store: Pick<PrefsStore, 'get'>,
	request: PlaybackQualityRequest
): PlaybackQualityPreferences {
	return {
		maxStreamingBitrate: store.get(prefs.streamingBitrate(request.mediaType, request.isInNetwork)),
		enableAutomaticBitrateDetection: store.get(
			prefs.automaticBitrate(request.mediaType, request.isInNetwork)
		)
	};
}
