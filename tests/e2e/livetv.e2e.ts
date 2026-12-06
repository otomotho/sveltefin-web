import { expect, test } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { createHtmlValidator, messagesOf } from '../helpers/html';
import { signInWithFixture } from './session';

// Le port suit `PLAYWRIGHT_PORT` (et `E2E_ORIGIN` pour la session) : plusieurs
// worktrees tournent en parallèle, et les routes interceptées doivent viser la
// même origine que le serveur statique.
const ORIGIN = process.env.E2E_ORIGIN ?? `http://127.0.0.1:${process.env.PLAYWRIGHT_PORT ?? 4173}`;
const SCREENSHOTS = 'qa/visual/livetv';
const QA_ORIGIN = process.env.LIVETV_QA_ORIGIN?.replace(/\/+$/, '');
const QA_IDS = process.env.LIVETV_QA_IDS ?? 'qa/ids.json';

const DAY_MS = 86_400_000;

test.use({ serviceWorkers: 'block' });

test.beforeEach(async ({ page }) => {
	await signInWithFixture(page);
	mkdirSync(SCREENSHOTS, { recursive: true });
});

function watchConsole(page: import('@playwright/test').Page) {
	const consoleErrors: string[] = [];
	const pageErrors: string[] = [];
	const externalRequests: string[] = [];

	page.on('console', (message) => {
		if (message.type() === 'error') consoleErrors.push(message.text());
	});
	page.on('pageerror', (error) => pageErrors.push(error.message));
	page.on('request', (request) => {
		const url = request.url();
		if (!url.startsWith(`${ORIGIN}/`) && !url.startsWith(`${QA_ORIGIN ?? '---'}/`)) {
			externalRequests.push(url);
		}
	});

	return { consoleErrors, pageErrors, externalRequests };
}

async function expectValidHtml(page: import('@playwright/test').Page): Promise<void> {
	const report = await createHtmlValidator({ frameworkShell: true }).validateString(
		await page.content()
	);
	expect(messagesOf(report)).toEqual([]);
	expect(report.valid).toBe(true);
}

/** GuideInfo local, autour de l'instant du test. */
function guideInfoBody(): string {
	const start = new Date();
	start.setHours(0, 0, 0, 0);
	return JSON.stringify({
		StartDate: start.toISOString(),
		EndDate: new Date(start.getTime() + 7 * DAY_MS).toISOString()
	});
}

function channel(id: string, name: string, number: string) {
	return {
		Id: id,
		Name: name,
		ServerId: 'qa',
		Type: 'TvChannel',
		MediaType: 'Video',
		ChannelNumber: number,
		IsFolder: false
	};
}

/** Deux programmes par chaîne, calés sur le créneau de 30 minutes courant. */
function programItems() {
	const now = new Date();
	now.setMinutes(now.getMinutes() - (now.getMinutes() % 30), 0, 0);
	const currentStart = now.getTime();
	const nextStart = currentStart + 30 * 60_000;

	const program = (id: string, channelId: string, name: string, start: number, end: number) => ({
		Id: id,
		Name: name,
		ServerId: 'qa',
		Type: 'LiveTvProgram',
		ChannelId: channelId,
		StartDate: new Date(start).toISOString(),
		EndDate: new Date(end).toISOString(),
		Overview: `Résumé de ${name}.`
	});

	return [
		program('p-1', 'channel-1', 'Au cœur du cluster', currentStart, nextStart),
		program('p-2', 'channel-1', 'Nuit de maintenance', nextStart, nextStart + 3_600_000),
		program('p-3', 'channel-2', 'Le journal du homelab', currentStart, nextStart),
		program('p-4', 'channel-2', 'Film du soir', nextStart, nextStart + 7_200_000)
	];
}

function itemsBody(items: readonly unknown[]): string {
	return JSON.stringify({ Items: items, TotalRecordCount: items.length, StartIndex: 0 });
}

async function mockPopulatedLiveTv(page: import('@playwright/test').Page): Promise<void> {
	await page.route(`${ORIGIN}/LiveTv/GuideInfo**`, (route) =>
		route.fulfill({ status: 200, contentType: 'application/json', body: guideInfoBody() })
	);
	await page.route(`${ORIGIN}/LiveTv/Channels**`, (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({
				Items: [
					channel('channel-1', 'Beer Lover TV', '101'),
					channel('channel-2', 'Cluster News', '102')
				],
				TotalRecordCount: 2,
				StartIndex: 0
			})
		})
	);
	// Sections à venir : la grille du guide garde tous les programmes ; les
	// filtres de section ne renvoient que ce qu'un XMLTV « séries » fournirait.
	await page.route(`${ORIGIN}/LiveTv/Programs**`, (route) => {
		const url = new URL(route.request().url());
		// `GET /LiveTv/Programs/{id}` : la fiche que le panneau recharge pour
		// connaître `TimerId` / `SeriesTimerId` (#219). Sans cette branche, le
		// panneau recevrait une liste au lieu d'un programme.
		const single = /^\/LiveTv\/Programs\/([^/]+)$/.exec(url.pathname);
		if (single && single[1] !== 'Recommended' && single[1] !== 'Defaults') {
			const found = programItems().find((item) => item.Id === single[1]);
			return route.fulfill({
				status: found ? 200 : 404,
				contentType: 'application/json',
				body: JSON.stringify(found ?? { message: 'introuvable' })
			});
		}

		const query = url.searchParams;
		let items = programItems();
		if (query.get('isSeries') === 'true') {
			items = items.filter((item) => item.Id !== 'p-4');
		} else if (query.get('hasAired') === 'false') {
			items = [];
		}
		return route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: itemsBody(items)
		});
	});
	// Enregistré en dernier : Playwright fait gagner la route la plus récente
	// quand plusieurs motifs correspondent (`/LiveTv/Programs**` matche aussi
	// `/LiveTv/Programs/Recommended`).
	await page.route(`${ORIGIN}/LiveTv/Programs/Recommended**`, (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: itemsBody(programItems().filter((item) => item.Id === 'p-1' || item.Id === 'p-3'))
		})
	);
}

test('serveur sans tuner : état vide explicite, aucune requête de programmes', async ({ page }) => {
	let programRequests = 0;
	page.on('request', (request) => {
		if (new URL(request.url()).pathname === '/LiveTv/Programs') programRequests += 1;
	});

	await page.route(`${ORIGIN}/LiveTv/GuideInfo**`, (route) =>
		route.fulfill({ status: 200, contentType: 'application/json', body: guideInfoBody() })
	);
	await page.route(`${ORIGIN}/LiveTv/Channels**`, (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({ Items: [], TotalRecordCount: 0, StartIndex: 0 })
		})
	);

	const { consoleErrors, pageErrors, externalRequests } = watchConsole(page);

	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto('/web/#/livetv');
	await expect(page.getByText('Aucune chaîne configurée')).toBeVisible();

	await page.screenshot({ path: join(SCREENSHOTS, 'vide-1440x900.png') });
	await page.setViewportSize({ width: 390, height: 844 });
	await page.screenshot({ path: join(SCREENSHOTS, 'vide-390x844.png') });

	await page.waitForTimeout(1_500);
	expect(programRequests).toBe(0);
	await expectValidHtml(page);

	expect(consoleErrors).toEqual([]);
	expect(pageErrors).toEqual([]);
	expect(externalRequests).toEqual([]);
});

test('programmes, chaînes et guide peuplés (stubs Live TV interceptés)', async ({ page }) => {
	await mockPopulatedLiveTv(page);
	const { consoleErrors, pageErrors, externalRequests } = watchConsole(page);

	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto('/web/#/livetv');

	// Onglet par défaut : les sections de la référence, pas la liste des chaînes.
	await expect(page.getByRole('tab', { name: 'Programmes' })).toHaveAttribute(
		'aria-selected',
		'true'
	);
	const onNow = page.getByTestId('livetv-section-onnow');
	await expect(onNow.getByRole('heading', { name: 'En ce moment' })).toBeVisible();
	await expect(onNow).toContainText('Au cœur du cluster');
	await page.screenshot({ path: join(SCREENSHOTS, 'programmes-1440x900.png') });

	await page.setViewportSize({ width: 390, height: 844 });
	await page.screenshot({ path: join(SCREENSHOTS, 'programmes-390x844.png') });

	await page.setViewportSize({ width: 1440, height: 900 });
	await page.getByRole('tab', { name: 'Chaînes' }).click();

	const channels = page.getByTestId('livetv-channel');
	await expect(channels).toHaveCount(2);
	await expect(channels.first()).toContainText('Beer Lover TV');
	await expect(channels.first()).toContainText('Au cœur du cluster');
	await expect(channels.first()).toContainText('Nuit de maintenance');
	await expect(channels.first().locator('.current-name')).toHaveAttribute(
		'title',
		'Au cœur du cluster'
	);
	await page.screenshot({ path: join(SCREENSHOTS, 'chaines-1440x900.png') });

	await page.setViewportSize({ width: 390, height: 844 });
	await page.screenshot({ path: join(SCREENSHOTS, 'chaines-390x844.png') });

	await page.setViewportSize({ width: 1440, height: 900 });
	await page.getByRole('tab', { name: 'Guide' }).click();
	await expect(page.getByTestId('livetv-guide')).toBeVisible();
	await expect(page.getByTestId('livetv-program').first()).toContainText('Au cœur du cluster');
	await expect(page.locator('.now-line').first()).toBeAttached();
	// Le trait reste derrière les programmes : jamais de titre barré.
	expect(
		await page.locator('.now-line').first().evaluate((element) => getComputedStyle(element).zIndex)
	).toBe('0');
	expect(
		await page
			.getByTestId('livetv-program')
			.first()
			.evaluate((element) => getComputedStyle(element).zIndex)
	).toBe('1');
	await page.screenshot({ path: join(SCREENSHOTS, 'guide-1440x900.png') });

	// Le fondu de fin signale la grille scrollable, puis disparaît au bout.
	const frame = page.locator('.guide-scroll-frame');
	await expect(frame).not.toHaveClass(/at-end/);
	await page.locator('.guide-scroll').evaluate((element) => {
		element.scrollLeft = element.scrollWidth;
		element.dispatchEvent(new Event('scroll'));
	});
	await expect(frame).toHaveClass(/at-end/);
	await page.locator('.guide-scroll').evaluate((element) => {
		element.scrollLeft = 0;
		element.dispatchEvent(new Event('scroll'));
	});

	await page.setViewportSize({ width: 390, height: 844 });
	await page.getByTestId('livetv-program').first().click();
	await expect(page.getByTestId('livetv-program-detail')).toBeVisible();
	await page.screenshot({ path: join(SCREENSHOTS, 'guide-390x844.png') });

	await expectValidHtml(page);
	expect(consoleErrors).toEqual([]);
	expect(pageErrors).toEqual([]);
	expect(externalRequests).toEqual([]);
});

test('serveur QA réel sans tuner : état vide, aucune boucle', async ({ page, request }) => {
	test.skip(!QA_ORIGIN, 'LIVETV_QA_ORIGIN absent : lance la stack QA pour ce test « réel ».');

	const ids = JSON.parse(readFileSync(QA_IDS, 'utf8')) as {
		server: { id: string; name: string };
		users: { admin: { id: string; name: string; password: string } };
	};

	const auth = await request.post(`${QA_ORIGIN}/Users/AuthenticateByName`, {
		headers: {
			'Content-Type': 'application/json',
			Authorization:
				'MediaBrowser Client="sveltefin-e2e", Device="Playwright", DeviceId="sveltefin-livetv-e2e", Version="1.0.0"'
		},
		data: { Username: ids.users.admin.name, Pw: ids.users.admin.password }
	});
	expect(auth.ok()).toBe(true);
	const { AccessToken } = (await auth.json()) as { AccessToken: string };

	await page.addInitScript(
		({ serverId, userId, origin, token, serverName }) => {
			localStorage.setItem(
				'jellyfin_credentials',
				JSON.stringify({
					Servers: [
						{
							Id: serverId,
							Name: serverName,
							ManualAddress: origin,
							LastConnectionMode: 2,
							DateLastAccessed: 1,
							AccessToken: token,
							UserId: userId
						}
					]
				})
			);
		},
		{
			serverId: ids.server.id,
			userId: ids.users.admin.id,
			serverName: ids.server.name,
			origin: QA_ORIGIN,
			token: AccessToken
		}
	);

	let programRequests = 0;
	page.on('request', (requestEvent) => {
		if (new URL(requestEvent.url()).pathname === '/LiveTv/Programs') programRequests += 1;
	});

	const { consoleErrors, pageErrors } = watchConsole(page);

	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto('/web/#/livetv');
	await expect(page.getByText('Aucune chaîne configurée')).toBeVisible();

	await page.screenshot({ path: join(SCREENSHOTS, 'vide-reel-1440x900.png') });
	await page.setViewportSize({ width: 390, height: 844 });
	await page.screenshot({ path: join(SCREENSHOTS, 'vide-reel-390x844.png') });

	await page.waitForTimeout(2_000);
	expect(programRequests).toBe(0);
	expect(consoleErrors).toEqual([]);
	expect(pageErrors).toEqual([]);
});

/** Enregistrements DVR : un en cours (`Status=InProgress`) et un terminé. */
function recordingItems() {
	const start = new Date(Date.now() - 3_600_000);
	const end = new Date();
	const recording = (
		id: string,
		name: string,
		status: string,
		startDate: Date,
		endDate: Date
	) => ({
		Id: id,
		Name: name,
		ServerId: 'qa',
		Type: 'Recording',
		ChannelName: 'Beer Lover TV',
		Status: status,
		CanDelete: true,
		StartDate: startDate.toISOString(),
		EndDate: endDate.toISOString()
	});

	return [
		recording('rec-active', 'Nuit de maintenance', 'InProgress', start, end),
		recording(
			'rec-done',
			'Film du soir',
			'Completed',
			new Date(start.getTime() - 3 * 3_600_000),
			new Date(start.getTime() - 2 * 3_600_000)
		)
	];
}

function timerItems() {
	const start = new Date(Date.now() + 3_600_000);
	const end = new Date(Date.now() + 2 * 3_600_000);
	return [
		{
			Id: 'timer-1',
			Name: 'Au cœur du cluster',
			ServerId: 'qa',
			Type: 'Timer',
			ChannelId: 'channel-1',
			ChannelName: 'Beer Lover TV',
			StartDate: start.toISOString(),
			EndDate: end.toISOString()
		}
	];
}

function seriesItems() {
	const start = new Date(Date.now() + 3_600_000);
	const end = new Date(Date.now() + 2 * 3_600_000);
	return [
		{
			Id: 'series-1',
			Name: 'Signal perdu',
			ServerId: 'qa',
			Type: 'SeriesTimer',
			ChannelId: 'channel-1',
			ChannelName: 'Beer Lover TV',
			StartDate: start.toISOString(),
			EndDate: end.toISOString(),
			RecordAnyTime: false,
			RecordAnyChannel: false,
			Days: ['Monday']
		}
	];
}

async function mockDvrTabs(page: import('@playwright/test').Page): Promise<void> {
	await page.route(`${ORIGIN}/LiveTv/GuideInfo**`, (route) =>
		route.fulfill({ status: 200, contentType: 'application/json', body: guideInfoBody() })
	);
	await page.route(`${ORIGIN}/LiveTv/Channels**`, (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({
				Items: [channel('channel-1', 'Beer Lover TV', '101')],
				TotalRecordCount: 1,
				StartIndex: 0
			})
		})
	);
	await page.route(`${ORIGIN}/LiveTv/Programs**`, (route) => {
		const url = new URL(route.request().url());
		const single = /^\/LiveTv\/Programs\/([^/]+)$/.exec(url.pathname);
		if (single && single[1] !== 'Recommended') {
			const found = programItems().find((item) => item.Id === single[1]);
			return route.fulfill({
				status: found ? 200 : 404,
				contentType: 'application/json',
				body: JSON.stringify(found ?? { message: 'introuvable' })
			});
		}

		const items = url.searchParams.get('hasAired') === 'false' ? [] : programItems();
		return route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: itemsBody(items)
		});
	});
	// Spécifiques en dernier : Playwright fait gagner la route la plus récente.
	await page.route(`${ORIGIN}/LiveTv/Programs/Recommended**`, (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: itemsBody([])
		})
	);
	await page.route(`${ORIGIN}/LiveTv/Recordings**`, (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: itemsBody(recordingItems())
		})
	);
	await page.route(`${ORIGIN}/LiveTv/Timers**`, (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: itemsBody(timerItems())
		})
	);
	await page.route(`${ORIGIN}/LiveTv/SeriesTimers**`, (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: itemsBody(seriesItems())
		})
	);
}

test('onglets DVR : enregistrements, programmations et séries (?tab=3|4|5)', async ({ page }) => {
	await mockDvrTabs(page);
	const { consoleErrors, pageErrors, externalRequests } = watchConsole(page);

	// Enregistrements (index 3 de la référence).
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto('/web/#/livetv?tab=3');
	await expect(page.getByRole('tab', { name: 'Enregistrements' })).toHaveAttribute(
		'aria-selected',
		'true'
	);
	await expect(page.getByTestId('livetv-recording')).toHaveCount(2);
	await expect(page.getByTestId('livetv-recordings-active')).toContainText(
		'Nuit de maintenance'
	);
	await expect(page.getByTestId('livetv-recordings-completed')).toContainText('Film du soir');
	await page.screenshot({ path: join(SCREENSHOTS, 'enregistrements-1440x900.png') });

	await page.setViewportSize({ width: 390, height: 844 });
	await page.screenshot({ path: join(SCREENSHOTS, 'enregistrements-390x844.png') });

	// Programmations (index 4), atteint aussi par clic sur l'onglet.
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.getByRole('tab', { name: 'Programmation' }).click();
	await expect(page.getByTestId('livetv-timer')).toHaveCount(1);
	await expect(page.getByTestId('livetv-timer')).toContainText('Au cœur du cluster');
	await page.screenshot({ path: join(SCREENSHOTS, 'programmations-1440x900.png') });

	await page.setViewportSize({ width: 390, height: 844 });
	await page.screenshot({ path: join(SCREENSHOTS, 'programmations-390x844.png') });

	// Séries (index 5).
	await page.getByRole('tab', { name: 'Séries' }).click();
	await expect(page.getByTestId('livetv-series-timer')).toHaveCount(1);
	await expect(page.getByTestId('livetv-series-timer')).toContainText('Signal perdu');
	await page.screenshot({ path: join(SCREENSHOTS, 'series-390x844.png') });

	await page.setViewportSize({ width: 1440, height: 900 });
	await page.screenshot({ path: join(SCREENSHOTS, 'series-1440x900.png') });

	await expectValidHtml(page);
	expect(consoleErrors).toEqual([]);
	expect(pageErrors).toEqual([]);
	expect(externalRequests).toEqual([]);
});

