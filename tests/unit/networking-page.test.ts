import { fireEvent, waitFor } from '@testing-library/svelte';
import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import { createJellyfinApiClient } from '#lib/api/index.js';
import NetworkingPanel from '#lib/dashboard/networking/NetworkingPanel.svelte';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';
import { renderWithProviders } from '../helpers/render';

setupJellyfinApi();

function makeClient() {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'networking-page-token',
		clientInfo: { name: 'sveltefin-web', version: '0.0.0-test' },
		deviceInfo: { id: 'networking-page-device', name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 }
	});
}

function configuration(overrides: Record<string, unknown> = {}) {
	return {
		BaseUrl: '',
		EnableHttps: false,
		RequireHttps: false,
		CertificatePath: '',
		CertificatePassword: '',
		InternalHttpPort: 8096,
		InternalHttpsPort: 8920,
		PublicHttpPort: 8096,
		PublicHttpsPort: 8920,
		AutoDiscovery: true,
		EnableIPv4: true,
		EnableIPv6: true,
		EnableRemoteAccess: true,
		LocalNetworkSubnets: ['192.168.1.0/24'],
		LocalNetworkAddresses: [],
		KnownProxies: [],
		RemoteIPFilter: [],
		IsRemoteIPFilterBlacklist: false,
		PublishedServerUriBySubnet: [],
		IgnoreVirtualInterfaces: true,
		...overrides
	};
}

async function renderPanel() {
	return renderWithProviders(NetworkingPanel, { props: { client: makeClient() } });
}

describe('écran réseau — chargement', () => {
	it('affiche le chargement puis les valeurs serveur', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/System/Configuration/network`, () =>
				HttpResponse.json(
					configuration({
						BaseUrl: '/jellyfin',
						EnableHttps: true,
						CertificatePath: '/etc/ssl/jellyfin.pfx'
					})
				)
			)
		);

		const view = await renderPanel();
		expect(view.getByRole('status', { name: 'Chargement…' })).toBeInTheDocument();

		const httpPort = await view.findByLabelText('Numéro de port HTTP local');
		expect(httpPort).toHaveValue('8096');
		expect(view.getByLabelText('Numéro de port HTTPS local')).toHaveValue('8920');
		expect(view.getByLabelText('URL de base')).toHaveValue('/jellyfin');
		expect(view.getByLabelText('Activer HTTPS')).toBeChecked();
		expect(view.getByLabelText('Chemin vers le certificat SSL personnalisé')).toHaveValue(
			'/etc/ssl/jellyfin.pfx'
		);
		expect(view.getByLabelText('Activer IPv4')).toBeChecked();
		expect(view.getByLabelText('Activer IPv6')).toBeChecked();
	});

	it('affiche une erreur avec reprise quand le chargement échoue', async () => {
		let attempts = 0;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/System/Configuration/network`, () => {
				attempts += 1;
				if (attempts === 1) return new HttpResponse(null, { status: 500 });
				return HttpResponse.json(configuration());
			})
		);

		const view = await renderPanel();

		expect(await view.findByText('Échec du chargement des paramètres réseau')).toBeInTheDocument();
		await fireEvent.click(view.getByRole('button', { name: 'Réessayer' }));

		await waitFor(() =>
			expect(view.getByLabelText('Numéro de port HTTP local')).toHaveValue('8096')
		);
	});
});

describe('écran réseau — annulation', () => {
	it('restaure les valeurs serveur sans aucun appel d’écriture', async () => {
		let posts = 0;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/System/Configuration/network`, () =>
				HttpResponse.json(configuration())
			),
			http.post(`${JELLYFIN_ORIGIN}/System/Configuration/network`, () => {
				posts += 1;
				return new HttpResponse(null, { status: 204 });
			})
		);

		const view = await renderPanel();
		const httpPort = await view.findByLabelText('Numéro de port HTTP local');

		await fireEvent.input(httpPort, { target: { value: '9000' } });
		expect(httpPort).toHaveValue('9000');
		expect(view.getByText('Redémarrage requis')).toBeInTheDocument();

		await fireEvent.click(view.getByRole('button', { name: 'Annuler' }));

		expect(httpPort).toHaveValue('8096');
		expect(view.queryByText('Redémarrage requis')).not.toBeInTheDocument();
		expect(posts).toBe(0);
	});
});

describe('écran réseau — enregistrement', () => {
	it('envoie la configuration complète et affiche la confirmation', async () => {
		let received: Record<string, unknown> | null = null;
		let current: Record<string, unknown> = configuration();

		server.use(
			http.get(`${JELLYFIN_ORIGIN}/System/Configuration/network`, () => HttpResponse.json(current)),
			http.post(`${JELLYFIN_ORIGIN}/System/Configuration/network`, async ({ request }) => {
				received = (await request.json()) as Record<string, unknown>;
				current = received;
				return new HttpResponse(null, { status: 204 });
			})
		);

		const view = await renderPanel();
		const httpPort = await view.findByLabelText('Numéro de port HTTP local');

		await fireEvent.input(httpPort, { target: { value: '9000' } });
		await fireEvent.input(view.getByLabelText('URL de base'), { target: { value: '/jellyfin' } });
		await fireEvent.click(view.getByRole('button', { name: 'Sauvegarder' }));

		await waitFor(() => expect(received).not.toBeNull());
		expect(received).toMatchObject({
			InternalHttpPort: 9000,
			BaseUrl: '/jellyfin',
			EnableHttps: false,
			LocalNetworkSubnets: ['192.168.1.0/24'],
			PublishedServerUriBySubnet: [],
			IgnoreVirtualInterfaces: true
		});
		expect(await view.findByText('Paramètres enregistrés.')).toBeInTheDocument();
	});

	it('refuse un port hors bornes avant tout appel', async () => {
		let posts = 0;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/System/Configuration/network`, () =>
				HttpResponse.json(configuration())
			),
			http.post(`${JELLYFIN_ORIGIN}/System/Configuration/network`, () => {
				posts += 1;
				return new HttpResponse(null, { status: 204 });
			})
		);

		const view = await renderPanel();
		const httpPort = await view.findByLabelText('Numéro de port HTTP local');

		await fireEvent.input(httpPort, { target: { value: '70000' } });
		await fireEvent.click(view.getByRole('button', { name: 'Sauvegarder' }));

		expect(
			await view.findByText('Saisissez un numéro de port entre 1 et 65535.')
		).toBeInTheDocument();
		expect(httpPort).toHaveAttribute('aria-invalid', 'true');
		expect(posts).toBe(0);
	});

	it('signale une erreur d’enregistrement sans perdre la saisie', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/System/Configuration/network`, () =>
				HttpResponse.json(configuration())
			),
			http.post(
				`${JELLYFIN_ORIGIN}/System/Configuration/network`,
				() => new HttpResponse(null, { status: 500 })
			)
		);

		const view = await renderPanel();
		const httpPort = await view.findByLabelText('Numéro de port HTTP local');

		await fireEvent.input(httpPort, { target: { value: '9000' } });
		await fireEvent.click(view.getByRole('button', { name: 'Sauvegarder' }));

		expect(
			await view.findByText('Les paramètres n’ont pas pu être enregistrés.')
		).toBeInTheDocument();
		expect(httpPort).toHaveValue('9000');
	});
});
