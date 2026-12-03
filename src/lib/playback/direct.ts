/**
 * Direct play et direct stream (remux) : traduit la décision de #31 en source
 * lisible par un `<video>`/`<audio>` natif.
 *
 * Le lecteur ne devine rien et ne reconstruit pas d'URL : `direct` et `remux`
 * sont déjà des URLs statiques (`Static=true`) produites par la négociation.
 * Une décision `transcode` est explicitement indisponible jusqu'à #32 : mieux
 * vaut un message clair qu'un lecteur sans source ou un appel HLS implicite.
 */
import type { PlaybackDecision, PlaybackMode } from './decision.js';

/** Ticks Jellyfin (100 ns) → secondes. */
const TICKS_PER_SECOND = 10_000_000;

export interface DirectPlaybackSource {
	readonly mode: Extract<PlaybackMode, 'direct' | 'remux'>;
	/** URL exacte de la décision : jamais reconstruite ici. */
	readonly src: string;
	/** Type MIME du conteneur, quand le serveur le connaît. */
	readonly type: string | null;
	/** Position de reprise en secondes, `0` sans reprise. */
	readonly resumedAt: number;
}

export type DirectPlaybackUnavailableReason = 'transcode' | 'no-source';

export type DirectPlaybackResolution =
	| { readonly status: 'ready'; readonly source: DirectPlaybackSource }
	| {
			readonly status: 'unavailable';
			readonly reason: DirectPlaybackUnavailableReason;
			readonly mode: PlaybackMode;
			/** `TranscodingReasons` du serveur, pour un message exploitable. */
			readonly reasons: readonly string[];
	  };

export interface ResolveDirectPlaybackOptions {
	/** `startPositionTicks` fourni par la query `#/video`. */
	readonly startPositionTicks?: number | null;
}

/** Convertit des ticks en secondes, sans valeur négative ni NaN. */
export function ticksToSeconds(ticks: number | null | undefined): number {
	if (ticks == null || !Number.isFinite(ticks) || ticks <= 0) return 0;
	return ticks / TICKS_PER_SECOND;
}

/**
 * Résout la source native d'une décision. Une URL absente n'est jamais rendue :
 * le composant affiche alors un état d'erreur au lieu d'un lecteur vide.
 */
export function resolveDirectPlayback(
	decision: PlaybackDecision,
	options: ResolveDirectPlaybackOptions = {}
): DirectPlaybackResolution {
	const reasons = decision.reasons ?? [];

	if (decision.mode === 'transcode') {
		return { status: 'unavailable', reason: 'transcode', mode: decision.mode, reasons };
	}

	const url = decision.url?.trim();
	if (!url) {
		return { status: 'unavailable', reason: 'no-source', mode: decision.mode, reasons };
	}

	return {
		status: 'ready',
		source: {
			mode: decision.mode,
			src: url,
			type: decision.mimeType ?? null,
			resumedAt: ticksToSeconds(options.startPositionTicks)
		}
	};
}
