import { describe, expect, it } from 'bun:test';

import type { SessionInfoDto } from '#lib/api/index.js';
import {
	SESSIONS_POLL_INTERVAL_MS,
	createLiveSessionsStore,
	type LiveSessionsApi
} from '../../src/lib/dashboard/home/sessions.svelte.js';
import { SESSION_MESSAGE_TIMEOUT_MS } from '../../src/lib/dashboard/home/model.js';
import { createManualTimer } from '../helpers/manual-timer';

const NOW = Date.parse('2026-12-04T12:00:00.000Z');

function session(overrides: Partial<SessionInfoDto> = {}): SessionInfoDto {
	return {
		Id: 'session-1',
		UserId: 'user-1',
		UserName: 'Alice',
		DeviceId: 'device-a',
		DeviceName: 'Salon',
		Client: 'Jellyfin Web',
		ApplicationVersion: '10.11.0',
		DeviceType: 'Desktop',
		ServerId: 'server-1',
		SupportsRemoteControl: true,
		LastActivityDate: new Date(NOW - 5_000).toISOString(),
		NowPlayingItem: { Id: 'item-1', Name: 'Dune', RunTimeTicks: 10_000_000_000 },
		PlayState: { PositionTicks: 1_000_000_000, IsPaused: false },
		...overrides
	};
}

interface Harness {
	readonly store: ReturnType<typeof createLiveSessionsStore>;
	readonly timer: ReturnType<typeof createManualTimer>;
	readonly calls: {
		sessions: number;
		messages: Array<{ id: string; text: string; timeoutMs?: number }>;
		stops: string[];
	};
}

function createHarness(
	options: { sessions?: SessionInfoDto[]; failMessage?: boolean; failStop?: boolean } = {}
): Harness {
	const timer = createManualTimer();
	const state = { sessions: options.sessions ?? [session()] };
	const calls = {
		sessions: 0,
		messages: [] as Array<{ id: string; text: string; timeoutMs?: number }>,
		stops: [] as string[]
	};

	const client: LiveSessionsApi = {
		async getSessions() {
			calls.sessions += 1;
			return state.sessions;
		},
		async sendSessionMessage(id, message) {
			calls.messages.push({ id, text: message.Text ?? '', timeoutMs: message.TimeoutMs ?? undefined });
			if (options.failMessage) throw new Error('message failed');
		},
		async stopSession(id) {
			calls.stops.push(id);
			if (options.failStop) throw new Error('stop failed');
		}
	};

	const store = createLiveSessionsStore({ client, timer, now: () => NOW });

	return { store, timer, calls };
}

async function flush(): Promise<void> {
	await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('sessions live de l’accueil — polling borné', () => {
	it('charge les sessions et arme une seule minuterie de 5 s', async () => {
		const { store, timer, calls } = createHarness();

		await store.load();

		expect(store.status).toBe('ready');
		expect(store.sessions).toHaveLength(1);
		expect(store.polling).toBe(true);
		expect(timer.delays).toEqual([SESSIONS_POLL_INTERVAL_MS]);
		expect(timer.pendingCount).toBe(1);
		expect(calls.sessions).toBe(1);
	});

	it('rafraîchit au tick et ne crée jamais deux minuteries', async () => {
		const { store, timer, calls } = createHarness();

		await store.load();
		timer.runAll();
		await flush();

		expect(calls.sessions).toBe(2);
		expect(timer.pendingCount).toBe(1);
		expect(timer.delays).toEqual([SESSIONS_POLL_INTERVAL_MS, SESSIONS_POLL_INTERVAL_MS]);
	});

	it('arrête la minuterie et annule la requête à destroy()', async () => {
		const { store, timer, calls } = createHarness();

		await store.load();
		store.destroy();

		expect(store.polling).toBe(false);
		expect(timer.pendingCount).toBe(0);

		timer.runAll();
		await flush();

		expect(calls.sessions).toBe(1);
	});

	it('affiche l’état vide quand aucune session ne reste', async () => {
		const { store } = createHarness({ sessions: [] });

		await store.load();

		expect(store.status).toBe('empty');
		expect(store.sessions).toEqual([]);
	});
});

describe('sessions live de l’accueil — actions', () => {
	it('envoie un message avec le timeout de la référence puis recharge', async () => {
		const { store, calls } = createHarness();

		await store.load();
		const before = calls.sessions;
		const ok = await store.sendMessage('session-1', '  Bonsoir  ');

		expect(ok).toBe(true);
		expect(calls.messages).toEqual([
			{ id: 'session-1', text: 'Bonsoir', timeoutMs: SESSION_MESSAGE_TIMEOUT_MS }
		]);
		expect(calls.sessions).toBeGreaterThan(before);
		expect(store.actionError).toBeNull();
	});

	it('refuse un message vide sans appel réseau', async () => {
		const { store, calls } = createHarness();

		await store.load();
		const ok = await store.sendMessage('session-1', '   ');

		expect(ok).toBe(false);
		expect(calls.messages).toEqual([]);
	});

	it('arrête une session puis recharge', async () => {
		const { store, calls } = createHarness();

		await store.load();
		const ok = await store.stopSession('session-1');

		expect(ok).toBe(true);
		expect(calls.stops).toEqual(['session-1']);
	});

	it('expose l’erreur d’action sans casser la liste', async () => {
		const { store } = createHarness({ failStop: true });

		await store.load();
		const ok = await store.stopSession('session-1');

		expect(ok).toBe(false);
		expect(store.actionError).toBeTruthy();
		expect(store.status).toBe('ready');
		expect(store.sessions).toHaveLength(1);
	});
});
