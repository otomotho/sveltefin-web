import { fireEvent, render } from '@testing-library/svelte';
import { afterEach, describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';
import { tick } from 'svelte';

import { createJellyfinApiClient } from '#lib/api/index.js';
import LogFilePage from '#lib/logs/LogFilePage.svelte';
import LogsPage from '#lib/logs/LogsPage.svelte';
import { resolveLocation, type MatchedResolution } from '#lib/router/match.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const LOG_NAME = 'log_20261203.log';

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
	await tick();
}

const LOGS = [
	{ Name: 'log_20261201.log', Size: 300, DateModified: '2026-12-01T04:05:00.0000000Z' },
	{ Name: LOG_NAME, Size: 2048, DateModified: '2026-12-03T04:05:00.0000000Z' },
	{ Name: 'log_20261202.log', Size: 1_048_576, DateModified: '2026-12-02T04:05:00.0000000Z' }
];

afterEach(() => {
	window.innerWidth = 1024;
});

function names(view: { container: HTMLElement }): string[] {
	return [...view.container.querySelectorAll('[data-testid="log-name"]')].map(
		(node) => node.textContent?.trim() ?? ''
	);
}

describe('liste des journaux', () => {
	it('affiche nom, taille et date, triés par date décroissante', async () => {
		server.use(http.get(`${JELLYFIN_ORIGIN}/System/Logs`, () => HttpResponse.json(LOGS)));
		window.innerWidth = 1440;

		const view = render(LogsPage, { props: { resolution: resolution('#/dashboard/logs'), client: client() } });
		await settle();

		expect(await view.findByText(LOG_NAME)).toBeInTheDocument();
		expect(names(view)).toEqual([LOG_NAME, 'log_20261202.log', 'log_20261201.log']);
		expect(view.getByText('2 KiB')).toBeInTheDocument();
		expect(view.getByText('1 MiB')).toBeInTheDocument();
		expect(view.container.querySelectorAll('time').length).toBe(3);
		expect(view.getByRole('link', { name: `Ouvrir le journal ${LOG_NAME}` })).toHaveAttribute(
			'href',
			`#/dashboard/logs/${LOG_NAME}`
		);
	});

	it('trie par nom au clic sur la colonne', async () => {
		server.use(http.get(`${JELLYFIN_ORIGIN}/System/Logs`, () => HttpResponse.json(LOGS)));
		window.innerWidth = 1440;

		const view = render(LogsPage, { props: { resolution: resolution('#/dashboard/logs'), client: client() } });
		await settle();

		await fireEvent.click(view.getByRole('button', { name: /nom/i }));
		await tick();
		expect(names(view)).toEqual(['log_20261201.log', 'log_20261202.log', LOG_NAME]);

		await fireEvent.click(view.getByRole('button', { name: /nom/i }));
		await tick();
		expect(names(view)).toEqual([LOG_NAME, 'log_20261202.log', 'log_20261201.log']);
	});

	it('affiche l’état vide sans appel supplémentaire', async () => {
		server.use(http.get(`${JELLYFIN_ORIGIN}/System/Logs`, () => HttpResponse.json([])));
		window.innerWidth = 1440;

		const view = render(LogsPage, { props: { resolution: resolution('#/dashboard/logs'), client: client() } });
		await settle();

		expect(
			await view.findByRole('heading', { level: 2, name: 'Aucun fichier de journal' })
		).toBeInTheDocument();
		expect(view.getByText('Ce serveur n’expose aucun fichier de journal.')).toBeInTheDocument();
	});

	it('affiche une erreur propre quand la liste échoue', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/System/Logs`, () => new HttpResponse(null, { status: 500 }))
		);
		window.innerWidth = 1440;

		const view = render(LogsPage, { props: { resolution: resolution('#/dashboard/logs'), client: client() } });
		await settle();

		expect(await view.findByRole('alert')).toHaveTextContent('Une erreur est survenue');
		expect(view.getByRole('button', { name: 'Réessayer' })).toBeInTheDocument();
	});
});

describe('fichier de journal', () => {
	it('affiche le contenu, propose le téléchargement fidèle et la suite des lignes', async () => {
		const lines = Array.from({ length: 1200 }, (_, index) => `ligne ${index}`);
		const body = lines.join('\n');
		const bytes = new TextEncoder().encode(body);
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/System/Logs/Log`, () =>
				new HttpResponse(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
			)
		);
		window.innerWidth = 1440;

		const view = render(LogFilePage, {
			props: { resolution: resolution(`#/dashboard/logs/${LOG_NAME}`), client: client() }
		});
		await settle();

		expect(
			await view.findByRole('heading', { level: 2, name: LOG_NAME })
		).toBeInTheDocument();
		expect(view.getByTestId('log-content')).toHaveTextContent('ligne 0');
		// Seule la première tranche est dans le DOM : pas 10 Mo d'un coup.
		expect(view.getAllByTestId('log-line')).toHaveLength(400);
		expect(view.getByText('800 lignes restantes')).toBeInTheDocument();

		await fireEvent.click(view.getByRole('button', { name: 'Afficher les 400 lignes suivantes' }));
		await tick();
		expect(view.getAllByTestId('log-line')).toHaveLength(800);

		const blobs: Blob[] = [];
		const downloads: string[] = [];
		const originalCreate = URL.createObjectURL;
		const originalRevoke = URL.revokeObjectURL;
		const originalClick = HTMLAnchorElement.prototype.click;
		URL.createObjectURL = ((value: Blob) => {
			blobs.push(value);
			return 'blob:test';
		}) as typeof URL.createObjectURL;
		URL.revokeObjectURL = (() => {}) as typeof URL.revokeObjectURL;
		HTMLAnchorElement.prototype.click = function click(this: HTMLAnchorElement) {
			downloads.push(this.download);
		};

		try {
			await fireEvent.click(view.getByRole('button', { name: 'Télécharger' }));
			await settle();

			expect(blobs).toHaveLength(1);
			expect(new Uint8Array(await blobs[0]!.arrayBuffer())).toEqual(bytes);
			expect(downloads).toEqual([LOG_NAME]);
		} finally {
			URL.createObjectURL = originalCreate;
			URL.revokeObjectURL = originalRevoke;
			HTMLAnchorElement.prototype.click = originalClick;
		}
	});

	it('affiche une erreur propre quand le fichier a été supprimé', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/System/Logs/Log`, () => new HttpResponse(null, { status: 404 }))
		);
		window.innerWidth = 1440;

		const view = render(LogFilePage, {
			props: { resolution: resolution('#/dashboard/logs/disparu.log'), client: client() }
		});
		await settle();

		expect(await view.findByRole('alert')).toHaveTextContent(
			'Le fichier de journal n’a pas pu être chargé'
		);
		expect(view.getByRole('button', { name: 'Réessayer' })).toBeInTheDocument();
		expect(view.queryByTestId('log-content')).not.toBeInTheDocument();
	});

	it('signale un échec de téléchargement sans casser le contenu déjà affiché', async () => {
		let calls = 0;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/System/Logs/Log`, () => {
				calls += 1;
				if (calls > 1) return new HttpResponse(null, { status: 500 });
				return new HttpResponse('contenu', {
					headers: { 'Content-Type': 'text/plain; charset=utf-8' }
				});
			})
		);
		window.innerWidth = 1440;

		const view = render(LogFilePage, {
			props: { resolution: resolution(`#/dashboard/logs/${LOG_NAME}`), client: client() }
		});
		await settle();

		expect(await view.findByTestId('log-content')).toBeInTheDocument();
		await fireEvent.click(view.getByRole('button', { name: 'Télécharger' }));
		await settle();

		expect(view.getByText('Le fichier de journal n’a pas pu être téléchargé.')).toBeInTheDocument();
		expect(view.getByTestId('log-content')).toBeInTheDocument();
	});
});
