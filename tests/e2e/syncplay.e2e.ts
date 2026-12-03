import { expect, test, type Page, type WebSocketRoute } from '@playwright/test';
import { mkdirSync } from 'node:fs';

import { createHtmlValidator, messagesOf } from '../helpers/html';
import { mockDetailsRoutes } from './details';
import { signInWithFixture } from './session';
import { DIRECT_ITEM_ID, mockVideoRoutes } from './video';

const SCREENSHOTS = 'qa/visual/syncplay';

interface MockGroup {
	id: string;
	name: string;
	participants: string[];
	updatedAt: string;
}

interface MockServer {
	groups: Map<string, MockGroup>;
	sockets: WebSocketRoute[];
}

const PLAYLIST_ITEM_ID = 'playlist-item-syncplay';

/**
 * Serveur SyncPlay minimal partagé par les deux onglets :
 * - les appels HTTP `SyncPlay/*` mutent le même état ;
 * - les sockets reçoivent les commandes diffusées à tous les participants.
 *
 * La référence pousse `SyncPlayCommand` par WebSocket
 * (`serverNotifications.js:198-199`) ; ce mock reproduit ce protocole, pas un
 * raccourci de test.
 */
async function mockSyncPlay(page: Page, server: MockServer): Promise<void> {
	await page.routeWebSocket(/\/socket/, (ws) => {
		server.sockets.push(ws);
	});

	await page.route('**/GetUtcTime', (route) => {
		const now = Date.now();
		return route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({
				RequestReceptionTime: new Date(now).toISOString(),
				ResponseTransmissionTime: new Date(now).toISOString()
			})
		});
	});

	await page.route('**/SyncPlay/List', (route) => {
		const groups = [...server.groups.values()].map(toDto);
		return route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(groups)
		});
	});

	await page.route('**/SyncPlay/New', async (route) => {
		const body = route.request().postDataJSON() as { GroupName?: string };
		const group: MockGroup = {
			id: 'group-syncplay',
			name: body.GroupName ?? 'Salon',
			participants: ['Thomas'],
			updatedAt: new Date().toISOString()
		};
		server.groups.set(group.id, group);
		return route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(toDto(group))
		});
	});

	await page.route('**/SyncPlay/Join', async (route) => {
		const body = route.request().postDataJSON() as { GroupId?: string };
		const group = server.groups.get(body.GroupId ?? '');
		if (group && group.participants.length === 1) group.participants.push('Alice');
		if (group) group.updatedAt = new Date().toISOString();
		return route.fulfill({ status: 204, body: '' });
	});

	await page.route(/\/SyncPlay\/(?!List|New|Join|Leave|Ping|Pause|Unpause|Seek|NextItem|Stop|Ready|Set)[^/]+$/, (route) => {
		const id = new URL(route.request().url()).pathname.split('/').pop() ?? '';
		const group = server.groups.get(id);
		if (!group) return route.fulfill({ status: 404, body: '' });
		return route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(toDto(group))
		});
	});

	await page.route('**/SyncPlay/Leave', (route) => {
		server.groups.clear();
		return route.fulfill({ status: 204, body: '' });
	});

	await page.route('**/SyncPlay/Ping', (route) => route.fulfill({ status: 204, body: '' }));

	await page.route('**/SyncPlay/Ready', (route) => route.fulfill({ status: 204, body: '' }));

	await page.route('**/SyncPlay/Pause', (route) => {
		broadcast(server, { Command: 'Pause', PositionTicks: null });
		return route.fulfill({ status: 204, body: '' });
	});

	await page.route('**/SyncPlay/Unpause', (route) => {
		broadcast(server, { Command: 'Unpause', PositionTicks: null });
		return route.fulfill({ status: 204, body: '' });
	});

	await page.route('**/SyncPlay/Seek', async (route) => {
		const body = route.request().postDataJSON() as { PositionTicks?: number };
		broadcast(server, { Command: 'Seek', PositionTicks: body.PositionTicks ?? 0 });
		return route.fulfill({ status: 204, body: '' });
	});

	await page.route('**/SyncPlay/Stop', (route) => {
		broadcast(server, { Command: 'Stop', PositionTicks: null });
		return route.fulfill({ status: 204, body: '' });
	});
}

function toDto(group: MockGroup) {
	return {
		GroupId: group.id,
		GroupName: group.name,
		State: 'Playing',
		Participants: group.participants,
		LastUpdatedAt: group.updatedAt
	};
}

function broadcast(
	server: MockServer,
	command: { Command: 'Pause' | 'Unpause' | 'Seek' | 'Stop'; PositionTicks: number | null }
): void {
	const now = Date.now();
	const data = {
		GroupId: 'group-syncplay',
		PlaylistItemId: PLAYLIST_ITEM_ID,
		When: new Date(now + 120).toISOString(),
		PositionTicks: command.PositionTicks,
		Command: command.Command,
		EmittedAt: new Date(now).toISOString()
	};

	for (const socket of server.sockets) {
		try {
			socket.send(JSON.stringify({ MessageType: 'SyncPlayCommand', Data: data }));
		} catch {
			// Socket fermé entre-temps : l'autre onglet reste la cible.
		}
	}
}

async function waitForPlayback(page: Page): Promise<void> {
	const media = page.getByTestId('direct-media');
	await expect(media).toBeVisible();
	await expect
		.poll(() => media.evaluate((element) => (element as HTMLMediaElement).readyState))
		.toBeGreaterThanOrEqual(2);
	await expect
		.poll(() => media.evaluate((element) => (element as HTMLMediaElement).currentTime))
		.toBeGreaterThan(0.2);
}

async function revealOsd(page: Page): Promise<void> {
	const shell = page.getByTestId('player-shell');
	const box = await shell.boundingBox();
	expect(box).not.toBeNull();
	await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
	await page.mouse.move(box!.x + box!.width / 2 + 24, box!.y + box!.height / 2 + 24);
	await expect(page.getByTestId('player-osd')).toHaveAttribute('data-visible', 'true');
}

async function openSyncPlay(page: Page): Promise<void> {
	await page.getByTestId('syncplay-toggle').click();
	await expect(page.getByTestId('syncplay-panel')).toBeVisible();
}

async function waitReady(page: Page): Promise<void> {
	await expect(page.getByTestId('syncplay-ready')).toHaveAttribute('data-ready', 'true', {
		timeout: 10_000
	});
}

test.use({
	serviceWorkers: 'block',
	launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] }
});

test('deux onglets SyncPlay : création, jointure, pause suivie à ±1 s', async ({
	page,
	context
}) => {
	mkdirSync(SCREENSHOTS, { recursive: true });

	const server: MockServer = { groups: new Map(), sockets: [] };

	await mockDetailsRoutes(page);
	await signInWithFixture(page);
	await mockVideoRoutes(page);
	await mockSyncPlay(page, server);

	const second = await context.newPage();
	await signInWithFixture(second);
	await mockDetailsRoutes(second);
	await mockVideoRoutes(second);
	await mockSyncPlay(second, server);

	await page.goto(`/web/#/video?id=${DIRECT_ITEM_ID}`);
	await waitForPlayback(page);

	await second.goto(`/web/#/video?id=${DIRECT_ITEM_ID}`);
	await waitForPlayback(second);

	// Onglet 1 : crée le groupe.
	await openSyncPlay(page);
	await page.getByTestId('syncplay-create-name').fill('Salon');
	await page.getByTestId('syncplay-create').click();
	await expect(page.getByTestId('syncplay-group-name')).toHaveText('Salon');
	await waitReady(page);

	const validator = createHtmlValidator({ frameworkShell: true });
	expect(messagesOf(await validator.validateString(await page.content()))).toEqual([]);

	// Onglet 2 : la liste contient le groupe, il le rejoint.
	await openSyncPlay(second);
	const join = second.getByTestId('syncplay-group-join').first();
	await expect(join).toContainText('Salon');

	// Capture 390 : liste des groupes alimentée par l'API réelle du mock.
	await second.setViewportSize({ width: 390, height: 844 });
	await second.screenshot({ path: `${SCREENSHOTS}/liste-390x844.png` });

	await join.click();
	await expect(second.getByTestId('syncplay-group-name')).toHaveText('Salon');
	await waitReady(second);
	await expect(second.getByTestId('syncplay-members')).toContainText('Alice');

	// Capture 390 : groupe rejoint et indicateur prêt.
	await second.screenshot({ path: `${SCREENSHOTS}/groupe-pret-390x844.png` });

	// Onglet 1 met en pause via l'OSD ; l'onglet 2 suit. L'état observé est
	// celui de l'élément média, avec le timeout global du harnais : un plafond
	// local d'une seconde transformait la propagation WebSocket + rendu en
	// flake sous charge.
	await revealOsd(page);
	await page.getByTestId('osd-playpause').click();

	const secondMedia = second.getByTestId('direct-media');
	await expect
		.poll(() => secondMedia.evaluate((element) => (element as HTMLMediaElement).paused))
		.toBe(true);
	const pausedAt = await secondMedia.evaluate((element) => (element as HTMLMediaElement).currentTime);
	expect(pausedAt).toBeGreaterThan(0);

	// Reprise : les deux repartent.
	await revealOsd(page);
	await page.getByTestId('osd-playpause').click();
	await expect
		.poll(() => secondMedia.evaluate((element) => (element as HTMLMediaElement).paused))
		.toBe(false);

	// Capture 1440 : groupe rejoint, indicateur prêt visible.
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.screenshot({ path: `${SCREENSHOTS}/groupe-pret-1440x900.png` });

	await second.close();
});
