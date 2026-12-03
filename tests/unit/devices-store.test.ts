import { describe, expect, it } from 'bun:test';

import type { DeviceInfoDto, DeviceOptionsDto, UserDto } from '#lib/api/index.js';
import {
	createDevicesStore,
	type DevicesApi
} from '../../src/lib/dashboard/devices/store.svelte.js';

const USERS: UserDto[] = [
	{ Id: 'user-1', Name: 'Alice' },
	{ Id: 'user-2', Name: 'Bob' }
];

function device(overrides: Partial<DeviceInfoDto> = {}): DeviceInfoDto {
	return {
		Id: 'device-1',
		Name: 'Chrome',
		AppName: 'Jellyfin Web',
		AppVersion: '10.11.0',
		LastUserName: 'Alice',
		LastUserId: 'user-1',
		DateLastActivity: '2026-12-03T10:00:00.0000000Z',
		...overrides
	};
}

interface Harness {
	readonly store: ReturnType<typeof createDevicesStore>;
	readonly state: { devices: DeviceInfoDto[] };
	readonly calls: {
		getDevices: number;
		getUsers: number;
		updates: Array<{ id: string; options: DeviceOptionsDto }>;
		deletes: string[][];
	};
	readonly client: DevicesApi;
}

function createHarness(
	devices: DeviceInfoDto[],
	options: { currentDeviceId?: string; failUpdate?: boolean; failDelete?: boolean } = {}
): Harness {
	const state = { devices };
	const calls = {
		getDevices: 0,
		getUsers: 0,
		updates: [] as Array<{ id: string; options: DeviceOptionsDto }>,
		deletes: [] as string[][]
	};

	const client: DevicesApi = {
		async getDevices() {
			calls.getDevices += 1;
			return { Items: state.devices, TotalRecordCount: state.devices.length, StartIndex: 0 };
		},
		async getUsers() {
			calls.getUsers += 1;
			return USERS;
		},
		async updateDevice(id, deviceOptions) {
			calls.updates.push({ id, options: deviceOptions });
			if (options.failUpdate) throw new Error('update failed');
			const target = state.devices.find((entry) => entry.Id === id);
			if (target) target.CustomName = deviceOptions.CustomName ?? null;
		},
		async deleteDevice(ids) {
			calls.deletes.push([...ids]);
			if (options.failDelete) throw new Error('delete failed');
			state.devices = state.devices.filter((entry) => !ids.includes(entry.Id ?? ''));
		}
	};

	const store = createDevicesStore({
		client,
		currentDeviceId: options.currentDeviceId
	});

	return { store, state, calls, client };
}

describe('store des appareils', () => {
	it('charge les appareils et les utilisateurs une seule fois', async () => {
		const harness = createHarness([device()]);
		await harness.store.load();

		expect(harness.store.status).toBe('ready');
		expect(harness.store.devices).toHaveLength(1);
		expect(harness.store.userNames).toEqual(['Alice', 'Bob']);
		expect(harness.store.usersById['user-1']?.Name).toBe('Alice');
		expect(harness.calls.getDevices).toBe(1);
		expect(harness.calls.getUsers).toBe(1);

		await harness.store.load();
		expect(harness.calls.getDevices).toBe(2);
		expect(harness.calls.getUsers).toBe(1);
	});

	it('passe en état vide sans appareil', async () => {
		const harness = createHarness([]);
		await harness.store.load();

		expect(harness.store.status).toBe('empty');
	});

	it('renomme un appareil et recharge la liste', async () => {
		const harness = createHarness([device()]);
		await harness.store.load();

		const renamed = await harness.store.rename('device-1', '  Salon  ');

		expect(renamed).toBe(true);
		expect(harness.calls.updates).toEqual([
			{ id: 'device-1', options: { CustomName: 'Salon' } }
		]);
		expect(harness.calls.getDevices).toBe(2);
		expect(harness.store.devices[0]?.CustomName).toBe('Salon');
	});

	it('n’envoie pas de mise à jour quand le nom est inchangé', async () => {
		const harness = createHarness([device({ CustomName: 'Salon' })]);
		await harness.store.load();

		const renamed = await harness.store.rename('device-1', ' Salon ');

		expect(renamed).toBe(false);
		expect(harness.calls.updates).toEqual([]);
		expect(harness.calls.getDevices).toBe(1);
	});

	it('supprime les appareils puis recharge la liste (aucune ligne fantôme)', async () => {
		const harness = createHarness([device(), device({ Id: 'device-2', Name: 'Android' })]);
		await harness.store.load();

		const deleted = await harness.store.remove(['device-1']);

		expect(deleted).toBe(true);
		expect(harness.calls.deletes).toEqual([['device-1']]);
		expect(harness.calls.getDevices).toBe(2);
		expect(harness.store.devices.map((entry) => entry.Id)).toEqual(['device-2']);
	});

	it('supprime tout sauf l’appareil courant', async () => {
		const harness = createHarness(
			[device(), device({ Id: 'device-2', Name: 'Android' }), device({ Id: 'device-3' })],
			{ currentDeviceId: 'device-1' }
		);
		await harness.store.load();

		await harness.store.removeAll();

		expect(harness.calls.deletes).toEqual([['device-2', 'device-3']]);
		expect(harness.store.devices.map((entry) => entry.Id)).toEqual(['device-1']);
	});

	it('n’appelle pas la suppression quand seul l’appareil courant existe', async () => {
		const harness = createHarness([device()], { currentDeviceId: 'device-1' });
		await harness.store.load();

		await harness.store.removeAll();

		expect(harness.calls.deletes).toEqual([]);
	});

	it('expose l’erreur d’une mutation sans masquer la liste', async () => {
		const harness = createHarness([device()], { failDelete: true });
		await harness.store.load();

		const deleted = await harness.store.remove(['device-1']);

		expect(deleted).toBe(false);
		expect(harness.store.status).toBe('ready');
		expect(harness.store.mutationError).not.toBeNull();
	});
});
