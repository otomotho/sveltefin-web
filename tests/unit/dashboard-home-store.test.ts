import { describe, expect, it } from 'bun:test';

import type {
	ActivityLogEntryQueryResult,
	ItemCounts,
	JellyfinApiClient,
	SystemApiGetLogEntriesRequest,
	SystemInfo,
	SystemStorageDto
} from '#lib/api/index.js';
import {
	createHomeStore,
	type HomeApi
} from '../../src/lib/dashboard/home/store.svelte.js';

const NOW = Date.parse('2026-12-04T12:00:00.000Z');

const SYSTEM_INFO: SystemInfo = {
	Id: 'server-1',
	ServerName: 'guinness',
	Version: '10.11.0',
	OperatingSystem: 'Linux',
	LocalAddress: '10.50.20.25'
};

const STORAGE: SystemStorageDto = {
	ProgramDataFolder: { Path: '/config' },
	WebFolder: { Path: '/web' },
	ImageCacheFolder: { Path: '/cache/images' },
	CacheFolder: { Path: '/cache' },
	LogFolder: { Path: '/config/log' },
	InternalMetadataFolder: { Path: '/config/metadata' },
	TranscodingTempFolder: { Path: '/cache/transcodes' },
	Libraries: []
};

const COUNTS: ItemCounts = { MovieCount: 1, SeriesCount: 2 };
const ACTIVITY: ActivityLogEntryQueryResult = {
	Items: [{ Id: 'entry-1', Name: 'User signed in', Severity: 'Information' }],
	TotalRecordCount: 1,
	StartIndex: 0
};

interface Calls {
	systemInfo: number;
	counts: number;
	storage: number;
	activity: SystemApiGetLogEntriesRequest[];
	alerts: SystemApiGetLogEntriesRequest[];
}

function createClient(
	options: {
		failSystemInfo?: boolean;
		failCounts?: boolean;
		failStorage?: boolean;
		failActivity?: boolean;
	} = {}
): { client: HomeApi; calls: Calls } {
	const calls: Calls = {
		systemInfo: 0,
		counts: 0,
		storage: 0,
		activity: [],
		alerts: []
	};

	const client = {
		async getSystemInfo() {
			calls.systemInfo += 1;
			if (options.failSystemInfo) throw new Error('system info failed');
			return SYSTEM_INFO;
		},
		async getItemCounts() {
			calls.counts += 1;
			if (options.failCounts) throw new Error('counts failed');
			return COUNTS;
		},
		async getSystemStorage() {
			calls.storage += 1;
			if (options.failStorage) throw new Error('storage failed');
			return STORAGE;
		},
		async getLogEntries(params: SystemApiGetLogEntriesRequest = {}) {
			if (params.hasUserId) {
				calls.activity.push(params);
				if (options.failActivity) throw new Error('activity failed');
				return ACTIVITY;
			}
			calls.alerts.push(params);
			return { Items: [], TotalRecordCount: 0, StartIndex: 0 } as ActivityLogEntryQueryResult;
		}
	} as unknown as HomeApi;

	return { client, calls };
}

async function flush(): Promise<void> {
	await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('store de l’accueil — chargement des widgets', () => {
	it('charge les cinq sections en parallèle avec les paramètres de la référence', async () => {
		const { client, calls } = createClient();
		const store = createHomeStore({ client, now: () => NOW });

		await store.load();

		expect(store.systemInfoStatus).toBe('ready');
		expect(store.systemInfo).toEqual(SYSTEM_INFO);
		expect(store.countsStatus).toBe('ready');
		expect(store.counts).toEqual(COUNTS);
		expect(store.storageStatus).toBe('ready');
		expect(store.storage).toEqual(STORAGE);
		expect(store.activityStatus).toBe('ready');
		expect(store.activityEntries).toHaveLength(1);
		expect(store.alertsStatus).toBe('ready');
		expect(calls.activity).toEqual([
			{
				startIndex: 0,
				limit: 7,
				minDate: '2026-12-03T12:00:00.000Z',
				hasUserId: true
			}
		]);
		expect(calls.alerts).toEqual([
			{
				startIndex: 0,
				limit: 4,
				minDate: '2026-11-27T12:00:00.000Z',
				hasUserId: false
			}
		]);
	});

	it('isole les échecs : une section en erreur ne bloque pas les autres', async () => {
		const { client } = createClient({ failCounts: true });
		const store = createHomeStore({ client, now: () => NOW });

		await store.load();

		expect(store.systemInfoStatus).toBe('ready');
		expect(store.countsStatus).toBe('error');
		expect(store.countsError).toBeTruthy();
		expect(store.storageStatus).toBe('ready');
		expect(store.activityStatus).toBe('ready');
	});

	it('passe chaque section à loading pendant le chargement', async () => {
		const { client } = createClient();
		const store = createHomeStore({ client, now: () => NOW });

		const pending = store.load();
		expect(store.systemInfoStatus).toBe('loading');
		expect(store.countsStatus).toBe('loading');
		expect(store.storageStatus).toBe('loading');
		expect(store.activityStatus).toBe('loading');

		await pending;
	});

	it('ignore une réponse arrivée après destroy()', async () => {
		const { client } = createClient();
		const store = createHomeStore({ client, now: () => NOW });

		const pending = store.load();
		store.destroy();
		await pending;
		await flush();

		expect(store.systemInfoStatus).toBe('loading');
		expect(store.systemInfo).toBeNull();
	});

	it('accepte un client absent sans lever', async () => {
		const store = createHomeStore({ client: null, now: () => NOW });

		await store.load();

		expect(store.systemInfoStatus).toBe('error');
		expect(store.countsStatus).toBe('error');
		expect(store.storageStatus).toBe('error');
		expect(store.activityStatus).toBe('error');
	});
});

// Garde de compilation : `JellyfinApiClient` doit couvrir toutes les méthodes utilisées.
const _apiSurface: Pick<
	JellyfinApiClient,
	'getSystemInfo' | 'getItemCounts' | 'getSystemStorage' | 'getLogEntries'
> | null = null;
void _apiSurface;
