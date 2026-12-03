/**
 * Configuration hls.js et choix du moteur HLS.
 *
 * Toutes les valeurs viennent de `jellyfin-web@6d967b1`, pas d'un réglage
 * inventé. La fixture `tests/fixtures/playback/hls-reference.json` est produite
 * par `scripts/gen-reference-hls-config.mjs` : chaque valeur porte son fichier
 * et sa ligne, et `playback-hls.test.ts` compare nos constantes à cette
 * extraction.
 *
 * Sources de la référence :
 *
 * - `src/plugins/htmlVideoPlayer/plugin.js:121-129` (`requireHlsPlayer`) :
 *   `lowLatencyMode = false`, `backBufferLength = Infinity`,
 *   `liveBackBufferLength = 90` sur `hls.DefaultConfig` ;
 * - `src/plugins/htmlVideoPlayer/plugin.js:552-585` (`setSrcWithHlsJs`) :
 *   `startPosition`, `manifestLoadingTimeOut: 20000`, `maxBufferLength` 30 s
 *   (6 s au-dessus de 25 Mbit/s sur Chrome/Edge Chromium/Firefox),
 *   `maxMaxBufferLength` identique, `videoPreference.preferHDR`, `xhrSetup` ;
 * - `src/plugins/htmlVideoPlayer/plugin.js:598-601` : reprise `#t=<secondes>` ;
 * - `src/components/htmlMediaHelper.js:26-78` : HLS natif vs hls.js ;
 * - `src/components/htmlMediaHelper.js:81-117` et `:246-330` : reprise des
 *   erreurs média et réseau.
 *
 * Divergence assumée, exigée par l'issue : les reprises sont **bornées**. La
 * référence relance `startLoad()` sans limite et peut réessayer indéfiniment une
 * erreur réseau ; ici le contrôleur s'arrête après un nombre fixe de tentatives
 * et expose une erreur fatale avec retour.
 */
import type { DeclaredCapabilities } from './capabilities.js';
import type { PlaybackDecision, PlaybackMode } from './decision.js';
import { ticksToSeconds } from './direct.js';

/** Type MIME de la playlist HLS, celui que Safari annonce à `canPlayType`. */
export const HLS_MIME_TYPE = 'application/vnd.apple.mpegurl';
/** Variante historique utilisée par `canPlayNativeHls()` de la référence. */
export const HLS_MIME_TYPE_LEGACY = 'application/x-mpegURL';

export interface ReferenceHlsValues {
	/** `plugin.js:123` — la référence désactive explicitement la low-latency. */
	readonly lowLatencyMode: false;
	/** `plugin.js:124` — Infinity : le buffer arrière n'est jamais purgé. */
	readonly backBufferLength: number;
	/** `plugin.js:127` — plafond du buffer arrière en direct. */
	readonly liveBackBufferLength: number;
	/** `plugin.js:557` — buffer cible par défaut. */
	readonly maxBufferLength: number;
	/** `plugin.js:564` — buffer réduit pour les gros fragments haut débit. */
	readonly highBitrateMaxBufferLength: number;
	/** `plugin.js:563` — seuil de la règle précédente (25 Mbit/s). */
	readonly highBitrateThreshold: number;
	/** `plugin.js:569` — timeout de chargement du manifeste. */
	readonly manifestLoadingTimeOut: number;
	/** `plugin.js:572` — préférence HDR de la sélection de niveau. */
	readonly preferHdr: true;
	/** `htmlMediaHelper.js:94` — fenêtre entre deux reprises média. */
	readonly mediaRecoveryWindowMs: number;
	/** `plugin.js:568` — ticks Jellyfin → secondes. */
	readonly ticksPerSecond: number;
}

/** Valeurs extraites de la référence (voir la fixture générée). */
export const REFERENCE_HLS: ReferenceHlsValues = {
	lowLatencyMode: false,
	backBufferLength: Infinity,
	liveBackBufferLength: 90,
	maxBufferLength: 30,
	highBitrateMaxBufferLength: 6,
	highBitrateThreshold: 25_000_000,
	manifestLoadingTimeOut: 20_000,
	preferHdr: true,
	mediaRecoveryWindowMs: 3_000,
	ticksPerSecond: 10_000_000
};

/** Drapeaux navigateur nécessaires, injectables en test. */
export interface HlsBrowserFlags {
	readonly chrome?: boolean;
	readonly edge?: boolean;
	readonly edgeChromium?: boolean;
	readonly firefox?: boolean;
	readonly opera?: boolean;
	readonly safari?: boolean;
	readonly ios?: boolean;
	readonly android?: boolean;
	readonly tizen?: boolean;
	readonly web0s?: boolean;
	/** `window.MediaSource != null`, la condition d'entrée de hls.js. */
	readonly hasMediaSource?: boolean;
	/** `canPlayNativeHls()` de la référence (les deux types MIME). */
	readonly canPlayNativeHls?: boolean;
}

/** Sous-ensemble de `HlsConfig` construit ici, sans importer hls.js au runtime. */
export interface HlsJsConfig {
	readonly startPosition: number;
	readonly manifestLoadingTimeOut: number;
	readonly maxBufferLength: number;
	readonly maxMaxBufferLength: number;
	readonly videoPreference: { readonly preferHDR: boolean };
	readonly lowLatencyMode: boolean;
	readonly backBufferLength: number;
	readonly liveBackBufferLength: number;
	readonly xhrSetup: (xhr: { withCredentials: boolean }) => void;
}

export interface HlsConfigOptions {
	readonly startPositionTicks?: number | null;
	readonly maxStreamingBitrate?: number;
	readonly withCredentials?: boolean;
	readonly browser?: HlsBrowserFlags;
}

/**
 * Convertit les capacités déclarées (déjà collectées pour le DeviceProfile) en
 * drapeaux hls.js. `supportsMediaSource` est injectable pour les tests ; par
 * défaut on lit `window.MediaSource`.
 */
export function browserFlagsFromCapabilities(
	capabilities: DeclaredCapabilities | null | undefined,
	options: { readonly supportsMediaSource?: boolean } = {}
): HlsBrowserFlags {
	const platform = capabilities?.platform ?? {};

	return {
		chrome: platform.chrome,
		edge: platform.edge,
		edgeChromium: platform.edgeChromium,
		firefox: platform.firefox,
		opera: platform.opera,
		safari: platform.safari,
		ios: platform.iOS,
		android: platform.android,
		tizen: platform.tizen,
		web0s: platform.web0s,
		hasMediaSource:
			options.supportsMediaSource ??
			(typeof MediaSource !== 'undefined' ? true : false),
		canPlayNativeHls: capabilities?.canPlayNativeHls ?? false
	};
}

/**
 * Construit la config passée à `new Hls(config)`, avec les valeurs de la
 * référence. `maxBufferLength` suit la règle du 4K 120 Mbit/s de la référence :
 * 6 s seulement sur Chrome/Edge Chromium/Firefox au-dessus de 25 Mbit/s.
 */
export function buildHlsConfig(options: HlsConfigOptions = {}): HlsJsConfig {
	const browser = options.browser ?? {};
	const highBitrate =
		Boolean(browser.chrome || browser.edgeChromium || browser.firefox) &&
		(options.maxStreamingBitrate ?? 0) >= REFERENCE_HLS.highBitrateThreshold;
	const maxBufferLength = highBitrate
		? REFERENCE_HLS.highBitrateMaxBufferLength
		: REFERENCE_HLS.maxBufferLength;

	return {
		startPosition: ticksToSeconds(options.startPositionTicks),
		manifestLoadingTimeOut: REFERENCE_HLS.manifestLoadingTimeOut,
		maxBufferLength,
		maxMaxBufferLength: maxBufferLength,
		videoPreference: { preferHDR: REFERENCE_HLS.preferHdr },
		lowLatencyMode: REFERENCE_HLS.lowLatencyMode,
		backBufferLength: REFERENCE_HLS.backBufferLength,
		liveBackBufferLength: REFERENCE_HLS.liveBackBufferLength,
		xhrSetup(xhr) {
			xhr.withCredentials = options.withCredentials ?? false;
		}
	};
}

export interface HlsSupportInput {
	readonly browser?: HlsBrowserFlags;
	readonly mediaSource?: {
		readonly RunTimeTicks?: number | null;
		readonly MediaStreams?: readonly { readonly Codec?: string | null }[] | null;
	} | null;
	readonly mediaType?: string | null;
}

/**
 * Reproduit `enableHlsJsPlayerForCodecs` / `enableHlsJsPlayer` :
 * hls.js est utilisé partout où `MediaSource` existe, sauf iOS, Tizen, webOS
 * et Safari en VOD (HLS natif). Safari + VP9 force hls.js.
 */
export function shouldUseHlsJs(input: HlsSupportInput): boolean {
	const browser = input.browser ?? {};
	const codecs = input.mediaSource?.MediaStreams ?? [];

	// Workaround VP9 Safari : le HLS natif du bureau ne lit pas VP9.
	if (!browser.ios && browser.safari && codecs.some((stream) => stream.Codec === 'vp9')) {
		return true;
	}

	if (browser.hasMediaSource === false) return false;

	// hls.js n'a pas de support iOS fiable ; les TV natives savent chercher.
	if (browser.ios || browser.tizen || browser.web0s) return false;

	if (browser.canPlayNativeHls) {
		// Android WebView : le HLS natif a des problèmes de compatibilité.
		if (browser.android && (input.mediaType === 'Audio' || input.mediaType === 'Video')) {
			return true;
		}
		// Chromium 141+ a un HLS natif qui ne sait pas changer de playlist HDR/SDR.
		if (browser.chrome || browser.edgeChromium || browser.opera) return true;
		// Safari VOD : le natif suffit ; le direct sans durée garde hls.js.
		if (input.mediaSource?.RunTimeTicks) return false;
	}

	return true;
}

/** Secondes de reprise déjà appliquées par le serveur pour un transcode progressif. */
function isHlsDecision(decision: PlaybackDecision): boolean {
	const protocol = String(decision.mediaSource?.TranscodingSubProtocol ?? '').toLowerCase();
	const mime = String(decision.mimeType ?? '').toLowerCase();
	const url = decision.url ?? '';

	return protocol === 'hls' || mime.includes('mpegurl') || /\.m3u8(?:$|[?#])/i.test(url);
}

function withStartPosition(url: string, seconds: number): string {
	if (!(seconds > 0)) return url;

	const hash = url.indexOf('#');
	if (hash === -1) return `${url}#t=${seconds}`;

	const base = url.slice(0, hash);
	const fragment = url.slice(hash + 1);
	return `${base}#${fragment}${fragment ? '&' : ''}t=${seconds}`;
}

export type HlsStrategy = 'hlsjs' | 'native';

export interface HlsPlaybackSource {
	readonly mode: Extract<PlaybackMode, 'transcode'>;
	/** URL exacte de la décision, avec `#t=` si reprise (référence `plugin.js:601`). */
	readonly src: string;
	readonly type: string | null;
	readonly resumedAt: number;
	readonly isHls: boolean;
	readonly strategy: HlsStrategy;
}

export type HlsPlaybackUnavailableReason = 'not-transcode' | 'no-source';

export type HlsPlaybackPlan =
	| {
			readonly status: 'ready';
			readonly source: HlsPlaybackSource;
			readonly config: HlsJsConfig;
	  }
	| {
			readonly status: 'unavailable';
			readonly reason: HlsPlaybackUnavailableReason;
			readonly mode: PlaybackMode;
			readonly reasons: readonly string[];
	  };

export interface ResolveHlsPlaybackOptions {
	readonly startPositionTicks?: number | null;
	readonly maxStreamingBitrate?: number;
	readonly withCredentials?: boolean;
	/** Drapeaux explicites (tests) ; sinon dérivés de `capabilities`. */
	readonly browser?: HlsBrowserFlags;
	readonly capabilities?: DeclaredCapabilities | null;
	readonly supportsMediaSource?: boolean;
}

/**
 * Résout une décision `transcode` en source HLS ou native. Une URL absente ne
 * produit jamais de `<video>` : le composant affiche l'état d'erreur.
 */
export function resolveHlsPlayback(
	decision: PlaybackDecision,
	options: ResolveHlsPlaybackOptions = {}
): HlsPlaybackPlan {
	const reasons = decision.reasons ?? [];

	if (decision.mode !== 'transcode') {
		return { status: 'unavailable', reason: 'not-transcode', mode: decision.mode, reasons };
	}

	const url = decision.url?.trim();
	if (!url) {
		return { status: 'unavailable', reason: 'no-source', mode: decision.mode, reasons };
	}

	const browser =
		options.browser ??
		browserFlagsFromCapabilities(options.capabilities, {
			supportsMediaSource: options.supportsMediaSource
		});
	const isHls = isHlsDecision(decision);
	const resumedAt = ticksToSeconds(options.startPositionTicks);
	const strategy: HlsStrategy =
		isHls &&
		shouldUseHlsJs({
			browser,
			mediaSource: decision.mediaSource,
			mediaType: 'Video'
		})
			? 'hlsjs'
			: 'native';

	return {
		status: 'ready',
		source: {
			mode: 'transcode',
			src: withStartPosition(url, resumedAt),
			type: isHls ? (decision.mimeType ?? HLS_MIME_TYPE) : (decision.mimeType ?? null),
			resumedAt,
			isHls,
			strategy
		},
		config: buildHlsConfig({
			startPositionTicks: options.startPositionTicks,
			maxStreamingBitrate: options.maxStreamingBitrate,
			withCredentials: options.withCredentials,
			browser
		})
	};
}

/** Action à appliquer sur une erreur hls.js. */
export type HlsErrorAction =
	| 'ignore'
	| 'fail-server'
	| 'fail-network'
	| 'start-load'
	| 'recover-media'
	| 'swap-codec-recover'
	| 'fail';

export interface HlsErrorInfo {
	readonly type?: string | null;
	readonly details?: string | null;
	readonly fatal?: boolean | null;
	/** `data.response?.code` remonté par hls.js. */
	readonly responseCode?: number | null;
}

export interface HlsRecoveryOptions {
	/** Fenêtre de la référence (`htmlMediaHelper.js:94`). */
	readonly windowMs?: number;
	readonly maxNetworkRecoveries?: number;
	readonly maxMediaRecoveries?: number;
}

function isNetworkError(type: string | null | undefined): boolean {
	const normalized = (type ?? '').toLowerCase();
	return normalized === 'networkerror' || normalized === 'network_error';
}

function isMediaError(type: string | null | undefined): boolean {
	const normalized = (type ?? '').toLowerCase();
	return normalized === 'mediaerror' || normalized === 'media_error';
}

/**
 * Politique de reprise bornée d'une instance de lecteur.
 *
 * La référence (module-global) réessaie `startLoad()` sans limite et garde les
 * dates de reprise partagées entre lecteurs. Ici l'état est par instance et les
 * compteurs sont plafonnés, pour ne jamais boucler sur une playlist morte.
 */
export class HlsRecoveryController {
	private readonly windowMs: number;
	private readonly maxNetworkRecoveries: number;
	private readonly maxMediaRecoveries: number;
	private networkRecoveries = 0;
	private mediaRecoveries = 0;
	private lastMediaRecover: number | null = null;
	private lastSwap: number | null = null;

	constructor(options: HlsRecoveryOptions = {}) {
		this.windowMs = options.windowMs ?? REFERENCE_HLS.mediaRecoveryWindowMs;
		this.maxNetworkRecoveries = options.maxNetworkRecoveries ?? 3;
		this.maxMediaRecoveries = options.maxMediaRecoveries ?? 4;
	}

	reset(): void {
		this.networkRecoveries = 0;
		this.mediaRecoveries = 0;
		this.lastMediaRecover = null;
		this.lastSwap = null;
	}

	next(error: HlsErrorInfo, now: number = Date.now()): HlsErrorAction {
		if (!error.fatal) return 'ignore';

		if (isNetworkError(error.type)) {
			const code = error.responseCode;
			// `htmlMediaHelper.js:262-280` : une réponse HTTP >= 400 est définitive.
			if (code != null && code >= 400) return 'fail-server';
			// `:286-302` : code 0 = CORS/access control, pas de reprise.
			if (code === 0) return 'fail-network';
			if (this.networkRecoveries >= this.maxNetworkRecoveries) return 'fail';

			this.networkRecoveries += 1;
			return 'start-load';
		}

		if (isMediaError(error.type)) {
			if (this.mediaRecoveries >= this.maxMediaRecoveries) return 'fail';

			// `htmlMediaHelper.js:94-116` : recoverMediaError, puis swap audio.
			if (this.lastMediaRecover == null || now - this.lastMediaRecover > this.windowMs) {
				this.lastMediaRecover = now;
				this.mediaRecoveries += 1;
				return 'recover-media';
			}
			if (this.lastSwap == null || now - this.lastSwap > this.windowMs) {
				this.lastSwap = now;
				this.mediaRecoveries += 1;
				return 'swap-codec-recover';
			}
			return 'fail';
		}

		return 'fail';
	}
}
