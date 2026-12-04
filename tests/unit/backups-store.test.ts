import { describe, expect, it } from 'bun:test';

import type { BackupManifestDto, BackupOptionsDto, TaskInfo } from '#lib/api/index.js';
import {
	createBackupsStore,
	type BackupsApi
} from '../../src/lib/dashboard/backups/store.svelte.js';

function manifest(overrides: Partial<BackupManifestDto> = {}): BackupManifestDto {
	return {
		ServerVersion: '10.11.0',
		BackupEngineVersion: '1.0.0',
		DateCreated: '2026-12-01T10:00:00.0000000Z',
		Path: '/var/lib/jellyfin/backups/2026-12-01_10-00-00.zip',
		Options: { Database: true },
		...overrides
	};
}

interface TimerEntry {
	callback: () => void;
	delayMs: number;
	cleared: boolean;
}

function createTimerHarness() {
	const entries: TimerEntry[] = [];

	return {
		timer: {
			set(callback: () => void, delayMs: number) {
				const entry: TimerEntry = { callback, delayMs, cleared: false };
				entries.push(entry);
				return entry;
			},
			clear(handle: unknown) {
				(handle as TimerEntry).cleared = true;
			}
		},
		entries,
		pending() {
			return entries.filter((entry) => !entry.cleared);
		},
		run(entry: TimerEntry) {
			entry.cleared = true;
			entry.callback();
		}
	};
}

async function flush(): Promise<void> {
	await new Promise((resolve) => setTimeout(resolve, 0));
}

function deferred<T>() {
	let resolve!: (value: T) => void;
	let reject!: (reason: unknown) => void;
	const promise = new Promise<T>((resolvePromise, rejectPromise) => {
		resolve = resolvePromise;
		reject = rejectPromise;
	});
	return { promise, resolve, reject };
}

interface Harness {
	readonly store: ReturnType<typeof createBackupsStore>;
	readonly timers: ReturnType<typeof createTimerHarness>;
	readonly state: {
		backups: BackupManifestDto[];
		tasks: TaskInfo[];
		serverUp: boolean;
		failLoad: boolean;
		failCreate: boolean;
		failRestore: boolean;
		createGate: ReturnType<typeof deferred<void>> | null;
	};
	readonly calls: {
		list: number;
		create: BackupOptionsDto[];
		restore: string[];
		serverInfo: number;
	};
	readonly client: BackupsApi;
}

function createHarness(initial: BackupManifestDto[] = [manifest()]): Harness {
	const timers = createTimerHarness();
	const state: Harness['state'] = {
		backups: [...initial],
		tasks: [],
		serverUp: true,
		failLoad: false,
		failCreate: false,
		failRestore: false,
		createGate: null
	};
	const calls: Harness['calls'] = { list: 0, create: [], restore: [], serverInfo: 0 };

	const client: BackupsApi = {
		async listBackups() {
			calls.list += 1;
			if (state.failLoad) throw new Error('load failed');
			return state.backups.map((entry) => ({ ...entry }));
		},
		async createBackup(options) {
			calls.create.push(options);
			if (state.createGate) await state.createGate.promise;
			if (state.failCreate) throw new Error('create failed');
			const created = manifest({
				Path: `/var/lib/jellyfin/backups/created-${calls.create.length}.zip`,
				DateCreated: '2026-12-03T12:00:00.0000000Z'
			});
			state.backups = [created, ...state.backups];
			return created;
		},
		async startRestoreBackup(path) {
			calls.restore.push(path);
			if (state.failRestore) throw new Error('restore failed');
		},
		async getScheduledTasks() {
			return state.tasks;
		},
		async getPublicSystemInfo() {
			calls.serverInfo += 1;
			if (!state.serverUp) throw new Error('server down');
			return {};
		}
	};

	const store = createBackupsStore({ client, timer: timers.timer, pollMs: 45_000 });
	return { store, timers, state, calls, client };
}

describe('store des sauvegardes', () => {
	it('charge, trie de la plus récente à la plus ancienne et signale les tâches actives', async () => {
		const { store, state } = createHarness([
			manifest({ Path: '/backups/old.zip', DateCreated: '2026-11-01T08:00:00Z' }),
			manifest({ Path: '/backups/new.zip', DateCreated: '2026-12-03T08:00:00Z' })
		]);
		state.tasks = [
			{ Id: 'a', Name: 'Balayage', State: 'Running' },
			{ Id: 'b', Name: 'Nettoyage', State: 'Idle' }
		];

		await store.load();

		expect(store.status).toBe('ready');
		expect(store.backups.map((entry) => entry.Path)).toEqual([
			'/backups/new.zip',
			'/backups/old.zip'
		]);
		expect(store.runningTasks.map((task) => task.Name)).toEqual(['Balayage']);
	});

	it('passe à l’état vide quand le serveur n’a aucune sauvegarde', async () => {
		const { store } = createHarness([]);

		await store.load();

		expect(store.status).toBe('empty');
		expect(store.backups).toEqual([]);
	});

	it('passe à l’état erreur quand le chargement échoue', async () => {
		const { store, state } = createHarness();
		state.failLoad = true;

		await store.load();

		expect(store.status).toBe('error');
		expect(store.error).toBeTruthy();
	});

	it('crée une sauvegarde, publie l’état « en cours » puis relit la liste', async () => {
		const { store, state, calls } = createHarness();
		await store.load();

		state.createGate = deferred<void>();
		const pending = store.create({ Database: true, Metadata: true });

		expect(store.creating).toBe(true);
		expect(calls.create).toEqual([{ Database: true, Metadata: true }]);

		state.createGate.resolve();
		await pending;

		expect(store.creating).toBe(false);
		expect(calls.list).toBe(2);
		expect(store.backups[0]?.Path).toContain('created-1.zip');
		expect(store.actionError).toBeNull();
	});

	it('garde la liste et signale l’erreur quand la création échoue', async () => {
		const { store, state } = createHarness();
		state.failCreate = true;
		await store.load();

		const result = await store.create({ Database: true });

		expect(result.ok).toBe(false);
		expect(store.status).toBe('ready');
		expect(store.backups).toHaveLength(1);
		expect(store.actionError).toBeTruthy();
	});

	it('restaure : POST, attente du serveur, puis succès', async () => {
		const { store, timers, calls } = createHarness();
		await store.load();

		const result = await store.restore('/backups/2026-12-01_10-00-00.zip');

		expect(result.ok).toBe(true);
		expect(calls.restore).toEqual(['/backups/2026-12-01_10-00-00.zip']);
		expect(store.restorePhase).toBe('waiting');

		const first = timers.pending()[0];
		expect(first?.delayMs).toBe(45_000);
		if (!first) throw new Error('timer attendu');

		timers.run(first);
		await flush();

		expect(store.restorePhase).toBe('success');
		expect(calls.serverInfo).toBe(1);
		expect(timers.pending()).toHaveLength(0);
	});

	it('reste en attente tant que le serveur ne répond pas', async () => {
		const { store, timers, state } = createHarness();
		state.serverUp = false;
		await store.load();
		await store.restore('/backups/a.zip');

		const first = timers.pending()[0];
		if (!first) throw new Error('timer attendu');
		timers.run(first);
		await flush();

		expect(store.restorePhase).toBe('waiting');
		const second = timers.pending()[0];
		expect(second?.delayMs).toBe(45_000);
		if (!second) throw new Error('second timer attendu');

		state.serverUp = true;
		timers.run(second);
		await flush();

		expect(store.restorePhase).toBe('success');
	});

	it('signale l’échec du démarrage de la restauration sans sonder le serveur', async () => {
		const { store, timers, state, calls } = createHarness();
		state.failRestore = true;
		await store.load();

		const result = await store.restore('/backups/a.zip');

		expect(result.ok).toBe(false);
		expect(store.restorePhase).toBe('error');
		expect(store.actionError).toBeTruthy();
		expect(calls.serverInfo).toBe(0);
		expect(timers.pending()).toHaveLength(0);
	});

	it('réinitialise l’état de restauration et annule la sonde', async () => {
		const { store, timers } = createHarness();
		await store.load();
		await store.restore('/backups/a.zip');
		expect(timers.pending()).toHaveLength(1);

		store.resetRestore();

		expect(store.restorePhase).toBe('idle');
		expect(timers.pending()).toHaveLength(0);
	});

	it('destroy annule la sonde de restauration', async () => {
		const { store, timers } = createHarness();
		await store.load();
		await store.restore('/backups/a.zip');

		store.destroy();

		expect(store.restorePhase).toBe('idle');
		expect(timers.pending()).toHaveLength(0);
	});
});
