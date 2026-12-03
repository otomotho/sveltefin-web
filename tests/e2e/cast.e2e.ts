import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

import { DEMO_SERVER_ID } from '../fixtures/api';
import { validateRenderedDocument, messagesOf } from '../helpers/html';
import { signInWithFixture } from './session';
import { DIRECT_ITEM_ID, mockVideoRoutes } from './video';

const SCREENSHOTS = 'qa/visual/cast';
const ORIGIN = process.env.PLAYWRIGHT_BASE_URL ?? 'http://127.0.0.1:4173';
const CAST_SDK_URL = 'https://www.gstatic.com/cv/js/sender/v1/cast_sender.js';
const SERVER_ID = DEMO_SERVER_ID;
const LOCAL_ADDRESS = 'http://10.50.20.25:8096';
const USER_ID = 'd0c5f3e7a1b24c6d8e0f2a4b6c8d0e1f';

interface MockCastSession {
	readonly sessionId: string;
	readonly receiver: { readonly friendlyName: string };
}

interface CastMock {
	readonly sent: Record<string, unknown>[];
	readonly session: MockCastSession;
	applicationId: string | null;
	initializeCalls: number;
	requestSessionCalls: number;
	releaseInit: (() => void) | null;
	emitMedia(status: Record<string, unknown>): void;
	emitMessage(type: string, data: Record<string, unknown>): void;
}

declare global {
	interface Window {
		__castMock: CastMock;
		__castManualInit?: boolean;
	}
}

/**
 * Sender Google Cast mocké, servi à la place de `cast_sender.js`.
 *
 * Il n'implémente que l'API publique (`chrome.cast`, `SessionRequest`,
 * `ApiConfig`, `initialize`, `requestSession`) et expose `__castMock` pour que
 * le test joue le receiver : messages reçus, statuts média et messages Jellyfin.
 */
const MOCK_CAST_SDK = `
(() => {
	const messageListeners = [];
	const mediaListeners = [];
	const updateListeners = [];
	const sent = [];

	const session = {
		sessionId: 'mock-session',
		receiver: { friendlyName: 'Salon', volume: { level: 0.5, muted: false } },
		media: [],
		sendMessage(namespace, raw, onSuccess) {
			try { sent.push(JSON.parse(raw)); } catch (error) { /* message non JSON */ }
			if (onSuccess) onSuccess();
		},
		addMessageListener(_namespace, listener) { messageListeners.push(listener); },
		addMediaListener(listener) { mediaListeners.push(listener); },
		addUpdateListener(listener) { updateListeners.push(listener); },
		removeMessageListener() {},
		removeMediaListener() {},
		removeUpdateListener() {},
		stop(onSuccess) {
			updateListeners.forEach((listener) => listener(false));
			if (onSuccess) onSuccess();
		}
	};

	let sessionListener = null;
	let receiverListener = null;

	class SessionRequest {
		constructor(applicationId) { this.applicationId = applicationId; }
	}

	class ApiConfig {
		constructor(sessionRequest, onSession, onReceiver) {
			this.sessionRequest = sessionRequest;
			this.sessionListener = onSession;
			this.receiverListener = onReceiver;
			sessionListener = onSession;
			receiverListener = onReceiver;
		}
	}

	const mock = {
		sent,
		session,
		applicationId: null,
		initializeCalls: 0,
		requestSessionCalls: 0,
		releaseInit: null,
		emitMedia(status) {
			session.media = [status];
			mediaListeners.forEach((listener) => listener(status));
		},
		emitMessage(type, data) {
			const raw = JSON.stringify({ type, data });
			messageListeners.forEach((listener) =>
				listener('urn:x-cast:com.connectsdk', raw)
			);
		}
	};

	window.__castMock = mock;
	window.chrome = window.chrome || {};
	window.chrome.cast = {
		isAvailable: true,
		SessionRequest: class extends SessionRequest {
			constructor(applicationId) {
				super(applicationId);
				mock.applicationId = applicationId;
			}
		},
		ApiConfig,
		initialize(config, onSuccess) {
			mock.initializeCalls += 1;
			mock.releaseInit = () => {
				onSuccess();
				if (receiverListener) receiverListener('available');
			};
			if (!window.__castManualInit) setTimeout(mock.releaseInit, 0);
		},
		requestSession(onSuccess) {
			mock.requestSessionCalls += 1;
			setTimeout(() => {
				onSuccess(session);
				if (sessionListener) sessionListener(session);
			}, 0);
		}
	};

	if (typeof window.__onGCastApiAvailable === 'function') {
		window.__onGCastApiAvailable(true);
	}
})();
`;

interface CastRequestLog {
	requests: string[];
	external: string[];
	consoleErrors: string[];
	pageErrors: string[];
}

function watchCast(page: Page): CastRequestLog {
	const log: CastRequestLog = {
		requests: [],
		external: [],
		consoleErrors: [],
		pageErrors: []
	};

	page.on('request', (request) => {
		const url = request.url();
		log.requests.push(url);
		if (!url.startsWith(`${ORIGIN}/`)) log.external.push(url);
	});
	page.on('console', (message) => {
		if (message.type() === 'error') log.consoleErrors.push(message.text());
	});
	page.on('pageerror', (error) => log.pageErrors.push(error.message));

	return log;
}

async function mockCastEnvironment(
	page: Page,
	options: { blocked?: boolean; manualInit?: boolean } = {}
): Promise<void> {
	await page.route('**/System/Info/Public', (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({
				Id: SERVER_ID,
				Version: '10.9.11',
				LocalAddress: LOCAL_ADDRESS,
				ServerName: 'guinness'
			})
		})
	);

	await page.route(CAST_SDK_URL, (route) => {
		if (options.blocked) return route.abort('blockedbyclient');
		return route.fulfill({
			status: 200,
			contentType: 'application/javascript',
			body: MOCK_CAST_SDK
		});
	});

	if (options.manualInit) {
		await page.addInitScript(() => {
			window.__castManualInit = true;
		});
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

async function openCastMenu(page: Page): Promise<void> {
	await revealOsd(page);
	const button = page.getByTestId('cast-button');
	await expect(button).toBeVisible();
	await expect(button).toHaveAttribute('aria-label', 'Caster');
	await expect(button).toHaveAttribute('aria-pressed', 'false');
	await button.click();
	await expect(page.getByTestId('cast-menu')).toBeVisible();
}

async function connectReceiver(page: Page): Promise<void> {
	await expect(page.getByTestId('cast-device')).toBeVisible();
	await page.getByTestId('cast-device').click();
	await expect(page.getByTestId('cast-device-name')).toContainText('Salon');
}

async function sentMessages(page: Page): Promise<Record<string, unknown>[]> {
	return page.evaluate(() => window.__castMock.sent as Record<string, unknown>[]);
}

async function capture(
	page: Page,
	name: string,
	sizes: ReadonlyArray<{ label: string; width: number; height: number }>
): Promise<void> {
	for (const size of sizes) {
		await page.setViewportSize({ width: size.width, height: size.height });
		await page.screenshot({ path: `${SCREENSHOTS}/${name}-${size.label}.png` });
	}
}

const SIZES = [
	{ label: '390x844', width: 390, height: 844 },
	{ label: '1440x900', width: 1440, height: 900 }
] as const;

test.use({
	serviceWorkers: 'block',
	launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] }
});

test.beforeEach(async ({ page }) => {
	await mockCastEnvironment(page);
	await signInWithFixture(page, ORIGIN);
	await mockVideoRoutes(page);
	await page.addInitScript(() => {
		localStorage.setItem('enableautobitratebitrate-Video-true', 'false');
		localStorage.setItem('maxbitrate-Video-true', '140000000');
	});
});

test('le SDK Google n’est demandé qu’à l’ouverture du menu Cast', async ({ page }) => {
	mkdirSync(SCREENSHOTS, { recursive: true });
	const log = watchCast(page);

	await page.goto(`/web/#/video?id=${DIRECT_ITEM_ID}`);
	await waitForPlayback(page);

	// Chargement de l'app et lecture locale : aucune requête vers gstatic.
	expect(log.requests.filter((url) => url === CAST_SDK_URL)).toHaveLength(0);
	expect(log.external.filter((url) => !url.startsWith('data:'))).toHaveLength(0);

	// Le bouton Cast est présent dans le build de production, dans l'OSD.
	await revealOsd(page);
	await expect(page.getByTestId('cast-button')).toBeVisible();
	await capture(page, 'osd-bouton-cast', SIZES);

	await openCastMenu(page);
	await expect(page.getByTestId('cast-device')).toBeVisible();

	// Le DOM rendu du menu Cast passe html-validate (zéro erreur console exigée plus bas).
	const panel = await page
		.getByTestId('cast-menu')
		.evaluate((element) => element.outerHTML);
	const report = await validateRenderedDocument(panel);
	expect(messagesOf(report)).toEqual([]);

	const sdkRequests = log.requests.filter((url) => url === CAST_SDK_URL);
	expect(sdkRequests).toHaveLength(1);
	expect(log.consoleErrors).toEqual([]);
	expect(log.pageErrors).toEqual([]);

	// Le receiver Stable du serveur, transmis à `SessionRequest`.
	expect(await page.evaluate(() => window.__castMock.applicationId)).toBe('F007D354');
});

test('recherche, connexion, lecture, commandes et reprise locale', async ({ page }) => {
	mkdirSync(SCREENSHOTS, { recursive: true });
	await mockCastEnvironment(page, { manualInit: true });
	const log = watchCast(page);

	await page.goto(`/web/#/video?id=${DIRECT_ITEM_ID}`);
	await waitForPlayback(page);

	await openCastMenu(page);
	// Le mock attend le test : la recherche est réellement observable.
	await expect(page.getByTestId('cast-searching')).toBeVisible();
	await capture(page, 'recherche', SIZES);

	await page.evaluate(() => window.__castMock.releaseInit?.());
	await expect(page.getByTestId('cast-device')).toBeVisible();
	await connectReceiver(page);

	// Session connectée : le bouton de l'OSD est actif et rouvre le menu.
	await page.getByTestId('cast-close').click();
	await revealOsd(page);
	const castButton = page.getByTestId('cast-button');
	await expect(castButton).toHaveAttribute('aria-pressed', 'true');
	await capture(page, 'osd-actif', SIZES);
	await castButton.click();
	await expect(page.getByTestId('cast-menu')).toBeVisible();

	// PlayNow : stubs d'items et adresse locale du serveur (origine loopback).
	await expect
		.poll(async () => (await sentMessages(page)).map((message) => message.command))
		.toContain('PlayNow');

	const sent = await sentMessages(page);
	const playNow = sent.find((message) => message.command === 'PlayNow')!;
	expect(playNow).toMatchObject({
		command: 'PlayNow',
		userId: USER_ID,
		deviceId: expect.any(String),
		serverAddress: LOCAL_ADDRESS,
		serverId: SERVER_ID,
		serverVersion: '10.9.11',
		receiverName: 'Salon'
	});
	const options = playNow.options as Record<string, unknown>;
	expect(options.items).toEqual([
		expect.objectContaining({
			Id: DIRECT_ITEM_ID,
			ServerId: SERVER_ID,
			Name: expect.any(String),
			Type: expect.any(String),
			MediaType: 'Video',
			IsFolder: false
		})
	]);
	expect(Object.keys((options.items as Record<string, unknown>[])[0]!)).toEqual([
		'Id',
		'ServerId',
		'Name',
		'Type',
		'MediaType',
		'IsFolder'
	]);

	// Le receiver joue : la page entre en mode cast et démonte le lecteur local.
	await page.evaluate(() =>
		window.__castMock.emitMedia({
			mediaSessionId: 1,
			playerState: 'PLAYING',
			currentTime: 12.5,
			media: { duration: 120 }
		})
	);
	await page.evaluate(() =>
		window.__castMock.emitMessage('playbackprogress', {
			PlayState: { PositionTicks: 125_000_000, IsPaused: false },
			NowPlayingItem: { RunTimeTicks: 1_200_000_000 }
		})
	);

	await expect(page.getByTestId('cast-now-playing')).toBeVisible();
	await expect(page.getByTestId('cast-position')).toHaveText('0:12');
	await expect(page.getByTestId('video-page')).toHaveAttribute('data-status', 'stopped');
	await expect(page.locator('[data-testid="direct-media"]')).toHaveCount(0);
	await capture(page, 'lecture', SIZES);

	// Pause et seek : uniquement des messages vers le receiver.
	await page.getByTestId('cast-pause').click();
	await expect.poll(async () => (await sentMessages(page)).at(-1)?.command).toBe('Pause');

	await page.getByTestId('cast-rewind').click();
	const seek = (await sentMessages(page)).find((message) => message.command === 'Seek')!;
	expect(seek.options).toEqual({ position: 2.5 });

	// Arrêt : retour au lecteur local à la position du receiver (2,5 s). Le
	// média de fixture dure ~3 s, la position reste donc dans ses bornes.
	await page.getByTestId('cast-stop').click();
	await expect(page.getByTestId('direct-media')).toBeVisible();
	// `Stop` est parti avant la fermeture de la session, comme `endSession()`.
	expect((await sentMessages(page)).some((message) => message.command === 'Stop')).toBe(true);
	const media = page.getByTestId('direct-media');
	await expect
		.poll(() => media.evaluate((element) => (element as HTMLMediaElement).currentTime))
		.toBeGreaterThan(2);
	expect(await page.evaluate(() => window.__castMock.session.receiver.friendlyName)).toBe('Salon');
	expect(log.pageErrors).toEqual([]);
});

test('SDK bloqué : erreur honnête et lecture locale intacte', async ({ page }) => {
	mkdirSync(SCREENSHOTS, { recursive: true });
	await mockCastEnvironment(page, { blocked: true });
	await page.unroute(CAST_SDK_URL);
	await page.route(CAST_SDK_URL, (route) => route.abort('blockedbyclient'));

	await page.goto(`/web/#/video?id=${DIRECT_ITEM_ID}`);
	await waitForPlayback(page);

	await openCastMenu(page);
	const error = page.getByTestId('cast-error');
	await expect(error).toBeVisible();
	await expect(error).toHaveAttribute('data-kind', 'sdk-blocked');
	await expect(page.getByText('La lecture continue sur cet appareil.')).toBeVisible();
	await capture(page, 'erreur-sdk', SIZES);

	// Le lecteur local n'a jamais été démonté.
	const media = page.getByTestId('direct-media');
	await expect(media).toBeVisible();
	await expect
		.poll(() => media.evaluate((element) => (element as HTMLMediaElement).currentTime))
		.toBeGreaterThan(0.2);
});

test('le service worker ne référence jamais le SDK Google Cast', async ({ page }) => {
	const response = await page.request.get('/web/sw.js');
	expect(response.ok()).toBe(true);
	const body = await response.text();
	expect(body).not.toContain('cast_sender');
	expect(body).not.toContain('gstatic.com');
});
