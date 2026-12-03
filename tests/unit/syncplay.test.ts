import { describe, expect, it } from 'bun:test';

import {
	SYNC_PLAY_SKIP_TO_SYNC_MS,
	SYNC_PLAY_SYNC_COOLDOWN_MS,
	SyncPlayClock,
	SyncPlayMachine,
	type SyncPlayClockSample,
	type SyncPlayCommand,
	type SyncPlayGroupInfo,
	type SyncPlayPlayer,
	type SyncPlayScheduler,
	type SyncPlayTransport,
	type SyncPlayTransportHandlers
} from '../../src/lib/playback/syncplay.js';

interface PendingTimeout {
	readonly callback: () => void;
	readonly delay: number;
}

function manualScheduler(start = 10_000) {
	let now = start;
	let pending: PendingTimeout[] = [];
	const delays: number[] = [];

	const scheduler = {
		delays,
		get nowValue(): number {
			return now;
		},
		get pendingCount(): number {
			return pending.length;
		},
		now(): number {
			return now;
		},
		setTimeout(callback: () => void, delay: number): PendingTimeout {
			const entry = { callback, delay };
			pending.push(entry);
			delays.push(delay);
			return entry;
		},
		clearTimeout(handle: unknown): void {
			pending = pending.filter((entry) => entry !== handle);
		},
		advance(ms: number): void {
			now += ms;
		},
		runAll(): void {
			const ready = pending;
			pending = [];
			for (const entry of ready) entry.callback();
		}
	} satisfies SyncPlayScheduler & {
		readonly nowValue: number;
		readonly pendingCount: number;
		readonly delays: readonly number[];
		advance(ms: number): void;
		runAll(): void;
	};

	return scheduler;
}

type Scheduler = ReturnType<typeof manualScheduler>;

function createPlayer() {
	const calls: string[] = [];
	let position = 0;
	let playing = false;

	return {
		calls,
		get position(): number {
			return position;
		},
		get playing(): boolean {
			return playing;
		},
		setPosition(ticks: number): void {
			position = ticks;
		},
		pause(): void {
			playing = false;
			calls.push('pause');
		},
		unpause(): void {
			playing = true;
			calls.push('unpause');
		},
		seek(ticks: number): void {
			position = ticks;
			calls.push(`seek:${Math.round(ticks)}`);
		},
		next(): void {
			calls.push('next');
		},
		stop(): void {
			playing = false;
			calls.push('stop');
		}
	} satisfies SyncPlayPlayer & {
		readonly calls: readonly string[];
		readonly position: number;
		readonly playing: boolean;
		setPosition(ticks: number): void;
	};
}

const GROUP: SyncPlayGroupInfo = {
	groupId: 'group-1',
	groupName: 'Salon',
	state: 'Playing',
	participants: ['Thomas'],
	lastUpdatedAt: 5_000
};

function zeroSample(now: number): SyncPlayClockSample {
	return {
		requestSent: now,
		requestReceived: now,
		responseSent: now,
		responseReceived: now
	};
}

function createTransport(sample: () => SyncPlayClockSample = () => zeroSample(0)) {
	const calls: string[] = [];
	const handlers: SyncPlayTransportHandlers = {};
	const groups: SyncPlayGroupInfo[] = [GROUP];

	const transport = {
		calls,
		handlers,
		listGroups: async () => groups,
		createGroup: async (name: string) => ({ ...GROUP, groupName: name }),
		joinGroup: async (groupId: string) => ({ ...GROUP, groupId }),
		leaveGroup: async () => {
			calls.push('leave');
		},
		getGroup: async () => GROUP,
		ping: async () => sample(),
		sendPing: async (ping: number) => {
			calls.push(`ping:${Math.round(ping)}`);
		},
		ready: async () => {
			calls.push('ready');
		},
		pause: async () => {
			calls.push('pause');
		},
		unpause: async () => {
			calls.push('unpause');
		},
		seek: async (ticks: number) => {
			calls.push(`seek:${ticks}`);
		},
		next: async (playlistItemId: string | null) => {
			calls.push(`next:${playlistItemId ?? ''}`);
		},
		stop: async () => {
			calls.push('stop');
		},
		subscribe: (nextHandlers: SyncPlayTransportHandlers) => {
			Object.assign(handlers, nextHandlers);
			return () => {
				handlers.onCommand = undefined;
				handlers.onGroupUpdate = undefined;
			};
		}
	} satisfies SyncPlayTransport & { readonly calls: readonly string[]; readonly handlers: SyncPlayTransportHandlers };

	return transport;
}

function setup(sample?: () => SyncPlayClockSample) {
	const scheduler = manualScheduler();
	const transport = createTransport(sample);
	const player = createPlayer();
	const machine = new SyncPlayMachine({
		transport,
		player,
		scheduler,
		now: () => scheduler.now(),
		autoPing: false
	});

	return { scheduler, transport, player, machine };
}

async function joinedAndReady(scheduler: Scheduler, machine: SyncPlayMachine) {
	await machine.joinGroup('group-1');
	await machine.pingClock();
	scheduler.runAll();
}

describe('SyncPlay — horloge (reference TimeSync.js:37-52)', () => {
	it('calcule l’offset malgré un RTT asymétrique, et le RTT réel', () => {
		const clock = new SyncPlayClock();
		clock.sample({
			requestSent: 1_000,
			requestReceived: 1_600,
			responseSent: 1_650,
			responseReceived: 1_250
		});

		// ((1600 - 1000) + (1650 - 1250)) / 2 = 500 ms.
		expect(clock.offset).toBe(500);
		// (1250 - 1000) - (1650 - 1600) = 200 ms.
		expect(clock.rtt).toBe(200);
		expect(clock.ping).toBe(100);
		expect(clock.remoteToLocal(1_500)).toBe(1_000);
		expect(clock.localToRemote(1_000)).toBe(1_500);
	});

	it('garde la mesure au plus faible RTT parmi les huit dernières', () => {
		const clock = new SyncPlayClock();
		clock.sample({ requestSent: 0, requestReceived: 100, responseSent: 100, responseReceived: 400 });
		expect(clock.offset).toBe(-100);

		clock.sample({ requestSent: 0, requestReceived: 50, responseSent: 50, responseReceived: 100 });
		expect(clock.offset).toBe(0);
		expect(clock.rtt).toBe(100);

		for (let index = 0; index < 8; index += 1) {
			clock.sample({
				requestSent: 0,
				requestReceived: 1_000,
				responseSent: 1_000,
				responseReceived: 5_000
			});
		}

		// L'échantillon rapide est sorti de la fenêtre : la mesure lente gagne.
		expect(clock.offset).toBe(-1_500);
		expect(clock.rtt).toBe(5_000);
	});
});

describe('SyncPlay — seuils de la référence', () => {
	// `jellyfin-web@6d967b1`, src/plugins/syncPlay/core/PlaybackCore.js:60 :
	// `this.minDelaySkipToSync = toFloat(getSetting('minDelaySkipToSync'), 400.0);`
	it('seuil de recalage = 400 ms, cooldown = moitié de maxDelaySpeedToSync', () => {
		expect(SYNC_PLAY_SKIP_TO_SYNC_MS).toBe(400);
		expect(SYNC_PLAY_SYNC_COOLDOWN_MS).toBe(1_500);
	});
});

describe('SyncPlay — machine d’état', () => {
	it('part hors groupe, liste, rejoint puis devient prêt après un ping', async () => {
		const { machine, transport } = setup();

		expect(machine.state).toBe('outOfGroup');
		await machine.listGroups();
		expect(machine.state).toBe('list');
		expect(machine.groups).toEqual([GROUP]);

		await machine.joinGroup('group-1');
		expect(machine.state).toBe('joined');
		expect(machine.group?.groupId).toBe('group-1');

		await machine.pingClock();
		expect(machine.state).toBe('ready');
		expect(machine.ready).toBe(true);
		expect(transport.calls).toContain('ping:0');
	});

	it('applique une commande distante une seule fois', async () => {
		const { machine, player, scheduler } = setup();
		await joinedAndReady(scheduler, machine);

		const command: SyncPlayCommand = {
			command: 'Pause',
			when: scheduler.now(),
			positionTicks: 5_000_000,
			playlistItemId: 'item-1',
			emittedAt: 6_000
		};

		machine.handleCommand(command);
		scheduler.runAll();
		machine.handleCommand(command);
		scheduler.runAll();

		expect(player.calls.filter((call) => call === 'pause')).toHaveLength(1);
		expect(player.calls.filter((call) => call.startsWith('seek:'))).toHaveLength(1);
	});

	it('met en file une commande reçue avant que l’horloge soit prête', async () => {
		const { machine, player, scheduler } = setup();
		await machine.joinGroup('group-1');

		machine.handleCommand({
			command: 'Pause',
			when: scheduler.now(),
			positionTicks: 4_000_000,
			playlistItemId: 'item-1',
			emittedAt: 6_000
		});
		expect(player.calls).toEqual([]);

		await machine.pingClock();
		scheduler.runAll();

		expect(machine.state).toBe('ready');
		expect(player.calls.filter((call) => call === 'pause')).toHaveLength(1);
	});

	it('ignore une commande antérieure à l’arrivée dans le groupe', async () => {
		const { machine, player, scheduler } = setup();
		await joinedAndReady(scheduler, machine);

		machine.handleCommand({
			command: 'Pause',
			when: scheduler.now(),
			positionTicks: 4_000_000,
			playlistItemId: 'item-1',
			emittedAt: 4_000
		});
		scheduler.runAll();

		expect(player.calls).toEqual([]);
	});
});

describe('SyncPlay — rejoindre en cours', () => {
	it('cale la position sur l’état du groupe (lecture en cours)', async () => {
		const { machine, player, scheduler } = setup();
		await joinedAndReady(scheduler, machine);

		// Le groupe joue depuis 5 s à la position 10 s : à l'instant présent,
		// la position estimée est 15 s.
		machine.applyGroupState({
			playing: true,
			positionTicks: 100_000_000,
			when: scheduler.now() - 5_000,
			playlistItemId: 'item-1'
		});

		expect(player.calls).toContain('seek:150000000');
		expect(player.calls).toContain('unpause');
	});

	it('cale la position sur l’état du groupe (pause)', async () => {
		const { machine, player, scheduler } = setup();
		await joinedAndReady(scheduler, machine);

		machine.applyGroupState({
			playing: false,
			positionTicks: 42_000_000,
			when: scheduler.now() - 5_000,
			playlistItemId: 'item-1'
		});

		expect(player.calls).toContain('seek:42000000');
		expect(player.calls).toContain('pause');
	});
});

describe('SyncPlay — correction de dérive', () => {
	async function readyFromUnpause() {
		const context = setup();
		const { machine, player, scheduler } = context;
		await joinedAndReady(scheduler, machine);
		player.calls.length = 0;

		machine.handleCommand({
			command: 'Unpause',
			when: scheduler.now() - 5_000,
			positionTicks: 100_000_000,
			playlistItemId: 'item-1',
			emittedAt: 6_000
		});
		scheduler.runAll();
		player.calls.length = 0;
		return context;
	}

	it('ne touche à rien sous le seuil de 400 ms', async () => {
		const { machine, scheduler, player } = await readyFromUnpause();

		// Position estimée du groupe : 15 s ; le lecteur local est à 14,7 s.
		machine.noteTimeUpdate(147_000_000, scheduler.now());

		expect(player.calls).toEqual([]);
		expect(machine.driftMs).toBeCloseTo(300, 0);
	});

	it('recale par seek au-delà du seuil', async () => {
		const { machine, scheduler, player } = await readyFromUnpause();

		// Position estimée du groupe : 15 s ; le lecteur local est à 14,5 s.
		machine.noteTimeUpdate(145_000_000, scheduler.now());

		expect(player.calls).toEqual(['seek:150000000']);
	});

	it('ne boucle pas : un seul seek par fenêtre de cooldown', async () => {
		const { machine, scheduler, player } = await readyFromUnpause();

		for (let index = 0; index < 5; index += 1) {
			machine.noteTimeUpdate(145_000_000, scheduler.now());
		}
		expect(player.calls).toHaveLength(1);

		scheduler.advance(SYNC_PLAY_SYNC_COOLDOWN_MS + 1);
		machine.noteTimeUpdate(145_000_000, scheduler.now());
		expect(player.calls).toHaveLength(2);
	});

	it('ne recale rien quand la commande courante n’est pas Unpause', async () => {
		const { machine, player, scheduler } = setup();
		await joinedAndReady(scheduler, machine);
		player.calls.length = 0;

		machine.handleCommand({
			command: 'Pause',
			when: scheduler.now(),
			positionTicks: 100_000_000,
			playlistItemId: 'item-1',
			emittedAt: 6_000
		});
		scheduler.runAll();
		player.calls.length = 0;

		machine.noteTimeUpdate(0, scheduler.now());
		expect(player.calls).toEqual([]);
	});
});

describe('SyncPlay — reconnexion', () => {
	it('garde le groupe et la lecture locale quand la connexion tombe, puis repasse prêt', async () => {
		const { machine, player, scheduler } = setup();
		await joinedAndReady(scheduler, machine);
		player.calls.length = 0;

		machine.noteConnection(false);
		expect(machine.connected).toBe(false);
		expect(machine.state).toBe('joined');
		expect(machine.group?.groupId).toBe('group-1');
		expect(player.calls).toEqual([]);

		await machine.pingClock();
		expect(machine.state).toBe('ready');
		expect(machine.connected).toBe(true);
		expect(player.calls).toEqual([]);
	});

	it('quitte proprement sans arrêter la lecture locale', async () => {
		const { machine, player, scheduler, transport } = setup();
		await joinedAndReady(scheduler, machine);

		await machine.leaveGroup();

		expect(transport.calls).toContain('leave');
		expect(machine.state).toBe('outOfGroup');
		expect(machine.group).toBeNull();
		expect(machine.ready).toBe(false);
		expect(player.calls).not.toContain('stop');
		expect(player.calls).not.toContain('pause');
	});
});

describe('SyncPlay — émission des commandes locales', () => {
	it('émet Pause, Unpause, Seek, Next et Stop vers le transport', async () => {
		const { machine, scheduler, transport } = setup();
		await joinedAndReady(scheduler, machine);
		transport.calls.length = 0;

		machine.requestPause();
		machine.requestUnpause();
		machine.requestSeek(123_456_789);
		machine.requestNext('item-1');
		machine.requestStop();

		expect(transport.calls).toEqual([
			'pause',
			'unpause',
			'seek:123456789',
			'next:item-1',
			'stop'
		]);
	});

	it('propage les commandes locales détectées par le pont média', async () => {
		const { machine, scheduler, transport } = setup();
		await joinedAndReady(scheduler, machine);
		transport.calls.length = 0;

		machine.notifyLocalCommand('Pause');
		machine.notifyLocalCommand('Unpause');
		machine.notifyLocalCommand('Seek', 99_000_000);
		machine.notifyLocalCommand('Next');
		machine.notifyLocalCommand('Stop');

		expect(transport.calls).toEqual([
			'pause',
			'unpause',
			'seek:99000000',
			'next:',
			'stop'
		]);
	});

	it('n’émet rien hors groupe ou avant l’état prêt', async () => {
		const { machine, transport } = setup();

		machine.requestPause();
		machine.notifyLocalCommand('Pause');
		expect(transport.calls).toEqual([]);

		await machine.joinGroup('group-1');
		machine.requestPause();
		expect(transport.calls).toEqual([]);
	});
});

describe('SyncPlay — mises à jour de groupe', () => {
	it('suit les arrivées et départs de membres', async () => {
		const { machine, scheduler } = setup();
		await joinedAndReady(scheduler, machine);

		machine.handleGroupUpdate({ type: 'UserJoined', participant: 'Alice' });
		expect(machine.participants).toContain('Alice');

		machine.handleGroupUpdate({ type: 'UserLeft', participant: 'Thomas' });
		expect(machine.participants).not.toContain('Thomas');
	});

	it('revient hors groupe quand le serveur signale GroupLeft', async () => {
		const { machine, player, scheduler } = setup();
		await joinedAndReady(scheduler, machine);
		player.calls.length = 0;

		machine.handleGroupUpdate({ type: 'GroupLeft' });

		expect(machine.state).toBe('outOfGroup');
		expect(player.calls).toEqual([]);
	});

	it('ne réinitialise pas l’horloge quand GroupJoined répète le groupe courant', async () => {
		const { machine, transport, scheduler } = setup();
		await joinedAndReady(scheduler, machine);
		const pingsBefore = transport.calls.filter((call) => call.startsWith('ping:')).length;

		machine.handleGroupUpdate({ type: 'GroupJoined', group: GROUP });

		expect(machine.state).toBe('ready');
		expect(transport.calls.filter((call) => call.startsWith('ping:'))).toHaveLength(pingsBefore);
	});
});
