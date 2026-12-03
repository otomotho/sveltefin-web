/**
 * Moteur audio global (M3, issue #38).
 *
 * Une seule instance par page, montée par `+layout.svelte` : la file et le
 * `<audio>` survivent donc aux navigations entre écrans, comme le lecteur de
 * `jellyfin-web@6d967b1` qui garde un élément `audio.mediaPlayerAudio` dans
 * `document.body`.
 *
 * Ce module ne dessine rien : la page file (#45) et la barre now-playing (#47)
 * consomment `getAudioEngine()`. Le déclencheur e2e de la page détails n'existe
 * qu'en DEV.
 *
 * Le flux suit `$lib/playback/audio.js` (`/Audio/{id}/universal`, mêmes
 * paramètres que la référence) ; le reporting est celui de #36, une session
 * par piste, sans double envoi.
 */
import { createJellyfinApiClient, type BaseItemDto, type JellyfinApiClient } from '../api/index.js';
import {
	defaultStorage,
	getLastUsedServer,
	getServerAddress,
	readCredentials,
	type StorageLike
} from '../connection/index.js';
import type { PlaybackRequest } from '../music/playback.js';
import { createPrefsStore, type PrefsStore } from '../prefs/index.js';
import { DEVICE_NAME } from '../session/device.js';
import { getSessionStore } from '../session/session.svelte.js';

import { AudioPlayer, type AudioStatus } from './audio-player.js';
import { buildAudioStreamUrl } from './audio.js';
import { detectCapabilities } from './capabilities.js';
import { buildDeviceProfile } from './device-profile.js';
import { applyInstantMix, fetchInstantMixItems } from './instant-mix.js';
import { getPlaybackSession } from './playback-session.svelte.js';
import { PlaybackQueue } from './playback-queue.svelte.js';
import { readPlaybackQuality } from './quality.js';
import { PlaybackReporter } from './reporting.js';

interface AudioConnection {
	readonly client: JellyfinApiClient;
	readonly userId: string;
	readonly deviceId: string;
	readonly baseUrl: string;
	readonly accessToken: string;
}

export interface AudioEngineOptions {
	readonly storage?: StorageLike | null;
	readonly userId?: string | null;
}

export class AudioEngine {
	readonly queue: PlaybackQueue;
	readonly #prefsStore: PrefsStore;

	#status = $state<AudioStatus>('idle');
	#player: AudioPlayer | null = null;
	#pendingPlaySessionId: number | null = null;

	constructor(options: AudioEngineOptions = {}) {
		const storage = options.storage === undefined ? defaultStorage() : options.storage;
		const userId = options.userId ?? getSessionStore().currentUser?.id ?? null;

		this.queue = new PlaybackQueue({ storage, userId });
		this.#prefsStore = createPrefsStore({ storage, userId });

		// Une seule sortie média : une vidéo qui démarre met la musique en pause.
		getPlaybackSession().register('audio', () => this.pause());
	}

	get status(): AudioStatus {
		return this.#status;
	}

	/** `<audio>` monté par le composant ; le moteur le réutilise ensuite. */
	attach(element: HTMLAudioElement): void {
		if (this.#player?.element === element) return;

		this.#player?.destroy();
		this.#player = new AudioPlayer({
			queue: this.queue,
			element,
			streamUrl: (itemId, startTicks) => this.#streamUrl(itemId, startTicks),
			createReporter: (item, itemId) => this.#createReporter(item, itemId),
			onStatusChange: (status) => {
				this.#status = status;
				if (status === 'idle' || status === 'error') {
					getPlaybackSession().release('audio');
				}
			}
		});
	}

	/** Remplace la file par une `PlaybackRequest` puis démarre la lecture. */
	playRequest(request: PlaybackRequest): void {
		this.queue.replace(request.itemIds, {
			startIndex: request.startIndex,
			shuffle: request.shuffle
		});
		this.play();
	}

	play(): void {
		// Coupe la vidéo en cours (une seule session média, comme la référence).
		getPlaybackSession().claim('audio');
		this.#player?.play();
	}

	pause(): void {
		this.#player?.pause();
	}

	toggle(): void {
		if (this.#status === 'playing') this.pause();
		else this.play();
	}

	next(): void {
		this.#player?.next();
	}

	previous(): void {
		this.#player?.previous();
	}

	seek(positionTicks: number): void {
		this.#player?.seek(positionTicks);
	}

	stop(): void {
		this.#player?.stop();
	}

	/**
	 * Instant mix : mêmes paramètres que la référence (`userId`, `limit: 200`),
	 * la file est remplacée et la lecture démarre sur la première piste.
	 */
	async instantMix(itemId: string): Promise<boolean> {
		const connection = this.#connection();
		if (!connection) return false;

		const items = await fetchInstantMixItems(connection.client, itemId, connection.userId);
		if (!applyInstantMix(this.queue, items)) return false;

		this.play();
		return true;
	}

	#connection(): AudioConnection | null {
		const session = getSessionStore();
		const storage = defaultStorage();
		if (!storage) return null;

		const credentials = readCredentials(storage);
		const server =
			(session.serverId
				? credentials.Servers.find((entry) => entry.Id === session.serverId)
				: undefined) ?? getLastUsedServer(credentials);
		const baseUrl = server ? getServerAddress(server) : undefined;
		const userId = session.currentUser?.id;

		if (!server?.AccessToken || !baseUrl || !userId) return null;

		return {
			client: createJellyfinApiClient({
				baseUrl,
				accessToken: server.AccessToken,
				deviceInfo: { id: session.deviceId, name: DEVICE_NAME }
			}),
			userId,
			deviceId: session.deviceId,
			baseUrl,
			accessToken: server.AccessToken
		};
	}

	#streamUrl(itemId: string, startTicks: number): string | null {
		const connection = this.#connection();
		if (!connection) return null;

		const quality = readPlaybackQuality(this.#prefsStore, {
			mediaType: 'Audio',
			isInNetwork: true
		});
		const playSessionId = Date.now();
		this.#pendingPlaySessionId = playSessionId;

		try {
			return buildAudioStreamUrl(buildDeviceProfile(detectCapabilities()), {
				itemId,
				userId: connection.userId,
				deviceId: connection.deviceId,
				accessToken: connection.accessToken,
				baseUrl: connection.baseUrl,
				maxStreamingBitrate: quality.maxStreamingBitrate,
				startTimeTicks: startTicks,
				playSessionId,
				supportsRemoteAudio: true
			});
		} catch {
			// Profil sans transcode audio : la piste est déclarée indisponible et
			// le lecteur passe à la suivante.
			return null;
		}
	}

	#createReporter(item: BaseItemDto | null, itemId: string): PlaybackReporter | null {
		const connection = this.#connection();
		if (!connection) return null;

		const playSessionId = this.#pendingPlaySessionId;
		this.#pendingPlaySessionId = null;

		return new PlaybackReporter({
			client: connection.client,
			itemId,
			mediaSourceId: itemId,
			playSessionId: playSessionId === null ? null : String(playSessionId),
			playMethod: 'Transcode',
			runTimeTicks: item?.RunTimeTicks ?? null
		});
	}
}

let engine: AudioEngine | null = null;

/** Instance unique du moteur (SSR : `null`, le composant ne joue rien). */
export function getAudioEngine(): AudioEngine {
	engine ??= new AudioEngine();
	return engine;
}
