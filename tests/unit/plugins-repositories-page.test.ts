import { fireEvent, render, within } from '@testing-library/svelte';
import { afterEach, describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';
import { tick } from 'svelte';

import { createJellyfinApiClient } from '#lib/api/index.js';
import PluginRepositoriesPage from '#lib/dashboard/plugins/PluginRepositoriesPage.svelte';
import { resolveLocation, type MatchedResolution } from '#lib/router/match.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const EXISTING = 'https://repo.jellyfin.org/files/plugins/manifest.json';

function client() {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'token',
		deviceInfo: { id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 }
	});
}

function resolution(): MatchedResolution {
	const resolved = resolveLocation('#/dashboard/plugins/repositories');
	if (resolved.kind !== 'route') throw new Error('route attendue');
	return resolved;
}

async function settle(): Promise<void> {
	await tick();
	await new Promise((resolve) => setTimeout(resolve, 0));
}

afterEach(() => {
	window.innerWidth = 1024;
});

describe('dépôts de plugins', () => {
	it('liste les dépôts et refuse une URL invalide sans requête', async () => {
		const posts: unknown[] = [];
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Repositories`, () =>
				HttpResponse.json([{ Name: 'Jellyfin Stable', Url: EXISTING, Enabled: true }])
			),
			http.post(`${JELLYFIN_ORIGIN}/Repositories`, async ({ request }) => {
				posts.push(await request.json());
				return new HttpResponse(null, { status: 204 });
			})
		);
		window.innerWidth = 1440;

		const view = render(PluginRepositoriesPage, { props: { resolution: resolution(), client: client() } });
		await settle();

		expect(await view.findByText('Jellyfin Stable')).toBeInTheDocument();
		const link = view.getByRole('link', { name: EXISTING });
		expect(link).toHaveAttribute('href', EXISTING);
		expect(link).toHaveAttribute('target', '_blank');
		expect(link).toHaveAttribute('rel', 'noopener noreferrer');
		await fireEvent.click(view.getByRole('button', { name: 'Nouveau dépôt' }));

		await fireEvent.input(view.getByLabelText('Nom du dépôt'), { target: { value: 'Test' } });
		await fireEvent.input(view.getByLabelText('URL du dépôt'), {
			target: { value: 'pas-une-url' }
		});
		await fireEvent.click(view.getByRole('button', { name: 'Ajouter' }));

		expect(await view.findByText('Saisissez une URL http(s) valide.')).toBeInTheDocument();
		expect(posts).toHaveLength(0);
	});

	it('ajoute un dépôt valide en renvoyant la liste complète', async () => {
		const posts: unknown[] = [];
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Repositories`, () =>
				HttpResponse.json([{ Name: 'Jellyfin Stable', Url: EXISTING, Enabled: true }])
			),
			http.post(`${JELLYFIN_ORIGIN}/Repositories`, async ({ request }) => {
				posts.push(await request.json());
				return new HttpResponse(null, { status: 204 });
			})
		);
		window.innerWidth = 1440;

		const view = render(PluginRepositoriesPage, { props: { resolution: resolution(), client: client() } });
		await settle();

		await view.findByText('Jellyfin Stable');
		await fireEvent.click(view.getByRole('button', { name: 'Nouveau dépôt' }));
		await fireEvent.input(view.getByLabelText('Nom du dépôt'), { target: { value: 'Test' } });
		await fireEvent.input(view.getByLabelText('URL du dépôt'), {
			target: { value: 'https://example.test/manifest.json' }
		});
		await fireEvent.click(view.getByRole('button', { name: 'Ajouter' }));

		expect(await view.findByText('Test')).toBeInTheDocument();
		expect(posts).toEqual([
			[
				{ Name: 'Jellyfin Stable', Url: EXISTING, Enabled: true },
				{ Name: 'Test', Url: 'https://example.test/manifest.json', Enabled: true }
			]
		]);
	});

	it('supprime un dépôt après confirmation', async () => {
		const posts: unknown[] = [];
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Repositories`, () =>
				HttpResponse.json([{ Name: 'Jellyfin Stable', Url: EXISTING, Enabled: true }])
			),
			http.post(`${JELLYFIN_ORIGIN}/Repositories`, async ({ request }) => {
				posts.push(await request.json());
				return new HttpResponse(null, { status: 204 });
			})
		);
		window.innerWidth = 1440;

		const view = render(PluginRepositoriesPage, { props: { resolution: resolution(), client: client() } });
		await settle();

		await view.findByText('Jellyfin Stable');
		await fireEvent.click(view.getByRole('button', { name: 'Supprimer Jellyfin Stable' }));

		const dialog = view.getByRole('dialog', { name: 'Supprimer le dépôt ?' });
		expect(within(dialog).getByText(/supprimer ce dépôt/i)).toBeInTheDocument();
		await fireEvent.click(within(dialog).getByRole('button', { name: 'Supprimer' }));
		await tick();
		await new Promise((resolve) => setTimeout(resolve, 0));

		expect(posts).toEqual([[]]);
		expect(view.queryByText('Jellyfin Stable')).not.toBeInTheDocument();
	});

	it('affiche en texte brut les dépôts dont l’URL est invalide ou non http(s)', async () => {
		const repositories = [
			{ Name: 'Jellyfin Stable', Url: EXISTING, Enabled: true },
			{ Name: 'Evil JS', Url: 'javascript:alert(1)', Enabled: true },
			{ Name: 'FTP', Url: 'ftp://example.test/manifest.json', Enabled: true }
		];
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Repositories`, () => HttpResponse.json(repositories))
		);
		window.innerWidth = 1440;

		const view = render(PluginRepositoriesPage, { props: { resolution: resolution(), client: client() } });
		await settle();

		expect(await view.findByText('Jellyfin Stable')).toBeInTheDocument();
		const valid = view.getByRole('link', { name: EXISTING });
		expect(valid).toHaveAttribute('href', EXISTING);
		expect(valid).toHaveAttribute('target', '_blank');
		expect(valid).toHaveAttribute('rel', 'noopener noreferrer');

		expect(view.getByText('javascript:alert(1)')).toBeInTheDocument();
		expect(view.getByText('ftp://example.test/manifest.json')).toBeInTheDocument();
		const list = view.getByTestId('repositories-list');
		expect(list.querySelector('a[href^="javascript:"]')).toBeNull();
		expect(list.querySelector('a[href^="ftp:"]')).toBeNull();
		expect(list.querySelectorAll('a')).toHaveLength(1);
	});

	it('affiche l’état vide quand aucun dépôt n’est configuré', async () => {
		server.use(http.get(`${JELLYFIN_ORIGIN}/Repositories`, () => HttpResponse.json([])));
		window.innerWidth = 1440;

		const view = render(PluginRepositoriesPage, { props: { resolution: resolution(), client: client() } });
		await settle();

		expect(await view.findByText('Pas de dépôts.')).toBeInTheDocument();
		expect(view.getByText(/ajouter un dépôt/i)).toBeInTheDocument();
	});
});
