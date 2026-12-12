import { fireEvent, waitFor } from '@testing-library/svelte';
import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import { ApiRequestError } from '#lib/api/index.js';
import {
	ConnectionMode,
	readCredentials,
	writeCredentials,
	type StoredServer
} from '#lib/connection/index.js';
import AddServerPage from '#lib/servers/AddServerPage.svelte';
import { memoryStorage } from '../helpers/memory-storage';
import { server, setupJellyfinApi } from '../helpers/msw';
import { renderWithProviders } from '../helpers/render';

setupJellyfinApi();

const NEW_SERVER = 'https://nouveau.test';
const SERVER_ID = 'id-nouveau';

function serveServer(overrides: Record<string, unknown> = {}) {
	return http.get(`${NEW_SERVER}/System/Info/Public`, () =>
		HttpResponse.json({
			Id: SERVER_ID,
			ServerName: 'Nouveau',
			Version: '10.11.6',
			...overrides
		})
	);
}

function existingServer(overrides: Partial<StoredServer> = {}): StoredServer {
	return {
		Id: SERVER_ID,
		Name: 'Nouveau',
		ManualAddress: NEW_SERVER,
		LastConnectionMode: ConnectionMode.Manual,
		DateLastAccessed: 1,
		...overrides
	};
}

function renderAddServer(
	options: {
		servers?: StoredServer[];
		probe?: (url: string) => Promise<unknown>;
	} = {}
) {
	const storage = memoryStorage();
	writeCredentials({ Servers: options.servers ?? [] }, storage);
	const navigations: string[] = [];

	return renderWithProviders(AddServerPage, {
		props: {
			storage,
			navigate: (hash: string) => navigations.push(hash),
			...(options.probe ? { probe: options.probe } : {})
		}
	}).then(async (view) => {
		await waitFor(() =>
			expect(view.getByLabelText(/^nom d’hôte$|^nom d'hôte$/i)).toHaveFocus()
		);
		return { view, storage, navigations };
	});
}

async function submit(
	view: Awaited<ReturnType<typeof renderAddServer>>['view'],
	address: string
): Promise<void> {
	await fireEvent.input(view.getByLabelText(/^nom d’hôte$|^nom d'hôte$/i), {
		target: { value: address }
	});
	await fireEvent.submit(view.container.querySelector('form')!);
}

describe('ajout de serveur — succès', () => {
	it('valide l’adresse, mémorise le serveur au format des credentials et ouvre la connexion', async () => {
		server.use(serveServer());

		const { view, storage, navigations } = await renderAddServer();
		await submit(view, 'nouveau.test');

		await waitFor(() =>
			expect(navigations).toEqual([`#/login?serverid=${SERVER_ID}`])
		);

		const servers = readCredentials(storage).Servers;
		expect(servers).toHaveLength(1);
		expect(servers[0]).toMatchObject({
			Id: SERVER_ID,
			Name: 'Nouveau',
			LastConnectionMode: ConnectionMode.Manual
		});
		expect(servers[0]!.ManualAddress).toBe(NEW_SERVER);
		// Aucune écriture de jeton : l'authentification appartient à l'écran de connexion.
		expect(servers[0]!.AccessToken).toBeUndefined();
		expect(view.queryByRole('alert')).not.toBeInTheDocument();
	});

	it('refuse un doublon après un ajout répété', async () => {
		server.use(serveServer());

		const { view, storage } = await renderAddServer({
			servers: [existingServer({ ManualAddress: 'http://autre.test' })]
		});
		await submit(view, 'nouveau.test');

		const alert = await view.findByRole('alert');
		expect(alert).toHaveTextContent(/déjà dans la liste/i);
		expect(readCredentials(storage).Servers).toHaveLength(1);
	});

	it('le bouton annuler revient à la sélection de serveur', async () => {
		const { view, navigations } = await renderAddServer();

		await fireEvent.click(view.getByRole('button', { name: 'Annuler' }));

		expect(navigations).toEqual(['#/selectserver']);
	});

	it('préremplit l’hôte avec l’origine quand le client est servi sous /web', async () => {
		const storage = memoryStorage();
		writeCredentials({ Servers: [] }, storage);
		const origin = 'http://127.0.0.1:4173';

		const view = await renderWithProviders(AddServerPage, {
			props: { storage, navigate: () => {}, initialAddress: origin }
		});

		expect(view.getByLabelText(/^nom d’hôte$|^nom d'hôte$/i)).toHaveValue(origin);
	});
});

describe('ajout de serveur — erreurs distinctes', () => {
	it('URL invalide : message dédié, aucune requête, focus sur l’erreur', async () => {
		let requests = 0;
		server.use(
			http.get(`${NEW_SERVER}/System/Info/Public`, () => {
				requests += 1;
				return HttpResponse.json({});
			})
		);

		const { view, storage } = await renderAddServer();
		const writesBefore = storage.writes;
		await submit(view, 'pas une url');

		const alert = await view.findByRole('alert');
		expect(alert).toHaveTextContent(/adresse valide/i);
		expect(alert).toHaveFocus();
		expect(requests).toBe(0);
		expect(storage.writes).toBe(writesBefore);
		expect(readCredentials(storage).Servers).toEqual([]);
	});

	it('serveur non-Jellyfin : message distinct', async () => {
		server.use(
			http.get(`${NEW_SERVER}/System/Info/Public`, () =>
				HttpResponse.json({ hello: 'world' }, { status: 200 })
			)
		);

		const { view } = await renderAddServer();
		await submit(view, 'nouveau.test');

		expect(await view.findByRole('alert')).toHaveTextContent(
			/ne répond pas comme un serveur jellyfin/i
		);
	});

	it('version trop ancienne : message distinct avec la version annoncée', async () => {
		server.use(serveServer({ Version: '10.9.11' }));

		const { view } = await renderAddServer();
		await submit(view, 'nouveau.test');

		expect(await view.findByRole('alert')).toHaveTextContent(/trop ancien.*10\.9\.11/i);
	});

	it('serveur injoignable : message distinct', async () => {
		server.use(http.get(`${NEW_SERVER}/System/Info/Public`, () => HttpResponse.error()));

		const { view } = await renderAddServer();
		await submit(view, 'https://nouveau.test');

		expect(await view.findByRole('alert')).toHaveTextContent(/injoignable/i);
	});

	it('certificat refusé : message distinct de l’injoignable', async () => {
		const probe = () =>
			Promise.reject(
				new ApiRequestError('network', '/System/Info/Public', {
					causeText: 'self signed certificate in certificate chain'
				})
			);

		const { view } = await renderAddServer({ probe });
		await submit(view, 'nouveau.test');

		expect(await view.findByRole('alert')).toHaveTextContent(/certificat/i);
	});
});
