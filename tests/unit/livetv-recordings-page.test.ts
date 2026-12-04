import { describe, expect, it } from 'bun:test';
import { fireEvent, waitFor } from '@testing-library/svelte';
import { http, HttpResponse } from 'msw';

import {
	createJellyfinApiClient,
	type JellyfinApiClient,
	type LiveTvOptions
} from '#lib/api/index.js';
import RecordingsPage from '../../src/lib/dashboard/livetv/RecordingsPage.svelte';
import { resolveLocation, type MatchedResolution } from '../../src/lib/router/match.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';
import { renderWithProviders } from '../helpers/render';

setupJellyfinApi();

function resolution(hash = '#/dashboard/livetv/recordings'): MatchedResolution {
	const matched = resolveLocation(hash);
	expect(matched.kind).toBe('route');
	if (matched.kind !== 'route') throw new Error('route attendue');
	return matched;
}

function makeClient(): JellyfinApiClient {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'livetv-recordings-token',
		clientInfo: { name: 'sveltefin-web', version: '0.0.0-test' },
		deviceInfo: { id: 'livetv-recordings-device', name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 }
	});
}

function config(overrides: Partial<LiveTvOptions> = {}): LiveTvOptions {
	return {
		GuideDays: 5,
		RecordingPath: '/media/tv',
		MovieRecordingPath: '/media/films',
		SeriesRecordingPath: '/media/series',
		PrePaddingSeconds: 120,
		PostPaddingSeconds: 300,
		RecordingPostProcessor: '/usr/bin/post',
		RecordingPostProcessorArguments: '--fast',
		SaveRecordingNFO: true,
		SaveRecordingImages: false,
		EnableRecordingSubfolders: true,
		EnableOriginalAudioWithEncodedRecordings: false,
		TunerHosts: [{ Id: 'tuner-1', Type: 'm3u' }],
		ListingProviders: [{ Id: 'provider-1', Type: 'xmltv' }],
		...overrides
	};
}

interface Installed {
	readonly posts: unknown[];
}

function install(
	options: { config?: Partial<LiveTvOptions>; failLoad?: boolean; failSave?: boolean } = {}
): Installed {
	const state: Installed = { posts: [] };
	let current = config(options.config);

	server.use(
		http.get(`${JELLYFIN_ORIGIN}/System/Configuration/livetv`, () => {
			if (options.failLoad) return new HttpResponse(null, { status: 500 });
			return HttpResponse.json(current);
		}),
		http.post(`${JELLYFIN_ORIGIN}/System/Configuration/livetv`, async ({ request }) => {
			const body = await request.json();
			state.posts.push(body);
			if (options.failSave) return new HttpResponse(null, { status: 500 });
			current = body as LiveTvOptions;
			return new HttpResponse(null, { status: 204 });
		})
	);

	return state;
}

async function renderPage(): Promise<ReturnType<typeof renderWithProviders>> {
	return renderWithProviders(RecordingsPage, {
		props: { client: makeClient(), resolution: resolution() }
	});
}

describe('réglages DVR des enregistrements TV', () => {
	it('affiche les réglages du serveur', async () => {
		install();
		const view = await renderPage();

		const days = await view.findByLabelText('Nombre de jours du guide des programmes à télécharger');
		expect(days).toHaveValue('5');
		expect(view.getByLabelText("Chemin d'enregistrement par défaut")).toHaveValue('/media/tv');
		expect(view.getByLabelText("Chemin d'enregistrement des films")).toHaveValue('/media/films');
		expect(view.getByLabelText("Chemin d'enregistrement des séries")).toHaveValue('/media/series');
		expect(view.getByLabelText('Commencer si possible')).toHaveValue('2');
		expect(view.getByLabelText('Arrêter si possible')).toHaveValue('5');
		expect(view.getByLabelText('Application post-processeur')).toHaveValue('/usr/bin/post');
		expect(view.getByLabelText('Arguments en ligne de commande du post-processeur')).toHaveValue(
			'--fast'
		);
		expect(
			view.getByLabelText(
				'Enregistrer les métadonnées du fournisseur dans le fichier NFO'
			)
		).toBeChecked();
		expect(
			view.getByLabelText('Enregistrer les images des métadonnées du fournisseur')
		).not.toBeChecked();
	});

	it('enregistre les réglages complets avec les marges converties en secondes', async () => {
		const state = install();
		const view = await renderPage();

		const days = await view.findByLabelText(
			'Nombre de jours du guide des programmes à télécharger'
		);
		await fireEvent.change(days, { target: { value: '7' } });
		await fireEvent.input(view.getByLabelText("Chemin d'enregistrement par défaut"), {
			target: { value: '/media/dvr' }
		});
		await fireEvent.input(view.getByLabelText("Chemin d'enregistrement des films"), {
			target: { value: '' }
		});
		await fireEvent.input(view.getByLabelText('Commencer si possible'), {
			target: { value: '1.5' }
		});
		await fireEvent.input(view.getByLabelText('Arrêter si possible'), {
			target: { value: '3' }
		});
		await fireEvent.click(
			view.getByLabelText('Enregistrer les images des métadonnées du fournisseur')
		);
		await fireEvent.click(view.getByRole('button', { name: 'Sauvegarder' }));

		await waitFor(() => expect(state.posts).toHaveLength(1));
		expect(state.posts[0]).toMatchObject({
			GuideDays: 7,
			RecordingPath: '/media/dvr',
			MovieRecordingPath: null,
			SeriesRecordingPath: '/media/series',
			PrePaddingSeconds: 90,
			PostPaddingSeconds: 180,
			SaveRecordingNFO: true,
			SaveRecordingImages: true,
			EnableRecordingSubfolders: true,
			TunerHosts: [{ Id: 'tuner-1', Type: 'm3u' }],
			ListingProviders: [{ Id: 'provider-1', Type: 'xmltv' }]
		});
		expect(await view.findByText('Paramètres enregistrés.')).toBeVisible();
	});

	it('annule sans écrire et restaure les valeurs serveur', async () => {
		const state = install();
		const view = await renderPage();

		const path = await view.findByLabelText("Chemin d'enregistrement par défaut");
		await fireEvent.input(path, { target: { value: '/tmp/autre' } });
		expect(path).toHaveValue('/tmp/autre');

		await fireEvent.click(view.getByRole('button', { name: 'Annuler' }));

		expect(view.getByLabelText("Chemin d'enregistrement par défaut")).toHaveValue('/media/tv');
		expect(state.posts).toHaveLength(0);
	});

	it('affiche une erreur de chargement avec reprise', async () => {
		let attempts = 0;
		const state = install();
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/System/Configuration/livetv`, () => {
				attempts += 1;
				if (attempts === 1) return new HttpResponse(null, { status: 500 });
				return HttpResponse.json(config());
			})
		);
		const view = await renderPage();

		expect(
			await view.findByText("Échec du chargement de la page d'enregistrements")
		).toBeVisible();
		await fireEvent.click(view.getByRole('button', { name: 'Réessayer' }));

		await waitFor(() =>
			expect(view.getByLabelText("Chemin d'enregistrement par défaut")).toHaveValue('/media/tv')
		);
		expect(state.posts).toHaveLength(0);
	});
});
