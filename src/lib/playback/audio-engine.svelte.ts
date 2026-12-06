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
import { createPrefsStore, prefs, type PrefsStore } from '../prefs/index.js';
import { getRemoteReceiver } from '../remote/receiver.js';
import { DEVICE_NAME } from '../session/device.js';
import { getSessionStore } from '../session/session.svelte.js';

import { AudioPlayer, type AudioStatus } from './audio-player.js';
import { buildAudioStreamUrl } from './audio.js';
import { detectCapabilities } from './capabilities.js';
import { buildDeviceProfile } from './device-profile.js';
import { applyInstantMix, fetchInstantMixItems } from './instant-mix.js';
import { getPlaybackSession } from './playback-session.svelte.js';
import { PlaybackQueue, type QueueInput } from './playback-queue.svelte.js';
import { ticksFromPercent } from './now-playing.js';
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
	/**
	 * État média partagé avec la barre now-playing (#49). Les runes sont
	 * alimentées par les événements du `<audio>` (aucun polling) : la page
	 * détails, la barre et la file lisent la même instance de moteur.
	 */
	#positionTicks = $state(0);
	#durationTicks = $state(0);
	#volume = $state(1);
	#muted = $state(false);

	constructor(options: AudioEngineOptions = {}) {
		const storage = options.storage === undefined ? defaultStorage() : options.storage;
		const userId = options.userId ?? getSessionStore().currentUser?.id ?? null;

		this.queue = new PlaybackQueue({ storage, userId });
		this.#prefsStore = createPrefsStore({ storage, userId });

		// Une seule sortie média : une vidéo qui démarre met la musique en pause.
		getPlaybackSession().register('audio', () => this.pause());

		// Côté cible de la télécommande (issue 216) : quand ce lecteur possède la
		// sortie, les commandes distantes agissent sur le `<audio>` existant.
		getRemoteReceiver().register({
			kind: 'audio',
			pause: () => this.pause(),
			unpause: () => this.play(),
			stop: () => this.stop(),
			seek: (positionTicks) => this.seek(positionTicks),
			next: () => this.next(),
			previous: () => this.previous(),
			getPositionTicks: () => this.#positionTicks,
			isPlaying: () => this.#status === 'playing',
			getVolume: () => this.#volume,
			setVolume: (volume) => this.setVolume(volume),
			getMuted: () => this.#muted,
			setMuted: (muted) => this.setMuted(muted),
			toggleMute: () => this.toggleMute()
		});
	}

	get status(): AudioStatus {
		return this.#status;
	}

	/** Position et durée du média courant, en ticks (barre #49). */
	get positionTicks(): number {
		return this.#positionTicks;
	}

	get durationTicks(): number {
		return this.#durationTicks;
	}

	get volume(): number {
		return this.#volume;
	}

	get muted(): boolean {
		return this.#muted;
	}

	/** Métadonnées de la piste en cours, quand la file les porte. */
	get currentItem(): BaseItemDto | null {
		return this.queue.current?.item ?? null;
	}

	/** `<audio>` monté par le composant ; le moteur le réutilise ensuite. */
	attach(element: HTMLAudioElement): void {
		if (this.#player?.element === element) return;

		this.#player?.destroy();

		// Volume mémorisé (`appSettings.volume`, comme le lecteur vidéo).
		const saved = this.#prefsStore.get(prefs.volume);
		element.volume = Number.isFinite(saved) && saved >= 0 && saved <= 1 ? saved : 1;
		this.#volume = element.volume;
		this.#muted = element.muted;

		this.#player = new AudioPlayer({
			queue: this.queue,
			element,
			streamUrl: (itemId, startTicks) => this.#streamUrl(itemId, startTicks),
			createReporter: (item, itemId) => this.#createReporter(item, itemId),
			onProgress: (positionTicks, durationTicks) => {
				this.#positionTicks = positionTicks;
				this.#durationTicks = durationTicks;
			},
			onStatusChange: (status) => {
				this.#status = status;
				if (status === 'idle' || status === 'error') {
					this.#positionTicks = 0;
					this.#durationTicks = 0;
					getPlaybackSession().release('audio');
				}
				this.#syncVolume();
			}
		});
	}

	/** Remplace la file par une `PlaybackRequest` puis démarre la lecture. */
	playRequest(request: PlaybackRequest, items?: readonly BaseItemDto[]): void {
		// La file ne stocke que des IDs ; les DTO fournis par l'écran permettent à
		// la barre d'afficher pochette et textes sans requête supplémentaire.
		const known = items ?? [];
		const inputs: QueueInput[] = request.itemIds.map(
			(id) => known.find((item) => item.Id === id) ?? id
		);
		this.queue.replace(inputs, {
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

	/** Seek depuis un pourcentage (barre #49), borné à la durée connue. */
	seekPercent(percent: number): void {
		const duration = this.#durationTicks || this.currentItem?.RunTimeTicks || 0;
		this.seek(ticksFromPercent(percent, duration));
	}

	/** Volume 0–1, mémorisé comme `appSettings.volume` de la référence. */
	setVolume(volume: number): void {
		const next = Math.min(1, Math.max(0, Number.isFinite(volume) ? volume : this.#volume));
		this.#volume = next;
		this.#player?.setVolume(next);
		this.#prefsStore.set(prefs.volume, next);
	}

	toggleMute(): boolean {
		const muted = this.#player?.toggleMute() ?? !this.#muted;
		this.#muted = muted;
		return muted;
	}

	/** Coupe ou rétablit le son (télécommande distante, `Mute`/`Unmute`). */
	setMuted(muted: boolean): void {
		this.#muted = muted;
		this.#player?.setMuted(muted);
	}

	#syncVolume(): void {
		if (!this.#player) return;
		this.#volume = this.#player.volume;
		this.#muted = this.#player.muted;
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
