import { describe, expect, it } from 'bun:test';
import { fireEvent, waitFor, within } from '@testing-library/svelte';
import { http, HttpResponse } from 'msw';

import {
	createJellyfinApiClient,
	type JellyfinApiClient,
	type LiveTvOptions,
	type TaskInfo
} from '#lib/api/index.js';
import LiveTvAdminPage from '../../src/lib/dashboard/livetv/LiveTvPage.svelte';
import { resolveLocation, type MatchedResolution } from '../../src/lib/router/match.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';
import { renderWithProviders } from '../helpers/render';

setupJellyfinApi();

function resolution(hash = '#/dashboard/livetv'): MatchedResolution {
	const matched = resolveLocation(hash);
	expect(matched.kind).toBe('route');
	if (matched.kind !== 'route') throw new Error('route attendue');
	return matched;
}

function makeClient(): JellyfinApiClient {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'livetv-admin-page-token',
		clientInfo: { name: 'sveltefin-web', version: '0.0.0-test' },
		deviceInfo: { id: 'livetv-admin-page-device', name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 }
	});
}

function config(overrides: Partial<LiveTvOptions> = {}): LiveTvOptions {
	return {
		TunerHosts: [
			{
				Id: 'tuner-1',
				Type: 'm3u',
				Url: 'http://example.test/list.m3u',
				FriendlyName: 'Salon',
				TunerCount: 2
			}
		],
		ListingProviders: [{ Id: 'provider-1', Type: 'xmltv', Path: '/media/guide.xml' }],
		...overrides
	};
}

const TASKS: TaskInfo[] = [
	{ Id: 'task-scan', Key: 'ScanMediaLibrary', State: 'Idle' },
	{ Id: 'task-guide', Key: 'RefreshGuide', State: 'Idle', CurrentProgressPercentage: 0 }
];

interface Installed {
	readonly deletes: string[][];
	readonly starts: string[];
	readonly mappings: unknown[];
}

function install(options: { config?: Partial<LiveTvOptions>; running?: boolean } = {}): Installed {
	const state: Installed = { deletes: [], starts: [], mappings: [] };
	let current = config(options.config);
	let tasks = options.running
		? TASKS.map((entry) =>
				entry.Key === 'RefreshGuide'
					? { ...entry, State: 'Running', CurrentProgressPercentage: 45 }
					: entry
			)
		: TASKS;

	server.use(
		http.get(`${JELLYFIN_ORIGIN}/System/Configuration/livetv`, () => HttpResponse.json(current)),
		http.get(`${JELLYFIN_ORIGIN}/ScheduledTasks`, () => HttpResponse.json(tasks)),
		http.delete(`${JELLYFIN_ORIGIN}/LiveTv/TunerHosts`, ({ request }) => {
			const id = new URL(request.url).searchParams.get('id') ?? '';
			state.deletes.push([id]);
			current = config({
				...current,
				TunerHosts: (current.TunerHosts ?? []).filter((entry) => entry.Id !== id)
			});
			return new HttpResponse(null, { status: 204 });
		}),
		http.delete(`${JELLYFIN_ORIGIN}/LiveTv/ListingProviders`, ({ request }) => {
			const id = new URL(request.url).searchParams.get('id') ?? '';
			state.deletes.push([id]);
			current = config({
				...current,
				ListingProviders: (current.ListingProviders ?? []).filter((entry) => entry.Id !== id)
			});
			return new HttpResponse(null, { status: 204 });
		}),
		http.post(`${JELLYFIN_ORIGIN}/ScheduledTasks/Running/:taskId`, ({ params }) => {
			const taskId = String(params.taskId);
			state.starts.push(taskId);
			tasks = tasks.map((entry) =>
				entry.Id === taskId ? { ...entry, State: 'Running', CurrentProgressPercentage: 10 } : entry
			);
			return new HttpResponse(null, { status: 204 });
		}),
		http.get(`${JELLYFIN_ORIGIN}/LiveTv/ChannelMappingOptions`, ({ request }) => {
			const providerId = new URL(request.url).searchParams.get('providerId');
			return HttpResponse.json({
				ProviderName: 'XMLTV',
				TunerChannels: [
					{ Id: 'tuner-ch-1', Name: 'La Une', ProviderChannelId: null },
					{
						Id: 'tuner-ch-2',
						Name: 'La Deux',
						ProviderChannelId: 'provider-ch-2',
						ProviderChannelName: 'La Deux HD'
					}
				],
				ProviderChannels: [
					{ Id: 'provider-ch-1', Name: 'La Une HD' },
					{ Id: 'provider-ch-2', Name: 'La Deux HD' }
				],
				ProviderId: providerId
			});
		}),
		http.post(`${JELLYFIN_ORIGIN}/LiveTv/ChannelMappings`, async ({ request }) => {
			const body = (await request.json()) as {
				ProviderId: string;
				TunerChannelId: string;
				ProviderChannelId: string;
			};
			state.mappings.push(body);
			return HttpResponse.json({
				Id: body.TunerChannelId,
				Name: body.TunerChannelId === 'tuner-ch-1' ? 'La Une' : 'La Deux',
				ProviderChannelId: body.ProviderChannelId,
				ProviderChannelName:
					body.ProviderChannelId === 'provider-ch-1' ? 'La Une HD' : 'La Deux HD'
			});
		})
	);

	return state;
}

async function renderPage(): Promise<ReturnType<typeof renderWithProviders>> {
	return renderWithProviders(LiveTvAdminPage, {
		props: { client: makeClient(), resolution: resolution() }
	});
}

describe('page TV en direct (administration)', () => {
	it('liste les tuners et les fournisseurs de guide', async () => {
		install();
		const view = await renderPage();

		expect(await view.findByRole('heading', { level: 2, name: 'Appareils tuner' })).toBeVisible();
		expect(view.getByRole('heading', { level: 3, name: 'Salon' })).toBeVisible();
		expect(view.getByText('http://example.test/list.m3u')).toBeVisible();

		const edit = view.getByRole('link', { name: 'Modifier le tuner Salon' });
		expect(edit).toHaveAttribute('href', '#/dashboard/livetv/tuner?id=tuner-1');
		expect(view.getByRole('link', { name: 'Ajouter un tuner' })).toHaveAttribute(
			'href',
			'#/dashboard/livetv/tuner'
		);

		expect(
			view.getByRole('heading', { level: 2, name: 'Fournisseurs de données de guides TV' })
		).toBeVisible();
		const provider = view.getByRole('link', { name: 'XMLTV /media/guide.xml' });
		expect(provider).toHaveAttribute(
			'href',
			'#/dashboard/livetv/guide?type=xmltv&id=provider-1'
		);
		expect(view.getByText('/media/guide.xml')).toBeVisible();
	});

	it('affiche un état vide explicite quand aucun tuner n’est configuré', async () => {
		install({ config: { TunerHosts: [], ListingProviders: [] } });
		const view = await renderPage();

		expect(await view.findByText('Aucun tuner configuré')).toBeVisible();
		expect(
			view.getByText(
				'Ajoutez un tuner pour recevoir des chaînes et les données du guide des programmes.'
			)
		).toBeVisible();
		expect(view.getByText('Aucun fournisseur de guide configuré')).toBeVisible();
		expect(view.getByRole('link', { name: 'Ajouter un tuner' })).toBeVisible();
	});

	it('propose les deux fournisseurs de guide dans le menu d’ajout', async () => {
		install();
		const view = await renderPage();

		const summary = await view.findByText('Ajouter un fournisseur');
		await fireEvent.click(summary);

		expect(view.getByRole('link', { name: 'Schedules Direct' })).toHaveAttribute(
			'href',
			'#/dashboard/livetv/guide?type=schedulesdirect'
		);
		expect(view.getByRole('link', { name: 'XMLTV' })).toHaveAttribute(
			'href',
			'#/dashboard/livetv/guide?type=xmltv'
		);
	});

	it('supprime un tuner après confirmation et recharge la liste', async () => {
		const state = install();
		const view = await renderPage();

		await view.findByRole('heading', { level: 3, name: 'Salon' });
		await fireEvent.click(view.getByRole('button', { name: 'Supprimer le tuner Salon' }));

		const dialog = view.getByRole('dialog', { name: "Supprimer l'appareil" });
		expect(within(dialog).getByText('Voulez-vous vraiment supprimer cet appareil ?')).toBeVisible();
		await fireEvent.click(within(dialog).getByRole('button', { name: 'Supprimer' }));

		await waitFor(() => expect(state.deletes).toEqual([['tuner-1']]));
		await waitFor(() => expect(view.getByText('Aucun tuner configuré')).toBeVisible());
	});

	it('supprime un fournisseur de guide après confirmation', async () => {
		const state = install();
		const view = await renderPage();

		await view.findByRole('link', { name: 'XMLTV /media/guide.xml' });
		await fireEvent.click(view.getByRole('button', { name: 'Supprimer le fournisseur XMLTV' }));

		const dialog = view.getByRole('dialog', { name: 'Supprimer le fournisseur' });
		await fireEvent.click(within(dialog).getByRole('button', { name: 'Supprimer' }));

		await waitFor(() => expect(state.deletes).toEqual([['provider-1']]));
		await waitFor(() =>
			expect(view.getByText('Aucun fournisseur de guide configuré')).toBeVisible()
		);
	});

	it('démarre le rafraîchissement du guide et affiche la progression', async () => {
		const state = install();
		const view = await renderPage();

		const button = await view.findByRole('button', { name: 'Actualiser les données du guide' });
		await fireEvent.click(button);

		await waitFor(() => expect(state.starts).toEqual(['task-guide']));
		expect(await view.findByRole('progressbar')).toBeVisible();
	});

	it('désactive le rafraîchissement quand la tâche tourne déjà', async () => {
		install({ running: true });
		const view = await renderPage();

		const button = await view.findByRole('button', { name: 'Actualiser les données du guide' });
		expect(button).toBeDisabled();
		expect(view.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '45');
	});

	it('mappe une chaîne du tuner vers une chaîne du guide', async () => {
		const state = install();
		const view = await renderPage();

		await view.findByRole('link', { name: 'XMLTV /media/guide.xml' });
		await fireEvent.click(view.getByRole('button', { name: 'Mapper les chaînes de XMLTV' }));

		const dialog = await view.findByRole('dialog', { name: 'Carte des chaînes' });
		expect(await within(dialog).findByText('La Une')).toBeVisible();
		expect(await within(dialog).findByText('La Deux')).toBeVisible();

		const select = await within(dialog).findByRole('combobox', { name: 'Chaîne du guide — La Une' });
		await fireEvent.change(select, { target: { value: 'provider-ch-1' } });

		await waitFor(() => expect(state.mappings).toHaveLength(1));
		expect(state.mappings[0]).toEqual({
			ProviderId: 'provider-1',
			TunerChannelId: 'tuner-ch-1',
			ProviderChannelId: 'provider-ch-1'
		});
	});
});
