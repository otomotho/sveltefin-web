import { describe, expect, it } from 'bun:test';
import { fireEvent, waitFor, within } from '@testing-library/svelte';
import { http, HttpResponse } from 'msw';

import {
	createJellyfinApiClient,
	type JellyfinApiClient,
	type LiveTvOptions
} from '#lib/api/index.js';
import TunerPage from '../../src/lib/dashboard/livetv/TunerPage.svelte';
import { resolveLocation, type MatchedResolution } from '../../src/lib/router/match.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';
import { renderWithProviders } from '../helpers/render';

setupJellyfinApi();

const TYPES = [
	{ Name: 'M3U', Id: 'm3u' },
	{ Name: 'HDHomeRun', Id: 'hdhomerun' }
];

function resolution(hash: string): MatchedResolution {
	const matched = resolveLocation(hash);
	expect(matched.kind).toBe('route');
	if (matched.kind !== 'route') throw new Error('route attendue');
	return matched;
}

function makeClient(): JellyfinApiClient {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'livetv-tuner-token',
		clientInfo: { name: 'sveltefin-web', version: '0.0.0-test' },
		deviceInfo: { id: 'livetv-tuner-device', name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 }
	});
}

interface Installed {
	readonly bodies: unknown[];
	readonly discoveries: URLSearchParams[];
}

function install(
	options: {
		config?: Partial<LiveTvOptions>;
		discovered?: Array<Record<string, unknown>>;
		failSave?: boolean;
	} = {}
): Installed {
	const state: Installed = { bodies: [], discoveries: [] };

	server.use(
		http.get(`${JELLYFIN_ORIGIN}/LiveTv/TunerHosts/Types`, () => HttpResponse.json(TYPES)),
		http.get(`${JELLYFIN_ORIGIN}/System/Configuration/livetv`, () =>
			HttpResponse.json({
				TunerHosts: [
					{
						Id: 'tuner-1',
						Type: 'm3u',
						Url: 'http://example.test/list.m3u',
						UserAgent: 'VLC',
						FriendlyName: 'Salon',
						TunerCount: 3,
						FallbackMaxStreamingBitrate: 20_000_000,
						AllowStreamSharing: false,
						IgnoreDts: false,
						ReadAtNativeFramerate: true
					}
				],
				ListingProviders: [],
				...options.config
			})
		),
		http.get(`${JELLYFIN_ORIGIN}/LiveTv/Tuners/Discover`, ({ request }) => {
			state.discoveries.push(new URL(request.url).searchParams);
			return HttpResponse.json(
				options.discovered ?? [
					{
						Type: 'hdhomerun',
						Url: 'http://10.0.0.42',
						DeviceId: 'hdhr-42',
						FriendlyName: 'HDHomeRun du salon'
					}
				]
			);
		}),
		http.post(`${JELLYFIN_ORIGIN}/LiveTv/TunerHosts`, async ({ request }) => {
			const body = await request.json();
			state.bodies.push(body);
			if (options.failSave) return new HttpResponse(null, { status: 500 });
			return HttpResponse.json(body);
		})
	);

	return state;
}

describe('formulaire de tuner TV en direct', () => {
	it('crée un tuner M3U avec les champs de la référence', async () => {
		const state = install();
		const view = await renderWithProviders(TunerPage, {
			props: { client: makeClient(), resolution: resolution('#/dashboard/livetv/tuner') }
		});

		const type = await view.findByLabelText('Type de tuner');
		await waitFor(() =>
			expect(within(type).getByRole('option', { name: 'M3U' })).toBeInTheDocument()
		);
		expect(within(type).getByRole('option', { name: 'HDHomeRun' })).toBeInTheDocument();
		expect(within(type).getByRole('option', { name: 'Autre' })).toBeInTheDocument();

		await fireEvent.change(type, { target: { value: 'm3u' } });
		await fireEvent.input(view.getByLabelText('Fichier ou URL'), {
			target: { value: 'http://example.test/new.m3u' }
		});
		await fireEvent.input(view.getByLabelText("Nom d'affichage"), {
			target: { value: 'Cuisine' }
		});
		await fireEvent.input(view.getByLabelText('Limite de flux simultanée'), {
			target: { value: '4' }
		});
		await fireEvent.input(view.getByLabelText('Bitrate de flux maximum de repli (Mbps)'), {
			target: { value: '15' }
		});

		await fireEvent.click(view.getByRole('button', { name: 'Sauvegarder' }));

		await waitFor(() => expect(state.bodies).toHaveLength(1));
		expect(state.bodies[0]).toMatchObject({
			Type: 'm3u',
			Url: 'http://example.test/new.m3u',
			FriendlyName: 'Cuisine',
			TunerCount: 4,
			FallbackMaxStreamingBitrate: 15_000_000,
			AllowStreamSharing: true,
			IgnoreDts: true,
			ReadAtNativeFramerate: true
		});
	});

	it('adapte les champs au tuner HDHomeRun et signale les chaînes DRM', async () => {
		install();
		const view = await renderWithProviders(TunerPage, {
			props: { client: makeClient(), resolution: resolution('#/dashboard/livetv/tuner') }
		});

		const type = await view.findByLabelText('Type de tuner');
		await fireEvent.change(type, { target: { value: 'hdhomerun' } });

		expect(await view.findByLabelText('Adresse IP du tuner')).toBeVisible();
		expect(view.getByLabelText('Restreindre aux chaînes ajoutées aux favoris')).toBeVisible();
		expect(view.getByLabelText('Autoriser le transcodage matériel')).toBeVisible();
		expect(view.getByText('Les chaînes avec DRM ne seront pas importées.')).toBeVisible();
		expect(view.queryByLabelText('Limite de flux simultanée')).toBeNull();
		expect(view.queryByLabelText("Nom d'affichage")).not.toBeNull();
	});

	it('masque la validation pour un type inconnu', async () => {
		install();
		const view = await renderWithProviders(TunerPage, {
			props: { client: makeClient(), resolution: resolution('#/dashboard/livetv/tuner') }
		});

		const type = await view.findByLabelText('Type de tuner');
		await fireEvent.change(type, { target: { value: 'other' } });

		expect(view.queryByRole('button', { name: 'Sauvegarder' })).toBeNull();
	});

	it('relit un tuner existant et l’enregistre avec son identifiant', async () => {
		const state = install();
		const view = await renderWithProviders(TunerPage, {
			props: {
				client: makeClient(),
				resolution: resolution('#/dashboard/livetv/tuner?id=tuner-1')
			}
		});

		const type = await view.findByLabelText('Type de tuner');
		await waitFor(() => expect(type).toHaveValue('m3u'));
		expect(type).toBeDisabled();
		expect(view.getByLabelText('Fichier ou URL')).toHaveValue('http://example.test/list.m3u');
		expect(view.getByLabelText("Nom d'affichage")).toHaveValue('Salon');
		expect(view.getByLabelText('User-Agent')).toHaveValue('VLC');
		expect(view.getByLabelText('Limite de flux simultanée')).toHaveValue('3');
		expect(view.getByLabelText('Bitrate de flux maximum de repli (Mbps)')).toHaveValue('20');
		expect(view.getByLabelText('Autoriser le partage de flux')).not.toBeChecked();
		expect(view.getByLabelText('Ignorer le DTS (horodatage de décodage)')).not.toBeChecked();

		await fireEvent.click(view.getByRole('button', { name: 'Sauvegarder' }));

		await waitFor(() => expect(state.bodies).toHaveLength(1));
		expect(state.bodies[0]).toMatchObject({
			Id: 'tuner-1',
			Type: 'm3u',
			Url: 'http://example.test/list.m3u'
		});
	});

	it('détecte les appareils et préremplit le formulaire', async () => {
		const state = install();
		const view = await renderWithProviders(TunerPage, {
			props: { client: makeClient(), resolution: resolution('#/dashboard/livetv/tuner') }
		});

		await view.findByLabelText('Type de tuner');
		await fireEvent.click(view.getByRole('button', { name: 'Détecter mes appareils' }));

		const dialog = await view.findByRole('dialog', { name: 'Configuration du Tuner TV en direct' });
		expect(await within(dialog).findByText('Nouveaux appareils')).toBeVisible();

		await fireEvent.click(within(dialog).getByRole('button', { name: 'HDHomeRun du salon' }));

		expect(state.discoveries[0]?.get('newDevicesOnly')).toBe('true');
		expect(view.queryByRole('dialog')).toBeNull();
		expect(view.getByLabelText('Adresse IP du tuner')).toHaveValue('http://10.0.0.42');
		expect(view.getByLabelText("Nom d'affichage")).toHaveValue('HDHomeRun du salon');
	});

	it('affiche l’erreur de sauvegarde du fournisseur TV', async () => {
		install({ failSave: true });
		const view = await renderWithProviders(TunerPage, {
			props: { client: makeClient(), resolution: resolution('#/dashboard/livetv/tuner') }
		});

		const type = await view.findByLabelText('Type de tuner');
		await fireEvent.change(type, { target: { value: 'm3u' } });
		await fireEvent.input(view.getByLabelText('Fichier ou URL'), {
			target: { value: 'http://example.test/new.m3u' }
		});
		await fireEvent.click(view.getByRole('button', { name: 'Sauvegarder' }));

		expect(
			await view.findByText(
				"Une erreur est survenue lors de la sauvegarde du fournisseur TV. Assurez-vous qu'il est accessible et réessayez."
			)
		).toBeVisible();
	});
});
