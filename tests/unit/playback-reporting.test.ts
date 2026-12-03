import { describe, expect, it } from 'bun:test';

import type { PlaybackStartInfo, PlaybackStopInfo } from '#lib/api/index.js';
import {
	PLAYED_THRESHOLD_PERCENT,
	PROGRESS_INTERVAL_MS,
	PlaybackReporter,
	attachPlaybackReporting,
	playedThresholdReached,
	secondsToTicks,
	type PlaybackReporterClient,
	type PlaybackProgressReport,
	type ProgressScheduler
} from '#lib/playback/index.js';

interface Recorded {
	method: 'start' | 'progress' | 'stopped';
	info: PlaybackStartInfo | PlaybackProgressReport | PlaybackStopInfo;
}

function recordingClient(): PlaybackReporterClient & { calls: Recorded[] } {
	const calls: Recorded[] = [];
	return {
		calls,
		reportPlaybackStart(info) {
			calls.push({ method: 'start', info });
			return Promise.resolve();
		},
		reportPlaybackProgress(info) {
			calls.push({ method: 'progress', info });
			return Promise.resolve();
		},
		reportPlaybackStopped(info) {
			calls.push({ method: 'stopped', info });
			return Promise.resolve();
		}
	};
}

interface ManualScheduler extends ProgressScheduler {
	readonly pendingCount: number;
	readonly delays: readonly number[];
	/** Exécute la tâche la plus ancienne ; rend son délai. */
	fire(): number;
}

/** Horloge simulée : rien ne part sans un `fire()` explicite. */
function manualScheduler(): ManualScheduler {
	let nextHandle = 1;
	const jobs = new Map<number, { callback: () => void; delayMs: number }>();
	const delays: number[] = [];

	return {
		delays,
		get pendingCount() {
			return jobs.size;
		},
		set(callback, delayMs) {
			const handle = nextHandle;
			nextHandle += 1;
			delays.push(delayMs);
			jobs.set(handle, { callback, delayMs });
			return handle;
		},
		clear(handle) {
			if (typeof handle === 'number') jobs.delete(handle);
		},
		fire() {
			const [handle, job] = jobs.entries().next().value ?? [];
			if (!job) throw new Error('aucune tâche planifiée');
			jobs.delete(handle as number);
			job.callback();
			return job.delayMs;
		}
	};
}

const TICKS_PER_SECOND = 10_000_000;

function reporter(
	client: PlaybackReporterClient,
	scheduler: ProgressScheduler,
	overrides: Partial<ConstructorParameters<typeof PlaybackReporter>[0]> = {}
): PlaybackReporter {
	return new PlaybackReporter({
		client,
		itemId: 'item-1',
		mediaSourceId: 'ms-1',
		playSessionId: 'ps-1',
		playMethod: 'DirectPlay',
		runTimeTicks: 240 * TICKS_PER_SECOND,
		scheduler,
		...overrides
	});
}

describe('PlaybackReporter — intervalle de la référence', () => {
	it('utilise le même intervalle que jellyfin-web@6d967b1 (10 000 ms)', () => {
		// src/components/playback/playbackmanager.js:3372
		// player._progressInterval = setInterval(onPlayerProgressInterval.bind(player), 10000);
		expect(PROGRESS_INTERVAL_MS).toBe(10_000);
	});

	it('rapporte le démarrage puis planifie un seul timer à 10 s', async () => {
		const client = recordingClient();
		const scheduler = manualScheduler();
		const instance = reporter(client, scheduler);

		await instance.start(30 * TICKS_PER_SECOND);

		expect(client.calls.map((call) => call.method)).toEqual(['start']);
		expect(client.calls[0]!.info).toMatchObject({
			ItemId: 'item-1',
			MediaSourceId: 'ms-1',
			PlaySessionId: 'ps-1',
			PositionTicks: 30 * TICKS_PER_SECOND,
			PlayMethod: 'DirectPlay',
			IsPaused: false
		});
		expect(scheduler.delays).toEqual([PROGRESS_INTERVAL_MS]);
		expect(scheduler.pendingCount).toBe(1);
		expect(instance.started).toBe(true);
	});

	it('envoie la position courante à chaque échéance et réarme le timer', async () => {
		const client = recordingClient();
		const scheduler = manualScheduler();
		const instance = reporter(client, scheduler);
		await instance.start(0);

		instance.setPosition(12 * TICKS_PER_SECOND);
		await scheduler.fire();

		instance.setPosition(22 * TICKS_PER_SECOND);
		await scheduler.fire();

		const progress = client.calls.filter((call) => call.method === 'progress');
		expect(progress).toHaveLength(2);
		expect(progress[0]!.info).toMatchObject({
			PositionTicks: 12 * TICKS_PER_SECOND,
			EventName: 'timeupdate'
		});
		expect(progress[1]!.info).toMatchObject({ PositionTicks: 22 * TICKS_PER_SECOND });
		expect(scheduler.pendingCount).toBe(1);
	});

	it('rapporte un événement immédiatement, sans attendre l’échéance', async () => {
		const client = recordingClient();
		const scheduler = manualScheduler();
		const instance = reporter(client, scheduler);
		await instance.start(0);

		instance.setPosition(4 * TICKS_PER_SECOND);
		await instance.progress(4 * TICKS_PER_SECOND, 'pause');

		expect(client.calls.at(-1)).toMatchObject({
			method: 'progress',
			info: { EventName: 'pause', PositionTicks: 4 * TICKS_PER_SECOND }
		});
	});
});

describe('PlaybackReporter — arrêt', () => {
	it('envoie PositionTicks dans Stopped, coupe le timer et refuse tout rapport ultérieur', async () => {
		const client = recordingClient();
		const scheduler = manualScheduler();
		const instance = reporter(client, scheduler);
		await instance.start(0);

		await instance.stop(50 * TICKS_PER_SECOND);

		expect(client.calls.at(-1)).toMatchObject({
			method: 'stopped',
			info: { ItemId: 'item-1', PositionTicks: 50 * TICKS_PER_SECOND }
		});
		expect(scheduler.pendingCount).toBe(0);
		expect(instance.active).toBe(false);

		await instance.progress(99 * TICKS_PER_SECOND, 'timeupdate');
		expect(client.calls.filter((call) => call.method === 'progress')).toHaveLength(0);
		expect(client.calls.filter((call) => call.method === 'stopped')).toHaveLength(1);
	});

	it('est idempotent : un second arrêt ne renvoie rien (démontage après ended)', async () => {
		const client = recordingClient();
		const scheduler = manualScheduler();
		const instance = reporter(client, scheduler);
		await instance.start(0);

		await instance.stop(10 * TICKS_PER_SECOND);
		await instance.stop(11 * TICKS_PER_SECOND);

		expect(client.calls.filter((call) => call.method === 'stopped')).toHaveLength(1);
	});

	it('ne rapporte rien si la lecture n’a jamais démarré', async () => {
		const client = recordingClient();
		const scheduler = manualScheduler();
		const instance = reporter(client, scheduler);

		await instance.stop(10 * TICKS_PER_SECOND);
		await instance.progress(10 * TICKS_PER_SECOND, 'pause');

		expect(client.calls).toHaveLength(0);
		expect(scheduler.pendingCount).toBe(0);
	});

	it('n’empêche jamais la lecture : une erreur réseau est absorbée', async () => {
		const client = recordingClient();
		client.reportPlaybackStart = () => Promise.reject(new Error('offline'));
		const scheduler = manualScheduler();
		const instance = reporter(client, scheduler);

		await expect(instance.start(0)).resolves.toBeUndefined();
		expect(instance.started).toBe(true);
		expect(scheduler.pendingCount).toBe(1);
	});
});

describe('attachement au média — événements comme la référence', () => {
	function mediaElement(): HTMLMediaElement {
		const element = document.createElement('video');
		let currentTime = 0;
		Object.defineProperty(element, 'currentTime', {
			configurable: true,
			get: () => currentTime,
			set: (value: number) => {
				currentTime = value;
			}
		});
		return element;
	}

	it('démarre sur playing et rapporte pause, reprise et seek', async () => {
		const client = recordingClient();
		const scheduler = manualScheduler();
		const instance = reporter(client, scheduler);
		const media = mediaElement();
		const detach = attachPlaybackReporting(media, instance);

		media.currentTime = 10;
		await Promise.resolve();
		media.dispatchEvent(new Event('playing'));

		media.dispatchEvent(new Event('pause'));
		media.dispatchEvent(new Event('play'));
		media.currentTime = 20;
		media.dispatchEvent(new Event('seeked'));

		const events = client.calls
			.filter((call) => call.method === 'progress')
			.map((call) => (call.info as PlaybackProgressReport).EventName);
		expect(events).toEqual(['pause', 'unpause', 'seek']);
		expect(client.calls[0]!.method).toBe('start');

		detach();
	});

	it('termine sur ended avec la position de fin, rappelle onEnded et coupe le timer', async () => {
		const client = recordingClient();
		const scheduler = manualScheduler();
		const instance = reporter(client, scheduler);
		const media = mediaElement();
		let ended = 0;
		const detach = attachPlaybackReporting(media, instance, { onEnded: () => (ended += 1) });

		Object.defineProperty(media, 'duration', { configurable: true, value: 240 });
		media.dispatchEvent(new Event('playing'));
		media.dispatchEvent(new Event('ended'));

		expect(ended).toBe(1);
		expect(client.calls.at(-1)).toMatchObject({
			method: 'stopped',
			info: { PositionTicks: 240 * TICKS_PER_SECOND }
		});
		expect(scheduler.pendingCount).toBe(0);

		detach();
	});

	it('le démontage rapporte l’arrêt à la position courante et ne laisse aucun timer', async () => {
		const client = recordingClient();
		const scheduler = manualScheduler();
		const instance = reporter(client, scheduler);
		const media = mediaElement();
		const detach = attachPlaybackReporting(media, instance);

		media.dispatchEvent(new Event('playing'));
		media.currentTime = 42;
		media.dispatchEvent(new Event('timeupdate'));

		media.currentTime = 47;
		detach();

		expect(client.calls.at(-1)).toMatchObject({
			method: 'stopped',
			info: { PositionTicks: 47 * TICKS_PER_SECOND }
		});
		expect(scheduler.pendingCount).toBe(0);
	});

	it('ne rapporte pas de progrès après le démontage', async () => {
		const client = recordingClient();
		const scheduler = manualScheduler();
		const instance = reporter(client, scheduler);
		const media = mediaElement();
		const detach = attachPlaybackReporting(media, instance);

		media.dispatchEvent(new Event('playing'));
		detach();
		media.dispatchEvent(new Event('pause'));

		expect(client.calls.filter((call) => call.method === 'progress')).toHaveLength(0);
	});
});

describe('seuil « vu » — la décision reste au serveur', () => {
	it('cite le ratio de la référence : strictement au-delà de MaxResumePct (90 %)', () => {
		const runtime = 100 * TICKS_PER_SECOND;

		expect(PLAYED_THRESHOLD_PERCENT).toBe(90);
		expect(playedThresholdReached(90 * TICKS_PER_SECOND, runtime)).toBe(false);
		expect(playedThresholdReached(95 * TICKS_PER_SECOND, runtime)).toBe(true);
		expect(playedThresholdReached(100 * TICKS_PER_SECOND, runtime)).toBe(true);
		expect(playedThresholdReached(0, runtime)).toBe(false);
		expect(playedThresholdReached(5, 0)).toBe(false);
	});

	it('une position à 95 % part telle quelle dans Stopped (le serveur marque vu)', async () => {
		const client = recordingClient();
		const scheduler = manualScheduler();
		const instance = reporter(client, scheduler, {
			runTimeTicks: 100 * TICKS_PER_SECOND
		});
		await instance.start(0);

		await instance.stop(95 * TICKS_PER_SECOND);

		const stopped = client.calls.at(-1)!.info as PlaybackStopInfo;
		expect(stopped.PositionTicks).toBe(95 * TICKS_PER_SECOND);
	});

	it('convertit les secondes du média en ticks Jellyfin', () => {
		expect(secondsToTicks(12.5)).toBe(125_000_000);
		expect(secondsToTicks(-3)).toBe(0);
		expect(secondsToTicks(Number.NaN)).toBe(0);
	});
});
