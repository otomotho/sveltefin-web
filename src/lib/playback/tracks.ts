/**
 * Changement de piste audio / sous-titre sans casser la lecture (#35).
 *
 * Reproduction de `jellyfin-web@6d967b1`
 * (`src/components/playback/playbackmanager.js`) :
 *
 * - `changeAudioStream` cycle les pistes audio ; `setAudioStreamIndex` renvoie
 *   un `PlaybackInfo` avec `AudioStreamIndex` et la position courante quand le
 *   navigateur ne sait pas changer de piste (Chrome) ou que la piste n'est pas
 *   supportée par le profil (`isAudioStreamSupported`) ;
 * - `changeSubtitleStream` / `setSubtitleStreamIndex` n'ouvre un nouveau flux
 *   que si le rendu client ne suffit pas : une piste EXTERNAL, ou EMBED en
 *   lecture directe/remux, est appliquée par l'overlay ; une piste incrustée
 *   (`Encode`, EMBED en transcode, HLS, Drop) exige un nouveau flux ;
 * - `changeStream` rejoue `PlaybackInfo` avec `StartTimeTicks` égal à la
 *   position courante, puis le lecteur seeke à cette position.
 *
 * Ce module est pur et sans UI : la page fournit la position et applique la
 * décision retournée.
 */
import type {
	BaseItemDto,
	JellyfinApiClient,
	MediaSourceInfo,
	MediaStream,
	SubtitleDeliveryMethod
} from '../api/index.js';
import type { PlaybackDeviceProfile } from './device-profile.js';
import type { PlaybackDecision } from './decision.js';
import { negotiatePlayback } from './negotiation.js';
import {
	normalizeLanguage,
	parseLanguagePreferences,
	selectSubtitleIndex,
	type SubtitleSelectionOptions
} from './subtitles.js';

export interface AudioTrackInfo {
	readonly index: number;
	readonly kind: 'audio';
	readonly language: string | null;
	readonly displayTitle: string | null;
	readonly codec: string | null;
	readonly profile: string | null;
	readonly channels: number | null;
	readonly isDefault: boolean;
	readonly isForced: boolean;
	readonly stream: MediaStream;
}

export interface SubtitleTrackInfo {
	readonly index: number;
	readonly kind: 'subtitle';
	readonly language: string | null;
	readonly displayTitle: string | null;
	readonly codec: string | null;
	readonly isDefault: boolean;
	readonly isForced: boolean;
	readonly isExternal: boolean;
	readonly deliveryMethod: SubtitleDeliveryMethod;
	readonly stream: MediaStream;
}

export type TrackInfo = AudioTrackInfo | SubtitleTrackInfo;

type TrackSource = Pick<MediaSourceInfo, 'MediaStreams' | 'DefaultAudioStreamIndex'>;
type SubtitleSource = Pick<MediaSourceInfo, 'MediaStreams' | 'DefaultSubtitleStreamIndex'>;

export class TrackSelectionError extends Error {
	readonly kind: 'unknown-audio-track' | 'unknown-subtitle-track';

	constructor(kind: 'unknown-audio-track' | 'unknown-subtitle-track') {
		super(
			kind === 'unknown-audio-track'
				? 'Cette piste audio n’existe pas dans la source.'
				: 'Cette piste de sous-titres n’existe pas dans la source.'
		);
		this.name = 'TrackSelectionError';
		this.kind = kind;
	}
}

/** Pistes audio de la source, dans l'ordre de `MediaStreams`. */
export function listAudioTracks(source: TrackSource): AudioTrackInfo[] {
	return (source.MediaStreams ?? [])
		.filter((stream) => stream.Type === 'Audio' && typeof stream.Index === 'number')
		.map((stream) => ({
			index: stream.Index as number,
			kind: 'audio' as const,
			language: stream.Language ?? null,
			displayTitle: stream.DisplayTitle ?? null,
			codec: stream.Codec ?? null,
			profile: stream.Profile ?? null,
			channels: stream.Channels ?? null,
			isDefault: stream.IsDefault === true,
			isForced: stream.IsForced === true,
			stream
		}));
}

/** Pistes de sous-titres de la source, y compris celles incrustées par le serveur. */
export function listSubtitleTracks(source: SubtitleSource): SubtitleTrackInfo[] {
	return (source.MediaStreams ?? [])
		.filter((stream) => stream.Type === 'Subtitle' && typeof stream.Index === 'number')
		.map((stream) => ({
			index: stream.Index as number,
			kind: 'subtitle' as const,
			language: stream.Language ?? null,
			displayTitle: stream.DisplayTitle ?? null,
			codec: stream.Codec ?? null,
			isDefault: stream.IsDefault === true,
			isForced: stream.IsForced === true,
			isExternal: stream.IsExternal === true,
			deliveryMethod: subtitleDeliveryMethod(stream),
			stream
		}));
}

export interface DefaultAudioTrackOptions {
	/** `PlayDefaultAudioTrack` : vrai = ignorer la langue et suivre le fichier. */
	readonly playDefaultAudioTrack?: boolean | null;
	/** `AudioLanguagePreference` (`fr`, `fr,en`, …). */
	readonly languagePreference?: string | null;
}

/**
 * Piste audio par défaut : la langue préférée l'emporte sauf si
 * `PlayDefaultAudioTrack` demande explicitement le défaut du fichier. Repli
 * sur `DefaultAudioStreamIndex`, puis sur la piste marquée défaut, puis la
 * première.
 */
export function defaultAudioTrackIndex(
	source: TrackSource,
	options: DefaultAudioTrackOptions = {}
): number | null {
	const tracks = listAudioTracks(source);
	if (tracks.length === 0) return null;

	const preferences = parseLanguagePreferences(options.languagePreference);
	const preferred =
		preferences.length > 0
			? tracks.find(
					(track) =>
						track.language !== null &&
						preferences.includes(normalizeLanguage(track.language))
				)
			: undefined;

	if (options.playDefaultAudioTrack !== true && preferred) return preferred.index;

	const serverDefault = source.DefaultAudioStreamIndex;
	if (serverDefault != null && tracks.some((track) => track.index === serverDefault)) {
		return serverDefault;
	}

	if (preferred) return preferred.index;

	return tracks.find((track) => track.isDefault)?.index ?? tracks[0]?.index ?? null;
}

/**
 * Piste de sous-titres par défaut selon `SubtitleMode`/`SubtitleLanguagePreference`
 * (même logique que #34, réutilisée pour la sélection avant lecture).
 */
export function defaultSubtitleTrackIndex(
	source: SubtitleSource,
	options: SubtitleSelectionOptions = {}
): number | null {
	return selectSubtitleIndex(source.MediaStreams ?? [], {
		...options,
		serverDefaultIndex:
			options.serverDefaultIndex !== undefined
				? options.serverDefaultIndex
				: (source.DefaultSubtitleStreamIndex ?? null)
	});
}

function subtitleDeliveryMethod(stream: MediaStream): SubtitleDeliveryMethod {
	if (stream.DeliveryMethod) return stream.DeliveryMethod;
	return stream.IsExternal ? 'External' : 'Embed';
}

/**
 * `includesAny` de la référence (`src/utils/container.ts`) : une liste vide
 * accepte tout, `-` inverse le test.
 */
function includesAny(list: string | null | undefined, search: string): boolean {
	if (!list) return true;

	let inverse = false;
	let candidate = list;
	if (candidate.startsWith('-')) {
		inverse = true;
		candidate = candidate.slice(1);
	}

	const values = candidate.split(',').filter(Boolean);
	if (values.length === 0) return true;

	const found = search
		.toLowerCase()
		.split(',')
		.filter(Boolean)
		.some((entry) => values.includes(entry));

	return inverse ? !found : found;
}

/**
 * `isAudioStreamSupported` de la référence : la piste doit être couverte par
 * un profil de direct play vidéo (conteneur + codec audio). C'est ce test qui
 * décide si un changement de piste peut rester local ou exige un transcode.
 */
export function isAudioStreamSupported(
	source: Pick<MediaSourceInfo, 'MediaStreams' | 'Container'>,
	index: number,
	profile: PlaybackDeviceProfile
): boolean {
	const track = listAudioTracks(source).find((candidate) => candidate.index === index);
	const codec = (track?.codec ?? '').toLowerCase();
	if (!track || !codec) return false;

	const container = (source.Container ?? '').toLowerCase();
	const profiles = profile.DirectPlayProfiles ?? [];

	return profiles.some(
		(entry) =>
			entry.Type === 'Video' &&
			includesAny((entry.Container ?? '').toLowerCase(), container) &&
			includesAny((entry.AudioCodec ?? '').toLowerCase(), codec)
	);
}

/** Paramètres du nouveau flux : la page y ajoute la position courante. */
export interface TrackChangeContext {
	readonly client: Pick<JellyfinApiClient, 'baseUrl' | 'accessToken' | 'getPostedPlaybackInfo'>;
	readonly item: BaseItemDto;
	readonly userId: string;
	readonly deviceId: string;
	readonly profile: PlaybackDeviceProfile;
	readonly maxStreamingBitrate: number;
	/** Décision en cours de lecture. */
	readonly decision: PlaybackDecision;
	/** Position à conserver (ticks Jellyfin). */
	readonly positionTicks: number;
	readonly mediaSourceId?: string | null;
}

/**
 * Résultat d'un changement de piste. `restart` faux signifie que la décision
 * est applicable au lecteur en cours (sous-titre rendu côté client) ; vrai
 * signifie qu'il faut ré-ouvrir le flux et seeker à `positionTicks`.
 */
export interface TrackSelection {
	readonly decision: PlaybackDecision;
	readonly positionTicks: number;
	readonly restart: boolean;
	readonly audioIndex: number | null;
	readonly subtitleIndex: number | null;
	/** Vrai si la piste audio demandée n'est pas couverte par le profil. */
	readonly audioTranscoded: boolean;
	/** Vrai si l'URL de transcode copie la vidéo (`VideoCodec=copy`). */
	readonly videoCopied: boolean;
}

function queryParam(url: string, name: string): string | null {
	try {
		return new URL(url, 'http://localhost').searchParams.get(name);
	} catch {
		return null;
	}
}

/**
 * `true` quand le flux transcode la vidéo en copie (`VideoCodec=copy`), donc
 * un transcode audio seul. C'est le serveur qui le décide à partir du
 * `DeviceProfile` et de `AllowVideoStreamCopy`.
 */
export function isVideoCopied(decision: PlaybackDecision): boolean {
	if (decision.mode !== 'transcode') return false;

	const codec = queryParam(decision.url, 'VideoCodec')?.toLowerCase();
	if (codec === 'copy' || codec === 'none') return true;

	const reasons = (decision.reasons ?? []).map((reason) => reason.toLowerCase());
	const audioOnly = reasons.some(
		(reason) => reason === 'audiocodecnotsupported' || reason === 'audiobitratenotsupported'
	);
	return audioOnly && !reasons.some((reason) => reason.startsWith('video'));
}

function playMethodFor(decision: PlaybackDecision): 'DirectPlay' | 'DirectStream' | 'Transcode' {
	return decision.mode === 'transcode'
		? 'Transcode'
		: decision.mode === 'remux'
			? 'DirectStream'
			: 'DirectPlay';
}

/**
 * Change de piste audio. Le flux est toujours ré-ouvert à `positionTicks` :
 * c'est ce que fait la référence sur un navigateur qui ne sait pas changer de
 * piste (`canSetAudioStreamIndex` faux). `AllowVideoStreamCopy` reste vrai
 * pour que le serveur puisse copier la vidéo quand seule l'audio change.
 */
export async function selectAudioTrack(
	context: TrackChangeContext,
	index: number
): Promise<TrackSelection> {
	const tracks = listAudioTracks(context.decision.mediaSource);
	if (!tracks.some((track) => track.index === index)) {
		throw new TrackSelectionError('unknown-audio-track');
	}

	const supported = isAudioStreamSupported(context.decision.mediaSource, index, context.profile);

	const decision = await negotiatePlayback({
		client: context.client,
		item: context.item,
		userId: context.userId,
		deviceId: context.deviceId,
		profile: context.profile,
		maxStreamingBitrate: context.maxStreamingBitrate,
		startTimeTicks: context.positionTicks,
		audioStreamIndex: index,
		subtitleStreamIndex: context.decision.subtitleIndex,
		mediaSourceId: context.mediaSourceId ?? context.decision.mediaSourceId,
		isPlayback: true,
		enableDirectPlay: true,
		enableDirectStream: true,
		allowVideoStreamCopy: true,
		allowAudioStreamCopy: supported
	});

	const next: PlaybackDecision = { ...decision, audioIndex: index };

	return {
		decision: next,
		positionTicks: context.positionTicks,
		restart: true,
		audioIndex: index,
		subtitleIndex: next.subtitleIndex,
		audioTranscoded: !supported,
		videoCopied: isVideoCopied(next)
	};
}

function needsSubtitleRestart(
	current: SubtitleTrackInfo | null,
	next: SubtitleTrackInfo | null,
	playMethod: ReturnType<typeof playMethodFor>
): boolean {
	if (!current && !next) return false;

	if (!next) {
		// Désactiver : seul un sous-titre incrusté dans le flux transcode
		// nécessite de le retirer côté serveur.
		const delivery = current?.deliveryMethod;
		return delivery === 'Encode' || (delivery === 'Embed' && playMethod === 'Transcode');
	}

	// EXTERNAL toujours côté client ; EMBED côté client hors transcode.
	if (next.deliveryMethod === 'External') return false;
	if (next.deliveryMethod === 'Embed' && playMethod !== 'Transcode') return false;

	// Encode, HLS ou EMBED dans un flux transcodé : le serveur doit refabriquer
	// le flux (incrustation ou ajout de la piste).
	return true;
}

/**
 * Change de piste de sous-titres. Une piste externe (ou EMBED en
 * direct/remux) est rendue par l'overlay sans toucher au flux : `restart`
 * vaut faux et `decision.subtitleIndex` porte le nouvel index. Sinon un
 * `PlaybackInfo` est rejoué avec `SubtitleStreamIndex` et la position.
 */
export async function selectSubtitleTrack(
	context: TrackChangeContext,
	index: number
): Promise<TrackSelection> {
	const tracks = listSubtitleTracks(context.decision.mediaSource);
	if (index >= 0 && !tracks.some((track) => track.index === index)) {
		throw new TrackSelectionError('unknown-subtitle-track');
	}

	const current = tracks.find((track) => track.index === context.decision.subtitleIndex) ?? null;
	const next = index >= 0 ? (tracks.find((track) => track.index === index) ?? null) : null;
	const playMethod = playMethodFor(context.decision);

	if (!needsSubtitleRestart(current, next, playMethod)) {
		const decision: PlaybackDecision = { ...context.decision, subtitleIndex: index };
		return {
			decision,
			positionTicks: context.positionTicks,
			restart: false,
			audioIndex: decision.audioIndex,
			subtitleIndex: index,
			audioTranscoded: false,
			videoCopied: isVideoCopied(decision)
		};
	}

	const decision = await negotiatePlayback({
		client: context.client,
		item: context.item,
		userId: context.userId,
		deviceId: context.deviceId,
		profile: context.profile,
		maxStreamingBitrate: context.maxStreamingBitrate,
		startTimeTicks: context.positionTicks,
		audioStreamIndex: context.decision.audioIndex,
		subtitleStreamIndex: index,
		mediaSourceId: context.mediaSourceId ?? context.decision.mediaSourceId,
		isPlayback: true,
		enableDirectPlay: true,
		enableDirectStream: true,
		allowVideoStreamCopy: true
	});

	const nextDecision: PlaybackDecision = { ...decision, subtitleIndex: index };

	return {
		decision: nextDecision,
		positionTicks: context.positionTicks,
		restart: true,
		audioIndex: nextDecision.audioIndex,
		subtitleIndex: index,
		audioTranscoded: false,
		videoCopied: isVideoCopied(nextDecision)
	};
}

/** Piste audio suivante, en boucle (comportement de `changeAudioStream`). */
export function nextAudioIndex(
	tracks: readonly AudioTrackInfo[],
	current: number | null | undefined
): number | null {
	if (tracks.length === 0) return null;
	const at = tracks.findIndex((track) => track.index === current);
	return tracks[(at + 1) % tracks.length]?.index ?? null;
}

/**
 * Piste de sous-titres suivante, en boucle, avec la désactivation (-1) entre
 * la dernière piste et la première (comportement de `changeSubtitleStream`).
 */
export function nextSubtitleIndex(
	tracks: readonly SubtitleTrackInfo[],
	current: number | null | undefined
): number | null {
	if (tracks.length === 0) return -1;
	if (current == null || current === -1) return tracks[0]?.index ?? -1;
	const at = tracks.findIndex((track) => track.index === current);
	if (at === -1) return tracks[0]?.index ?? -1;
	if (at === tracks.length - 1) return -1;
	return tracks[at + 1]?.index ?? -1;
}
