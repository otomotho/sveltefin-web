import { describe, expect, it } from 'bun:test';

import {
	CAST_MESSAGE_NAMESPACE,
	CAST_SDK_URL,
	DEFAULT_CAST_RECEIVER_ID,
	CastController,
	CastSdkLoadError,
	buildCastPlayMessage,
	loadCastSdk,
	resolveCastServerAddress,
	type CastApi,
	type CastEvent,
	type CastMediaStatus,
	type CastSenderContext,
	type CastSession
} from '#lib/playback/cast.js';

interface RecordedMessage {
	readonly namespace: string;
	readonly message: Record<string, unknown>;
}

type MessageListener = (namespace: string, message: string) => void;
type MediaListener = (status: CastMediaStatus) => void;
type UpdateListener = (alive: boolean) => void;

/**
 * Session Google Cast simulée : elle n'expose que l'API publique du SDK
 * (`sendMessage`, listeners, `stop`). Les tests inspectent les messages JSON
 * réellement envoyés, pas des appels internes.
 */
class FakeSession implements CastSession {
	readonly sessionId = 'session-1';
	readonly receiver = { friendlyName: 'Salon', volume: { level: 0.5, muted: false } };
	media: CastMediaStatus[];
	readonly sent: RecordedMessage[] = [];
	stopped = false;

	#messageListeners: MessageListener[] = [];
	#mediaListeners: MediaListener[] = [];
	#updateListeners: UpdateListener[] = [];

	constructor(media: CastMediaStatus[] = []) {
		this.media = media;
	}

	sendMessage(
		namespace: string,
		message: string,
		onSuccess?: () => void,
		_onError?: (error?: unknown) => void
	): void {
		this.sent.push({ namespace, message: JSON.parse(message) as Record<string, unknown> });
		onSuccess?.();
	}

	addMessageListener(_namespace: string, listener: MessageListener): void {
		this.#messageListeners.push(listener);
	}

	addMediaListener(listener: MediaListener): void {
		this.#mediaListeners.push(listener);
	}

	addUpdateListener(listener: UpdateListener): void {
		this.#updateListeners.push(listener);
	}

	stop(onSuccess?: () => void, _onError?: (error?: unknown) => void): void {
		this.stopped = true;
		this.emitAlive(false);
		onSuccess?.();
	}

	emitMedia(status: CastMediaStatus): void {
		this.media = [status];
		for (const listener of this.#mediaListeners) listener(status);
	}

	emitMessage(type: string, data: unknown): void {
		const raw = JSON.stringify({ type, data });
		for (const listener of this.#messageListeners) listener(CAST_MESSAGE_NAMESPACE, raw);
	}

	emitAlive(alive: boolean): void {
		for (const listener of this.#updateListeners) listener(alive);
	}

	lastMessage(): Record<string, unknown> {
		const entry = this.sent.at(-1);
		if (!entry) throw new Error('aucun message envoyé');
		return entry.message;
	}

	commandOf(entry: RecordedMessage): string {
		return String(entry.message.command ?? '');
	}
}

class FakeSessionRequest {
	readonly applicationId: string;

	constructor(applicationId: string) {
		this.applicationId = applicationId;
	}
}

class FakeApiConfig {
	readonly sessionRequest: FakeSessionRequest;
	readonly sessionListener: (session: CastSession) => void;
	readonly receiverListener: (availability: string) => void;

	constructor(
		sessionRequest: FakeSessionRequest,
		sessionListener: (session: CastSession) => void,
		receiverListener: (availability: string) => void
	) {
		this.sessionRequest = sessionRequest;
		this.sessionListener = sessionListener;
		this.receiverListener = receiverListener;
	}
}

class FakeCastApi {
	readonly SessionRequest = FakeSessionRequest;
	readonly ApiConfig = FakeApiConfig;
	readonly isAvailable = true;

	initializeCalls = 0;
	requestSessionCalls = 0;
	config: FakeApiConfig | null = null;
	session: FakeSession;
	requestError: unknown = null;

	constructor(session = new FakeSession()) {
		this.session = session;
	}

	initialize(
		apiConfig: unknown,
		onSuccess: () => void,
		_onError: (error?: unknown) => void
	): void {
		this.initializeCalls += 1;
		this.config = apiConfig as FakeApiConfig;
		onSuccess();
	}

	requestSession(
		onSuccess: (session: CastSession) => void,
		onError: (error?: unknown) => void
	): void {
		this.requestSessionCalls += 1;
		if (this.requestError) {
			onError(this.requestError);
			return;
		}
		onSuccess(this.session);
	}

	announceReceiver(availability: 'available' | 'unavailable'): void {
		this.config?.receiverListener(availability);
	}

	autoJoin(session: CastSession): void {
		this.config?.sessionListener(session);
	}
}

function apiOf(fake: FakeCastApi): CastApi {
	return fake as unknown as CastApi;
}

const CONTEXT: CastSenderContext = {
	userId: 'user-1',
	deviceId: 'device-1',
	accessToken: 'token-1',
	serverAddress: 'http://192.168.1.10:8096',
	serverId: 'server-1',
	serverVersion: '10.9.0',
	maxBitrate: 8_000_000
};

function controllerOf(
	fake: FakeCastApi,
	overrides: {
		applicationId?: string;
		context?: CastSenderContext;
		onDisconnect?: (positionTicks: number, reason: 'user' | 'receiver') => void;
		onEvent?: (event: CastEvent) => void;
	} = {}
): CastController {
	return new CastController({
		applicationId: overrides.applicationId ?? DEFAULT_CAST_RECEIVER_ID,
		loadSdk: () => Promise.resolve(apiOf(fake)),
		getContext: () => overrides.context ?? CONTEXT,
		onDisconnect: overrides.onDisconnect,
		onEvent: overrides.onEvent
	});
}

function lastCommand(session: FakeSession): string {
	return session.commandOf(session.sent.at(-1) as RecordedMessage);
}

describe('cast — chargement paresseux du SDK', () => {
	it('ne charge rien à la construction du contrôleur', async () => {
		let loads = 0;
		const controller = new CastController({
			applicationId: DEFAULT_CAST_RECEIVER_ID,
			loadSdk: () => {
				loads += 1;
				return Promise.resolve(apiOf(new FakeCastApi()));
			},
			getContext: () => CONTEXT
		});

		expect(loads).toBe(0);
		expect(controller.snapshot.sdk).toBe('idle');
		controller.dispose();
	});

	it('charge le SDK une seule fois et initialise avec le receiver Jellyfin', async () => {
		const fake = new FakeCastApi();
		let loads = 0;
		const controller = new CastController({
			applicationId: () => '6F511C87',
			loadSdk: () => {
				loads += 1;
				return Promise.resolve(apiOf(fake));
			},
			getContext: () => CONTEXT
		});

		await controller.open();
		await controller.open();

		expect(loads).toBe(1);
		expect(fake.initializeCalls).toBe(1);
		expect(fake.config?.sessionRequest.applicationId).toBe('6F511C87');
		expect(controller.snapshot.sdk).toBe('ready');
	});

	it('expose les receivers annoncés par le SDK', async () => {
		const fake = new FakeCastApi();
		const controller = controllerOf(fake);

		await controller.open();
		expect(controller.snapshot.receiverAvailable).toBe(false);

		fake.announceReceiver('available');
		expect(controller.snapshot.receiverAvailable).toBe(true);

		fake.announceReceiver('unavailable');
		expect(controller.snapshot.receiverAvailable).toBe(false);
	});

	it('un SDK bloqué ou hors ligne laisse la lecture locale intacte et expose une erreur', async () => {
		const blocked = new CastController({
			applicationId: DEFAULT_CAST_RECEIVER_ID,
			loadSdk: () => Promise.reject(new CastSdkLoadError('blocked')),
			getContext: () => CONTEXT
		});
		await blocked.open();
		expect(blocked.snapshot.sdk).toBe('unavailable');
		expect(blocked.snapshot.error).toEqual({ kind: 'sdk-blocked' });

		const offline = new CastController({
			applicationId: DEFAULT_CAST_RECEIVER_ID,
			loadSdk: () => Promise.reject(new CastSdkLoadError('offline')),
			getContext: () => CONTEXT
		});
		await offline.open();
		expect(offline.snapshot.error).toEqual({ kind: 'sdk-offline' });
	});
});

describe('cast — connexion et messages de la référence', () => {
	it('se connecte, rejoint la session et envoie Identify avec le contexte du serveur', async () => {
		const fake = new FakeCastApi();
		const controller = controllerOf(fake);

		await controller.open();
		await controller.connect();

		expect(fake.requestSessionCalls).toBe(1);
		expect(controller.snapshot.connection).toBe('connected');
		expect(controller.snapshot.deviceName).toBe('Salon');

		const identify = fake.session.lastMessage();
		expect(identify).toEqual({
			options: {},
			command: 'Identify',
			userId: 'user-1',
			deviceId: 'device-1',
			accessToken: 'token-1',
			serverAddress: 'http://192.168.1.10:8096',
			serverId: 'server-1',
			serverVersion: '10.9.0',
			receiverName: 'Salon',
			maxBitrate: 8_000_000
		});
	});

	it('rejoint une session active comme la référence (auto-join)', async () => {
		const session = new FakeSession([
			{ mediaSessionId: 7, playerState: 'PAUSED', currentTime: 12.5 }
		]);
		const fake = new FakeCastApi(session);
		const controller = controllerOf(fake);

		await controller.open();
		fake.autoJoin(session);

		expect(controller.snapshot.connection).toBe('connected');
		expect(controller.snapshot.media).toBe('paused');
		expect(controller.snapshot.positionTicks).toBe(125_000_000);
	});

	it('transmet l’URL exacte du serveur (adresse locale hors localhost)', async () => {
		expect(resolveCastServerAddress('http://192.168.1.10:8096/', null)).toBe(
			'http://192.168.1.10:8096'
		);
		expect(resolveCastServerAddress('http://localhost:8096', 'http://192.168.1.10:8096')).toBe(
			'http://192.168.1.10:8096'
		);
		expect(resolveCastServerAddress('http://127.0.0.1:8096/', 'http://192.168.1.10:8096/')).toBe(
			'http://192.168.1.10:8096'
		);
		expect(resolveCastServerAddress('http://[::1]:8096', null)).toBe('http://[::1]:8096');
	});

	it('loadMedia envoie un PlayNow avec les stubs d’items et les options exactes', async () => {
		const fake = new FakeCastApi();
		const controller = controllerOf(fake);

		await controller.open();
		await controller.connect();

		await controller.loadMedia({
			items: [
				{
					Id: 'movie-1',
					ServerId: 'server-1',
					Name: 'Harbor Lights',
					Type: 'Movie',
					MediaType: 'Video',
					IsFolder: false,
					// Champs que la référence retire explicitement du stub.
					RunTimeTicks: 24_000_000_000,
					UserData: { Played: false }
				}
			],
			startPositionTicks: 125_000_000,
			mediaSourceId: 'ms-1',
			audioStreamIndex: 1,
			subtitleStreamIndex: -1,
			startIndex: 0
		});

		const play = fake.session.lastMessage();
		expect(play.command).toBe('PlayNow');
		const options = play.options as Record<string, unknown>;
		expect(options).toEqual({
			items: [
				{
					Id: 'movie-1',
					ServerId: 'server-1',
					Name: 'Harbor Lights',
					Type: 'Movie',
					MediaType: 'Video',
					IsFolder: false
				}
			],
			startPositionTicks: 125_000_000,
			mediaSourceId: 'ms-1',
			audioStreamIndex: 1,
			subtitleStreamIndex: -1,
			startIndex: 0
		});
		expect((options.items as Record<string, unknown>[])[0]).not.toHaveProperty('RunTimeTicks');
		expect(play).toMatchObject({
			userId: 'user-1',
			deviceId: 'device-1',
			accessToken: 'token-1',
			serverAddress: 'http://192.168.1.10:8096',
			serverId: 'server-1',
			serverVersion: '10.9.0',
			receiverName: 'Salon',
			maxBitrate: 8_000_000
		});
		expect(controller.snapshot.media).toBe('loading');
	});

	it('construit le message PlayNow hors session pour les tests de contrat', () => {
		const message = buildCastPlayMessage(
			{
				items: [{ Id: 'movie-1', ServerId: 'server-1', Name: 'Film', Type: 'Movie' }],
				startPositionTicks: 0
			},
			{ ...CONTEXT, maxBitrate: null }
		);

		expect(message.command).toBe('PlayNow');
		expect(message.options).toEqual({
			items: [
				{
					Id: 'movie-1',
					ServerId: 'server-1',
					Name: 'Film',
					Type: 'Movie',
					MediaType: undefined,
					IsFolder: undefined
				}
			],
			startPositionTicks: 0
		});
	});
});

describe('cast — commandes de session', () => {
	it('envoie Pause, Unpause, Seek (secondes) et Stop comme la référence', async () => {
		const fake = new FakeCastApi();
		const controller = controllerOf(fake);

		await controller.open();
		await controller.connect();

		await controller.pause();
		expect(lastCommand(fake.session)).toBe('Pause');
		expect(fake.session.lastMessage().options).toEqual({});

		await controller.play();
		expect(lastCommand(fake.session)).toBe('Unpause');

		await controller.seek(425_000_000);
		const seek = fake.session.lastMessage();
		expect(seek.command).toBe('Seek');
		expect(seek.options).toEqual({ position: 42.5 });

		await controller.stop();
		expect(lastCommand(fake.session)).toBe('Stop');

		await controller.togglePlay();
		expect(lastCommand(fake.session)).toBe('PlayPause');
	});
});

describe('cast — état et progression du receiver', () => {
	it('relit la progression des statuts média et des messages playbackprogress', async () => {
		const fake = new FakeCastApi();
		const events: CastEvent[] = [];
		const controller = controllerOf(fake, { onEvent: (event) => events.push(event) });

		await controller.open();
		await controller.connect();

		fake.session.emitMedia({
			mediaSessionId: 1,
			playerState: 'PLAYING',
			currentTime: 12.5,
			media: { duration: 120 }
		});

		expect(controller.snapshot.media).toBe('playing');
		expect(controller.snapshot.positionTicks).toBe(125_000_000);
		expect(controller.snapshot.durationTicks).toBe(1_200_000_000);

		fake.session.emitMessage('playbackprogress', {
			PlayState: { PositionTicks: 300_000_000, IsPaused: true },
			NowPlayingItem: { RunTimeTicks: 600_000_000 }
		});

		expect(controller.snapshot.media).toBe('paused');
		expect(controller.snapshot.positionTicks).toBe(300_000_000);
		expect(controller.snapshot.durationTicks).toBe(600_000_000);

		const progress = events.filter((event) => event.type === 'progress');
		expect(progress.at(-1)).toEqual({
			type: 'progress',
			positionTicks: 300_000_000,
			durationTicks: 600_000_000,
			paused: true
		});
	});

	it('déconnecte proprement et rend la position du receiver', async () => {
		const fake = new FakeCastApi();
		const disconnect: Array<{ positionTicks: number; reason: string }> = [];
		const controller = controllerOf(fake, {
			onDisconnect: (positionTicks, reason) => disconnect.push({ positionTicks, reason })
		});

		await controller.open();
		await controller.connect();
		fake.session.emitMedia({ playerState: 'PLAYING', currentTime: 42.5 });

		const position = await controller.disconnect();

		expect(position).toBe(425_000_000);
		expect(fake.session.stopped).toBe(true);
		expect(controller.snapshot.connection).toBe('disconnected');
		expect(controller.snapshot.media).toBe('none');
		expect(disconnect).toEqual([{ positionTicks: 425_000_000, reason: 'user' }]);
	});

	it('une session perdue côté receiver prévient une seule fois avec la position', async () => {
		const fake = new FakeCastApi();
		const disconnect: number[] = [];
		const controller = controllerOf(fake, {
			onDisconnect: (positionTicks) => disconnect.push(positionTicks)
		});

		await controller.open();
		await controller.connect();
		fake.session.emitMedia({ playerState: 'PAUSED', currentTime: 9 });

		fake.session.emitAlive(false);
		fake.session.emitAlive(false);

		expect(disconnect).toEqual([90_000_000]);
		expect(controller.snapshot.connection).toBe('disconnected');
		expect(controller.snapshot.error).toEqual({ kind: 'session-lost' });
	});

	it('une erreur de connexion est exposée sans casser l’état', async () => {
		const fake = new FakeCastApi();
		fake.requestError = new Error('no receiver');
		const controller = controllerOf(fake);

		await controller.open();
		await controller.connect();

		expect(controller.snapshot.connection).toBe('disconnected');
		expect(controller.snapshot.error).toEqual({ kind: 'connect-failed' });
	});
});

class FakeScript {
	src = '';
	async = false;
	removed = false;

	#listeners = new Map<string, Array<() => void>>();

	addEventListener(type: string, listener: () => void): void {
		const entries = this.#listeners.get(type) ?? [];
		entries.push(listener);
		this.#listeners.set(type, entries);
	}

	removeEventListener(type: string, listener: () => void): void {
		const entries = this.#listeners.get(type) ?? [];
		this.#listeners.set(
			type,
			entries.filter((entry) => entry !== listener)
		);
	}

	dispatch(type: string): void {
		for (const listener of this.#listeners.get(type) ?? []) listener();
	}

	remove(): void {
		this.removed = true;
	}
}

/** Document inerte : évite que happy-dom tente un vrai chargement réseau. */
class FakeDocument {
	readonly scripts: FakeScript[] = [];
	readonly head = {
		appendChild: (script: FakeScript): FakeScript => {
			this.scripts.push(script);
			return script;
		}
	};

	createElement(tag: string): FakeScript {
		if (tag !== 'script') throw new Error(`élément inattendu : ${tag}`);
		return new FakeScript();
	}
}

class FakeWindow {
	chrome?: { cast?: CastApi };
	__onGCastApiAvailable?: (available: boolean) => void;
}

function loaderOptions(
	doc: FakeDocument,
	win: FakeWindow,
	overrides: { isOnline?: () => boolean; timeoutMs?: number } = {}
) {
	return {
		document: doc as unknown as Document,
		window: win as unknown as Window,
		isOnline: overrides.isOnline ?? (() => true),
		timeoutMs: overrides.timeoutMs ?? 1000
	};
}

describe('cast — injection du SDK depuis le domaine Google', () => {
	it('n’ajoute aucune balise script avant l’ouverture explicite', () => {
		expect(document.querySelector(`script[src="${CAST_SDK_URL}"]`)).toBeNull();
		expect(new FakeDocument().scripts).toHaveLength(0);
	});

	it('injecte le script officiel, puis résout quand le SDK annonce sa disponibilité', async () => {
		const fake = new FakeCastApi();
		const doc = new FakeDocument();
		const win = new FakeWindow();

		const promise = loadCastSdk(loaderOptions(doc, win));
		expect(doc.scripts).toHaveLength(1);
		expect(doc.scripts[0]?.src).toBe(CAST_SDK_URL);
		expect(doc.scripts[0]?.async).toBe(true);

		win.chrome = { cast: apiOf(fake) };
		win.__onGCastApiAvailable?.(true);
		const api = await promise;

		expect(api).toBe(apiOf(fake));
	});

	it('refuse proprement un script bloqué (CSP, réseau) et retire la balise', async () => {
		const doc = new FakeDocument();
		const win = new FakeWindow();
		const promise = loadCastSdk(loaderOptions(doc, win));
		const script = doc.scripts[0];
		expect(script).toBeDefined();

		script?.dispatch('error');

		await expect(promise).rejects.toMatchObject({ kind: 'blocked' });
		expect(script?.removed).toBe(true);
	});

	it('ne tente pas de charger le SDK hors ligne', async () => {
		const doc = new FakeDocument();
		await expect(
			loadCastSdk(loaderOptions(doc, new FakeWindow(), { isOnline: () => false }))
		).rejects.toMatchObject({ kind: 'offline' });
		expect(doc.scripts).toHaveLength(0);
	});
});
