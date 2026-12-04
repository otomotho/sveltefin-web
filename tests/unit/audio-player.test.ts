import { describe, expect, it } from 'bun:test';

import type {
	BaseItemDto,
	PlaybackProgressReport,
	PlaybackStartInfo,
	PlaybackStopInfo
} from '#lib/api/index.js';
import {
	AudioPlayer,
	type AudioPlayerOptions,
	type AudioStatus
} from '#lib/playback/audio-player.js';
import { PlaybackReporter } from '#lib/playback/reporting.js';
import { PlaybackQueue } from '#lib/playback/playback-queue.svelte.js';
import type { PlaybackReporterClient, ProgressScheduler } from '#lib/playback/reporting.js';

/** Élément `<audio>` factice : le temps et les erreurs sont pilotés par le test. */
class FakeAudio extends EventTarget {
	src = '';
	currentTime = 0;
	duration = 2;
	paused = true;
	error: { code: number; message?: string } | null = null;
	preload = '';
	volume = 1;
	muted = false;
	readonly playCalls: number[] = [];
	readonly loadCalls: number[] = [];

	play(): Promise<void> {
		this.paused = false;
		this.playCalls.push(this.currentTime);
		this.dispatchEvent(new Event('play'));
		return Promise.resolve();
	}

	pause(): void {
		this.paused = true;
		this.dispatchEvent(new Event('pause'));
	}

	load(): void {
		this.loadCalls.push(this.currentTime);
	}

	removeAttribute(name: string): void {
		if (name === 'src') this.src = '';
	}
}

function item(id: string, runTimeTicks = 20_000_000): BaseItemDto {
	return {
		Id: id,
		Name: id,
		Type: 'Audio',
		MediaType: 'Audio',
		RunTimeTicks: runTimeTicks
	};
}

interface SetupOptions {
	readonly ids?: readonly string[];
	readonly runTimeTicks?: number;
	readonly streamUrl?: AudioPlayerOptions['streamUrl'];
	readonly createReporter?: AudioPlayerOptions['createReporter'];
	readonly onProgress?: AudioPlayerOptions['onProgress'];
}

function setup(options: SetupOptions = {}) {
	const queue = new PlaybackQueue({ storage: null });
	queue.enqueue((options.ids ?? ['a', 'b', 'c']).map((id) => item(id, options.runTimeTicks)));

	const element = new FakeAudio();
	const urls: Array<{ itemId: string; startTicks: number }> = [];
	const statuses: AudioStatus[] = [];

	const player = new AudioPlayer({
		queue,
		element: element as unknown as HTMLAudioElement,
		streamUrl:
			options.streamUrl ??
			((itemId, startTicks) => {
				urls.push({ itemId, startTicks });
				return `/Audio/${itemId}/universal?StartTimeTicks=${startTicks}`;
			}),
		createReporter: options.createReporter,
		onProgress: options.onProgress,
		onStatusChange: (status) => statuses.push(status)
	});

	return { queue, element, player, urls, statuses };
}

function playing(element: FakeAudio): void {
	element.dispatchEvent(new Event('playing'));
}

function ended(element: FakeAudio): void {
	element.dispatchEvent(new Event('ended'));
}

describe('lecteur audio — flux et enchaînement', () => {
	it('charge /Audio/{id}/universal et démarre la piste courante', () => {
		const { element, player, urls } = setup();

		player.play();

		expect(urls).toEqual([{ itemId: 'a', startTicks: 0 }]);
		expect(element.src).toBe('/Audio/a/universal?StartTimeTicks=0');
		expect(element.playCalls).toHaveLength(1);

		playing(element);
		expect(player.status).toBe('playing');
	});

	it('reprend la position persistée de la piste courante', () => {
		const { element, player, queue } = setup();
		queue.setPositionTicks(15_000_000, true);

		player.play();
		element.dispatchEvent(new Event('loadedmetadata'));

		expect(element.currentTime).toBe(1.5);
	});

	it('ne reprend pas la position sur la piste suivante', () => {
		const { element, player, queue } = setup();
		queue.setPositionTicks(15_000_000, true);
		player.play();
		element.dispatchEvent(new Event('loadedmetadata'));
		playing(element);

		queue.setPositionTicks(1_800_000_000);
		ended(element);

		expect(element.currentTime).toBe(0);
	});

	it('ended charge la piste suivante et avance l’index', () => {
		const { element, player, queue, urls } = setup();

		player.play();
		playing(element);
		expect(queue.index).toBe(0);

		ended(element);

		expect(urls.map((entry) => entry.itemId)).toEqual(['a', 'b']);
		expect(queue.index).toBe(1);
	});

	it('ended sur la dernière piste sans repeat rend le lecteur inactif', () => {
		const { element, player, queue } = setup({ ids: ['a'] });

		player.play();
		playing(element);
		ended(element);

		expect(player.status).toBe('idle');
		expect(queue.index).toBe(0);
	});

	it('repeat one rejoue la même piste', () => {
		const { element, player, queue, urls } = setup({ ids: ['a', 'b'] });
		queue.setRepeat('one');

		player.play();
		playing(element);
		ended(element);

		expect(urls.map((entry) => entry.itemId)).toEqual(['a', 'a']);
		expect(queue.index).toBe(0);
	});

	it('repeat all enchaîne la dernière piste sur la première', () => {
		const { element, player, queue, urls } = setup({ ids: ['a', 'b'] });
		queue.setRepeat('all');
		queue.next();
		player.play();
		playing(element);

		ended(element);

		expect(urls[urls.length - 1]?.itemId).toBe('a');
		expect(queue.index).toBe(0);
	});

	it('next et previous suivent la file', () => {
		const { element, player, queue, urls } = setup();

		player.play();
		playing(element);
		player.next();
		expect(queue.index).toBe(1);
		expect(urls[urls.length - 1]?.itemId).toBe('b');

		playing(element);
		player.previous();
		expect(queue.index).toBe(0);
		expect(urls[urls.length - 1]?.itemId).toBe('a');

		// Au début de la file, `previous` ne casse rien et ne recharge pas.
		const before = urls.length;
		player.previous();
		expect(urls).toHaveLength(before);
	});

	it('pause fige la position dans la file', () => {
		const { element, player, queue } = setup();

		player.play();
		playing(element);
		element.currentTime = 42;

		player.pause();

		expect(element.paused).toBe(true);
		expect(player.status).toBe('paused');
		expect(queue.positionTicks).toBe(42 * 10_000_000);
	});

	it('seek applique et persiste la position', () => {
		const { element, player, queue } = setup();

		player.play();
		playing(element);
		player.seek(7_000_000);

		expect(element.currentTime).toBe(0.7);
		expect(queue.positionTicks).toBe(7_000_000);
	});
});

describe('lecteur audio — contrôles de la barre now-playing', () => {
	it('publie position et durée sur timeupdate et au démarrage', () => {
		const reports: Array<{ position: number; duration: number }> = [];
		const { element, player } = setup({
			onProgress: (position, duration) => reports.push({ position, duration })
		});

		player.play();
		element.dispatchEvent(new Event('loadedmetadata'));
		element.currentTime = 1.25;
		element.dispatchEvent(new Event('timeupdate'));

		expect(reports.at(-1)).toEqual({ position: 12_500_000, duration: 20_000_000 });
	});

	it('publie la position après un seek', () => {
		const reports: number[] = [];
		const { element, player } = setup({
			onProgress: (position) => reports.push(position)
		});

		player.play();
		playing(element);
		player.seek(7_000_000);

		expect(reports.at(-1)).toBe(7_000_000);
	});

	it('expose et applique le volume, la coupure du son', () => {
		const { element, player } = setup();

		player.setVolume(0.4);
		expect(element.volume).toBe(0.4);
		expect(player.volume).toBe(0.4);

		player.toggleMute();
		expect(element.muted).toBe(true);
		expect(player.muted).toBe(true);

		player.toggleMute();
		expect(player.muted).toBe(false);
	});
});

describe('lecteur audio — pistes indisponibles', () => {
	it('une erreur média saute à la piste suivante sans casser la file', () => {
		const { element, player, queue, urls } = setup();

		player.play();
		element.error = { code: 4 };
		element.dispatchEvent(new Event('error'));

		expect(urls.map((entry) => entry.itemId)).toEqual(['a', 'b']);
		expect(queue.index).toBe(1);
		expect(player.status).toBe('loading');
	});

	it('une URL introuvable (404) saute aussi à la suivante', () => {
		const { player, queue, urls } = setup({
			streamUrl: (itemId, startTicks) => {
				urls.push({ itemId, startTicks });
				return itemId === 'a' ? null : `/Audio/${itemId}/universal`;
			}
		});

		player.play();

		expect(urls.map((entry) => entry.itemId)).toEqual(['a', 'b']);
		expect(queue.index).toBe(1);
	});

	it('toutes les pistes en erreur arrêtent le lecteur au lieu de boucler', () => {
		const { element, player, queue } = setup({ ids: ['a', 'b'] });

		player.play();
		element.error = { code: 4 };
		element.dispatchEvent(new Event('error'));

		element.error = { code: 4 };
		element.dispatchEvent(new Event('error'));

		expect(player.status).toBe('error');
		expect(queue.index).toBe(1);
	});

	it('abort (code 1) est ignoré : changer de source n’est pas une erreur', () => {
		const { element, player, queue } = setup();

		player.play();
		element.error = { code: 1 };
		element.dispatchEvent(new Event('error'));

		expect(queue.index).toBe(0);
		expect(player.status).toBe('loading');
	});

	it('une erreur après un arrêt explicite ne relance pas la file', () => {
		const { element, player, urls } = setup();

		player.play();
		playing(element);
		player.stop();

		const before = urls.length;
		element.error = { code: 4 };
		element.dispatchEvent(new Event('error'));

		expect(urls).toHaveLength(before);
		expect(player.status).toBe('idle');
	});

	it('après une piste en erreur, la piste suivante jouée réarme le compteur', () => {
		const { element, player, queue } = setup({ ids: ['a', 'b', 'c'] });

		player.play();
		element.error = { code: 4 };
		element.dispatchEvent(new Event('error'));
		playing(element);

		element.error = { code: 4 };
		element.dispatchEvent(new Event('error'));

		expect(queue.index).toBe(2);
		expect(player.status).toBe('loading');
	});
});

describe('lecteur audio — reporting #36', () => {
	function recordingClient(): PlaybackReporterClient & {
		readonly starts: PlaybackStartInfo[];
		readonly stops: PlaybackStopInfo[];
		readonly progresses: PlaybackProgressReport[];
	} {
		const starts: PlaybackStartInfo[] = [];
		const stops: PlaybackStopInfo[] = [];
		const progresses: PlaybackProgressReport[] = [];

		return {
			starts,
			stops,
			progresses,
			reportPlaybackStart(info) {
				starts.push(info);
				return Promise.resolve();
			},
			reportPlaybackProgress(info) {
				progresses.push(info);
				return Promise.resolve();
			},
			reportPlaybackStopped(info) {
				stops.push(info);
				return Promise.resolve();
			}
		};
	}

	function manualScheduler(): ProgressScheduler & { readonly pending: number } {
		const jobs = new Map<number, () => void>();
		let next = 1;

		return {
			get pending() {
				return jobs.size;
			},
			set(callback) {
				const handle = next;
				next += 1;
				jobs.set(handle, callback);
				return handle;
			},
			clear(handle) {
				jobs.delete(handle as number);
			}
		};
	}

	it('une seule session démarre par piste, avec Stopped entre deux', async () => {
		const client = recordingClient();
		const scheduler = manualScheduler();

		const { element, player } = setup({
			createReporter: (queueItem: BaseItemDto | null, itemId: string) =>
				new PlaybackReporter({
					client,
					itemId,
					mediaSourceId: itemId,
					runTimeTicks: queueItem?.RunTimeTicks ?? null,
					scheduler,
					playMethod: 'Transcode'
				})
		});

		player.play();
		playing(element);
		// Deux événements `playing` ne doivent pas produire deux `Playing`.
		playing(element);
		await Promise.resolve();

		expect(client.starts).toHaveLength(1);
		expect(client.starts[0]?.ItemId).toBe('a');

		ended(element);
		playing(element);
		await Promise.resolve();

		expect(client.starts.map((info) => info.ItemId)).toEqual(['a', 'b']);
		expect(client.stops.map((info) => info.ItemId)).toEqual(['a']);
	});

	it('un arrêt explicite rapporte Stopped une seule fois', async () => {
		const client = recordingClient();
		const scheduler = manualScheduler();
		const { element, player } = setup({
			createReporter: (queueItem: BaseItemDto | null, itemId: string) =>
				new PlaybackReporter({
					client,
					itemId,
					mediaSourceId: itemId,
					runTimeTicks: queueItem?.RunTimeTicks ?? null,
					scheduler,
					playMethod: 'Transcode'
				})
		});

		player.play();
		playing(element);
		await Promise.resolve();

		player.stop();
		player.stop();
		await Promise.resolve();

		expect(client.stops).toHaveLength(1);
		expect(client.stops[0]?.PositionTicks).toBe(0);
		expect(scheduler.pending).toBe(0);
	});
});
