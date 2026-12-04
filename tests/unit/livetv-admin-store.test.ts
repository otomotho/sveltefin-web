import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import {
	createJellyfinApiClient,
	type JellyfinApiClient,
	type LiveTvOptions,
	type TaskInfo
} from '#lib/api/index.js';
import { createLiveTvAdminStore } from '../../src/lib/dashboard/livetv/store.svelte.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

function makeClient(): JellyfinApiClient {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'livetv-admin-store-token',
		clientInfo: { name: 'sveltefin-web', version: '0.0.0-test' },
		deviceInfo: { id: 'livetv-admin-store-device', name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 }
	});
}

function config(overrides: Partial<LiveTvOptions> = {}): LiveTvOptions {
	return {
		TunerHosts: [
			{ Id: 'tuner-1', Type: 'm3u', Url: 'http://example.test/list.m3u', FriendlyName: 'Salon' }
		],
		ListingProviders: [{ Id: 'provider-1', Type: 'xmltv', Path: '/media/guide.xml' }],
		...overrides
	};
}

const TASKS: TaskInfo[] = [
	{ Id: 'task-scan', Key: 'ScanMediaLibrary', State: 'Idle' },
	{ Id: 'task-guide', Key: 'RefreshGuide', State: 'Idle' }
];

interface Installed {
	readonly config: { value: Partial<LiveTvOptions> };
	readonly tasks: { value: TaskInfo[] };
	readonly deletes: string[][];
	readonly starts: string[];
}

function install(options: { failConfig?: boolean; failDelete?: boolean } = {}): Installed {
	const state: Installed = {
		config: { value: config() },
		tasks: { value: TASKS },
		deletes: [],
		starts: []
	};

	server.use(
		http.get(`${JELLYFIN_ORIGIN}/System/Configuration/livetv`, () => {
			if (options.failConfig) return new HttpResponse(null, { status: 500 });
			return HttpResponse.json(state.config.value);
		}),
		http.get(`${JELLYFIN_ORIGIN}/ScheduledTasks`, () => HttpResponse.json(state.tasks.value)),
		http.delete(`${JELLYFIN_ORIGIN}/LiveTv/TunerHosts`, ({ request }) => {
			if (options.failDelete) return new HttpResponse(null, { status: 500 });
			const id = new URL(request.url).searchParams.get('id') ?? '';
			state.deletes.push([id]);
			state.config.value = config({
				...state.config.value,
				TunerHosts: (state.config.value.TunerHosts ?? []).filter((entry) => entry.Id !== id)
			});
			return new HttpResponse(null, { status: 204 });
		}),
		http.delete(`${JELLYFIN_ORIGIN}/LiveTv/ListingProviders`, ({ request }) => {
			const id = new URL(request.url).searchParams.get('id') ?? '';
			state.deletes.push([id]);
			state.config.value = config({
				...state.config.value,
				ListingProviders: (state.config.value.ListingProviders ?? []).filter(
					(entry) => entry.Id !== id
				)
			});
			return new HttpResponse(null, { status: 204 });
		}),
		http.post(`${JELLYFIN_ORIGIN}/ScheduledTasks/Running/:taskId`, ({ params }) => {
			const taskId = String(params.taskId);
			state.starts.push(taskId);
			state.tasks.value = state.tasks.value.map((entry) =>
				entry.Id === taskId ? { ...entry, State: 'Running', CurrentProgressPercentage: 12 } : entry
			);
			return new HttpResponse(null, { status: 204 });
		})
	);

	return state;
}

describe('store TV en direct (administration)', () => {
	it('charge la configuration et les tâches, et expose les listes', async () => {
		install();
		const store = createLiveTvAdminStore({ client: makeClient() });

		await store.load();

		expect(store.status).toBe('ready');
		expect(store.hasTuners).toBe(true);
		expect(store.tuners).toHaveLength(1);
		expect(store.providers).toHaveLength(1);
		expect(store.tasks).toHaveLength(2);
		expect(store.error).toBeNull();
		store.destroy();
	});

	it('signale l’absence de tuner sans échouer', async () => {
		install();
		const state = install();
		state.config.value = config({ TunerHosts: [], ListingProviders: [] });
		const store = createLiveTvAdminStore({ client: makeClient() });

		await store.load();

		expect(store.status).toBe('ready');
		expect(store.hasTuners).toBe(false);
		expect(store.tuners).toEqual([]);
		store.destroy();
	});

	it('retombe en erreur quand la configuration ne se charge pas', async () => {
		install({ failConfig: true });
		const store = createLiveTvAdminStore({ client: makeClient() });

		await store.load();

		expect(store.status).toBe('error');
		expect(store.error).not.toBeNull();
		store.destroy();
	});

	it('supprime un tuner puis recharge la liste', async () => {
		const state = install();
		const store = createLiveTvAdminStore({ client: makeClient() });
		await store.load();

		expect(await store.deleteTuner('tuner-1')).toBe(true);

		expect(state.deletes).toEqual([['tuner-1']]);
		expect(store.tuners).toEqual([]);
		expect(store.mutationError).toBeNull();
		store.destroy();
	});

	it('signale une suppression refusée sans perdre la liste', async () => {
		install({ failDelete: true });
		const store = createLiveTvAdminStore({ client: makeClient() });
		await store.load();

		expect(await store.deleteTuner('tuner-1')).toBe(false);

		expect(store.mutationError).toBe('tuner');
		expect(store.tuners).toHaveLength(1);
		store.destroy();
	});

	it('supprime un fournisseur de guide', async () => {
		const state = install();
		const store = createLiveTvAdminStore({ client: makeClient() });
		await store.load();

		expect(await store.deleteProvider('provider-1')).toBe(true);

		expect(state.deletes).toEqual([['provider-1']]);
		expect(store.providers).toEqual([]);
		store.destroy();
	});

	it('démarre la tâche de rafraîchissement du guide et relit son état', async () => {
		const state = install();
		const store = createLiveTvAdminStore({ client: makeClient() });
		await store.load();

		expect(await store.refreshGuide()).toBe(true);

		expect(state.starts).toEqual(['task-guide']);
		expect(store.refreshTask?.State).toBe('Running');
		expect(store.mutationError).toBeNull();
		store.destroy();
	});

	it('ne démarre rien quand la tâche RefreshGuide est absente', async () => {
		const state = install();
		state.tasks.value = [{ Id: 'task-scan', Key: 'ScanMediaLibrary', State: 'Idle' }];
		const store = createLiveTvAdminStore({ client: makeClient() });
		await store.load();

		expect(await store.refreshGuide()).toBe(false);
		expect(state.starts).toEqual([]);
		store.destroy();
	});

	it('n’appelle l’API sans client et reste en erreur', async () => {
		const store = createLiveTvAdminStore({ client: null });

		await store.load();

		expect(store.status).toBe('error');
		store.destroy();
	});
});
