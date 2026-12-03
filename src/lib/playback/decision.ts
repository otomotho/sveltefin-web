/**
 * Décision de lecture : interprète la réponse `PlaybackInfo` exactement comme
 * `jellyfin-web@6d967b1` (`src/components/playback/playbackmanager.js`) et
 * produit l'URL que le lecteur (#32/#33) ouvrira.
 *
 * Aucun mode n'est deviné localement à partir des codecs : le serveur renvoie
 * `SupportsDirectPlay` / `SupportsDirectStream` / `SupportsTranscoding` et, si
 * besoin, `TranscodingUrl` + `TranscodingReasons`. Le client choisit la source
 * optimale avec la même priorité que la référence.
 */
import type { MediaSourceInfo, PlaybackErrorCode } from '../api/index.js';

export type PlaybackMode = 'direct' | 'remux' | 'transcode';

/** Champs renvoyés par Jellyfin 12.4 mais absents du SDK 1.0.2. */
export interface MediaSourceWithReasons extends MediaSourceInfo {
	TranscodingReasons?: string[] | null;
	/** URL de flux pré-construite (audio `universal`, items locaux). */
	StreamUrl?: string | null;
}

/** Source choisie, avec le verdict local de direct play de la référence. */
export type SelectedMediaSource = MediaSourceWithReasons & {
	enableDirectPlay?: boolean;
};

export interface PlaybackDecision {
	readonly mode: PlaybackMode;
	readonly url: string;
	/** `TranscodingReasons` du serveur, vides pour un direct play. */
	readonly reasons: readonly string[];
	readonly mediaSourceId: string;
	readonly audioIndex: number | null;
	readonly subtitleIndex: number | null;
	readonly mediaSource: SelectedMediaSource;
	readonly playSessionId?: string | null;
	readonly mimeType?: string;
	/** Position à laquelle le flux transcode doit démarrer (ticks). */
	readonly transcodingOffsetTicks?: number;
}

export interface DecisionContext {
	readonly baseUrl: string;
	readonly accessToken?: string;
	readonly deviceId: string;
	readonly itemId: string;
	readonly mediaType?: string | null;
	readonly startTimeTicks?: number;
	/** `appHost.supports(RemoteVideo)` ; par défaut vrai. */
	readonly supportsRemoteVideo?: boolean;
	/** Test de joignabilité de l'hôte pour les sources `Http` directes. */
	readonly isHostReachable?: (source: MediaSourceWithReasons) => boolean;
	readonly requestedAudioIndex?: number | null;
	readonly requestedSubtitleIndex?: number | null;
}

export type PlaybackNegotiationErrorKind =
	| 'unsupported-media-type'
	| 'no-media-source'
	| 'not-allowed'
	| 'no-compatible-stream'
	| 'rate-limit-exceeded';

export class PlaybackNegotiationError extends Error {
	readonly kind: PlaybackNegotiationErrorKind;
	readonly errorCode?: PlaybackErrorCode;

	constructor(kind: PlaybackNegotiationErrorKind, errorCode?: PlaybackErrorCode) {
		super(describePlaybackError(kind));
		this.name = 'PlaybackNegotiationError';
		this.kind = kind;
		this.errorCode = errorCode;
	}
}

function describePlaybackError(kind: PlaybackNegotiationErrorKind): string {
	switch (kind) {
		case 'unsupported-media-type':
			return 'Ce type de média ne passe pas par la négociation de lecture.';
		case 'no-compatible-stream':
			return 'Le serveur ne trouve aucun flux compatible avec cet appareil.';
		case 'not-allowed':
			return 'La lecture de ce média est interdite par le serveur.';
		case 'rate-limit-exceeded':
			return 'Trop de lectures simultanées : réessayez dans un instant.';
		case 'no-media-source':
			return 'Aucune source lisible n’a été renvoyée par le serveur.';
	}
}

/** Traduit `PlaybackInfoResponse.ErrorCode` en erreur décidable. */
export function mapPlaybackError(errorCode: PlaybackErrorCode): PlaybackNegotiationError {
	switch (errorCode) {
		case 'NoCompatibleStream':
			return new PlaybackNegotiationError('no-compatible-stream', errorCode);
		case 'NotAllowed':
			return new PlaybackNegotiationError('not-allowed', errorCode);
		case 'RateLimitExceeded':
			return new PlaybackNegotiationError('rate-limit-exceeded', errorCode);
		default:
			return new PlaybackNegotiationError('no-media-source', errorCode);
	}
}

function encodeQueryValue(value: unknown): string | undefined {
	if (value === undefined || value === null) return undefined;
	return String(value);
}

/**
 * Ajoute une query dans l'ordre d'insertion, en ignorant les valeurs absentes
 * (comportement de `api.getUri` de la référence).
 */
export function appendQuery(path: string, params: Readonly<Record<string, unknown>>): string {
	const search = new URLSearchParams();

	for (const [key, value] of Object.entries(params)) {
		const encoded = encodeQueryValue(value);
		if (encoded !== undefined) search.set(key, encoded);
	}

	const query = search.toString();
	return query ? `${path}?${query}` : path;
}

/** Joint une origine et un chemin, en conservant un éventuel préfixe d'URL. */
export function resolveUrl(baseUrl: string, path: string): string {
	if (/^[a-z][a-z0-9+.-]*:\/\//i.test(path)) return path;
	return `${baseUrl.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
}

function isFolderRip(source: MediaSourceWithReasons): boolean {
	// Le SDK 1.0.2 ne liste pas les valeurs serveur `BluRay`/`Dvd`/`HdDvd`.
	const videoType = source.VideoType as string | undefined;
	return videoType === 'BluRay' || videoType === 'Dvd' || videoType === 'HdDvd';
}

/**
 * Verdict local de direct play de la référence (`supportsDirectPlay`) : une
 * source `File` n'est jamais ouverte directement par le navigateur, même si
 * `SupportsDirectPlay` est vrai — on passe par l'endpoint `stream` statique.
 */
export function supportsDirectPlay(
	source: MediaSourceWithReasons,
	context: DecisionContext
): boolean {
	if (!(source.SupportsDirectPlay || isFolderRip(source))) return false;
	if (source.IsRemote && context.supportsRemoteVideo === false) return false;

	if (source.Protocol === 'Http' && Object.keys(source.RequiredHttpHeaders ?? {}).length === 0) {
		if (!source.SupportsDirectStream && !source.SupportsTranscoding) return true;
		return context.isHostReachable?.(source) ?? true;
	}

	return false;
}

/**
 * Priorité identique à `getOptimalMediaSource` : la version propre de l'item
 * si elle est lisible, sinon direct play, direct stream, transcode, puis la
 * première source.
 */
export function chooseMediaSource(
	sources: readonly MediaSourceWithReasons[],
	itemId: string,
	context: DecisionContext
): SelectedMediaSource {
	const versions: SelectedMediaSource[] = sources.map((source) => ({
		...source,
		enableDirectPlay: supportsDirectPlay(source, context)
	}));

	if (versions.length === 0) {
		throw new PlaybackNegotiationError('no-media-source');
	}

	const ownSource = versions.find((source) => source.Id === itemId);
	if (
		ownSource &&
		(ownSource.enableDirectPlay || ownSource.SupportsDirectStream || ownSource.SupportsTranscoding)
	) {
		return ownSource;
	}

	return (
		versions.find((source) => source.enableDirectPlay) ??
		versions.find((source) => source.SupportsDirectStream) ??
		versions.find((source) => source.SupportsTranscoding) ??
		versions[0]
	);
}

function mediaSourceId(source: SelectedMediaSource, itemId: string): string {
	return source.Id ?? itemId;
}

/**
 * Construit la décision finale depuis la source choisie. Les URL reproduisent
 * `createStreamInfo` de la référence, y compris `ApiKey` et `Static=true`.
 */
export function buildPlaybackDecision(
	source: SelectedMediaSource,
	context: DecisionContext,
	playSessionId?: string | null
): PlaybackDecision {
	const container = (source.Container ?? '').toLowerCase();
	const audioIndex = source.DefaultAudioStreamIndex ?? context.requestedAudioIndex ?? null;
	const subtitleIndex = source.DefaultSubtitleStreamIndex ?? context.requestedSubtitleIndex ?? null;

	let mode: PlaybackMode = 'transcode';
	let url: string | undefined;
	let mimeType: string | undefined;
	let transcodingOffsetTicks = 0;

	if (context.mediaType === 'Video' || context.mediaType === 'Audio') {
		// La référence renseigne le type MIME du conteneur avant de choisir.
		mimeType = mimeTypeForContainer(container);

		if (source.enableDirectPlay) {
			url = source.Path ?? undefined;
			mode = 'direct';
		} else if (source.StreamUrl) {
			// Flux audio « universal » de la référence : le serveur choisit,
			// `playMethod` reste Transcode (comportement identique).
			url = source.StreamUrl;
			mode = 'transcode';
		} else if (source.SupportsDirectPlay || source.SupportsDirectStream) {
			const prefix = context.mediaType === 'Video' ? 'Videos' : 'Audio';
			url = resolveUrl(
				context.baseUrl,
				appendQuery(`${prefix}/${context.itemId}/stream.${container}`, {
					Static: true,
					mediaSourceId: mediaSourceId(source, context.itemId),
					deviceId: context.deviceId,
					ApiKey: context.accessToken,
					Tag: source.ETag,
					LiveStreamId: source.LiveStreamId
				})
			);
			mode = source.SupportsDirectPlay ? 'direct' : 'remux';
		} else if (source.SupportsTranscoding) {
			if (!source.TranscodingUrl) {
				throw new PlaybackNegotiationError('no-media-source');
			}

			url = resolveUrl(context.baseUrl, source.TranscodingUrl);
			mode = 'transcode';

			if (source.TranscodingSubProtocol === 'hls') {
				mimeType = 'application/x-mpegURL';
			} else {
				mimeType = mimeTypeForContainer(source.TranscodingContainer);
				if (!url.toLowerCase().includes('copytimestamps=true')) {
					transcodingOffsetTicks = context.startTimeTicks ?? 0;
				}
			}
		}
	} else {
		url = source.Path ?? undefined;
		mode = 'direct';
	}

	// Repli de la référence pour les items hors serveur (fichier local).
	if (!url && source.SupportsDirectPlay) {
		url = source.Path ?? undefined;
		mode = 'direct';
	}

	if (!url) {
		throw new PlaybackNegotiationError('no-media-source');
	}

	return {
		mode,
		url,
		reasons: source.TranscodingReasons ?? [],
		mediaSourceId: mediaSourceId(source, context.itemId),
		audioIndex,
		subtitleIndex,
		mediaSource: source,
		playSessionId,
		...(mimeType ? { mimeType } : {}),
		...(transcodingOffsetTicks ? { transcodingOffsetTicks } : {})
	};
}

function mimeTypeForContainer(container: string | null | undefined): string | undefined {
	switch ((container ?? '').toLowerCase()) {
		case 'mp4':
		case 'm4v':
			return 'video/mp4';
		case 'webm':
			return 'video/webm';
		case 'mkv':
			return 'video/x-matroska';
		case 'ts':
			return 'video/mp2t';
		case 'mp3':
			return 'audio/mpeg';
		case 'aac':
			return 'audio/aac';
		case 'flac':
			return 'audio/flac';
		default:
			return undefined;
	}
}
