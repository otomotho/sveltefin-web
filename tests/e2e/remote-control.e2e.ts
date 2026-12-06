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
const TICKS = 10_000_000;

/**
 * Faux serveur Jellyfin partagé par les deux contextes.
 *
 * Les deux navigateurs lisent la **même** vérité : l'état des sessions change
 * quand la télécommande envoie une commande, et chaque contexte peut relire
 * `/Sessions` avec son propre jeton. C'est ce que le e2e vérifie des deux
 * côtés, la réception des commandes par un lecteur local étant hors périmètre
 * (voir ADR-0015).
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
		DeviceId: 'device-tv',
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
		NowPlayingItem: { Id: DIRECT_ITEM_ID, Name: 'The Matrix', RunTimeTicks: 136 * 60 * TICKS },
		PlayState: { PositionTicks: 12 * TICKS, IsPaused: false, CanSeek: true },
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
 * Enregistre le faux serveur sur un contexte entier : toutes ses pages voient
 * le même état. Les commandes connues mutent les sessions comme le ferait un
 * vrai serveur ; rien n'est appliqué côté client.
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
		(route) => {
			if (route.request().method() !== 'POST') return route.fallback();
			const sessionId = new URL(route.request().url()).pathname.split('/')[2] ?? '';
			const body = route.request().postDataJSON() as { Header?: string; Text?: string };
			world.messages.push({
				sessionId,
				header: body.Header,
				text: body.Text ?? ''
			});
			return route.fulfill({ status: 204, body: '' });
		}
	);

	await context.route(
		(url) => /^\/Sessions\/[^/]+\/Command$/.test(url.pathname),
		(route) => {
			if (route.request().method() !== 'POST') return route.fallback();
			const sessionId = new URL(route.request().url()).pathname.split('/')[2] ?? '';
			const body = route.request().postDataJSON() as {
				Name?: string;
				Arguments?: Record<string, string>;
			};
			world.commands.push({ sessionId, name: body.Name, arguments: body.Arguments });
			return route.fulfill({ status: 204, body: '' });
		}
	);

	await context.route(
		(url) =>
			/^\/Sessions\/[^/]+\/Playing\/(Stop|Pause|Unpause|Seek|NextTrack|PreviousTrack)$/.test(
				url.pathname
			),
		(route) => {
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
	test('pause et message depuis un téléphone pendant que la TV joue', async ({ browser }) => {
		const world = createWorld();

		// Contexte TV : une lecture réelle démarre, la session est déclarée par le
		// faux serveur avec le même état « en lecture ».
		const tvContext = await newContext(browser, { width: 1440, height: 900 });
		const tvPage = await tvContext.newPage();
		await signInWithFixture(tvPage, ORIGIN);
		await mockVideoRoutes(tvPage);
		await installRemoteServer(tvContext, world);

		await tvPage.goto(`${ORIGIN}/web/#/video?id=${DIRECT_ITEM_ID}`);
		const video = tvPage.getByTestId('direct-media');
		await expect(video).toBeVisible();
		await expect
			.poll(() => video.evaluate((element) => (element as HTMLVideoElement).currentTime))
			.toBeGreaterThan(0.3);

		const sessionsBefore = await readSessionsFrom(tvPage);
		expect(sessionsBefore[0]?.PlayState?.IsPaused).toBe(false);

		// Contexte téléphone : le panneau de `#/queue` liste la session TV.
		const phoneContext = await newContext(browser, { width: 390, height: 844 });
		const phonePage = await phoneContext.newPage();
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

		// Pause : la commande part, puis l'état affiché est celui du serveur.
		await phonePage.getByTestId('remote-playpause').click();
		await expect(phonePage.getByTestId('remote-state')).toHaveText('En pause');
		await expect(phonePage.getByRole('button', { name: 'Lire' })).toBeVisible();
		expect(world.playstates).toEqual([
			{ sessionId: TV_SESSION_ID, command: 'Pause', ticks: undefined }
		]);

		// Message : titre + texte reçus par la session TV.
		await phonePage.getByTestId('remote-message-header').fill('Salut');
		await phonePage.getByTestId('remote-message-text').fill('Le film est en pause');
		await phonePage.getByTestId('remote-message-send').click();
		await expect(phonePage.getByTestId('remote-announcer')).toHaveText('Message envoyé.');
		expect(world.messages).toEqual([
			{ sessionId: TV_SESSION_ID, header: 'Salut', text: 'Le film est en pause' }
		]);

		expect(await phonePage.locator('audio, video').count()).toBe(mediaBefore);

		// Côté TV : son propre client relit le serveur et voit la pause et le
		// message adressés à *sa* session — la même vérité que la télécommande.
		const sessionsAfter = await readSessionsFrom(tvPage);
		expect(sessionsAfter[0]?.PlayState?.IsPaused).toBe(true);

		const tvTruth = await readWorldFrom(tvPage);
		expect(tvTruth.playstates).toEqual([
			{ sessionId: TV_SESSION_ID, command: 'Pause', ticks: undefined }
		]);
		expect(tvTruth.messages).toEqual([
			{ sessionId: TV_SESSION_ID, header: 'Salut', text: 'Le film est en pause' }
		]);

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
