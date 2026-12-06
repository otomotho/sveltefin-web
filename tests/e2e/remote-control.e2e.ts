import AxeBuilder from '@axe-core/playwright';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

import type { SessionInfoDto } from '@jellyfin/sdk/lib/generated-client/models';

import { signInWithFixture } from './session';
import { DIRECT_ITEM_ID, mockVideoRoutes } from './video';

const ORIGIN = process.env.E2E_ORIGIN ?? 'http://127.0.0.1:4173';
const SCREENSHOTS = join('qa', 'visual', 'remote');

const TV_SESSION_ID = 'session-tv';
const DESK_SESSION_ID = 'session-desktop';
/** `DeviceId` semé dans les deux contextes : sert aussi de filtre côté cible. */
const TV_DEVICE_ID = 'device-tv';
const PHONE_DEVICE_ID = 'device-phone';
const TICKS = 10_000_000;

/**
 * Faux serveur Jellyfin partagé par les deux contextes.
 *
 * Les POST interceptés mutent l'état des sessions **et** poussent le message
 * WebSocket que le vrai serveur enverrait à la session visée
 * (`/__e2e/socket/push`) : la TV le reçoit par son vrai canal et agit sur le
 * `<video>`. Chaque message porte le `DeviceId` de la cible, ce qui permet de
 * vérifier qu'une commande adressée à un autre appareil est ignorée.
 */
interface RemoteWorld {
	sessions: SessionInfoDto[];
	messages: Array<{ sessionId: string; header?: string; text: string }>;
	commands: Array<{ sessionId: string; name?: string; arguments?: Record<string, string> }>;
	playstates: Array<{ sessionId: string; command: string; ticks?: number }>;
}

function session(overrides: Partial<SessionInfoDto> = {}): SessionInfoDto {
	return {
		Id: TV_SESSION_ID,
		UserId: 'user-1',
		UserName: 'Thomas',
		DeviceId: TV_DEVICE_ID,
		DeviceName: 'Salon',
		Client: 'Jellyfin Android TV',
		ApplicationVersion: '0.17.0',
		ServerId: 'server-1',
		SupportsRemoteControl: true,
		SupportedCommands: [
			'MoveUp',
			'MoveDown',
			'MoveLeft',
			'MoveRight',
			'Select',
			'Back',
			'DisplayMessage',
			'SendString'
		],
		// Même durée que le MP4 de fixture (3 s) : le seek de la télécommande tombe
		// dans le média réellement lu par la TV.
		NowPlayingItem: { Id: DIRECT_ITEM_ID, Name: 'The Matrix', RunTimeTicks: 3 * TICKS },
		PlayState: { PositionTicks: 0, IsPaused: false, CanSeek: true },
		...overrides
	};
}

function createWorld(): RemoteWorld {
	return {
		sessions: [session()],
		messages: [],
		commands: [],
		playstates: []
	};
}

function json(route: import('@playwright/test').Route, body: unknown, status = 200): Promise<void> {
	return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
}

/**
 * Joue le message serveur sur les sockets ouverts (harnais `/socket`). La
 * commande n'est jamais appliquée par le test : c'est la page TV qui la reçoit
 * et agit sur son `<video>`.
 */
async function pushSocketMessage(message: unknown): Promise<void> {
	const response = await fetch(`${ORIGIN}/__e2e/socket/push`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(message)
	});
	if (!response.ok) throw new Error(`push WebSocket refusé : HTTP ${response.status}`);
}

function deviceOf(world: RemoteWorld, sessionId: string): string | undefined {
	return world.sessions.find((entry) => entry.Id === sessionId)?.DeviceId ?? undefined;
}

/**
 * Enregistre le faux serveur sur un contexte entier : toutes ses pages voient
 * le même état. Les commandes connues mutent les sessions **et** sont poussées
 * sur le WebSocket, comme le vrai serveur le ferait pour la session visée.
 */
async function installRemoteServer(context: BrowserContext, world: RemoteWorld): Promise<void> {
	await context.route(
		(url) => url.pathname === '/Sessions',
		(route) => (route.request().method() === 'GET' ? json(route, world.sessions) : route.fallback())
	);

	await context.route(
		(url) => url.pathname === '/__e2e/remote',
		(route) => json(route, world)
	);

	await context.route(
		(url) => /^\/Sessions\/[^/]+\/Message$/.test(url.pathname),
		async (route) => {
			if (route.request().method() !== 'POST') return route.fallback();
			const sessionId = new URL(route.request().url()).pathname.split('/')[2] ?? '';
			const body = route.request().postDataJSON() as {
				Header?: string;
				Text?: string;
				TimeoutMs?: number;
			};
			world.messages.push({
				sessionId,
				header: body.Header,
				text: body.Text ?? ''
			});
			await pushSocketMessage({
				MessageType: 'GeneralCommand',
				Data: {
					Name: 'DisplayMessage',
					Arguments: {
						Header: body.Header ?? '',
						Text: body.Text ?? '',
						...(body.TimeoutMs ? { TimeoutMs: String(body.TimeoutMs) } : {})
					},
					DeviceId: deviceOf(world, sessionId)
				}
			});
			return route.fulfill({ status: 204, body: '' });
		}
	);

	await context.route(
		(url) => /^\/Sessions\/[^/]+\/Command$/.test(url.pathname),
		async (route) => {
			if (route.request().method() !== 'POST') return route.fallback();
			const sessionId = new URL(route.request().url()).pathname.split('/')[2] ?? '';
			const body = route.request().postDataJSON() as {
				Name?: string;
				Arguments?: Record<string, string>;
			};
			world.commands.push({ sessionId, name: body.Name, arguments: body.Arguments });
			await pushSocketMessage({
				MessageType: 'GeneralCommand',
				Data: {
					Name: body.Name,
					Arguments: body.Arguments,
					DeviceId: deviceOf(world, sessionId)
				}
			});
			return route.fulfill({ status: 204, body: '' });
		}
	);

	await context.route(
		(url) =>
			/^\/Sessions\/[^/]+\/Playing\/(Stop|Pause|Unpause|Seek|NextTrack|PreviousTrack)$/.test(
				url.pathname
			),
		async (route) => {
			if (route.request().method() !== 'POST') return route.fallback();

			const parts = new URL(route.request().url()).pathname.split('/');
			const sessionId = parts[2] ?? '';
			const command = parts[4] ?? '';
			const ticks = new URL(route.request().url()).searchParams.get('seekPositionTicks');
			world.playstates.push({
				sessionId,
				command,
				ticks: ticks === null ? undefined : Number(ticks)
			});

			world.sessions = world.sessions.map((entry) => {
				if (entry.Id !== sessionId) return entry;
				const playState = { ...(entry.PlayState ?? {}) };
				if (command === 'Pause') playState.IsPaused = true;
				if (command === 'Unpause') playState.IsPaused = false;
				if (command === 'Seek' && ticks !== null) playState.PositionTicks = Number(ticks);
				return { ...entry, PlayState: playState };
			});

			await pushSocketMessage({
				MessageType: 'Playstate',
				Data: {
					Command: command,
					...(ticks === null ? {} : { SeekPositionTicks: Number(ticks) }),
					DeviceId: deviceOf(world, sessionId)
				}
			});
			return route.fulfill({ status: 204, body: '' });
		}
	);
}

async function newContext(
	browser: import('@playwright/test').Browser,
	viewport: { width: number; height: number }
): Promise<BrowserContext> {
	return browser.newContext({
		serviceWorkers: 'block',
		locale: 'fr-FR',
		viewport
	});
}

async function readWorldFrom(page: Page): Promise<RemoteWorld> {
	return page.evaluate(async () => {
		const response = await fetch('/__e2e/remote');
		return response.json();
	});
}

async function readSessionsFrom(page: Page): Promise<SessionInfoDto[]> {
	return page.evaluate(async () => {
		const response = await fetch('/Sessions', {
			headers: { 'X-Emby-Token': 'e2e-session-token' }
		});
		return response.json();
	});
}

test.describe('télécommande distante — deux contextes', () => {
	test('la TV obéit réellement à la pause, à la reprise, au seek et au message', async ({
		browser
	}) => {
		const world = createWorld();

		// Contexte TV : une lecture réelle démarre, la session est déclarée par le
		// faux serveur avec le même état « en lecture ».
		const tvContext = await newContext(browser, { width: 1440, height: 900 });
		const tvPage = await tvContext.newPage();
		await tvPage.addInitScript((id) => localStorage.setItem('_deviceId2', id), TV_DEVICE_ID);
		await signInWithFixture(tvPage, ORIGIN);
		await mockVideoRoutes(tvPage);
		await installRemoteServer(tvContext, world);

		await tvPage.goto(`${ORIGIN}/web/#/video?id=${DIRECT_ITEM_ID}`);
		const video = tvPage.getByTestId('direct-media');
		await expect(video).toBeVisible();
		// Démarrage déterministe : le drapeau d'autoplay est posé pour le
		// navigateur, on relance explicitement si le média s'est mis en pause.
		// Sous charge (suite complète, workers parallèles) Chromium suspend
		// parfois ce MP4 de 3 s : on relance au lieu d'attendre 10 s un temps
		// courant qui ne bouge pas. Ce n'est pas l'état applicatif qu'on teste.
		await expect
			.poll(
				async () => {
					const state = await video.evaluate((element) => {
						const media = element as HTMLVideoElement;
						return { time: media.currentTime, paused: media.paused, ended: media.ended };
					});
					if (state.time > 0.3) return state.time;
					if (state.paused || state.ended) {
						await video
							.evaluate((element) => (element as HTMLVideoElement).play())
							.catch(() => {});
					}
					return state.time;
				},
				{ timeout: 20_000 }
			)
			.toBeGreaterThan(0.3);

		// La cible est abonnée à son socket : le harnais en voit un avant qu'une
		// commande ne soit poussée.
		await expect
			.poll(async () => {
				const response = await fetch(`${ORIGIN}/__e2e/socket/count`);
				return ((await response.json()) as { count: number }).count;
			})
			.toBeGreaterThanOrEqual(1);

		const sessionsBefore = await readSessionsFrom(tvPage);
		expect(sessionsBefore[0]?.PlayState?.IsPaused).toBe(false);

		// Contexte téléphone : le panneau de `#/queue` liste la session TV.
		const phoneContext = await newContext(browser, { width: 390, height: 844 });
		const phonePage = await phoneContext.newPage();
		await phonePage.addInitScript((id) => localStorage.setItem('_deviceId2', id), PHONE_DEVICE_ID);
		await signInWithFixture(phonePage, ORIGIN);
		await installRemoteServer(phoneContext, world);

		await phonePage.goto(`${ORIGIN}/web/#/queue`);
		await phonePage.getByTestId('remote-toggle').click();

		await expect(phonePage.getByTestId('remote-target-name')).toHaveText('Salon — Thomas');
		await expect(phonePage.getByTestId('remote-state')).toHaveText('En lecture');
		await expect(phonePage.getByTestId('remote-media-title')).toHaveText('The Matrix');

		// Aucun média ne doit naître de la télécommande : le nombre d'éléments
		// média de la page ne bouge pas, et le panneau n'en contient aucun.
		const mediaBefore = await phonePage.locator('audio, video').count();
		expect(
			await phonePage
				.locator('[data-testid="remote-control"] audio, [data-testid="remote-control"] video')
				.count()
		).toBe(0);

		// Non-régression : une commande portant le `DeviceId` d'un autre appareil
		// est ignorée par la TV, qui continue de jouer. Le MP4 de fixture dure 3 s :
		// on le relance juste avant la mesure pour ne pas confondre « en pause »
		// avec « terminé ».
		await video.evaluate((element) => {
			const media = element as HTMLVideoElement;
			media.currentTime = 0;
			return media.play();
		});
		await expect
			.poll(() => video.evaluate((element) => (element as HTMLVideoElement).paused))
			.toBe(false);
		await pushSocketMessage({
			MessageType: 'Playstate',
			Data: { Command: 'Pause', DeviceId: 'device-autre' }
		});
		await phonePage.waitForTimeout(300);
		expect(await video.evaluate((element) => (element as HTMLVideoElement).paused)).toBe(false);

		// Pause : la commande part, l'état affiché est celui du serveur, et le
		// `<video>` de la TV passe réellement en pause.
		await phonePage.getByTestId('remote-playpause').click();
		await expect(phonePage.getByTestId('remote-state')).toHaveText('En pause');
		await expect(phonePage.getByRole('button', { name: 'Lire' })).toBeVisible();
		await expect
			.poll(() => video.evaluate((element) => (element as HTMLVideoElement).paused))
			.toBe(true);

		// Reprise : même chemin inverse, constaté sur le média de la TV.
		await phonePage.getByTestId('remote-playpause').click();
		await expect(phonePage.getByTestId('remote-state')).toHaveText('En lecture');
		await expect
			.poll(() => video.evaluate((element) => (element as HTMLVideoElement).paused))
			.toBe(false);

		// Seek : la télécommande envoie `Seek` à mi-durée (1,5 s sur 3 s).
		await phonePage.getByTestId('remote-seek').evaluate((element) => {
			const input = element as HTMLInputElement;
			input.value = '500';
			input.dispatchEvent(new Event('input', { bubbles: true }));
			input.dispatchEvent(new Event('change', { bubbles: true }));
		});
		const seekTicks = Math.round(3 * TICKS * 0.5);
		await expect
			.poll(() => video.evaluate((element) => (element as HTMLVideoElement).currentTime))
			.toBeGreaterThan(1.4);
		const seekedAt = await video.evaluate((element) => (element as HTMLVideoElement).currentTime);
		expect(seekedAt).toBeLessThan(2.2);
		expect(world.playstates).toContainEqual({
			sessionId: TV_SESSION_ID,
			command: 'Seek',
			ticks: seekTicks
		});

		// Message : affiché sur la TV, jamais sur le téléphone (le message porte
		// le `DeviceId` de la TV).
		await phonePage.getByTestId('remote-message-header').fill('Salut');
		await phonePage.getByTestId('remote-message-text').fill('Le film reprend');
		await phonePage.getByTestId('remote-message-send').click();
		await expect(phonePage.getByTestId('remote-announcer')).toHaveText('Message envoyé.');
		await expect(tvPage.getByTestId('remote-message-text')).toHaveText('Le film reprend');
		expect(await phonePage.getByTestId('remote-message').count()).toBe(0);
		expect(world.messages).toEqual([
			{ sessionId: TV_SESSION_ID, header: 'Salut', text: 'Le film reprend' }
		]);

		expect(await phonePage.locator('audio, video').count()).toBe(mediaBefore);

		// Côté TV : son propre client relit le serveur et voit la pause, la
		// reprise et le message adressés à *sa* session.
		const sessionsAfter = await readSessionsFrom(tvPage);
		expect(sessionsAfter[0]?.PlayState?.IsPaused).toBe(false);
		expect(sessionsAfter[0]?.PlayState?.PositionTicks).toBe(seekTicks);

		const tvTruth = await readWorldFrom(tvPage);
		expect(tvTruth.messages).toEqual([
			{ sessionId: TV_SESSION_ID, header: 'Salut', text: 'Le film reprend' }
		]);
		expect(tvTruth.playstates.map((entry) => entry.command)).toEqual(['Pause', 'Unpause', 'Seek']);

		await phoneContext.close();
		await tvContext.close();
	});
});

test.describe('télécommande distante — porte visuelle et cibles', () => {
	test('captures 390 et 1440, cibles ≥ 44 px et audit axe', async ({ browser }) => {
		mkdirSync(SCREENSHOTS, { recursive: true });
		const world = createWorld();
		world.sessions = [
			session(),
			session({
				Id: DESK_SESSION_ID,
				DeviceId: 'device-desktop',
				DeviceName: 'Bureau',
				UserName: 'Thomas',
				Client: 'Jellyfin Web',
				NowPlayingItem: undefined,
				PlayState: undefined
			})
		];

		const context = await newContext(browser, { width: 1440, height: 900 });
		const page = await context.newPage();
		await signInWithFixture(page, ORIGIN);
		await installRemoteServer(context, world);

		await page.goto(`${ORIGIN}/web/#/queue`);
		await page.getByTestId('remote-toggle').click();

		// La session en lecture est choisie d'office ; le sélecteur apparaît
		// puisqu'une seconde cible existe.
		await expect(page.getByTestId('remote-target-select')).toBeVisible();
		await expect(page.getByTestId('remote-state')).toHaveText('En lecture');

		await page.getByTestId('remote-playpause').click();
		await expect(page.getByTestId('remote-state')).toHaveText('En pause');

		const controls = page.locator(
			'[data-testid="remote-control"] button, [data-testid="remote-control"] select, [data-testid="remote-control"] input'
		);
		const controlCount = await controls.count();
		expect(controlCount).toBeGreaterThan(10);

		for (const viewport of [
			{ name: '390x844', width: 390, height: 844 },
			{ name: '1440x900', width: 1440, height: 900 }
		]) {
			await page.setViewportSize({ width: viewport.width, height: viewport.height });

			for (let index = 0; index < controlCount; index += 1) {
				const box = await controls.nth(index).boundingBox();
				expect(box, `contrôle ${index} sans boîte`).not.toBeNull();
				expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
				expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
			}

			const results = await new AxeBuilder({ page })
				.include('[data-testid="remote-control"]')
				.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
				.analyze();
			const blocking = results.violations.filter(
				(violation) => violation.impact === 'critical' || violation.impact === 'serious'
			);
			expect(blocking.map((violation) => `${violation.id} → ${violation.help}`)).toEqual([]);

			// Focus clavier visible : Tab depuis « Lire » atteint un bouton du
			// panneau, avec l'anneau de focus de 3 px (jamais un état perdu).
			await page.getByTestId('remote-playpause').focus();
			await page.keyboard.press('Tab');
			const focused = await page.evaluate(() => {
				const element = document.activeElement as HTMLElement | null;
				if (!element) return null;
				const style = getComputedStyle(element);
				return {
					testId: element.dataset.testid ?? '',
					outlineStyle: style.outlineStyle,
					outlineWidth: style.outlineWidth
				};
			});
			expect(focused?.testId).toMatch(/^remote-/);
			expect(focused?.outlineStyle).toBe('solid');
			expect(Number.parseFloat(focused?.outlineWidth ?? '0')).toBeGreaterThanOrEqual(3);

			await page.evaluate(() => {
				window.scrollTo(0, 0);
				(document.activeElement as HTMLElement | null)?.blur();
			});
			await page.screenshot({
				path: join(SCREENSHOTS, `telecommande-${viewport.name}.png`),
				fullPage: true
			});
		}

		// Pas de fuite d'état : le message accuse réception, la cible reste la TV.
		expect(world.playstates).toEqual([
			{ sessionId: TV_SESSION_ID, command: 'Pause', ticks: undefined }
		]);

		await context.close();
	});
});
