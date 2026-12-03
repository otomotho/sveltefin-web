import { fireEvent, render, within } from '@testing-library/svelte';
import { afterEach, describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';
import { tick } from 'svelte';

import { createJellyfinApiClient } from '#lib/api/index.js';
import PluginsPage from '#lib/dashboard/plugins/PluginsPage.svelte';
import PluginDetailPage from '#lib/dashboard/plugins/PluginDetailPage.svelte';
import { resolveLocation, type MatchedResolution } from '#lib/router/match.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const AUDIODB_ID = 'a629c0dafac54c7e931a7174223f14c8';
const STUDIO_ID = '872a78491171458da6fb3de3d442ad30';
const OPEN_SUBS_ID = 'f1e2d3c4b5a697887766554433221100';

const TRUSTED_REPO = 'https://repo.jellyfin.org/files/plugins/a';
const UNTRUSTED_REPO = 'https://plugins.example.test/a';

interface State {
	plugins: Array<Record<string, unknown>>;
	packages: Array<Record<string, unknown>>;
	installs: string[];
	uninstalls: string[];
	images: string[];
}

const LOGO_PNG = Buffer.from(
	'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
	'base64'
);

function route(state: State): void {
	server.use(
		http.get(`${JELLYFIN_ORIGIN}/Plugins`, () => HttpResponse.json(state.plugins)),
		http.get(`${JELLYFIN_ORIGIN}/Packages`, () => HttpResponse.json(state.packages)),
		http.get(`${JELLYFIN_ORIGIN}/web/ConfigurationPages`, () =>
			HttpResponse.json([{ Name: 'AudioDbPage', PluginId: AUDIODB_ID }])
		),
		http.get(`${JELLYFIN_ORIGIN}/Plugins/:pluginId/:version/Image`, ({ params }) => {
			state.images.push(`/Plugins/${params.pluginId}/${params.version}/Image`);
			return new HttpResponse(LOGO_PNG, { headers: { 'Content-Type': 'image/png' } });
		}),
		http.post(`${JELLYFIN_ORIGIN}/Packages/Installed/:name`, ({ request }) => {
			state.installs.push(new URL(request.url).search);
			return new HttpResponse(null, { status: 204 });
		}),
		http.delete(`${JELLYFIN_ORIGIN}/Plugins/:pluginId/:version`, ({ request }) => {
			state.uninstalls.push(new URL(request.url).pathname);
			return new HttpResponse(null, { status: 204 });
		})
	);
}

function state(overrides: Partial<State> = {}): State {
	return {
		plugins: [
			{
				Id: AUDIODB_ID,
				Name: 'AudioDb',
				Version: '1.0.0.0',
				Status: 'Active',
				Description: 'Music metadata.',
				CanUninstall: true,
				HasImage: true
			},
			{
				Id: STUDIO_ID,
				Name: 'Studio Images',
				Version: '2.0.0.0',
				Status: 'Restart',
				CanUninstall: false
			}
		],
		packages: [
			{
				name: 'AudioDb',
				guid: AUDIODB_ID,
				category: 'Music',
				owner: 'jellyfin',
				versions: [{ version: '1.0.1.0', repositoryUrl: TRUSTED_REPO }]
			},
			{
				name: 'Open Subtitles',
				guid: OPEN_SUBS_ID,
				category: 'Subtitles',
				versions: [{ version: '0.2.0.0', repositoryUrl: UNTRUSTED_REPO }]
			}
		],
		installs: [],
		uninstalls: [],
		images: [],
		...overrides
	};
}

function client() {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'token',
		deviceInfo: { id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 }
	});
}

function resolution(hash: string): MatchedResolution {
	const resolved = resolveLocation(hash);
	if (resolved.kind !== 'route') throw new Error(`route attendue pour ${hash}`);
	return resolved;
}

async function settle(): Promise<void> {
	await tick();
	await new Promise((resolve) => setTimeout(resolve, 0));
}

afterEach(() => {
	window.innerWidth = 1024;
});

describe('liste des plugins', () => {
	it('affiche les installés, leur statut et la mise à jour disponible', async () => {
		const data = state();
		route(data);
		window.innerWidth = 1440;

		const view = render(PluginsPage, {
			props: { resolution: resolution('#/dashboard/plugins'), client: client() }
		});
		await settle();

		expect(await view.findByText('AudioDb')).toBeInTheDocument();
		expect(view.getByText('Studio Images')).toBeInTheDocument();
		expect(view.getByText('Actif')).toBeInTheDocument();
		expect(view.getByText('Redémarrage requis')).toBeInTheDocument();
		expect(view.getByText('Version 1.0.1.0 disponible')).toBeInTheDocument();
		expect(view.getByText(/redémarrage du serveur est nécessaire/i)).toBeInTheDocument();
		expect(view.queryByText('Open Subtitles')).not.toBeInTheDocument();
	});

	it('affiche le logo du plugin installé dans un slot 40 × 40', async () => {
		const data = state();
		route(data);
		window.innerWidth = 1440;

		const view = render(PluginsPage, {
			props: { resolution: resolution('#/dashboard/plugins'), client: client() }
		});
		await settle();

		await view.findByText('AudioDb');
		const logo = view.getByTestId('plugin-logo');
		expect(logo).toHaveAttribute('src', `${JELLYFIN_ORIGIN}/Plugins/${AUDIODB_ID}/1.0.0.0/Image`);
		expect(logo).toHaveAttribute('alt', '');
		expect(logo).toHaveAttribute('width', '40');
		expect(logo).toHaveAttribute('height', '40');
		expect(logo).toHaveAttribute('loading', 'lazy');
		expect(logo).toHaveAttribute('decoding', 'async');

		// happy-dom ne charge pas les `<img>` : on rejoue l'URL posée par la carte
		// pour prouver via MSW que le chemin demandé est bien celui du serveur.
		const source = logo.getAttribute('src');
		const response = await fetch(source ?? '');
		expect(response.ok).toBe(true);
		expect(data.images).toEqual([`/Plugins/${AUDIODB_ID}/1.0.0.0/Image`]);

		// Studio Images n'a pas de HasImage : repli sur l'icône puzzle.
		expect(view.getAllByTestId('plugin-logo-fallback')).toHaveLength(1);
	});

	it('remplace un logo qui ne charge pas par l’icône puzzle', async () => {
		const data = state();
		route(data);
		window.innerWidth = 1440;

		const view = render(PluginsPage, {
			props: { resolution: resolution('#/dashboard/plugins'), client: client() }
		});
		await settle();

		await view.findByText('AudioDb');
		await fireEvent.error(view.getByTestId('plugin-logo'));
		await settle();

		expect(view.queryByTestId('plugin-logo')).not.toBeInTheDocument();
		expect(view.getAllByTestId('plugin-logo-fallback')).toHaveLength(2);
	});

	it('le catalogue ne montre que les plugins non installés', async () => {
		const data = state();
		route(data);
		window.innerWidth = 1440;

		const view = render(PluginsPage, {
			props: { resolution: resolution('#/dashboard/plugins?status=available'), client: client() }
		});
		await settle();

		expect(await view.findByText('Open Subtitles')).toBeInTheDocument();
		expect(view.queryByText('AudioDb')).not.toBeInTheDocument();
		expect(view.getByRole('link', { name: /Open Subtitles/ })).toHaveAttribute(
			'href',
			`#/dashboard/plugins/${OPEN_SUBS_ID}?name=Open%20Subtitles`
		);
	});

	it('un catalogue hors ligne affiche un avertissement sans casser les installés', async () => {
		const data = state();
		route(data);
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Packages`, () => new HttpResponse(null, { status: 503 }))
		);
		window.innerWidth = 1440;

		const view = render(PluginsPage, {
			props: { resolution: resolution('#/dashboard/plugins'), client: client() }
		});
		await settle();

		expect(await view.findByText('AudioDb')).toBeInTheDocument();
		expect(view.getByRole('alert')).toHaveTextContent(/catalogue de plugins est indisponible/i);
	});

	it('installe une version après confirmation pour un dépôt non fiable', async () => {
		const data = state();
		route(data);
		window.innerWidth = 1440;

		const view = render(PluginDetailPage, {
			props: {
				resolution: resolution(`#/dashboard/plugins/${OPEN_SUBS_ID}?name=Open%20Subtitles`),
				client: client()
			}
		});
		await settle();

		await view.findByText('0.2.0.0');
		await fireEvent.click(view.getAllByRole('button', { name: 'Installer' })[0]);
		const dialog = view.getByRole('dialog', { name: "Confirmer l'installation de l'extension" });
		expect(dialog).toBeInTheDocument();
		expect(within(dialog).getByText(/dépôt/i)).toBeInTheDocument();

		await fireEvent.click(within(dialog).getByRole('button', { name: 'Installer' }));

		await settle();
		expect(data.installs).toEqual([
			'?assemblyGuid=f1e2d3c4b5a697887766554433221100&version=0.2.0.0&repositoryUrl=https%3A%2F%2Fplugins.example.test%2Fa'
		]);
	});
});

describe('détail d’un plugin', () => {
	it('propose la mise à jour d’un plugin installé', async () => {
		const data = state();
		route(data);
		window.innerWidth = 1440;

		const view = render(PluginDetailPage, {
			props: { resolution: resolution(`#/dashboard/plugins/${AUDIODB_ID}`), client: client() }
		});
		await settle();

		expect(await view.findByRole('heading', { name: 'AudioDb' })).toBeInTheDocument();
		expect(view.getByText('jellyfin')).toBeInTheDocument();
		await fireEvent.click(view.getByRole('button', { name: 'Mettre à jour' }));
		await settle();

		expect(data.installs).toEqual([
			`?assemblyGuid=${AUDIODB_ID}&version=1.0.1.0&repositoryUrl=${encodeURIComponent(TRUSTED_REPO)}`
		]);
	});

	it('désinstalle après confirmation', async () => {
		const data = state();
		route(data);
		window.innerWidth = 1440;

		const view = render(PluginDetailPage, {
			props: { resolution: resolution(`#/dashboard/plugins/${AUDIODB_ID}`), client: client() }
		});
		await settle();

		await view.findByRole('heading', { name: 'AudioDb' });
		await fireEvent.click(view.getByRole('button', { name: 'Désinstaller' }));

		const dialog = view.getByRole('dialog', { name: "Désinstaller l'extension" });
		expect(within(dialog).getByText(/AudioDb/)).toBeInTheDocument();
		await fireEvent.click(within(dialog).getByRole('button', { name: 'Désinstaller' }));
		await settle();

		expect(data.uninstalls).toEqual([`/Plugins/${AUDIODB_ID}/1.0.0.0`]);
	});

	it('un plugin inconnu affiche un message plutôt qu’un écran vide', async () => {
		const data = state();
		route(data);
		window.innerWidth = 1440;

		const view = render(PluginDetailPage, {
			props: { resolution: resolution('#/dashboard/plugins/inconnu'), client: client() }
		});
		await settle();

		expect(await view.findByText('Ce plugin n’existe pas.')).toBeInTheDocument();
	});

	it('le lien de configuration pointe vers la route hash de la page serveur', async () => {
		const data = state();
		route(data);
		window.innerWidth = 1440;

		const view = render(PluginDetailPage, {
			props: { resolution: resolution(`#/dashboard/plugins/${AUDIODB_ID}`), client: client() }
		});
		await settle();

		expect(await view.findByRole('link', { name: 'Paramètres' })).toHaveAttribute(
			'href',
			'#/configurationpage?name=AudioDbPage'
		);
	});
});
