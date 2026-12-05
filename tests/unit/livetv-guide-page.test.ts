import { describe, expect, it } from 'bun:test';
import { fireEvent, waitFor, within } from '@testing-library/svelte';
import { http, HttpResponse } from 'msw';

import {
	createJellyfinApiClient,
	type JellyfinApiClient,
	type LiveTvOptions
} from '#lib/api/index.js';
import GuidePage from '../../src/lib/dashboard/livetv/GuidePage.svelte';
import { resolveLocation, type MatchedResolution } from '../../src/lib/router/match.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';
import { renderWithProviders } from '../helpers/render';

setupJellyfinApi();

const TUNERS = [
	{ Id: 'tuner-1', Type: 'm3u', Url: 'http://example.test/list.m3u', FriendlyName: 'Salon' },
	{ Id: 'tuner-2', Type: 'hdhomerun', Url: 'http://10.0.0.42', FriendlyName: 'Chambre' }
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
		accessToken: 'livetv-guide-token',
		clientInfo: { name: 'sveltefin-web', version: '0.0.0-test' },
		deviceInfo: { id: 'livetv-guide-device', name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 }
	});
}

interface Installed {
	readonly bodies: unknown[];
	readonly validations: string[];
	readonly lineupQueries: URLSearchParams[];
}

function install(
	options: {
		providers?: NonNullable<LiveTvOptions['ListingProviders']>;
		defaultProvider?: Record<string, unknown>;
		countries?: Record<string, Array<{ fullName: string; shortName: string }>>;
		failSave?: boolean;
	} = {}
): Installed {
	const state: Installed = { bodies: [], validations: [], lineupQueries: [] };

	server.use(
		http.get(`${JELLYFIN_ORIGIN}/System/Configuration/livetv`, () =>
			HttpResponse.json({
				TunerHosts: TUNERS,
				ListingProviders: options.providers ?? []
			})
		),
		http.get(`${JELLYFIN_ORIGIN}/LiveTv/ListingProviders/Default`, () =>
			HttpResponse.json(options.defaultProvider ?? {})
		),
		http.get(`${JELLYFIN_ORIGIN}/LiveTv/ListingProviders/SchedulesDirect/Countries`, () =>
			HttpResponse.json(
				options.countries ?? {
					Europe: [
						{ fullName: 'Belgique', shortName: 'BE' },
						{ fullName: 'France', shortName: 'FR' }
					],
					ZZZ: [{ fullName: 'Inconnu', shortName: 'ZZ' }]
				}
			)
		),
		http.get(`${JELLYFIN_ORIGIN}/LiveTv/ListingProviders/Lineups`, ({ request }) => {
			state.lineupQueries.push(new URL(request.url).searchParams);
			return HttpResponse.json([{ Id: 'lineup-1', Name: 'Proximus TV' }]);
		}),
		http.post(`${JELLYFIN_ORIGIN}/LiveTv/ListingProviders`, async ({ request }) => {
			const url = new URL(request.url);
			const body = await request.json();
			state.bodies.push(body);
			state.validations.push(
				`listings=${url.searchParams.get('validateListings')};login=${url.searchParams.get('validateLogin')}`
			);
			if (options.failSave) return new HttpResponse(null, { status: 500 });
			return HttpResponse.json({ ...(body as object), Id: 'provider-new' });
		})
	);

	return state;
}

describe('configuration du fournisseur de guide TV', () => {
	it('crée un fournisseur XMLTV avec les catégories et les tuners retenus', async () => {
		const state = install({
			defaultProvider: {
				Type: 'xmltv',
				Path: '/media/default.xml',
				MovieCategories: ['Films'],
				MoviePrefix: 'Film : ',
				KidsCategories: ['Jeunesse'],
				NewsCategories: [],
				SportsCategories: [],
				EnableAllTuners: false,
				EnabledTuners: ['tuner-2']
			}
		});
		const view = await renderWithProviders(GuidePage, {
			props: {
				client: makeClient(),
				resolution: resolution('#/dashboard/livetv/guide?type=xmltv')
			}
		});

		expect(await view.findByLabelText('Fichier ou URL')).toHaveValue('/media/default.xml');
		expect(view.getByLabelText('Catégories de films')).toHaveValue('Films');
		expect(view.getByLabelText('Préfixe de film')).toHaveValue('Film : ');
		expect(view.getByLabelText('Catégories jeunesse')).toHaveValue('Jeunesse');

		expect(view.getByLabelText('Salon')).not.toBeChecked();
		expect(view.getByLabelText('Chambre')).toBeChecked();

		await fireEvent.input(view.getByLabelText('Fichier ou URL'), {
			target: { value: '/media/guide.xml' }
		});
		await fireEvent.input(view.getByLabelText('Catégories des sports'), {
			target: { value: 'Sport | Foot' }
		});
		await fireEvent.click(view.getByLabelText('Autoriser pour tous les tuners'));
		await fireEvent.click(view.getByRole('button', { name: 'Sauvegarder' }));

		await waitFor(() => expect(state.bodies).toHaveLength(1));
		expect(state.validations[0]).toBe('listings=true;login=null');
		expect(state.bodies[0]).toMatchObject({
			Type: 'xmltv',
			Path: '/media/guide.xml',
			MovieCategories: ['Films'],
			KidsCategories: ['Jeunesse'],
			SportsCategories: ['Sport', 'Foot'],
			EnableAllTuners: true,
			EnabledTuners: []
		});
		expect(state.bodies[0]).not.toHaveProperty('Id');
	});

	it('relit un fournisseur XMLTV existant', async () => {
		install({
			providers: [
				{
					Id: 'provider-1',
					Type: 'xmltv',
					Path: '/media/guide.xml',
					MovieCategories: ['Films'],
					EnableAllTuners: true,
					EnabledTuners: []
				}
			]
		});
		const view = await renderWithProviders(GuidePage, {
			props: {
				client: makeClient(),
				resolution: resolution('#/dashboard/livetv/guide?type=xmltv&id=provider-1')
			}
		});

		expect(await view.findByLabelText('Fichier ou URL')).toHaveValue('/media/guide.xml');
		expect(view.getByLabelText('Autoriser pour tous les tuners')).toBeChecked();
		expect(view.queryByText('Tuners')).toBeNull();
	});

	it('connecte Schedules Direct puis enregistre la programmation choisie', async () => {
		const state = install({
			providers: [
				{
					Id: 'provider-sd',
					Type: 'SchedulesDirect',
					Username: 'alice',
					Password: 'secret',
					EnableAllTuners: true,
					EnabledTuners: []
				}
			]
		});
		const view = await renderWithProviders(GuidePage, {
			props: {
				client: makeClient(),
				resolution: resolution('#/dashboard/livetv/guide?type=schedulesdirect&id=provider-sd')
			}
		});

		const country = await view.findByLabelText('Pays/Région');
		await waitFor(() =>
			expect(within(country).getByRole('option', { name: 'Belgique' })).toBeInTheDocument()
		);
		expect(within(country).queryByRole('option', { name: 'Inconnu' })).toBeNull();

		await fireEvent.change(country, { target: { value: 'BE' } });
		await fireEvent.change(view.getByLabelText('Code postal'), { target: { value: '1000' } });

		await waitFor(() => expect(state.lineupQueries).toHaveLength(1));
		expect(state.lineupQueries[0]?.get('id')).toBe('provider-sd');
		expect(state.lineupQueries[0]?.get('location')).toBe('1000');
		expect(state.lineupQueries[0]?.get('country')).toBe('BE');

		const lineup = view.getByLabelText('Programmation');
		await waitFor(() =>
			expect(within(lineup).getByRole('option', { name: 'Proximus TV' })).toBeInTheDocument()
		);
		await fireEvent.change(lineup, { target: { value: 'lineup-1' } });

		const listings = view.getByTestId('livetv-guide-listings-form');
		await fireEvent.click(within(listings).getByRole('button', { name: 'Sauvegarder' }));

		await waitFor(() => expect(state.bodies).toHaveLength(1));
		expect(state.validations[0]).toBe('listings=true;login=null');
		expect(state.bodies[0]).toMatchObject({
			Id: 'provider-sd',
			Type: 'SchedulesDirect',
			Username: 'alice',
			ZipCode: '1000',
			Country: 'BE',
			ListingsId: 'lineup-1',
			EnableAllTuners: true,
			EnabledTuners: []
		});
	});

	it('valide la connexion Schedules Direct avant la programmation', async () => {
		const state = install({
			providers: [{ Id: 'provider-sd', Type: 'SchedulesDirect' }]
		});
		const view = await renderWithProviders(GuidePage, {
			props: {
				client: makeClient(),
				resolution: resolution('#/dashboard/livetv/guide?type=schedulesdirect&id=provider-sd')
			}
		});

		const login = await view.findByTestId('livetv-guide-login-form');
		await fireEvent.input(within(login).getByLabelText("Nom d'utilisateur"), {
			target: { value: 'alice' }
		});
		await fireEvent.input(within(login).getByLabelText('Mot de passe'), {
			target: { value: 'secret' }
		});
		await fireEvent.click(within(login).getByRole('button', { name: 'Sauvegarder' }));

		await waitFor(() => expect(state.bodies).toHaveLength(1));
		expect(state.validations[0]).toBe('listings=null;login=true');
		expect(state.bodies[0]).toMatchObject({
			Type: 'SchedulesDirect',
			Username: 'alice',
			Password: 'secret'
		});
	});

	it('titre « Xml TV » : libellé fixe du gabarit XMLTV de la référence', async () => {
		install({
			providers: [{ Id: 'provider-1', Type: 'xmltv', Path: '/media/guide.xml' }]
		});
		const view = await renderWithProviders(GuidePage, {
			props: {
				client: makeClient(),
				resolution: resolution('#/dashboard/livetv/guide?type=xmltv&id=provider-1')
			}
		});

		// `src/components/tvproviders/xmltv.template.html` : `<h1>Xml TV</h1>`.
		// Ce n'est pas le nom d'un fournisseur servi par Jellyfin : le libellé est
		// fixe, donc on l'aligne tel quel (pas « XMLTV »).
		expect(await view.findByRole('heading', { level: 1, name: 'Xml TV' })).toBeVisible();
	});

	it('refuse un type de fournisseur inconnu', async () => {
		install();
		const view = await renderWithProviders(GuidePage, {
			props: { client: makeClient(), resolution: resolution('#/dashboard/livetv/guide') }
		});

		expect(await view.findByText('Type de fournisseur de guide inconnu.')).toBeVisible();
	});
});
