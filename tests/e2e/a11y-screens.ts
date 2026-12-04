import type { Page } from '@playwright/test';

import { MATRIX_ID, mockDetailsRoutes } from './details';
import { LYRICS_TRACK_ID, mockLyricsRoutes, seedPlaybackQueue } from './lyrics';
import { mockMediaGridRoutes } from './media-grid';
import { mockMusicRoutes } from './music';
import { MIXED_PLAYLIST_ID, mockPlaylistsRoutes } from './playlists';
import { mockQueueRoutes, seedQueue } from './queue';
import { mockSearchRoutes } from './search';
import { signInWithFixture } from './session';
import { mockShowsRoutes, SHOWS_SERIES_ID } from './shows';
import { mockVideoRoutes, OSD_ITEM_ID } from './video';

/**
 * Écrans audités par `a11y.e2e.ts` (issue #74).
 *
 * Chaque entrée décrit une vue stable du build statique : les dépendances API
 * sont mockées avec les mêmes fixtures que les suites e2e existantes, et
 * `ready` attend le marqueur qui prouve que l'écran a fini de charger. Un audit
 * lancé sur un squelette de chargement mesurerait du vide.
 */
export interface A11yScreen {
	readonly id: string;
	readonly title: string;
	readonly path: string;
	/** Routes à enregistrer avant `signInWithFixture` (elles doivent gagner). */
	readonly beforeSignIn?: (page: Page) => Promise<void>;
	/** Routes à enregistrer après la session (fixtures d'écran). */
	readonly setup?: (page: Page) => Promise<void>;
	readonly ready: (page: Page) => Promise<void>;
}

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

function json(route: import('@playwright/test').Route, body: unknown, status = 200): Promise<void> {
	return route.fulfill({
		status,
		contentType: 'application/json',
		body: JSON.stringify(body)
	});
}

/** Accueil admin : mêmes réponses que la porte visuelle de #155, en minimal. */
async function mockDashboardHome(page: Page): Promise<void> {
	await page.route(`${ORIGIN}/System/Info`, (route) => json(route, SYSTEM_INFO));
	await page.route(`${ORIGIN}/System/Info/Storage`, (route) => json(route, SYSTEM_STORAGE));
	await page.route(`${ORIGIN}/Items/Counts**`, (route) =>
		json(route, {
			MovieCount: 1,
			SeriesCount: 1,
			EpisodeCount: 2,
			AlbumCount: 1,
			SongCount: 2,
			MusicVideoCount: 0,
			BookCount: 0,
			BoxSetCount: 0
		})
	);
	await page.route(`${ORIGIN}/Sessions**`, (route) => json(route, []));
	await page.route(`${ORIGIN}/ScheduledTasks**`, (route) => json(route, []));
	await page.route(`${ORIGIN}/System/ActivityLog/Entries**`, (route) =>
		json(route, { Items: [], TotalRecordCount: 0, StartIndex: 0 })
	);
}

const LOG_NAME = 'log_20261203.log';

/** Liste des journaux : le même contrat que `tests/e2e/logs.e2e.ts`. */
async function mockLogs(page: Page): Promise<void> {
	await page.route('**/System/Logs**', (route) => {
		const url = new URL(route.request().url());

		if (url.pathname === '/System/Logs') {
			return json(route, [
				{
					Name: LOG_NAME,
					Size: 20_480,
					DateCreated: '2026-12-03T04:00:00.0000000Z',
					DateModified: '2026-12-03T04:05:12.0000000Z'
				},
				{
					Name: 'log_20261202.log',
					Size: 4_096,
					DateCreated: '2026-12-02T04:00:00.0000000Z',
					DateModified: '2026-12-02T04:01:00.0000000Z'
				}
			]);
		}

		if (url.pathname === '/System/Logs/Log') {
			return route.fulfill({
				status: 200,
				contentType: 'text/plain; charset=utf-8',
				body: '[2026-12-03 04:00:00.000] [INF] message 0'
			});
		}

		return route.fallback();
	});
}

const SYNCED_LYRICS = {
	Metadata: { IsSynced: true },
	Lyrics: [
		{ Text: 'Première ligne', Start: 0 },
		{ Text: 'Deuxième ligne', Start: 3 * 10_000_000 },
		{ Text: 'Troisième ligne', Start: 6 * 10_000_000 }
	]
};

export const A11Y_SCREENS: readonly A11yScreen[] = [
	{
		id: 'login',
		title: 'Connexion',
		path: '#/login',
		ready: async (page) => {
			await page
				.getByRole('heading', { level: 1, name: /merci de vous identifier/i })
				.waitFor();
		}
	},
	{
		id: 'home',
		title: 'Accueil',
		path: '#/home',
		ready: async (page) => {
			await page.getByTestId('home-page').waitFor();
			await page.waitForFunction(
				() => {
					const sections = [...document.querySelectorAll('[data-testid="home-section"]')];
					return (
						sections.length > 0 &&
						sections.every((section) => {
							const status = section.getAttribute('data-section-status');
							return status === 'ready' || status === 'error';
						})
					);
				},
				{ timeout: 25_000 }
			);
		}
	},
	{
		id: 'details-film',
		title: 'Détails d’un film',
		path: `#/details?id=${MATRIX_ID}`,
		beforeSignIn: mockDetailsRoutes,
		ready: async (page) => {
			await page.getByTestId('details-page').waitFor();
			await page.getByRole('heading', { level: 1, name: 'The Matrix' }).waitFor();
		}
	},
	{
		id: 'details-serie',
		title: 'Détails d’une série',
		path: `#/details?id=${SHOWS_SERIES_ID}`,
		beforeSignIn: mockDetailsRoutes,
		ready: async (page) => {
			await page.getByTestId('details-page').waitFor();
			await page.getByRole('heading', { level: 1, name: 'Severance' }).waitFor();
		}
	},
	{
		id: 'details-album',
		title: 'Détails d’un album',
		path: `#/details?id=${'d1c2b3a495867768594a3b2c1d0e9f8a'}`,
		beforeSignIn: mockDetailsRoutes,
		ready: async (page) => {
			await page.getByTestId('details-page').waitFor();
			await page.getByRole('heading', { level: 1, name: 'Random Access Memories' }).waitFor();
		}
	},
	{
		id: 'grille-films',
		title: 'Grille des films',
		path: '#/movies',
		setup: mockMediaGridRoutes,
		ready: async (page) => {
			await page.getByTestId('media-grid-page').waitFor();
			await page.getByTestId('media-grid-item').first().waitFor();
		}
	},
	{
		id: 'grille-series',
		title: 'Grille des séries',
		path: '#/tv',
		setup: mockShowsRoutes,
		ready: async (page) => {
			await page.getByTestId('media-grid-page').waitFor();
			await page.getByTestId('media-grid-item').first().waitFor();
		}
	},
	{
		id: 'grille-musique',
		title: 'Grille de la musique',
		path: '#/music',
		setup: mockMusicRoutes,
		ready: async (page) => {
			await page.getByTestId('music-page').waitFor();
			await page.getByRole('tab', { name: 'Albums', exact: true }).waitFor();
			await page.getByTestId('media-grid-item').first().waitFor();
		}
	},
	{
		id: 'recherche',
		title: 'Recherche',
		path: '#/search?query=matrix',
		setup: mockSearchRoutes,
		ready: async (page) => {
			await page.getByRole('heading', { level: 2, name: 'Films' }).waitFor();
		}
	},
	{
		id: 'playlists',
		title: 'Listes de lecture',
		path: '#/playlists',
		setup: mockPlaylistsRoutes,
		ready: async (page) => {
			await page.getByRole('heading', { level: 1, name: 'Listes de lecture' }).waitFor();
			await page.getByTestId('media-grid-item').first().waitFor();
		}
	},
	{
		id: 'playlist-detail',
		title: 'Détail d’une liste de lecture',
		path: `#/details?id=${MIXED_PLAYLIST_ID}`,
		beforeSignIn: mockDetailsRoutes,
		setup: mockPlaylistsRoutes,
		ready: async (page) => {
			await page.getByRole('heading', { level: 1, name: 'Soirée mixte' }).waitFor();
		}
	},
	{
		id: 'file-lecture',
		title: 'File de lecture',
		path: '#/queue',
		setup: async (page) => {
			await mockQueueRoutes(page);
			await seedQueue(page);
		},
		ready: async (page) => {
			await page.getByTestId('queue-page').waitFor();
			await page.getByTestId('queue-item').first().waitFor();
		}
	},
	{
		id: 'paroles',
		title: 'Paroles',
		path: `#/lyrics?id=${LYRICS_TRACK_ID}`,
		setup: async (page) => {
			await mockLyricsRoutes(page, SYNCED_LYRICS);
			await seedPlaybackQueue(page, 3 * 10_000_000);
		},
		ready: async (page) => {
			await page.getByTestId('lyrics-page').waitFor();
		}
	},
	{
		id: 'dashboard-accueil',
		title: 'Tableau de bord (accueil)',
		path: '#/dashboard',
		setup: mockDashboardHome,
		ready: async (page) => {
			await page.getByTestId('server-info-widget').waitFor();
			await page.getByTestId('item-counts-widget').waitFor();
		}
	},
	{
		id: 'dashboard-journaux',
		title: 'Tableau de bord (journaux)',
		path: '#/dashboard/logs',
		setup: mockLogs,
		ready: async (page) => {
			await page.getByRole('heading', { level: 1, name: 'Journaux' }).waitFor();
			await page.getByTestId('log-row').first().waitFor();
		}
	},
	{
		id: 'dashboard-affichage',
		title: 'Tableau de bord (affichage)',
		path: '#/dashboard/libraries/display',
		ready: async (page) => {
			await page.getByRole('heading', { level: 1, name: 'Affichage' }).waitFor();
		}
	},
	{
		id: 'lecteur-osd',
		title: 'Lecteur vidéo et OSD',
		path: `#/video?id=${OSD_ITEM_ID}`,
		beforeSignIn: mockDetailsRoutes,
		setup: mockVideoRoutes,
		ready: async (page) => {
			await page.getByTestId('player-osd').waitFor();
			await page.getByTestId('player-shell').waitFor();
		}
	}
];

/** Connexion authentifiée : les écrans privés passent par la garde de session. */
export async function signInForScreen(page: Page, screen: A11yScreen): Promise<void> {
	await screen.beforeSignIn?.(page);
	await signInWithFixture(page);
	await screen.setup?.(page);
}
