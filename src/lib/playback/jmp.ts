/**
 * Pont Jellyfin Media Player (JMP), repris de `jellyfin-desktop`
 * (`native/nativeshell.js`, `native/mpvVideoPlayer.js`) en version minimale.
 *
 * JMP charge le client web du serveur dans un QWebEngine et injecte
 * `window.NativeShell` + un objet QWebChannel `window.api.player`. Le client de
 * référence s'en sert pour deux choses, que l'on reprend ici :
 *
 * 1. **le profil d'appareil** : `NativeShell.AppHost.getDeviceProfile()` décrit
 *    mpv (direct play de tout, transcode HLS en secours) — sans lui, le profil
 *    navigateur de QtWebEngine n'annonce aucun codec et le serveur répond
 *    « aucune source lisible » ;
 * 2. **le lecteur** : `api.player.load(url, {startMilliseconds}, streamdata,
 *    audioIndex, subtitleIndex, cb)` joue le flux dans mpv, avec des signaux
 *    (position, durée, pause, buffer, fin, erreur) et des commandes
 *    (`play/pause/seekTo/setVolume/...`). Les unités natives sont les
 *    **millisecondes** (`seekTo`, `positionUpdate`, `updateDuration`).
 *
 * `JmpMediaElement` expose le sous-ensemble d'`HTMLMediaElement` utilisé par
 * l'OSD, le reporting et la page vidéo : le lecteur mpv se branche donc sans
 * toucher au reste du client.
 */
import type { BaseItemDto } from '../api/index.js';
import type { PlaybackDecision } from './decision.js';
import type { PlaybackDeviceProfile } from './device-profile.js';

/** Signal QWebChannel (`connect`/`disconnect` sur une fonction). */
export interface JmpSignal {
	connect(callback: (...args: never[]) => void): void;
	disconnect(callback: (...args: never[]) => void): void;
}

/** Sous-ensemble de `window.api.player` utilisé par le client. */
export interface JmpPlayerApi {
	load(
		url: string,
		options: { startMilliseconds: number; autoplay: boolean },
		metadata: Record<string, unknown>,
		audioStream: string,
		subtitleStream: string,
		callback?: () => void
	): void;
	stop(): void;
	play(): void;
	pause(): void;
	seekTo(milliseconds: number): void;
	getPosition(): number;
	getDuration(): number;
	setVolume(volume: number): void;
	setMuted(muted: boolean): void;
	setPlaybackRate(rate: number): void;
	setVideoRectangle(x: number, y: number, w: number, h: number): void;
	setSubtitleStream(index: string): void;
	setAudioStream(index: string): void;
	setSubtitleDelay(milliseconds: number): void;

	readonly playing: JmpSignal;
	readonly paused: JmpSignal;
	readonly positionUpdate: JmpSignal;
	readonly updateDuration: JmpSignal;
	readonly finished: JmpSignal;
	readonly error: JmpSignal;
	/** Absent sur JMP 1.12 (Qt 5), présent à partir de la v2 (Qt 6). */
	readonly buffering?: JmpSignal;
	/** Absent sur JMP 1.12 (Qt 5), présent à partir de la v2 (Qt 6). */
	readonly bufferedRangesUpdated?: JmpSignal;
}

/** Objet `window.api` (QWebChannel) réduit à ce qu'on utilise. */
interface JmpApi {
	readonly player?: JmpPlayerApi;
	readonly input?: { executeActions(actions: string[]): void };
}

interface JmpScope {
	readonly NativeShell?: {
		readonly AppHost?: {
			getDeviceProfile?: () => unknown;
			supports?: (command: string) => boolean;
		};
	};
	readonly apiPromise?: Promise<JmpApi>;
	readonly api?: JmpApi;
	readonly jmpInfo?: { readonly settings?: { readonly main?: { readonly fullscreen?: boolean } } };
}

export interface JmpBridge {
	/** Profil `mpv` fourni par JMP (direct play de tout, HLS en secours). */
	readonly deviceProfile: PlaybackDeviceProfile;
	/** Promesse du lecteur natif : `window.apiPromise` résolu. */
	readonly player: Promise<JmpPlayerApi | null>;
	readonly toggleFullscreen: () => void;
	readonly isFullscreen: () => boolean;
}

/**
 * Détecte JMP sans confondre les autres `NativeShell` (Tizen, client Android) :
 * seuls JMP expose un `AppHost.getDeviceProfile` **et** le pont `apiPromise`
 * du lecteur mpv.
 */
export function readJmpBridge(scope: JmpScope = globalThis as JmpScope): JmpBridge | null {
	const host = scope.NativeShell?.AppHost;
	if (typeof host?.getDeviceProfile !== 'function') return null;
	if (!scope.apiPromise && !scope.api?.player) return null;

	let profile: PlaybackDeviceProfile;
	try {
		profile = host.getDeviceProfile() as PlaybackDeviceProfile;
	} catch {
		return null;
	}
	if (!profile || !Array.isArray(profile.TranscodingProfiles)) return null;

	// `window.api` est posé par la coque après `apiPromise` : on garde la
	// dernière résolution pour les commandes (plein écran) pas encore prêtes.
	let currentApi: JmpApi | null = scope.api ?? null;
	const player = (currentApi ? Promise.resolve(currentApi) : (scope.apiPromise ?? Promise.resolve({})))
		.then((api) => {
			currentApi = api ?? currentApi;
			return currentApi?.player ?? null;
		});

	return {
		deviceProfile: profile,
		player,
		toggleFullscreen: () => currentApi?.input?.executeActions(['host:fullscreen']),
		isFullscreen: () => scope.jmpInfo?.settings?.main?.fullscreen === true
	};
}

type MediaEventType =
	| 'loadedmetadata'
	| 'durationchange'
	| 'timeupdate'
	| 'play'
	| 'playing'
	| 'pause'
	| 'waiting'
	| 'seeking'
	| 'seeked'
	| 'progress'
	| 'ratechange'
	| 'volumechange'
	| 'ended'
	| 'error';

interface TimeRangeLike {
	readonly length: number;
	start(index: number): number;
	end(index: number): number;
}

function rangesFrom(raw: unknown): TimeRangeLike {
	const pairs: Array<{ start: number; end: number }> = [];
	if (Array.isArray(raw)) {
		for (const entry of raw) {
			if (entry && typeof entry === 'object') {
				const start = Number((entry as { start?: unknown }).start);
				const end = Number((entry as { end?: unknown }).end);
				if (Number.isFinite(start) && Number.isFinite(end) && end >= start) {
					pairs.push({ start, end });
				}
			}
		}
	}
	return {
		length: pairs.length,
		start: (index) => pairs[index]?.start ?? 0,
		end: (index) => pairs[index]?.end ?? 0
	};
}

/** Index relatif d'une piste dans mpv (1 = première piste de son type). */
export function relativeTrackIndex(
	streams: readonly { Index?: number | null; Type?: string | null; IsExternal?: boolean }[],
	absoluteIndex: number | null | undefined,
	type: 'Audio' | 'Subtitle'
): number | null {
	if (absoluteIndex == null || absoluteIndex < 0) return null;

	let relative = 1;
	for (const stream of streams) {
		if (stream.Type !== type || stream.IsExternal) continue;
		if (stream.Index === absoluteIndex) return relative;
		relative += 1;
	}
	return null;
}

export interface JmpMediaLoadOptions {
	readonly decision: PlaybackDecision;
	readonly item: BaseItemDto;
	readonly startPositionTicks?: number | null;
	readonly autoplay?: boolean;
}

/**
 * Branche un signal QWebChannel s'il existe. JMP 1.12 (Qt 5, la version stable
 * de Windows et macOS) n'expose ni `buffering` ni `bufferedRangesUpdated`
 * (ajoutés avec la refonte Qt 6 / v2) : un `.connect()` direct lèverait un
 * `TypeError` et empêcherait `load()` d'être appelé (écran noir, 0:00).
 */
function connectSignal(
	signal: JmpSignal | undefined | null,
	callback: (...args: never[]) => void
): void {
	if (signal && typeof signal.connect === 'function') signal.connect(callback);
}

/**
 * Façade `HTMLMediaElement` d'un lecteur mpv.
 *
 * L'OSD, le reporting et la page lisent `currentTime`, `duration`, `paused`,
 * `volume`, `muted`, `playbackRate`, `buffered`, `seekable` et écoutent les
 * événements du média. Toutes les unités exposées sont celles du DOM
 * (**secondes**), la conversion ms ↔ s est faite ici.
 */
export class JmpMediaElement extends EventTarget {
	readonly player: JmpPlayerApi;

	#duration = 0;
	#currentTime = 0;
	#paused = true;
	#ended = false;
	#volume = 1;
	#muted = false;
	#playbackRate = 1;
	#buffered: TimeRangeLike = rangesFrom(null);
	#seekedTimer: ReturnType<typeof setTimeout> | null = null;
	#appliedAudio: string | null = null;
	#appliedSubtitle: string | null = null;

	constructor(player: JmpPlayerApi) {
		super();
		this.player = player;
		connectSignal(player.playing, this.#onPlaying as () => void);
		connectSignal(player.paused, this.#onPaused as () => void);
		connectSignal(player.positionUpdate, this.#onPosition as (ms: number) => void);
		connectSignal(player.updateDuration, this.#onDuration as (ms: number) => void);
		connectSignal(player.finished, this.#onFinished as () => void);
		connectSignal(player.buffering, this.#onBuffering as () => void);
		connectSignal(player.bufferedRangesUpdated, this.#onBuffered as (ranges: unknown) => void);
		connectSignal(player.error, this.#onError as () => void);
	}

	#emit(type: MediaEventType): void {
		this.dispatchEvent(new Event(type));
	}

	#onPlaying = (): void => {
		this.#paused = false;
		this.#ended = false;
		this.#emit('play');
		this.#emit('playing');
		this.player.setVideoRectangle(0, 0, 0, 0);
	};

	#onPaused = (): void => {
		this.#paused = true;
		this.#emit('pause');
	};

	#onPosition = (milliseconds: number): void => {
		const seconds = Number(milliseconds) / 1000;
		if (!Number.isFinite(seconds)) return;
		this.#currentTime = seconds;
		this.#emit('timeupdate');
	};

	#onDuration = (milliseconds: number): void => {
		const seconds = Number(milliseconds) / 1000;
		if (!Number.isFinite(seconds) || seconds <= 0) return;
		this.#duration = seconds;
		this.#emit('durationchange');
	};

	#onFinished = (): void => {
		this.#ended = true;
		this.#paused = true;
		this.#emit('pause');
		this.#emit('ended');
	};

	#onBuffering = (): void => {
		this.#emit('waiting');
	};

	#onBuffered = (ranges: unknown): void => {
		const parsed = rangesFrom(ranges);
		// `bufferedRangesUpdated` émet des **ticks Jellyfin** (100 ns), pas des
		// millisecondes comme le reste du pont.
		const ticksPerSecond = 10_000_000;
		this.#buffered = {
			length: parsed.length,
			start: (index) => parsed.start(index) / ticksPerSecond,
			end: (index) => parsed.end(index) / ticksPerSecond
		};
		this.#emit('progress');
	};

	#onError = (): void => {
		this.#emit('error');
	};

	get duration(): number {
		return this.#duration;
	}

	get currentTime(): number {
		return this.#currentTime;
	}

	set currentTime(seconds: number) {
		if (!Number.isFinite(seconds)) return;
		this.#currentTime = seconds;
		this.#emit('seeking');
		this.player.seekTo(Math.round(seconds * 1000));
		if (this.#seekedTimer !== null) clearTimeout(this.#seekedTimer);
		// mpv ne renvoie pas d'événement de fin de seek : on considère la
		// position atteinte après le prochain rafraîchissement.
		this.#seekedTimer = setTimeout(() => {
			this.#seekedTimer = null;
			this.#emit('seeked');
		}, 400);
	}

	get paused(): boolean {
		return this.#paused;
	}

	get ended(): boolean {
		return this.#ended;
	}

	get volume(): number {
		return this.#volume;
	}

	set volume(value: number) {
		if (!Number.isFinite(value)) return;
		this.#volume = Math.min(1, Math.max(0, value));
		this.player.setVolume(Math.round(this.#volume * 100));
		this.#emit('volumechange');
	}

	get muted(): boolean {
		return this.#muted;
	}

	set muted(value: boolean) {
		this.#muted = Boolean(value);
		this.player.setMuted(this.#muted);
		this.#emit('volumechange');
	}

	get playbackRate(): number {
		return this.#playbackRate;
	}

	set playbackRate(value: number) {
		if (!Number.isFinite(value) || value <= 0) return;
		this.#playbackRate = value;
		// mpv attend un entier en millièmes (1500 = 1,5×).
		this.player.setPlaybackRate(Math.round(value * 1000));
		this.#emit('ratechange');
	}

	get buffered(): TimeRangeLike {
		return this.#buffered;
	}

	get seekable(): TimeRangeLike {
		return this.#duration > 0
			? { length: 1, start: () => 0, end: () => this.#duration }
			: { length: 0, start: () => 0, end: () => 0 };
	}

	play(): Promise<void> {
		this.#paused = false;
		this.player.play();
		return Promise.resolve();
	}

	pause(): void {
		this.#paused = true;
		this.player.pause();
	}

	/**
	 * Piste audio mpv correspondant à l'index Jellyfin de la décision.
	 * Format du plugin JMP : `#<index relatif>` (JMP 1.12 attend une **chaîne**
	 * `QString` ici ; la v2 accepte aussi ce format).
	 */
	#audioParam(decision: PlaybackDecision): string {
		// Un transcode ne contient qu'une piste audio (la choisie) : mpv doit
		// lire la piste 1. En direct/remux, on mappe l'index Jellyfin sur la
		// énième piste du même type, comme le plugin de JMP.
		if (decision.mode === 'transcode') return '#1';
		const streams = decision.mediaSource?.MediaStreams ?? [];
		return `#${relativeTrackIndex(streams, decision.audioIndex, 'Audio') ?? 1}`;
	}

	/**
	 * Piste de sous-titre mpv au format du plugin JMP : `#<relatif>`, `#<,url>`
	 * pour un sous-titre externe, `''` pour désactiver (ou sous-titre encodé
	 * dans la vidéo).
	 */
	#subtitleParam(decision: PlaybackDecision): string {
		const index = decision.subtitleIndex;
		if (index == null || index < 0) return '';

		const streams = decision.mediaSource?.MediaStreams ?? [];
		const track = streams.find((stream) => stream.Index === index);
		if (track?.DeliveryMethod === 'Encode') return '';
		if (
			track &&
			(track.DeliveryMethod === 'External' || track.IsExternal === true) &&
			track.DeliveryUrl
		) {
			return `#,${track.DeliveryUrl}`;
		}
		const relative = relativeTrackIndex(streams, index, 'Subtitle');
		return relative == null ? '' : `#${relative}`;
	}

	/** Charge un flux dans mpv avec les pistes choisies par la négociation. */
	load(options: JmpMediaLoadOptions): void {
		const { decision, item } = options;
		const startMilliseconds = Math.max(
			0,
			Math.round((options.startPositionTicks ?? 0) / 10_000)
		);

		const audioStream = this.#audioParam(decision);
		const subtitleStream = this.#subtitleParam(decision);

		this.#appliedAudio = audioStream;
		this.#appliedSubtitle = subtitleStream;

		this.player.load(
			decision.url,
			{ startMilliseconds, autoplay: options.autoplay !== false },
			{ type: 'video', headers: {}, metadata: item, media: {} },
			audioStream,
			subtitleStream,
			() => this.#emit('loadedmetadata')
		);
	}

	/**
	 * Applique un changement de piste sans recharger le flux (même URL) : la
	 * page remplace la décision, mpv bascule via `setAudioStream` /
	 * `setSubtitleStream`.
	 */
	updateTracks(decision: PlaybackDecision): void {
		const audio = this.#audioParam(decision);
		if (audio !== this.#appliedAudio) {
			this.#appliedAudio = audio;
			this.player.setAudioStream(audio);
		}

		const subtitle = this.#subtitleParam(decision);
		if (subtitle !== this.#appliedSubtitle) {
			this.#appliedSubtitle = subtitle;
			this.player.setSubtitleStream(subtitle);
		}
	}

	/** Décalage des sous-titres (secondes) → `setSubtitleDelay` (ms). */
	setSubtitleDelay(seconds: number): void {
		if (!Number.isFinite(seconds)) return;
		this.player.setSubtitleDelay(Math.round(seconds * 1000));
	}

	stop(): void {
		if (this.#seekedTimer !== null) {
			clearTimeout(this.#seekedTimer);
			this.#seekedTimer = null;
		}
		this.player.stop();
		this.player.setVideoRectangle(-1, 0, 0, 0);
	}
}
