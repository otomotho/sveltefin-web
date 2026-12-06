import { describe, expect, it } from 'bun:test';

import type { SessionInfoDto } from '#lib/api/index.js';
import {
	REMOTE_POLL_INTERVAL_MS,
	createRemoteControlStore,
	type RemoteControlApi
} from '../../src/lib/remote/store.svelte.js';
import { createManualTimer } from '../helpers/manual-timer';

const TICKS = 10_000_000;
const OWN_DEVICE = 'device-this';

function session(overrides: Partial<SessionInfoDto> = {}): SessionInfoDto {
	return {
		Id: 'session-salon',
		UserId: 'user-1',
		UserName: 'Alice',
		DeviceId: 'device-salon',
		DeviceName: 'Salon',
		Client: 'Jellyfin Android TV',
		ServerId: 'server-1',
		SupportsRemoteControl: true,
		SupportedCommands: ['MoveUp', 'Select', 'Back', 'DisplayMessage', 'SendString'],
		NowPlayingItem: { Id: 'item-1', Name: 'Dune', RunTimeTicks: 100 * TICKS },
		PlayState: { PositionTicks: 10 * TICKS, IsPaused: false, CanSeek: true },
		...overrides
	};
}

interface HarnessOptions {
	readonly sessions?: SessionInfoDto[];
	/** Le serveur applique (ou non) la commande : simule un refus muet. */
	readonly applyPlaystate?: boolean;
	readonly failPlaystate?: boolean;
	readonly failMessage?: boolean;
}

function createHarness(options: HarnessOptions = {}) {
	const timer = createManualTimer();
	const calls = {
		sessions: 0,
		messages: [] as Array<{ id: string; header?: string; text: string; timeoutMs?: number }>,
		commands: [] as Array<{ id: string; name?: string; arguments?: Record<string, string> }>,
		playstates: [] as Array<{ id: string; command: string; ticks?: number }>
	};

	let sessions = (options.sessions ?? [session()]).map((entry) => ({ ...entry }));

	const client: RemoteControlApi = {
		async getSessions() {
			calls.sessions += 1;
			return sessions.map((entry) => ({ ...entry }));
		},
		async sendSessionMessage(id, message) {
			if (options.failMessage) throw new Error('message refusé');
			calls.messages.push({
				id,
				header: message.Header ?? undefined,
				text: message.Text ?? '',
				timeoutMs: message.TimeoutMs ?? undefined
			});
		},
		async sendCommand(id, command) {
			calls.commands.push({ id, name: command.Name, arguments: command.Arguments });
		},
		async sendPlayStateCommand(id, command, params) {
			if (options.failPlaystate) throw new Error('commande refusée');
			calls.playstates.push({
				id,
				command,
				ticks: params?.seekPositionTicks ?? undefined
			});

			if (options.applyPlaystate === false) return;
			sessions = sessions.map((entry) => {
				if (entry.Id !== id) return entry;
				const playState = { ...(entry.PlayState ?? {}) };
				if (command === 'Pause') playState.IsPaused = true;
				if (command === 'Unpause') playState.IsPaused = false;
				if (command === 'Seek' && params?.seekPositionTicks != null) {
					playState.PositionTicks = params.seekPositionTicks;
				}
				return { ...entry, PlayState: playState };
			});
		}
	};

	const store = createRemoteControlStore({
		client,
		ownDeviceId: OWN_DEVICE,
		timer,
		pollMs: REMOTE_POLL_INTERVAL_MS
	});

	return {
		store,
		timer,
		calls,
		setSessions(next: SessionInfoDto[]) {
			sessions = next;
		}
	};
}

async function flush(): Promise<void> {
	await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('store de la télécommande — polling et sélection', () => {
	it('charge à l’ouverture et arme une seule minuterie', async () => {
		const { store, timer, calls } = createHarness();

		store.start();
		await flush();

		expect(store.status).toBe('ready');
		expect(store.targets).toHaveLength(1);
		expect(store.selected?.id).toBe('session-salon');
		expect(store.active).toBe(true);
		expect(timer.delays).toEqual([REMOTE_POLL_INTERVAL_MS]);
		expect(timer.pendingCount).toBe(1);
		expect(calls.sessions).toBe(1);
	});

	it('rafraîchit au tick sans doubler la minuterie', async () => {
		const { store, timer, calls } = createHarness();

		store.start();
		await flush();
		timer.runAll();
		await flush();

		expect(calls.sessions).toBe(2);
		expect(timer.pendingCount).toBe(1);
	});

	it('arrête le polling à la fermeture du panneau', async () => {
		const { store, timer, calls } = createHarness();

		store.start();
		await flush();
		store.stop();
		timer.runAll();
		await flush();

		expect(store.active).toBe(false);
		expect(timer.pendingCount).toBe(0);
		expect(calls.sessions).toBe(1);
	});

	it('garde la cible choisie et retombe sur la première si elle disparaît', async () => {
		const two = [
			session({ Id: 'a', DeviceId: 'a', DeviceName: 'Cuisine' }),
			session({ Id: 'b', DeviceId: 'b', DeviceName: 'Salon' })
		];
		const harness = createHarness({ sessions: two });

		harness.store.start();
		await flush();
		harness.store.select('b');
		await harness.store.refresh();

		expect(harness.store.selected?.id).toBe('b');

		harness.setSessions([two[0]!]);
		await harness.store.refresh();

		expect(harness.store.selected?.id).toBe('a');
	});

	it('refuse une sélection hors de la liste', async () => {
		const { store } = createHarness();

		store.start();
		await flush();
		store.select('inconnue');

		expect(store.selected?.id).toBe('session-salon');
	});
});

describe('store de la télécommande — commandes', () => {
	it('pause quand le serveur dit « en lecture » et affiche ensuite son état', async () => {
		const { store, calls } = createHarness({ applyPlaystate: true });

		store.start();
		await flush();
		expect(store.selected?.paused).toBe(false);

		await store.togglePlayPause();

		expect(calls.playstates).toEqual([{ id: 'session-salon', command: 'Pause', ticks: undefined }]);
		expect(store.selected?.paused).toBe(true);
	});

	it('reprend quand le serveur dit « en pause »', async () => {
		const paused = session({
			PlayState: { PositionTicks: 10 * TICKS, IsPaused: true, CanSeek: true }
		});
		const { store, calls } = createHarness({ sessions: [paused] });

		store.start();
		await flush();

		await store.togglePlayPause();

		expect(calls.playstates[0]?.command).toBe('Unpause');
		expect(store.selected?.paused).toBe(false);
	});

	it('n’invente jamais l’état : un serveur muet laisse la session « en lecture »', async () => {
		const { store } = createHarness({ applyPlaystate: false });

		store.start();
		await flush();

		await store.togglePlayPause();

		expect(store.selected?.paused).toBe(false);
	});

	it('expose l’erreur de commande sans toucher l’état affiché', async () => {
		const { store } = createHarness({ failPlaystate: true });

		store.start();
		await flush();

		const ok = await store.togglePlayPause();

		expect(ok).toBe(false);
		expect(store.actionError).toBeInstanceOf(Error);
		expect(store.selected?.paused).toBe(false);
		expect(store.selected?.hasMedia).toBe(true);
	});

	it('envoie les commandes de lecture et de navigation', async () => {
		const { store, calls } = createHarness();

		store.start();
		await flush();

		expect(await store.nextTrack()).toBe(true);
		expect(await store.previousTrack()).toBe(true);
		expect(await store.stopPlayback()).toBe(true);
		expect(await store.navigate('Select')).toBe(true);

		expect(calls.playstates.map((entry) => entry.command)).toEqual([
			'NextTrack',
			'PreviousTrack',
			'Stop'
		]);
		expect(calls.commands).toEqual([{ id: 'session-salon', name: 'Select', arguments: undefined }]);
	});

	it('borne le seek et n’envoie rien si la session ne le permet pas', async () => {
		const { store, calls } = createHarness();

		store.start();
		await flush();
		await store.seekTo(42 * TICKS);

		expect(calls.playstates.at(-1)).toEqual({
			id: 'session-salon',
			command: 'Seek',
			ticks: 42 * TICKS
		});

		const noSeek = createHarness({
			sessions: [session({ PlayState: { PositionTicks: 0, CanSeek: false } })]
		});
		noSeek.store.start();
		await flush();

		expect(await noSeek.store.seekTo(TICKS)).toBe(false);
		expect(noSeek.calls.playstates).toEqual([]);
	});

	it('ne pilote rien sans lecture en cours', async () => {
		const idle = session({ NowPlayingItem: undefined, PlayState: {} });
		const { store, calls } = createHarness({ sessions: [idle] });

		store.start();
		await flush();

		expect(await store.togglePlayPause()).toBe(false);
		expect(await store.nextTrack()).toBe(false);
		expect(calls.playstates).toEqual([]);
	});

	it('envoie un message avec titre, texte et délai', async () => {
		const { store, calls } = createHarness();

		store.start();
		await flush();

		expect(await store.sendMessage('Salut', 'Bienvenue !')).toBe(true);

		expect(calls.messages).toEqual([
			{ id: 'session-salon', header: 'Salut', text: 'Bienvenue !', timeoutMs: 5_000 }
		]);
	});

	it('refuse un message vide et ne l’envoie pas', async () => {
		const { store, calls } = createHarness();

		store.start();
		await flush();

		expect(await store.sendMessage('', '   ')).toBe(false);
		expect(calls.messages).toEqual([]);
	});

	it('signale un message refusé', async () => {
		const { store } = createHarness({ failMessage: true });

		store.start();
		await flush();

		expect(await store.sendMessage('Salut', 'Texte')).toBe(false);
		expect(store.actionError).toBeInstanceOf(Error);
	});

	it('envoie le texte saisi en `SendString`', async () => {
		const { store, calls } = createHarness();

		store.start();
		await flush();

		expect(await store.sendText('  bonjour  ')).toBe(true);
		expect(calls.commands).toEqual([
			{ id: 'session-salon', name: 'SendString', arguments: { String: 'bonjour' } }
		]);
	});
});
