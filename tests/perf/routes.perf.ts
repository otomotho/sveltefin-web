import { expect, test } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { MATRIX_ID, mockDetailsRoutes } from '../e2e/details';
import { signInWithFixture } from '../e2e/session';
import { DIRECT_ITEM_ID, mockVideoRoutes } from '../e2e/video';
import {
	collectJs,
	elapsedSinceDocumentStart,
	initialJsPaths,
	largestRouteChunk,
	loadBudgets,
	markDocumentStart,
	sumGzip
} from './lib';

const REPORT = join(process.cwd(), 'perf/report');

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

test.beforeAll(() => {
	mkdirSync(REPORT, { recursive: true });
});

test.afterAll(() => {
	// Les mesures sont publiées telles quelles dans les artefacts CI et dans la PR.
	expect(true).toBe(true);
});

/**
 * JS par route : bundle initial + chunks propres à l'écran, mesurés sur une
 * navigation réelle (cache vidé par un contexte neuf à chaque test). Budgets
 * dans `perf/budgets.json`, +20 % de marge sur la mesure.
 */
const ROUTES = [
	{
		name: 'home',
		path: '/web/#/home',
		ready: 'home-page'
	},
	{
		name: 'details',
		path: `/web/#/details?id=${MATRIX_ID}`,
		ready: 'details-page'
	},
	{
		name: 'video',
		path: `/web/#/video?id=${DIRECT_ITEM_ID}`,
		ready: 'video-page'
	}
] as const;

for (const route of ROUTES) {
	test(`JS par route — ${route.name}`, async ({ page }) => {
		const budgets = loadBudgets();
		const budget = budgets.routes[route.name]!;
		const initial = initialJsPaths(readFileSync('build/index.html', 'utf8'));
		const done = collectJs(page);

		await page.goto(route.path);
		await page.getByTestId(route.ready).waitFor({ state: 'visible' });
		// Laisse le dernier import dynamique du premier écran se terminer.
		await page.waitForTimeout(500);
		const entries = await done();

		const js = sumGzip(entries);
		const largest = largestRouteChunk(entries, initial);
		console.log(
			`[perf] route ${route.name}: js=${js} o gzip, plus gros chunk de route=${largest} o gzip`
		);
		writeFileSync(
			join(REPORT, `route-${route.name}.json`),
			JSON.stringify({ js, largest, chunks: entries }, null, 2)
		);

		expect(js, `JS gzip de la route ${route.name}`).toBeLessThanOrEqual(budget.jsGzip.budget);
		expect(
			largest,
			`plus gros chunk gzip de la route ${route.name}`
		).toBeLessThanOrEqual(budget.largestChunkGzip.budget);
	});
}

for (const viewport of [
	{ name: 'desktop', width: 1440, height: 900 },
	{ name: 'mobile', width: 390, height: 844 }
] as const) {
	test(`premier écran — ${viewport.name}`, async ({ page }) => {
		const budgets = loadBudgets();
		const budget = budgets.firstScreenMs[viewport.name]!;
		await page.setViewportSize({ width: viewport.width, height: viewport.height });

		await page.goto('/web/#/home');
		await page.getByTestId('home-page').waitFor({ state: 'visible' });
		const ms = Math.round(await elapsedSinceDocumentStart(page));

		console.log(`[perf] premier écran ${viewport.name}: ${ms} ms`);
		writeFileSync(join(REPORT, `first-screen-${viewport.name}.json`), JSON.stringify({ ms }));

		expect(ms, `temps du premier écran ${viewport.name}`).toBeLessThanOrEqual(budget.budget);
	});
}
