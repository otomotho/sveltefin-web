import { describe, expect, it } from 'bun:test';
import { fireEvent, waitFor } from '@testing-library/svelte';
import { http, HttpResponse } from 'msw';

import { createJellyfinApiClient, type BaseItemDto } from '../../src/lib/api/index.js';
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
		ChannelNumber: '101',
		Overview: 'La chaîne du cluster.'
	});
}

function programs(): BaseItemDto[] {
	return [
		makeItem({
			Id: 'program-current',
			Name: 'Le journal',
			Type: 'LiveTvProgram',
			ChannelId: 'channel-1',
			StartDate: localDate(20, 0).toISOString(),
			EndDate: localDate(21, 0).toISOString(),
			Overview: 'Toute l’actualité du homelab.'
		}),
		makeItem({
			Id: 'program-next',
			Name: 'Film du soir',
			Type: 'LiveTvProgram',
			ChannelId: 'channel-1',
			StartDate: localDate(21, 0).toISOString(),
			EndDate: localDate(22, 30).toISOString(),
			Overview: 'Un film pour la soirée.'
		})
	];
}

function installHandlers(items: BaseItemDto[] = [channel()]) {
	server.use(
		http.get(`${JELLYFIN_ORIGIN}/LiveTv/GuideInfo`, () =>
			HttpResponse.json({
				StartDate: localDate(0, 0).toISOString(),
				EndDate: new Date(localDate(0, 0).getTime() + 7 * DAY_MS).toISOString()
			})
		),
		http.get(`${JELLYFIN_ORIGIN}/LiveTv/Channels`, () =>
			HttpResponse.json({
				Items: items,
				TotalRecordCount: items.length,
				StartIndex: 0
			})
		),
		http.get(`${JELLYFIN_ORIGIN}/LiveTv/Programs/Recommended`, () =>
			HttpResponse.json({ Items: [], TotalRecordCount: 0, StartIndex: 0 })
		),
		http.get(`${JELLYFIN_ORIGIN}/LiveTv/Programs`, () =>
			HttpResponse.json({
				Items: programs(),
				TotalRecordCount: 2,
				StartIndex: 0
			})
		),
		// Le panneau programme recharge la fiche (`GET /LiveTv/Programs/{id}`) pour
		// connaître `TimerId` / `SeriesTimerId` avant d'afficher les actions DVR.
		http.get(`${JELLYFIN_ORIGIN}/LiveTv/Programs/:programId`, ({ params }) => {
			const found = programs().find((item) => item.Id === params.programId);
			return found
				? HttpResponse.json(found)
				: HttpResponse.json({ message: 'introuvable' }, { status: 404 });
		})
	);
}

async function renderPage(initialTab: 'channels' | 'guide' = 'channels') {
	return renderWithProviders(LiveTvPage, {
		props: { client: createClient(), userId: USER_ID, now: () => NOW, initialTab }
	});
}

describe('page Live TV', () => {
	it('affiche l’état vide explicite quand le serveur n’a aucune chaîne', async () => {
		installHandlers([]);
		const view = await renderPage();

		expect(await view.findByText('Aucune chaîne configurée')).toBeTruthy();
		expect(
			view.getByText('Ce serveur n’a pas de tuner Live TV configuré.')
		).toBeTruthy();
		expect(view.queryByTestId('livetv-channel')).toBeNull();
	});

	it('liste les chaînes avec le programme en cours et le suivant', async () => {
		installHandlers();
		const view = await renderPage('channels');

		const card = await view.findByTestId('livetv-channel');
		// Les programmes arrivent après les chaînes (requêtes parallèles).
		await view.findByText('Le journal');
		expect(card.textContent).toContain('Beer Lover TV');
		expect(card.textContent).toContain('101');
		expect(card.textContent).toContain('Le journal');
		expect(card.textContent).toContain('En direct');
		expect(card.textContent).toContain('À suivre');
		expect(card.textContent).toContain('Film du soir');
		expect(card.getAttribute('href')).toBe('#/video?id=channel-1');
	});

	it('affiche une chaîne sans programme sans erreur technique', async () => {
		installHandlers();
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/LiveTv/Programs`, () =>
				HttpResponse.json({ Items: [], TotalRecordCount: 0, StartIndex: 0 })
			)
		);
		const view = await renderPage('channels');

		const card = await view.findByTestId('livetv-channel');
		expect(card.textContent).toContain('Beer Lover TV');
		expect(card.textContent).toContain('Aucune information de programme');
		expect(card.textContent).not.toContain('À suivre');
		expect(view.queryByRole('alert')).toBeNull();
	});

	it('affiche la grille du guide et ouvre le détail d’un programme', async () => {
		installHandlers();
		const view = await renderPage('guide');

		const cells = await view.findAllByTestId('livetv-program');
		expect(cells).toHaveLength(2);
		expect(cells[0]!.textContent).toContain('Le journal');
		expect(cells[1]!.textContent).toContain('Film du soir');

		await fireEvent.click(cells[0]!);

		const detail = await view.findByTestId('livetv-program-detail');
		expect(detail.textContent).toContain('Le journal');
		expect(detail.textContent).toContain('Toute l’actualité du homelab.');
		const play = view.getByRole('link', { name: 'Lire' });
		expect(play.getAttribute('href')).toBe('#/video?id=channel-1');
	});

	it('navigue au clavier entre les programmes d’une chaîne', async () => {
		installHandlers();
		const view = await renderPage('guide');

		const cells = await view.findAllByTestId('livetv-program');
		cells[0]!.focus();
		await fireEvent.keyDown(cells[0]!, { key: 'ArrowRight' });

		await waitFor(() => expect(document.activeElement).toBe(cells[1]));
	});

	it('bascule entre la liste des chaînes et le guide', async () => {
		installHandlers();
		const view = await renderPage('channels');

		await view.findByTestId('livetv-channel');
		await fireEvent.click(view.getByRole('tab', { name: 'Guide' }));

		expect(await view.findByTestId('livetv-guide')).toBeTruthy();
	});
});
