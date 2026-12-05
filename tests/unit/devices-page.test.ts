import { describe, expect, it } from 'bun:test';
import { fireEvent, waitFor, within } from '@testing-library/svelte';
import { http, HttpResponse } from 'msw';

import { createJellyfinApiClient, type DeviceInfoDto } from '#lib/api/index.js';
import DevicesPage from '../../src/lib/dashboard/devices/DevicesPage.svelte';
import { resolveLocation, type MatchedResolution } from '../../src/lib/router/match.js';
import { realDuplicateDevices } from '../fixtures/api/real-server';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';
import { renderWithProviders } from '../helpers/render';

setupJellyfinApi();

const USERS = [
	{ Id: 'user-1', Name: 'Alice' },
	{ Id: 'user-2', Name: 'Bob' }
];

function resolution(): MatchedResolution {
	const matched = resolveLocation('#/dashboard/devices');
	expect(matched.kind).toBe('route');
	if (matched.kind !== 'route') throw new Error('route attendue');
	return matched;
}

function createClient() {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'devices-page-token',
		deviceInfo: { id: 'current-device', name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 }
	});
}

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

interface InstallOptions {
	readonly devices?: DeviceInfoDto[];
	readonly currentDeviceId?: string;
	readonly failUpdate?: boolean;
	readonly failDelete?: boolean;
}

interface Installed {
	readonly devices: () => DeviceInfoDto[];
	readonly updates: Array<{ id: string; body: unknown }>;
	readonly deletes: string[][];
	readonly gets: () => number;
}

function install(options: InstallOptions = {}): Installed {
	let devices = [...(options.devices ?? [device()])];
	const updates: Array<{ id: string; body: unknown }> = [];
	const deletes: string[][] = [];
	let gets = 0;

	server.use(
		http.get(`${JELLYFIN_ORIGIN}/Users`, () => HttpResponse.json(USERS)),
		http.post(`${JELLYFIN_ORIGIN}/Devices/Options`, async ({ request }) => {
			const url = new URL(request.url);
			const id = url.searchParams.get('id') ?? '';
			const body = await request.json();
			updates.push({ id, body });
			if (options.failUpdate) return new HttpResponse(null, { status: 500 });
			devices = devices.map((entry) =>
				entry.Id === id
					? { ...entry, CustomName: (body as { CustomName?: string }).CustomName ?? null }
					: entry
			);
			return new HttpResponse(null, { status: 204 });
		}),
		http.delete(`${JELLYFIN_ORIGIN}/Devices`, ({ request }) => {
			const ids = new URL(request.url).searchParams.getAll('id');
			deletes.push(ids);
			if (options.failDelete) return new HttpResponse(null, { status: 500 });
			devices = devices.filter((entry) => !ids.includes(entry.Id ?? ''));
			return new HttpResponse(null, { status: 204 });
		}),
		http.get(`${JELLYFIN_ORIGIN}/Devices`, () => {
			gets += 1;
			return HttpResponse.json({
				Items: devices,
				TotalRecordCount: devices.length,
				StartIndex: 0
			});
		})
	);

	return { devices: () => devices, updates, deletes, gets: () => gets };
}

async function renderDevices(currentDeviceId = 'current-device') {
	return renderWithProviders(DevicesPage, {
		props: { client: createClient(), resolution: resolution(), currentDeviceId }
	});
}

describe('page des appareils', () => {
	it('liste les appareils avec application, utilisateur et dernière activité', async () => {
		install({
			devices: [
				device({ CustomName: 'Salon' }),
				device({
					Id: 'device-2',
					Name: 'Jellyfin Android',
					AppName: 'Jellyfin Android',
					AppVersion: '2.6.0',
					LastUserName: 'Bob',
					LastUserId: 'user-2',
					DateLastActivity: '2026-11-20T08:30:00.0000000Z'
				})
			]
		});
		const view = await renderDevices();

		const row = await view.findByRole('row', { name: /Salon/ });
		expect(within(row).getByText('Jellyfin Web 10.11.0')).toBeInTheDocument();
		expect(within(row).getByText('Alice')).toBeInTheDocument();
		const avatar = within(row).getByTestId('user-avatar');
		expect(avatar.getAttribute('style')).toContain('--avatar-size: 28px');
		expect(within(row).getByTestId('user-avatar-initials')).toHaveTextContent('A');
		const time = row.querySelector('time');
		expect(time).toHaveAttribute('datetime', '2026-12-03T10:00:00.0000000Z');

		const android = view.getByRole('row', { name: /Jellyfin Android/ });
		expect(within(android).getByText(/2\.6\.0/)).toBeInTheDocument();
		expect(within(android).getByText('Bob')).toBeInTheDocument();
	});

	it('renomme un appareil et rafraîchit la ligne', async () => {
		const installed = install();
		const view = await renderDevices();

		await view.findByRole('row', { name: /Chrome/ });
		await fireEvent.click(view.getByRole('button', { name: 'Modifier Chrome' }));

		const input = view.getByRole('textbox', { name: 'Appareil' });
		await fireEvent.input(input, { target: { value: 'Salon' } });
		await fireEvent.click(view.getByRole('button', { name: 'Enregistrer le nom' }));

		await waitFor(() => expect(installed.updates).toHaveLength(1));
		expect(installed.updates[0]).toEqual({ id: 'device-1', body: { CustomName: 'Salon' } });
		await view.findByRole('row', { name: /Salon/ });
		expect(view.queryByText('Chrome')).toBeNull();
	});

	it('n’envoie aucune mise à jour si le nom n’a pas changé', async () => {
		const installed = install({ devices: [device({ CustomName: 'Salon' })] });
		const view = await renderDevices();

		await view.findByRole('row', { name: /Salon/ });
		await fireEvent.click(view.getByRole('button', { name: 'Modifier Salon' }));
		await fireEvent.click(view.getByRole('button', { name: 'Enregistrer le nom' }));

		await waitFor(() => expect(installed.gets()).toBe(1));
		expect(installed.updates).toHaveLength(0);
	});

	it('supprime un appareil après confirmation sans laisser de ligne fantôme', async () => {
		const installed = install({
			devices: [device(), device({ Id: 'device-2', Name: 'Android' })]
		});
		const view = await renderDevices();

		const row = await view.findByRole('row', { name: /Chrome/ });
		await fireEvent.click(within(row).getByRole('button', { name: 'Supprimer Chrome' }));

		const dialog = await view.findByRole('dialog', { name: "Supprimer l'appareil" });
		expect(within(dialog).getByText(/Voulez-vous vraiment supprimer cet appareil/)).toBeVisible();
		await fireEvent.click(within(dialog).getByRole('button', { name: 'Supprimer' }));

		await waitFor(() => expect(installed.deletes).toEqual([['device-1']]));
		await new Promise((resolve) => setTimeout(resolve, 50));
		expect(view.queryByRole('row', { name: /Chrome/ })).toBeNull();
		expect(installed.devices().map((entry) => entry.Id)).toEqual(['device-2']);
		expect(view.getByRole('row', { name: /Android/ })).toBeInTheDocument();
	});

	it('désactive la suppression de l’appareil courant', async () => {
		install({ devices: [device({ Id: 'current-device', Name: 'Ce navigateur' })] });
		const view = await renderDevices('current-device');

		await view.findByRole('row', { name: /Ce navigateur/ });
		const button = view.getByRole('button', { name: 'Appareil courant, suppression impossible' });
		expect(button).toBeDisabled();
	});

	it('supprime tous les appareils sauf l’appareil courant', async () => {
		const installed = install({
			devices: [
				device({ Id: 'current-device', Name: 'Ce navigateur' }),
				device({ Id: 'device-2', Name: 'Android' })
			]
		});
		const view = await renderDevices('current-device');

		await view.findByRole('row', { name: /Ce navigateur/ });
		await fireEvent.click(view.getByRole('button', { name: 'Tout supprimer' }));

		const dialog = await view.findByRole('dialog', { name: 'Supprimer tous les appareils' });
		await fireEvent.click(within(dialog).getByRole('button', { name: 'Supprimer' }));

		await waitFor(() => expect(installed.deletes).toEqual([['device-2']]));
		await new Promise((resolve) => setTimeout(resolve, 50));
		expect(view.queryByRole('row', { name: /Android/ })).toBeNull();
		expect(view.getByRole('row', { name: /Ce navigateur/ })).toBeInTheDocument();
	});

	it('filtre par nom, application et utilisateur', async () => {
		install({
			devices: [
				device({ CustomName: 'Salon' }),
				device({
					Id: 'device-2',
					Name: 'Jellyfin Android',
					AppName: 'Jellyfin Android',
					LastUserName: 'Bob',
					LastUserId: 'user-2'
				})
			]
		});
		const view = await renderDevices();

		await view.findByRole('row', { name: /Salon/ });
		await fireEvent.click(view.getByRole('button', { name: 'Filtrer' }));

		await fireEvent.input(view.getByLabelText('Appareil'), { target: { value: 'android' } });
		await fireEvent.click(view.getByRole('button', { name: 'Appliquer' }));

		expect(view.queryByRole('row', { name: /Salon/ })).toBeNull();
		expect(view.getByRole('row', { name: /Jellyfin Android/ })).toBeInTheDocument();

		await fireEvent.input(view.getByLabelText('Appareil'), { target: { value: '' } });
		await fireEvent.change(view.getByLabelText('Utilisateur'), { target: { value: 'Alice' } });
		await fireEvent.click(view.getByRole('button', { name: 'Appliquer' }));

		expect(view.getByRole('row', { name: /Salon/ })).toBeInTheDocument();
		expect(view.queryByRole('row', { name: /Jellyfin Android/ })).toBeNull();
	});

	it('affiche l’état vide', async () => {
		install({ devices: [] });
		const view = await renderDevices();

		expect(await view.findByText('Aucun appareil')).toBeInTheDocument();
	});

	it('affiche deux sessions du même appareil (Id dupliqué dans /Devices)', async () => {
		// Réponse réelle du serveur jetable : le même DeviceId connecté en
		// administrateur puis en utilisateur produit deux lignes de même `Id`.
		// Une clé d'`#each` sur `Id` seul levait `each_key_duplicate`.
		install({ devices: realDuplicateDevices('user-1', 'user-2') });
		const view = await renderDevices();

		const rows = await view.findAllByTestId('device-row');
		expect(rows).toHaveLength(2);
		expect(view.queryByText('Une erreur est survenue')).toBeNull();
		expect(view.getByRole('row', { name: /admin/ })).toBeInTheDocument();
		expect(view.getByRole('row', { name: /user/ })).toBeInTheDocument();
	});

	it('signale une erreur de suppression sans vider la table', async () => {
		install({ failDelete: true });
		const view = await renderDevices();

		const row = await view.findByRole('row', { name: /Chrome/ });
		await fireEvent.click(within(row).getByRole('button', { name: 'Supprimer Chrome' }));
		const dialog = await view.findByRole('dialog', { name: "Supprimer l'appareil" });
		await fireEvent.click(within(dialog).getByRole('button', { name: 'Supprimer' }));

		expect(await view.findByRole('alert')).toHaveTextContent(
			'Impossible de supprimer l’appareil.'
		);
		expect(view.getByRole('row', { name: /Chrome/ })).toBeInTheDocument();
	});
});
