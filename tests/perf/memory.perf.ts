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
// `--js-flags=--expose-gc` : `gc()` est appelé deux fois avant lecture, sinon la
// mesure dépend de l'instant où le GC passif daigne tourner (flake d'un run à
// l'autre, constaté sur la PR #186).
test.use({
	serviceWorkers: 'block',
	launchOptions: {
		args: ['--enable-precise-memory-info', '--js-flags=--expose-gc']
	}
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

	// Le sentinel charge la page suivante quand il entre dans le viewport
	// (`rootMargin` 600 px). On l'amène explicitement en vue : `mouse.wheel`
	// dépendait de la position du pointeur et de l'IntersectionObserver, ce qui
	// faisait parfois manquer une page (flake observé sur la PR #186).
	const sentinel = page.getByTestId('media-grid-sentinel');
	for (let pageIndex = 1; pageIndex < GRID_SIZE / 100; pageIndex += 1) {
		await sentinel.scrollIntoViewIfNeeded();
		await expect
			.poll(() => page.getByTestId('media-grid-item').count(), { timeout: 20_000 })
			.toBe(Math.min(GRID_SIZE, (pageIndex + 1) * 100));
	}
	await expect(page.getByTestId('media-grid-item')).toHaveCount(GRID_SIZE);

	// Protocole déterministe : le rendu et les images se posent (500 ms), puis
	// deux `gc()` forcés — le second ramasse ce que le premier a rendu
	// inatteignable — puis trois lectures espacées de 200 ms ; la médiane
	// absorbe un timer ou une frame de retard.
	await page.waitForTimeout(500);
	const reading = await page.evaluate(async () => {
		const memory = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
		if (!memory) throw new Error('performance.memory indisponible');
		const gc = (globalThis as unknown as { gc?: () => void }).gc;
		if (typeof gc !== 'function') {
			throw new Error('gc absent : --js-flags=--expose-gc n’a pas été appliqué');
		}

		const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
		gc();
		await pause(100);
		gc();
		await pause(200);

		const samples: number[] = [];
		for (let index = 0; index < 3; index += 1) {
			await pause(200);
			samples.push(memory.usedJSHeapSize);
		}

		const sorted = [...samples].sort((left, right) => left - right);
		return { samples, median: sorted[1]!, min: sorted[0]!, max: sorted[2]! };
	});
	const heap = reading.median;

	console.log(
		`[perf] grille ${GRID_SIZE}: usedJSHeapSize médian=${(heap / 1024 / 1024).toFixed(1)} Mio ` +
			`(lectures ${reading.samples.map((value) => value).join(', ')} o ; ` +
			`min ${(reading.min / 1024 / 1024).toFixed(1)}, max ${(reading.max / 1024 / 1024).toFixed(1)})`
	);
	writeFileSync(
		join(REPORT, 'heap-grid500.json'),
		JSON.stringify({ ...reading, heap, items: GRID_SIZE }, null, 2)
	);

	expect(heap, 'usedJSHeapSize de la grille de 500 items').toBeGreaterThan(0);
	expect(heap, 'usedJSHeapSize de la grille de 500 items').toBeLessThanOrEqual(
		budgets.heap.grid500Bytes.budget
	);
});
