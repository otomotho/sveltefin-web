/**
 * Onglets DVR de `#/livetv` (#219) : Enregistrements, Programmations, Séries.
 *
 * Chaque onglet est exercé sur les trois états demandés — liste peuplée, liste
 * vide, action — et un scénario de bout en bout programme un enregistrement
 * depuis le panneau du guide puis le retrouve dans Programmations.
 *
 * Les requêtes reprennent celles de la référence (`livetvrecordings.js`,
 * `livetvschedule.js`, `livetvseriestimers.js`) ; les actions sont celles de
 * `recordinghelper.js` et `deleteHelper.js`.
 */
import { describe, expect, it } from 'bun:test';
import { fireEvent, waitFor } from '@testing-library/svelte';
import { http, HttpResponse } from 'msw';

import {
	createJellyfinApiClient,
	type BaseItemDto,
	type SeriesTimerInfoDto,
	type TimerInfoDto
} from '../../src/lib/api/index.js';
import LiveTvPage from '../../src/lib/livetv/LiveTvPage.svelte';
import { makeItem } from '../factories';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';
import { renderWithProviders } from '../helpers/render';

setupJellyfinApi();

const USER_ID = 'd0c5f3e7a1b24c6d8e0f2a4b6c8d0e1f';
const DAY_MS = 86_400_000;

function localDate(hours: number, minutes = 0, day = 3): Date {
	return new Date(2026, 11, day, hours, minutes, 0, 0);
}

const NOW = localDate(20, 15).getTime();

function createClient() {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'livetv-token',
		deviceInfo: { id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 }
	});
}

function channel(): BaseItemDto {
	return makeItem({
		Id: 'channel-1',
		Name: 'Beer Lover TV',
		Type: 'TvChannel',
		MediaType: 'Video',
		ChannelNumber: '101'
	});
}

function guideProgram(overrides: Record<string, unknown> = {}): BaseItemDto {
	return makeItem({
		Id: 'program-current',
		Name: 'Le journal',
		Type: 'LiveTvProgram',
		ChannelId: 'channel-1',
		ChannelName: 'Beer Lover TV',
		StartDate: localDate(20, 0).toISOString(),
		EndDate: localDate(21, 0).toISOString(),
		...overrides
	});
}

function recording(overrides: Record<string, unknown> = {}): BaseItemDto {
	return makeItem({
		Id: 'recording-1',
		Name: 'Nuit de maintenance',
		Type: 'Recording',
		ChannelName: 'Beer Lover TV',
		StartDate: localDate(19, 0).toISOString(),
		EndDate: localDate(20, 0).toISOString(),
		CanDelete: true,
		...overrides
	});
}

function timer(overrides: Partial<TimerInfoDto> = {}): TimerInfoDto {
	return {
		Id: 'timer-1',
		Name: 'Film du soir',
		ChannelId: 'channel-1',
		ChannelName: 'Beer Lover TV',
		StartDate: localDate(21, 0).toISOString(),
		EndDate: localDate(22, 30).toISOString(),
		...overrides
	};
}

function seriesTimer(overrides: Partial<SeriesTimerInfoDto> = {}): SeriesTimerInfoDto {
	return {
		Id: 'series-1',
		Name: 'Signal Lost',
		ChannelId: 'channel-1',
		ChannelName: 'Beer Lover TV',
		StartDate: localDate(21, 0).toISOString(),
		EndDate: localDate(22, 0).toISOString(),
		...overrides
	};
}

interface Installed {
	recordings: BaseItemDto[];
	timers: TimerInfoDto[];
	seriesTimers: SeriesTimerInfoDto[];
	postedTimers: unknown[];
	postedSeriesTimers: unknown[];
	deletedItems: string[];
	cancelledTimers: string[];
	cancelledSeriesTimers: string[];
	programs: BaseItemDto[];
}

function install(
	options: {
		recordings?: BaseItemDto[];
		timers?: TimerInfoDto[];
		seriesTimers?: SeriesTimerInfoDto[];
		programs?: BaseItemDto[];
	} = {}
): Installed {
	const state: Installed = {
		recordings: options.recordings ?? [],
		timers: options.timers ?? [],
		seriesTimers: options.seriesTimers ?? [],
		postedTimers: [],
		postedSeriesTimers: [],
		deletedItems: [],
		cancelledTimers: [],
		cancelledSeriesTimers: [],
		programs: options.programs ?? [guideProgram()]
	};

	server.use(
		http.get(`${JELLYFIN_ORIGIN}/LiveTv/GuideInfo`, () =>
			HttpResponse.json({
				StartDate: localDate(0, 0).toISOString(),
				EndDate: new Date(localDate(0, 0).getTime() + 7 * DAY_MS).toISOString()
			})
		),
		http.get(`${JELLYFIN_ORIGIN}/LiveTv/Channels`, () =>
			HttpResponse.json({ Items: [channel()], TotalRecordCount: 1, StartIndex: 0 })
		),
		http.get(`${JELLYFIN_ORIGIN}/LiveTv/Programs/Recommended`, () =>
			HttpResponse.json({ Items: [], TotalRecordCount: 0, StartIndex: 0 })
		),
		http.get(`${JELLYFIN_ORIGIN}/LiveTv/Programs/:programId`, ({ params }) => {
			const found = state.programs.find((item) => item.Id === params.programId);
			return found
				? HttpResponse.json(found)
				: HttpResponse.json({ message: 'introuvable' }, { status: 404 });
		}),
		http.get(`${JELLYFIN_ORIGIN}/LiveTv/Programs`, ({ request }) => {
			const query = new URL(request.url).searchParams;
			// Les sections d'accueil demandent `hasAired=false` : elles restent vides.
			const items = query.get('hasAired') === 'false' ? [] : state.programs;
			return HttpResponse.json({ Items: items, TotalRecordCount: items.length });
		}),
		http.get(`${JELLYFIN_ORIGIN}/LiveTv/Recordings`, () =>
			HttpResponse.json({
				Items: state.recordings,
				TotalRecordCount: state.recordings.length,
				StartIndex: 0
			})
		),
		http.get(`${JELLYFIN_ORIGIN}/LiveTv/Timers`, () =>
			HttpResponse.json({
				Items: state.timers,
				TotalRecordCount: state.timers.length,
				StartIndex: 0
			})
		),
		http.get(`${JELLYFIN_ORIGIN}/LiveTv/Timers/Defaults`, ({ request }) => {
			const programId = new URL(request.url).searchParams.get('programId') ?? '';
			const program = state.programs.find((item) => item.Id === programId);
			return HttpResponse.json({
				Id: null,
				ProgramId: programId,
				ChannelId: program?.ChannelId ?? 'channel-1',
				ChannelName: program?.ChannelName ?? 'Beer Lover TV',
				Name: program?.Name ?? 'Programme',
				StartDate: program?.StartDate,
				EndDate: program?.EndDate
			});
		}),
		http.delete(`${JELLYFIN_ORIGIN}/LiveTv/Timers/:timerId`, ({ params }) => {
			state.cancelledTimers.push(String(params.timerId));
			state.timers = state.timers.filter((item) => item.Id !== params.timerId);
			return new HttpResponse(null, { status: 204 });
		}),
		http.get(`${JELLYFIN_ORIGIN}/LiveTv/SeriesTimers`, () =>
			HttpResponse.json({
				Items: state.seriesTimers,
				TotalRecordCount: state.seriesTimers.length,
				StartIndex: 0
			})
		),
		http.delete(`${JELLYFIN_ORIGIN}/LiveTv/SeriesTimers/:timerId`, ({ params }) => {
			state.cancelledSeriesTimers.push(String(params.timerId));
			state.seriesTimers = state.seriesTimers.filter((item) => item.Id !== params.timerId);
			return new HttpResponse(null, { status: 204 });
		}),
		http.post(`${JELLYFIN_ORIGIN}/LiveTv/Timers`, async ({ request }) => {
			const body = (await request.json()) as TimerInfoDto;
			state.postedTimers.push(body);
			const created = { ...body, Id: 'timer-created' };
			state.timers = [...state.timers, created];
			// La fiche du programme reflète désormais le minuteur créé.
			state.programs = state.programs.map((item) =>
				item.Id === body.ProgramId
					? ({ ...item, TimerId: 'timer-created', Status: 'Scheduled' } as BaseItemDto)
					: item
			);
			return new HttpResponse(null, { status: 204 });
		}),
		http.post(`${JELLYFIN_ORIGIN}/LiveTv/SeriesTimers`, async ({ request }) => {
			state.postedSeriesTimers.push(await request.json());
			return new HttpResponse(null, { status: 204 });
		}),
		http.delete(`${JELLYFIN_ORIGIN}/Items/:itemId`, ({ params }) => {
			state.deletedItems.push(String(params.itemId));
			state.recordings = state.recordings.filter((item) => item.Id !== params.itemId);
			return new HttpResponse(null, { status: 204 });
		})
	);

	return state;
}

async function renderPage(initialTab: 'recordings' | 'schedule' | 'series' | 'guide') {
	return renderWithProviders(LiveTvPage, {
		props: { client: createClient(), userId: USER_ID, now: () => NOW, initialTab }
	});
}

async function confirmDialog(view: Awaited<ReturnType<typeof renderPage>>): Promise<void> {
	const dialog = await view.findByRole('alertdialog');
	await fireEvent.click(dialog.querySelector('[data-testid="confirm-delete"]') as HTMLElement);
}

describe('onglet Enregistrements', () => {
	it('liste les enregistrements en cours et terminés', async () => {
		install({
			recordings: [
				recording({ Id: 'rec-active', Name: 'En cours de capture', Status: 'InProgress' }),
				recording({ Id: 'rec-done', Name: 'Déjà terminé', Status: 'Completed' })
			]
		});
		const view = await renderPage('recordings');

		const active = await view.findByTestId('livetv-recordings-active');
		expect(active.textContent).toContain('Enregistrements actifs');
		expect(active.textContent).toContain('En cours de capture');

		const completed = view.getByTestId('livetv-recordings-completed');
		expect(completed.textContent).toContain('Enregistrements récemment ajoutés');
		expect(completed.textContent).toContain('Déjà terminé');

		const play = view.getAllByRole('link', { name: 'Lire' });
		expect(play[0]!.getAttribute('href')).toBe('#/video?id=rec-active');
	});

	it('affiche un état vide explicite, sans section nue', async () => {
		install();
		const view = await renderPage('recordings');

		expect(await view.findByText('Aucun enregistrement')).toBeTruthy();
		expect(view.queryByTestId('livetv-recordings-active')).toBeNull();
		expect(view.queryByTestId('livetv-recordings-completed')).toBeNull();
	});

	it('supprime un enregistrement après confirmation', async () => {
		const state = install({ recordings: [recording()] });
		const view = await renderPage('recordings');

		await view.findByText('Nuit de maintenance');
		await fireEvent.click(view.getByTestId('livetv-recording-delete'));

		const dialog = await view.findByRole('alertdialog');
		expect(dialog.textContent).toContain('Nuit de maintenance');

		await confirmDialog(view);

		await waitFor(() => expect(state.deletedItems).toEqual(['recording-1']));
		await waitFor(() => expect(view.queryByText('Nuit de maintenance')).toBeNull());
		expect(await view.findByText('Aucun enregistrement')).toBeTruthy();
	});
});

describe('onglet Programmations', () => {
	it('liste les minuteurs groupés par jour', async () => {
		install({ timers: [timer({ Id: 'timer-1', Name: 'Film du soir' })] });
		const view = await renderPage('schedule');

		const item = await view.findByTestId('livetv-timer');
		expect(item.textContent).toContain('Film du soir');
		expect(item.textContent).toContain('Beer Lover TV');
		expect(view.getByRole('heading', { level: 2 })).toBeTruthy();
	});

	it('affiche un état vide explicite', async () => {
		install();
		const view = await renderPage('schedule');

		expect(await view.findByText('Aucune programmation')).toBeTruthy();
		expect(view.queryByTestId('livetv-timer')).toBeNull();
	});

	it('annule un minuteur après confirmation', async () => {
		const state = install({ timers: [timer()] });
		const view = await renderPage('schedule');

		await view.findByText('Film du soir');
		await fireEvent.click(view.getByTestId('livetv-timer-cancel'));
		await confirmDialog(view);

		await waitFor(() => expect(state.cancelledTimers).toEqual(['timer-1']));
		expect(await view.findByText('Aucune programmation')).toBeTruthy();
	});
});

describe('onglet Séries', () => {
	it('liste les séries suivies avec leur chaîne', async () => {
		install({ seriesTimers: [seriesTimer()] });
		const view = await renderPage('series');

		const item = await view.findByTestId('livetv-series-timer');
		expect(item.textContent).toContain('Signal Lost');
		expect(item.textContent).toContain('Beer Lover TV');
	});

	it('affiche un état vide explicite', async () => {
		install();
		const view = await renderPage('series');

		expect(await view.findByText('Aucune série enregistrée')).toBeTruthy();
		expect(view.queryByTestId('livetv-series-timer')).toBeNull();
	});

	it('arrête une série suivie après confirmation', async () => {
		const state = install({ seriesTimers: [seriesTimer()] });
		const view = await renderPage('series');

		await view.findByText('Signal Lost');
		await fireEvent.click(view.getByTestId('livetv-series-cancel'));
		await confirmDialog(view);

		await waitFor(() => expect(state.cancelledSeriesTimers).toEqual(['series-1']));
		expect(await view.findByText('Aucune série enregistrée')).toBeTruthy();
	});
});

describe('programmer depuis le guide', () => {
	it('crée un minuteur qui apparaît dans Programmations', async () => {
		const state = install();
		const view = await renderPage('guide');

		const cell = await view.findByTestId('livetv-program');
		await fireEvent.click(cell);

		await view.findByTestId('livetv-program-detail');
		await fireEvent.click(await view.findByTestId('livetv-record-toggle'));

		await waitFor(() => expect(state.postedTimers).toHaveLength(1));
		expect((state.postedTimers[0] as { ProgramId?: string }).ProgramId).toBe('program-current');
		expect(await view.findByText('Enregistrement planifié.')).toBeTruthy();

		await fireEvent.click(view.getByRole('tab', { name: 'Programmation' }));

		const scheduled = await view.findByTestId('livetv-timer');
		expect(scheduled.textContent).toContain('Le journal');
	});
});
