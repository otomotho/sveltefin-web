/**
 * Envoi Google Cast et contrôle de session distante (#40).
 *
 * Référence : `jellyfin-web@6d967b1`, `src/plugins/chromecastPlayer/plugin.js`
 * et `src/plugins/chromecastPlayer/castSenderApi.ts`. Comme la référence, le
 * sender ne transmet **pas** d'URL de flux au receiver : il envoie `PlayNow`
 * avec des stubs d'items, l'URL du serveur normalisée et le jeton ; le
 * receiver Jellyfin négocie lui-même l'URL via `PlaybackInfo`. La « stratégie
 * d'URL » de la référence est donc `serverAddress` + remplacement de
 * `localhost` par `LocalAddress` (`plugin.js:335-344`), reprise telle quelle.
 *
 * Le SDK Google n'est jamais importé : il est injecté par balise `<script>`
 * uniquement quand l'utilisateur ouvre le menu Cast. Un échec (CSP, hors
 * ligne, navigateur sans Cast) rend une erreur typée et la lecture locale
 * continue.
 */

export const CAST_SDK_URL = 'https://www.gstatic.com/cv/js/sender/v1/cast_sender.js';

/** Receiver Jellyfin public (« Stable »), default du serveur (`AddDefaultCastReceivers`). */
export const DEFAULT_CAST_RECEIVER_ID = 'F007D354';

/** Namespace du receiver Jellyfin (`plugin.js:78`). */
export const CAST_MESSAGE_NAMESPACE = 'urn:x-cast:com.connectsdk';

/** Ticks Jellyfin (100 ns). */
export const CAST_TICKS_PER_SECOND = 10_000_000;

export type CastSdkLoadErrorKind = 'offline' | 'blocked' | 'unavailable' | 'timeout';

/** Échec de chargement du sender Google, distingué pour l'UI et les tests. */
export class CastSdkLoadError extends Error {
	readonly kind: CastSdkLoadErrorKind;

	constructor(kind: CastSdkLoadErrorKind, message?: string) {
		super(message ?? `Google Cast indisponible (${kind})`);
		this.name = 'CastSdkLoadError';
		this.kind = kind;
	}
}

export type CastPlayerState = 'IDLE' | 'PLAYING' | 'PAUSED' | 'BUFFERING' | 'LOADING';

export interface CastMediaStatus {
	readonly mediaSessionId?: number;
	readonly playerState?: CastPlayerState | string;
	readonly currentTime?: number;
	readonly media?: { readonly duration?: number; readonly contentId?: string };
	readonly volume?: { readonly level?: number; readonly muted?: boolean };
}

export interface CastReceiverVolume {
	readonly level?: number;
	readonly muted?: boolean;
}

/**
 * Sous-ensemble public de `chrome.cast.Session` utilisé par la référence et
 * par nos tests. Les listeners et `stop` sont optionnels : un receiver mocké
 * peut n'exposer que le strict nécessaire.
 */
export interface CastSession {
	readonly sessionId: string;
	readonly receiver?: {
		readonly friendlyName?: string;
		readonly volume?: CastReceiverVolume;
	};
	readonly media?: readonly CastMediaStatus[];
	sendMessage(
		namespace: string,
		message: string,
		onSuccess?: () => void,
		onError?: (error?: unknown) => void
	): void;
	addMessageListener(namespace: string, listener: (namespace: string, message: string) => void): void;
	addMediaListener?(listener: (status: CastMediaStatus) => void): void;
	addUpdateListener?(listener: (alive: boolean) => void): void;
	removeMessageListener?(namespace: string, listener: (namespace: string, message: string) => void): void;
	removeMediaListener?(listener: (status: CastMediaStatus) => void): void;
	removeUpdateListener?(listener: (alive: boolean) => void): void;
	stop?(onSuccess?: () => void, onError?: (error?: unknown) => void): void;
	setReceiverVolumeLevel?(
		level: number,
		onSuccess?: () => void,
		onError?: (error?: unknown) => void
	): void;
	setReceiverMuted?(
		muted: boolean,
		onSuccess?: () => void,
		onError?: (error?: unknown) => void
	): void;
}

/** Sous-ensemble public de `chrome.cast` (SDK sender). */
export interface CastApi {
	readonly isAvailable?: boolean;
	initialize(
		apiConfig: unknown,
		onSuccess: () => void,
		onError: (error?: unknown) => void
	): void;
	requestSession(
		onSuccess: (session: CastSession) => void,
		onError: (error?: unknown) => void
	): void;
	readonly SessionRequest: new (applicationId: string) => unknown;
	readonly ApiConfig: new (
		sessionRequest: unknown,
		sessionListener: (session: CastSession) => void,
		receiverListener: (availability: string) => void
	) => unknown;
}

interface CastWindow extends Window {
	chrome?: { cast?: CastApi };
	__onGCastApiAvailable?: (available: boolean) => void;
}

export interface LoadCastSdkOptions {
	readonly url?: string;
	readonly timeoutMs?: number;
	readonly document?: Document;
	readonly window?: CastWindow;
	readonly isOnline?: () => boolean;
}

let pendingSdkLoad: Promise<CastApi> | null = null;

/**
 * Charge le sender Google depuis `www.gstatic.com` (jamais depuis le bundle ni
 * le service worker). Les appels concurrents partagent la même promesse ; un
 * échec laisse la possibilité de réessayer.
 */
export function loadCastSdk(options: LoadCastSdkOptions = {}): Promise<CastApi> {
	if (pendingSdkLoad) return pendingSdkLoad;

	const pending = injectCastSdk(options).finally(() => {
		if (pendingSdkLoad === pending) pendingSdkLoad = null;
	});
	pendingSdkLoad = pending;
	return pending;
}

async function injectCastSdk(options: LoadCastSdkOptions): Promise<CastApi> {
	const doc = options.document ?? (typeof document === 'undefined' ? null : document);
	const win = options.window ?? (typeof window === 'undefined' ? null : (window as CastWindow));

	if (!doc || !win) throw new CastSdkLoadError('unavailable');

	const browser = win;
	const existing = browser.chrome?.cast;
	if (existing) {
		if (existing.isAvailable === false) throw new CastSdkLoadError('unavailable');
		return existing;
	}

	const online =
		options.isOnline ?? (() => typeof navigator === 'undefined' || navigator.onLine !== false);
	if (!online()) throw new CastSdkLoadError('offline');

	return new Promise<CastApi>((resolve, reject) => {
		const script = doc.createElement('script');
		script.src = options.url ?? CAST_SDK_URL;
		script.async = true;

		const timeoutMs = options.timeoutMs ?? 10_000;
		let settled = false;

		const onError = (): void => fail('blocked');
		const timer = setTimeout(() => fail('timeout'), timeoutMs);

		function cleanup(): void {
			clearTimeout(timer);
			script.removeEventListener('error', onError);
		}

		function succeed(api: CastApi): void {
			if (settled) return;
			settled = true;
			cleanup();
			resolve(api);
		}

		function fail(kind: CastSdkLoadErrorKind): void {
			if (settled) return;
			settled = true;
			cleanup();
			script.remove();
			delete browser.__onGCastApiAvailable;
			reject(new CastSdkLoadError(kind));
		}

		// Contrat du SDK : le script appelle ce callback quand l'API est prête.
		browser.__onGCastApiAvailable = (available: boolean): void => {
			if (!available) {
				fail('unavailable');
				return;
			}
			const api = browser.chrome?.cast;
			if (api) succeed(api);
			else fail('unavailable');
		};

		script.addEventListener('error', onError);
		// Certains navigateurs posent `chrome.cast` sans invoquer le callback.
		script.addEventListener('load', () => {
			const api = browser.chrome?.cast;
			if (api) succeed(api);
		});

		doc.head.appendChild(script);
	});
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

function stripTrailingSlash(value: string): string {
	return value.replace(/\/+$/, '');
}

/**
 * Stratégie d'URL de la référence (`plugin.js:335-344`) : une adresse
 * `localhost`/loopback n'est pas joignable depuis le receiver, on transmet
 * `LocalAddress` du serveur. L'adresse est renvoyée sans slash final.
 */
export function resolveCastServerAddress(
	serverAddress: string,
	localAddress?: string | null
): string {
	const normalized = stripTrailingSlash(serverAddress.trim());

	let hostname: string;
	try {
		hostname = new URL(normalized).hostname;
	} catch {
		return normalized;
	}

	const isLoopback =
		LOOPBACK_HOSTS.has(hostname) || hostname.startsWith('127.') || hostname === '::1';
	const local = localAddress?.trim();

	return isLoopback && local ? stripTrailingSlash(local) : normalized;
}

/** Stub d'item transmis au receiver (`plugin.js:283-293`). */
export interface CastItemStub {
	readonly Id?: string | null;
	readonly ServerId?: string | null;
	readonly Name?: string | null;
	readonly Type?: string | null;
	readonly MediaType?: string | null;
	readonly IsFolder?: boolean | null;
}

export interface CastPlayOptions {
	readonly items: readonly CastItemStub[];
	readonly startPositionTicks?: number | null;
	readonly mediaSourceId?: string | null;
	readonly audioStreamIndex?: number | null;
	readonly subtitleStreamIndex?: number | null;
	readonly startIndex?: number | null;
}

/** Contexte ajouté à chaque message (`plugin.js:313-357`). */
export interface CastSenderContext {
	readonly userId: string;
	readonly deviceId: string;
	readonly accessToken?: string | null;
	readonly serverAddress: string;
	readonly serverId?: string | null;
	readonly serverVersion?: string | null;
	readonly receiverName?: string | null;
	readonly maxBitrate?: number | null;
	readonly subtitleBurnIn?: string | null;
}

export interface CastMessage {
	readonly options: Record<string, unknown>;
	readonly command: string;
	readonly [key: string]: unknown;
}

function castItemStub(item: CastItemStub): CastItemStub {
	return {
		Id: item.Id,
		ServerId: item.ServerId,
		Name: item.Name,
		Type: item.Type,
		MediaType: item.MediaType,
		IsFolder: item.IsFolder
	};
}

/** Construit le message exact de `sendMessage` (`plugin.js:313-357`). */
export function buildCastMessage(
	command: string,
	options: Record<string, unknown>,
	context: CastSenderContext
): CastMessage {
	const message: Record<string, unknown> = {
		options,
		command,
		userId: context.userId,
		deviceId: context.deviceId,
		accessToken: context.accessToken ?? undefined,
		serverAddress: context.serverAddress,
		serverId: context.serverId ?? undefined,
		serverVersion: context.serverVersion ?? undefined,
		receiverName: context.receiverName ?? undefined
	};

	if (context.maxBitrate) message.maxBitrate = context.maxBitrate;
	if (context.subtitleBurnIn) message.subtitleBurnIn = context.subtitleBurnIn;

	return message as CastMessage;
}

/** `PlayNow` : stubs d'items et options de `sendPlaybackListToPlayer`. */
export function buildCastPlayMessage(
	request: CastPlayOptions,
	context: CastSenderContext
): CastMessage {
	const options: Record<string, unknown> = {
		items: request.items.map(castItemStub)
	};

	if (request.startPositionTicks != null) options.startPositionTicks = request.startPositionTicks;
	if (request.mediaSourceId != null) options.mediaSourceId = request.mediaSourceId;
	if (request.audioStreamIndex != null) options.audioStreamIndex = request.audioStreamIndex;
	if (request.subtitleStreamIndex != null) options.subtitleStreamIndex = request.subtitleStreamIndex;
	if (request.startIndex != null) options.startIndex = request.startIndex;

	return buildCastMessage('PlayNow', options, context);
}

export type CastSdkState = 'idle' | 'loading' | 'ready' | 'unavailable';
export type CastConnectionState = 'disconnected' | 'connecting' | 'connected';
export type CastMediaState = 'none' | 'loading' | 'playing' | 'paused' | 'buffering' | 'ended';

export type CastErrorKind =
	| 'sdk-offline'
	| 'sdk-blocked'
	| 'sdk-unavailable'
	| 'connect-failed'
	| 'load-failed'
	| 'command-failed'
	| 'session-lost'
	| 'playback-error'
	| 'connection-error';

export interface CastError {
	readonly kind: CastErrorKind;
}

export interface CastSnapshot {
	readonly sdk: CastSdkState;
	readonly connection: CastConnectionState;
	readonly receiverAvailable: boolean;
	readonly deviceName: string | null;
	readonly media: CastMediaState;
	readonly positionTicks: number;
	readonly durationTicks: number | null;
	readonly error: CastError | null;
}

export type CastDisconnectReason = 'user' | 'receiver';

export type CastEvent =
	| { readonly type: 'receiver'; readonly available: boolean }
	| { readonly type: 'connection'; readonly state: CastConnectionState }
	| { readonly type: 'media'; readonly state: CastMediaState }
	| {
			readonly type: 'progress';
			readonly positionTicks: number;
			readonly durationTicks: number | null;
			readonly paused: boolean;
	  }
	| {
			readonly type: 'disconnected';
			readonly positionTicks: number;
			readonly reason: CastDisconnectReason;
	  }
	| { readonly type: 'error'; readonly error: CastError };

export interface CastControllerOptions {
	/** `CastReceiverId` de l'utilisateur ; `F007D354` par défaut. */
	readonly applicationId: string | (() => string);
	readonly loadSdk?: () => Promise<CastApi>;
	readonly getContext: () => CastSenderContext;
	readonly isOnline?: () => boolean;
	readonly onSnapshot?: (snapshot: CastSnapshot) => void;
	readonly onEvent?: (event: CastEvent) => void;
	readonly onDisconnect?: (positionTicks: number, reason: CastDisconnectReason) => void;
}

/** Erreur de commande hors session, pour que l'UI n'envoie jamais dans le vide. */
export class CastNotConnectedError extends Error {
	constructor() {
		super('Aucune session Cast active');
		this.name = 'CastNotConnectedError';
	}
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null;
}

function toTicks(value: unknown): number | null {
	if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
	return Math.round(value);
}

function secondsToTicks(value: unknown): number | null {
	if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
	return Math.round(value * CAST_TICKS_PER_SECOND);
}

function mediaStateOf(playerState: unknown): CastMediaState {
	switch (playerState) {
		case 'PLAYING':
			return 'playing';
		case 'PAUSED':
			return 'paused';
		case 'BUFFERING':
			return 'buffering';
		case 'LOADING':
			return 'loading';
		case 'IDLE':
			return 'ended';
		default:
			return 'playing';
	}
}

function positionFromMessage(data: Record<string, unknown>): number | null {
	const playState = isRecord(data.PlayState) ? data.PlayState : null;
	return (
		toTicks(playState?.PositionTicks) ??
		toTicks(data.PositionTicks) ??
		secondsToTicks(data.CurrentTime)
	);
}

function durationFromMessage(data: Record<string, unknown>): number | null {
	const item = isRecord(data.NowPlayingItem) ? data.NowPlayingItem : null;
	return toTicks(item?.RunTimeTicks);
}

function pausedFromMessage(data: Record<string, unknown>, type: string): boolean {
	if (type === 'pause') return true;
	if (type === 'unpause' || type === 'playbackstart') return false;
	const playState = isRecord(data.PlayState) ? data.PlayState : null;
	return playState?.IsPaused === true;
}

/**
 * Contrôleur de session Cast. Il ne rend rien et ne connaît ni Svelte ni le
 * DOM applicatif : les composants s'abonnent à `snapshot` et appellent les
 * commandes. Le SDK est injecté via `loadSdk` (les tests passent un mock).
 */
export class CastController {
	readonly #options: CastControllerOptions;
	readonly #listeners = new Set<(snapshot: CastSnapshot) => void>();

	#snapshot: CastSnapshot = {
		sdk: 'idle',
		connection: 'disconnected',
		receiverAvailable: false,
		deviceName: null,
		media: 'none',
		positionTicks: 0,
		durationTicks: null,
		error: null
	};

	#api: CastApi | null = null;
	#session: CastSession | null = null;
	#opening: Promise<CastSnapshot> | null = null;
	#disconnecting = false;
	#disposed = false;

	#messageListener: ((namespace: string, message: string) => void) | null = null;
	#mediaListener: ((status: CastMediaStatus) => void) | null = null;
	#updateListener: ((alive: boolean) => void) | null = null;

	constructor(options: CastControllerOptions) {
		this.#options = options;
	}

	get snapshot(): CastSnapshot {
		return this.#snapshot;
	}

	/** S'abonne aux changements ; le listener reçoit immédiatement l'état. */
	subscribe(listener: (snapshot: CastSnapshot) => void): () => void {
		this.#listeners.add(listener);
		listener(this.#snapshot);
		return () => {
			this.#listeners.delete(listener);
		};
	}

	/** Charge le SDK et initialise l'API. Idempotent, ne rejette jamais. */
	open(): Promise<CastSnapshot> {
		if (this.#disposed) return Promise.resolve(this.#snapshot);
		if (this.#snapshot.sdk === 'ready') return Promise.resolve(this.#snapshot);
		if (this.#opening) return this.#opening;

		const opening = this.#openInternal().finally(() => {
			if (this.#opening === opening) this.#opening = null;
		});
		this.#opening = opening;
		return opening;
	}

	async #openInternal(): Promise<CastSnapshot> {
		this.#update({ sdk: 'loading', error: null });

		try {
			const loadSdk = this.#options.loadSdk ?? (() => loadCastSdk({ isOnline: this.#options.isOnline }));
			const api = await loadSdk();
			if (api.isAvailable === false) throw new CastSdkLoadError('unavailable');

			this.#api = api;
			await new Promise<void>((resolve, reject) => {
				const sessionRequest = new api.SessionRequest(this.#applicationId());
				const apiConfig = new api.ApiConfig(
					sessionRequest,
					(session) => this.#attachSession(session),
					(availability) => this.#onReceiverAvailability(availability)
				);

				api.initialize(
					apiConfig,
					() => resolve(),
					(error) => reject(error ?? new CastSdkLoadError('unavailable'))
				);
			});

			this.#update({ sdk: 'ready', error: null });
		} catch (error) {
			this.#failSdk(error);
		}

		return this.#snapshot;
	}

	async connect(): Promise<CastSnapshot> {
		await this.open();
		if (this.#disposed || !this.#api || this.#snapshot.sdk !== 'ready') return this.#snapshot;
		if (this.#session) return this.#snapshot;

		this.#update({ connection: 'connecting', error: null });

		await new Promise<void>((resolve) => {
			const api = this.#api;
			if (!api) {
				resolve();
				return;
			}

			api.requestSession(
				(session) => {
					this.#attachSession(session);
					resolve();
				},
				() => {
					this.#update({ connection: 'disconnected', error: { kind: 'connect-failed' } });
					resolve();
				}
			);
		});

		return this.#snapshot;
	}

	/** `PlayNow` avec les stubs d'items ; le receiver négocie son URL. */
	loadMedia(request: CastPlayOptions): void {
		const startPosition = request.startPositionTicks ?? 0;
		const message = buildCastPlayMessage(request, this.#contextWithSession());
		this.#sendSerialized(JSON.stringify(message), 'load-failed');
		this.#update({
			media: 'loading',
			positionTicks: Math.max(0, startPosition),
			durationTicks: null,
			error: null
		});
	}

	play(): void {
		this.#send('Unpause', {}, 'command-failed');
	}

	pause(): void {
		this.#send('Pause', {}, 'command-failed');
	}

	togglePlay(): void {
		this.#send('PlayPause', {}, 'command-failed');
	}

	/** `Seek` en secondes, comme `plugin.js:646-657`. */
	seek(positionTicks: number): void {
		const position = Math.max(0, positionTicks) / CAST_TICKS_PER_SECOND;
		this.#send('Seek', { position }, 'command-failed');
		this.#update({ positionTicks: Math.max(0, positionTicks) });
	}

	/** `Stop` média, la session receiver reste ouverte. */
	stop(): void {
		this.#send('Stop', {}, 'command-failed');
		this.#update({ media: 'ended' });
	}

	/**
	 * Ferme la session et rend la dernière position connue pour reprendre en
	 * local. Idempotent : une seconde déconnexion ne rejoue pas le callback.
	 */
	async disconnect(): Promise<number> {
		const position = this.#snapshot.positionTicks;
		const session = this.#session;

		if (!session) {
			this.#update({ connection: 'disconnected', deviceName: null, media: 'none' });
			return position;
		}

		this.#disconnecting = true;
		this.#session = null;
		this.#removeSessionListeners(session);

		try {
			session.stop?.(
				() => undefined,
				() => undefined
			);
		} catch {
			// Une session déjà morte ne doit pas empêcher la reprise locale.
		}

		this.#update({ connection: 'disconnected', deviceName: null, media: 'none', error: null });
		this.#emit({
			type: 'disconnected',
			positionTicks: position,
			reason: 'user'
		});
		this.#options.onDisconnect?.(position, 'user');
		this.#disconnecting = false;

		return position;
	}

	dispose(): void {
		if (this.#disposed) return;
		this.#disposed = true;
		if (this.#session) this.#removeSessionListeners(this.#session);
		this.#session = null;
		this.#listeners.clear();
	}

	get isActive(): boolean {
		return this.#snapshot.connection === 'connected';
	}

	#applicationId(): string {
		const value =
			typeof this.#options.applicationId === 'function'
				? this.#options.applicationId()
				: this.#options.applicationId;
		return value?.trim() || DEFAULT_CAST_RECEIVER_ID;
	}

	#contextWithSession(): CastSenderContext {
		const context = this.#options.getContext();
		const receiverName = this.#session?.receiver?.friendlyName ?? context.receiverName ?? null;
		return { ...context, receiverName };
	}

	#attachSession(session: CastSession): void {
		if (this.#disposed) return;
		if (this.#session === session) return;

		if (this.#session) this.#removeSessionListeners(this.#session);
		this.#session = session;

		this.#messageListener = (_namespace, message) => this.#onReceiverMessage(message);
		this.#mediaListener = (status) => this.#onMediaStatus(status);
		this.#updateListener = (alive) => {
			if (!alive) this.#onSessionLost();
		};

		session.addMessageListener(CAST_MESSAGE_NAMESPACE, this.#messageListener);
		session.addMediaListener?.(this.#mediaListener);
		session.addUpdateListener?.(this.#updateListener);

		const deviceName = session.receiver?.friendlyName ?? null;
		const initialMedia = session.media?.[0];
		const media = initialMedia ? mediaStateOf(initialMedia.playerState) : 'none';
		const position = secondsToTicks(initialMedia?.currentTime) ?? this.#snapshot.positionTicks;
		const duration = secondsToTicks(initialMedia?.media?.duration) ?? this.#snapshot.durationTicks;

		this.#update({
			connection: 'connected',
			deviceName,
			media,
			positionTicks: position,
			durationTicks: duration,
			error: null
		});
		this.#emit({ type: 'connection', state: 'connected' });

		// Handshake de la référence (`plugin.js:265-268`).
		this.#send('Identify', {}, 'command-failed');
	}

	#removeSessionListeners(session: CastSession): void {
		if (this.#messageListener) {
			session.removeMessageListener?.(CAST_MESSAGE_NAMESPACE, this.#messageListener);
		}
		if (this.#mediaListener) session.removeMediaListener?.(this.#mediaListener);
		if (this.#updateListener) session.removeUpdateListener?.(this.#updateListener);
		this.#messageListener = null;
		this.#mediaListener = null;
		this.#updateListener = null;
	}

	#onSessionLost(): void {
		if (this.#disconnecting || !this.#session) return;

		const position = this.#snapshot.positionTicks;
		const session = this.#session;
		this.#session = null;
		this.#removeSessionListeners(session);

		this.#update({
			connection: 'disconnected',
			deviceName: null,
			media: 'none',
			error: { kind: 'session-lost' }
		});
		this.#emit({ type: 'disconnected', positionTicks: position, reason: 'receiver' });
		this.#options.onDisconnect?.(position, 'receiver');
	}

	#onReceiverAvailability(availability: string): void {
		const available = availability === 'available';
		this.#update({ receiverAvailable: available });
		this.#emit({ type: 'receiver', available });
	}

	#onMediaStatus(status: CastMediaStatus): void {
		const media = mediaStateOf(status.playerState);
		const position = secondsToTicks(status.currentTime);
		const duration = secondsToTicks(status.media?.duration);

		this.#update({
			media,
			positionTicks: position ?? this.#snapshot.positionTicks,
			durationTicks: duration ?? this.#snapshot.durationTicks
		});
		this.#emit({
			type: 'progress',
			positionTicks: this.#snapshot.positionTicks,
			durationTicks: this.#snapshot.durationTicks,
			paused: media === 'paused'
		});
	}

	#onReceiverMessage(raw: string): void {
		let parsed: unknown;
		try {
			parsed = JSON.parse(raw);
		} catch {
			return;
		}
		if (!isRecord(parsed)) return;

		const type = typeof parsed.type === 'string' ? parsed.type : '';
		const data = isRecord(parsed.data) ? parsed.data : {};

		if (type === 'playbackerror') {
			this.#update({ error: { kind: 'playback-error' } });
			this.#emit({ type: 'error', error: { kind: 'playback-error' } });
			return;
		}
		if (type === 'connectionerror') {
			this.#update({ error: { kind: 'connection-error' } });
			this.#emit({ type: 'error', error: { kind: 'connection-error' } });
			return;
		}

		const position = positionFromMessage(data);
		const duration = durationFromMessage(data);
		const paused = pausedFromMessage(data, type);

		if (type === 'playbackstop') {
			this.#update({
				media: 'ended',
				positionTicks: position ?? this.#snapshot.positionTicks,
				durationTicks: duration ?? this.#snapshot.durationTicks
			});
			return;
		}

		if (type === 'playbackstart') {
			this.#update({
				media: 'playing',
				positionTicks: position ?? this.#snapshot.positionTicks,
				durationTicks: duration ?? this.#snapshot.durationTicks,
				error: null
			});
		} else if (type === 'pause' || type === 'unpause' || type === 'playstatechange') {
			this.#update({ media: paused ? 'paused' : 'playing' });
		} else if (type === 'playbackprogress' || type === 'timeupdate') {
			this.#update({ media: paused ? 'paused' : 'playing' });
		} else {
			return;
		}

		if (position != null || duration != null) {
			this.#update({
				positionTicks: position ?? this.#snapshot.positionTicks,
				durationTicks: duration ?? this.#snapshot.durationTicks
			});
		}

		this.#emit({
			type: 'progress',
			positionTicks: this.#snapshot.positionTicks,
			durationTicks: this.#snapshot.durationTicks,
			paused
		});
	}

	#send(command: string, options: Record<string, unknown>, errorKind: CastErrorKind): void {
		const message = buildCastMessage(command, options, this.#contextWithSession());
		this.#sendSerialized(JSON.stringify(message), errorKind);
	}

	#sendSerialized(message: string, errorKind: CastErrorKind): void {
		const session = this.#session;
		if (!session) {
			this.#update({ error: { kind: 'command-failed' } });
			throw new CastNotConnectedError();
		}

		try {
			session.sendMessage(
				CAST_MESSAGE_NAMESPACE,
				message,
				() => undefined,
				() => {
					this.#update({ error: { kind: errorKind } });
					this.#emit({ type: 'error', error: { kind: errorKind } });
				}
			);
		} catch {
			this.#update({ error: { kind: errorKind } });
			this.#emit({ type: 'error', error: { kind: errorKind } });
		}
	}

	#failSdk(error: unknown): void {
		const kind: CastErrorKind =
			error instanceof CastSdkLoadError
				? error.kind === 'offline'
					? 'sdk-offline'
					: error.kind === 'blocked'
						? 'sdk-blocked'
						: 'sdk-unavailable'
				: 'sdk-unavailable';

		this.#update({ sdk: 'unavailable', error: { kind } });
		this.#emit({ type: 'error', error: { kind } });
	}

	#update(partial: Partial<CastSnapshot>): void {
		this.#snapshot = { ...this.#snapshot, ...partial };
		this.#options.onSnapshot?.(this.#snapshot);
		for (const listener of this.#listeners) listener(this.#snapshot);
	}

	#emit(event: CastEvent): void {
		this.#options.onEvent?.(event);
	}
}
