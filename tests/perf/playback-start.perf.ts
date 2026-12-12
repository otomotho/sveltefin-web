import { expect, test } from '@playwright/test';

import { mockDetailsRoutes } from '../e2e/details';
import { signInWithFixture } from '../e2e/session';
import { DIRECT_ITEM_ID, TRANSCODE_ITEM_ID, mockVideoRoutes } from '../e2e/video';
import { markDocumentStart } from './lib';

/**
 * Démarrage de lecture : ordre des requêtes et temps jusqu'au premier segment.
 *
 * 1. En réseau local, la détection de débit est plancherée à `LAN_BITRATE` :
 *    les trois requêtes `/Playback/BitrateTest` (4,5 Mo) doivent avoir disparu
 *    du chemin critique, avant `PlaybackInfo`.
 * 2. Sur un transcode, le chunk hls.js (~178 Ko gzip) est chargé en parallèle
 *    de la négociation, et non après la décision. La mesure retenue est le
 *    `responseEnd` du premier segment, relatif au début du document.
 */
test.use({
	serviceWorkers: 'block',
	launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] }
});

test.beforeEach(async ({ page }) => {
	await mockDetailsRoutes(page);
	await signInWithFixture(page);
	await mockVideoRoutes(page);
	await markDocumentStart(page);
});

function watchPlaybackRequests(page: import('@playwright/test').Page): string[] {
	const paths: string[] = [];

	page.on('request', (request) => {
		const path = new URL(request.url()).pathname;
		if (
			/^\/Items\/[^/]+\/PlaybackInfo$/.test(path) ||
			path === '/Playback/BitrateTest' ||
			/\.m3u8$/i.test(path)
		) {
			paths.push(path);
		}
	});

	return paths;
}

test('lecture LAN (direct) — aucune requête BitrateTest', async ({ page }) => {
	const requests = watchPlaybackRequests(page);

	await page.goto(`/web/#/video?id=${DIRECT_ITEM_ID}`);
	await page.getByTestId('direct-media').waitFor({ state: 'visible' });
	// Laisse partir une éventuelle mesure asynchrone avant de conclure.
	await page.waitForTimeout(300);

	expect(requests.filter((path) => path === '/Playback/BitrateTest')).toEqual([]);
	expect(requests.some((path) => path.endsWith('/PlaybackInfo'))).toBe(true);
});

/**
 * Latences simulées, propres à la mesure du chemin transcode.
 *
 * Sur un serveur local, `PlaybackInfo` répond en ~1 ms et le chunk hls.js
 * arrive en ~10 ms : le parallélisme ne se voit pas. On modélise une
 * négociation serveur réaliste (`PLAYBACK_INFO_LATENCY_MS`) et un
 * téléchargement réseau du chunk hls.js de 588 Ko brut (`HLS_CHUNK_LATENCY_MS`,
 * ~178 Ko gzip) pour que le test mesure bien ce que l'optimisation économise :
 * avant, le chunk partait après la décision ; après, il part avec la requête.
 */
const PLAYBACK_INFO_LATENCY_MS = 150;
const HLS_CHUNK_LATENCY_MS = 150;

test('lecture LAN (transcode) — BitrateTest absent et hls.js hors du chemin PlaybackInfo → segment', async ({
	page
}) => {
	const requests = watchPlaybackRequests(page);

	// Délai serveur sur la négociation (le mock existant fournit le corps).
	await page.route(
		(url) => /\/Items\/[^/]+\/PlaybackInfo$/.test(url.pathname),
		async (route) => {
			await new Promise((resolve) => setTimeout(resolve, PLAYBACK_INFO_LATENCY_MS));
			return route.fallback();
		}
	);
	// Délai réseau du chunk hls.js, reconnu à ses marqueurs d'erreur HLS.
	await page.route(
		(url) => url.pathname.endsWith('.js'),
		async (route) => {
			const response = await route.fetch();
			const body = await response.body();
			if (body.includes('fragParsingError')) {
				await new Promise((resolve) => setTimeout(resolve, HLS_CHUNK_LATENCY_MS));
			}
			return route.fulfill({ response, body });
		}
	);

	const firstSegment = page.waitForResponse((response) =>
		/segment\d+\.ts$/i.test(new URL(response.url()).pathname)
	);

	await page.goto(`/web/#/video?id=${TRANSCODE_ITEM_ID}`);
	await firstSegment;
	await page.getByTestId('hls-media').waitFor({ state: 'visible' });

	const segment = await page.evaluate(() => {
		const entry = performance
			.getEntriesByType('resource')
			.find((resource) => /segment\d+\.ts$/i.test(new URL(resource.name).pathname));
		return entry ? Math.round((entry as PerformanceResourceTiming).responseEnd) : -1;
	});

	console.log(`[perf] premier segment HLS: ${segment} ms (document → responseEnd)`);

	// Aucune mesure de débit sur le chemin critique, et `PlaybackInfo` précède
	// la playlist puis le premier segment.
	expect(requests.filter((path) => path === '/Playback/BitrateTest')).toEqual([]);
	const playbackInfo = requests.findIndex((path) => path.endsWith('/PlaybackInfo'));
	const playlist = requests.findIndex((path) => /\.m3u8$/i.test(path));
	expect(playbackInfo).toBeGreaterThanOrEqual(0);
	expect(playlist).toBeGreaterThan(playbackInfo);

	expect(segment).toBeGreaterThan(0);
	// Borne de santé, pas un budget : une régression de plusieurs secondes est
	// anormale, le bruit machine reste sous cette marge.
	expect(segment).toBeLessThan(5_000);
});
