import { expect, test } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models';

import { gridFixture, mockMediaGridRoutes } from '../e2e/media-grid';
import { mockDetailsRoutes } from '../e2e/details';
import { signInWithFixture } from '../e2e/session';
import { loadBudgets } from './lib';

const REPORT = join(process.cwd(), 'perf/report');
const GRID_SIZE = 500;

// `--enable-precise-memory-info` : sans lui, Chromium quantifie `performance.memory`
// par paliers de plusieurs Mo et la mesure ne veut plus rien dire.
test.use({
	serviceWorkers: 'block',
	launchOptions: { args: ['--enable-precise-memory-info'] }
});

test.beforeAll(() => {
	mkdirSync(REPORT, { recursive: true });
});

test.beforeEach(async ({ page }) => {
	await mockDetailsRoutes(page);
	await signInWithFixture(page);
	await mockMediaGridRoutes(page);
});

/** 500 films : les 250 de la grille e2e, plus 250 nommés pour la mesure. */
function fiveHundredMovies(): BaseItemDto[] {
	const base = gridFixture('movies');
	const extra: BaseItemDto[] = Array.from({ length: GRID_SIZE - base.length }, (_, index) => ({
		Id: `perf-grid-${String(index).padStart(3, '0')}`,
		Name: `Perf ${index}`,
		Type: 'Movie' as const,
		MediaType: 'Video',
		ProductionYear: 2000 + (index % 20),
		Genres: ['Action'],
		OfficialRating: 'R',
		Studios: [{ Id: 'studio-warner', Name: 'Warner Bros.' }],
		ImageTags: { Primary: `perf-tag-${index}` }
	}));

	return [...base, ...extra];
}

test('mémoire — grille de 500 items', async ({ page }) => {
	const budgets = loadBudgets();
	const items = fiveHundredMovies();

	// Handler en dernier : il gagne sur celui de `mockMediaGridRoutes` et sert
	// les 500 items par pages de 100, comme un vrai serveur.
	await page.route(
		(url) => url.pathname === '/Items',
		(route) => {
			const url = new URL(route.request().url());
			const startIndex = Number(url.searchParams.get('startIndex') ?? '0');
			const limit = Number(url.searchParams.get('limit') ?? '100');
			return route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({
					Items: items.slice(startIndex, startIndex + limit),
					TotalRecordCount: items.length,
					StartIndex: startIndex
				})
			});
		}
	);

	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto('/web/#/movies');
	await expect(page.getByTestId('media-grid-item')).toHaveCount(100);

	// Le sentinel charge la page suivante à chaque scroll en bas de grille.
	for (let pageIndex = 1; pageIndex < GRID_SIZE / 100; pageIndex += 1) {
		await page.mouse.wheel(0, 100_000);
		await expect
			.poll(() => page.getByTestId('media-grid-item').count(), { timeout: 20_000 })
			.toBe(Math.min(GRID_SIZE, (pageIndex + 1) * 100));
	}
	await expect(page.getByTestId('media-grid-item')).toHaveCount(GRID_SIZE);

	// Laisse le rendu et les images se poser avant de lire le tas.
	await page.waitForTimeout(1_000);
	const heap = await page.evaluate(() => {
		const memory = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
		return memory?.usedJSHeapSize ?? 0;
	});

	console.log(
		`[perf] grille ${GRID_SIZE}: usedJSHeapSize=${heap} o (${(heap / 1024 / 1024).toFixed(1)} Mio)`
	);
	writeFileSync(join(REPORT, 'heap-grid500.json'), JSON.stringify({ heap, items: GRID_SIZE }));

	expect(heap, 'usedJSHeapSize de la grille de 500 items').toBeGreaterThan(0);
	expect(heap, 'usedJSHeapSize de la grille de 500 items').toBeLessThanOrEqual(
		budgets.heap.grid500Bytes.budget
	);
});
