import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

import { signInWithFixture } from './session';

/**
 * Porte visuelle de l'accueil admin (issue 155).
 *
 * Deux états sont rendus : un serveur peuplé (une session live et une tâche en
 * cours) et un serveur neuf (aucun média, aucune session, aucune alerte). Les
 * réponses API sont mockées pour rester déterministes : le build statique n'a
 * pas de serveur Jellyfin.
 */
const SCREENSHOTS = join('qa', 'visual', 'dashboard-home');
const ORIGIN = process.env.E2E_ORIGIN ?? 'http://127.0.0.1:4173';

const SYSTEM_INFO = {
	Id: 'server-1',
	ServerName: 'guinness',
	Version: '10.11.0',
	OperatingSystem: 'Linux',
	LocalAddress: '10.50.20.25'
};

const SYSTEM_STORAGE = {
	ProgramDataFolder: { Path: '/config', UsedSpace: 2_400_000_000, FreeSpace: 8_000_000_000 },
	WebFolder: { Path: '/usr/share/jellyfin/web' },
	ImageCacheFolder: { Path: '/cache/images', UsedSpace: 264_000_000, FreeSpace: 7_900_000_000 },
	CacheFolder: { Path: '/cache', UsedSpace: 1_200_000_000, FreeSpace: 9_000_000_000 },
	LogFolder: { Path: '/config/log', UsedSpace: 12_000_000, FreeSpace: 19_000_000_000 },
	InternalMetadataFolder: { Path: '/config/metadata', UsedSpace: 4_500_000_000, FreeSpace: 20_000_000_000 },
	TranscodingTempFolder: { Path: '/cache/transcodes' },
	Libraries: []
};

const POPULATED_COUNTS = {
	MovieCount: 148,
	SeriesCount: 24,
	EpisodeCount: 610,
	AlbumCount: 35,
	SongCount: 420,
	MusicVideoCount: 3,
	BookCount: 12,
	BoxSetCount: 8
};

const EMPTY_COUNTS = {
	MovieCount: 0,
	SeriesCount: 0,
	EpisodeCount: 0,
	AlbumCount: 0,
	SongCount: 0,
	MusicVideoCount: 0,
	BookCount: 0,
	BoxSetCount: 0
};

const RUNNING_TASK = {
	Id: 'task-refresh',
	Key: 'RefreshLibrary',
	Name: 'Scan des médiathèques',
	State: 'Running',
	CurrentProgressPercentage: 42
};

function session() {
	return {
		Id: 'session-1',
		UserId: 'user-1',
		UserName: 'Alice',
		DeviceId: 'device-a',
		DeviceName: 'Salon',
		Client: 'Jellyfin Web',
		ApplicationVersion: '10.11.0',
		DeviceType: 'Desktop',
		ServerId: 'server-1',
		SupportsRemoteControl: true,
		LastActivityDate: new Date().toISOString(),
		NowPlayingItem: {
			Id: 'item-1',
			Name: 'Dune',
			ProductionYear: 2021,
			RunTimeTicks: 15_540_000_000
		},
		PlayState: { PositionTicks: 6_216_000_000, IsPaused: false }
	};
}

function activityEntries() {
	return {
		Items: [
			{
				Id: 1,
				Name: 'Alice a démarré une lecture',
				ShortOverview: 'Dune',
				Severity: 'Information',
				Date: new Date(Date.now() - 12 * 60_000).toISOString()
			},
			{
				Id: 2,
				Name: 'Bob a lancé un scan',
				ShortOverview: 'Médiathèques',
				Severity: 'Information',
				Date: new Date(Date.now() - 45 * 60_000).toISOString()
			}
		],
		TotalRecordCount: 2,
		StartIndex: 0
	};
}

function alertEntries() {
	return {
		Items: [
			{
				Id: 3,
				Name: 'Erreur de transcodage',
				ShortOverview: 'Le flux a échoué (VRAM insuffisante).',
				Severity: 'Error',
				Date: new Date(Date.now() - 3 * 3_600_000).toISOString()
			}
		],
		TotalRecordCount: 1,
		StartIndex: 0
	};
}

function emptyLogs() {
	return { Items: [], TotalRecordCount: 0, StartIndex: 0 };
}

async function mockDashboardApi(
	page: import('@playwright/test').Page,
	options: { populated: boolean }
): Promise<void> {
	await page.route(`${ORIGIN}/System/Info`, (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(SYSTEM_INFO)
		})
	);
	await page.route(`${ORIGIN}/System/Info/Storage`, (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(SYSTEM_STORAGE)
		})
	);
	await page.route(`${ORIGIN}/Items/Counts**`, (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(options.populated ? POPULATED_COUNTS : EMPTY_COUNTS)
		})
	);
	await page.route(`${ORIGIN}/Sessions**`, (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(options.populated ? [session()] : [])
		})
	);
	await page.route(`${ORIGIN}/ScheduledTasks**`, (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(options.populated ? [RUNNING_TASK] : [])
		})
	);
	await page.route(`${ORIGIN}/System/ActivityLog/Entries**`, (route) => {
		const hasUser = new URL(route.request().url()).searchParams.get('hasUserId');

		return route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(
				options.populated ? (hasUser === 'true' ? activityEntries() : alertEntries()) : emptyLogs()
			)
		});
	});
}

async function capture(
	page: import('@playwright/test').Page,
	options: { populated: boolean; name: string }
): Promise<void> {
	mkdirSync(SCREENSHOTS, { recursive: true });
	await signInWithFixture(page);
	await mockDashboardApi(page, { populated: options.populated });

	for (const viewport of [
		{ name: '390', width: 390, height: 844 },
		{ name: '1440', width: 1440, height: 900 }
	]) {
		await page.setViewportSize({ width: viewport.width, height: viewport.height });
		await page.goto('/web/#/dashboard');
		await expect(page.getByTestId('server-info-widget')).toBeVisible();
		await expect(page.getByTestId('item-counts-widget')).toBeVisible();
		await expect(page.getByText('guinness')).toBeVisible();

		if (options.populated) {
			await expect(page.getByTestId('dashboard-session')).toBeVisible();
			await expect(page.getByTestId('running-tasks-widget')).toBeVisible();
			await expect(page.getByTestId('alerts-log-widget')).toBeVisible();
		} else {
			await expect(page.getByTestId('devices-empty')).toBeVisible();
		}

		await page.screenshot({
			path: join(SCREENSHOTS, `${viewport.name}-${options.name}.png`),
			fullPage: true
		});
	}
}

test.describe('accueil du dashboard — porte visuelle', () => {
	test.use({ serviceWorkers: 'block' });

	test('accueil peuplé à 390 et 1440', async ({ page }) => {
		await capture(page, { populated: true, name: 'populated' });
	});

	test('accueil vide à 390 et 1440', async ({ page }) => {
		await capture(page, { populated: false, name: 'empty' });
	});
});
