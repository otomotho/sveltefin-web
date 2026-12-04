import { expect, test } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { mockDetailsRoutes } from '../e2e/details';
import { mockMediaGridRoutes } from '../e2e/media-grid';
import { signInWithFixture } from '../e2e/session';
import { loadBudgets } from './lib';

const REPORT = join(process.cwd(), 'perf/report');
/** Une mutation « pleine grille » remplacerait les 100 cartes d'un coup. */
const FULL_GRID = 100;

test.use({ serviceWorkers: 'block' });

test.beforeAll(() => {
	mkdirSync(REPORT, { recursive: true });
});

test.beforeEach(async ({ page }) => {
	await mockDetailsRoutes(page);
	await signInWithFixture(page);
	await mockMediaGridRoutes(page);
});

/**
 * Changement de filtre : on observe la liste rendue (pas le conteneur de page)
 * pendant que le filtre s'applique. Un re-render complet se reconnaît à un
 * enregistrement `childList` qui ajoute ou retire la grille entière ; une mise
 * à jour incrémentale ne touche que les cartes concernées.
 */
test('changement de filtre — pas de re-render complet', async ({ page }) => {
	const budgets = loadBudgets();

	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto('/web/#/movies');
	await expect(page.getByTestId('media-grid-item')).toHaveCount(100);

	const list = page.getByTestId('media-grid');
	await expect(list).toBeVisible();
	// Marqueurs de survie : la page et la barre d'outils doivent survivre au
	// filtre. Seule la liste a le droit d'être remplacée (elle repasse par un
	// état de chargement, comme la référence qui interroge le serveur).
	await page.evaluate(() => {
		const pageRoot = document.querySelector('[data-testid="media-grid-page"]');
		const header = document.querySelector('.page-header');
		if (pageRoot) (pageRoot as HTMLElement).dataset.perfMark = 'page';
		if (header) (header as HTMLElement).dataset.perfMark = 'header';
	});

	await page.evaluate(() => {
		// Observé sur `body` : une grille remplacée de zéro ne produit aucune
		// mutation sur l'ancien `<ul>`, mais le retrait de ses 100 `<li>` se voit
		// ici — c'est précisément le signal d'un re-render complet.
		const target = document.body;
		const state = {
			total: 0,
			childList: 0,
			maxBatch: 0,
			removed: 0,
			added: 0,
			records: [] as Array<{ added: number; removed: number }>
		};
		(window as unknown as { __perfMutations: typeof state }).__perfMutations = state;
		const observer = new MutationObserver((mutations) => {
			for (const mutation of mutations) {
				state.total += 1;
				if (mutation.type !== 'childList') continue;
				state.childList += 1;
				const added = mutation.addedNodes.length;
				const removed = mutation.removedNodes.length;
				state.removed += removed;
				state.added += added;
				state.maxBatch = Math.max(state.maxBatch, added + removed);
				state.records.push({ added, removed });
			}
		});
		observer.observe(target, { childList: true, subtree: true, characterData: true });
	});

	await page.getByRole('button', { name: /^filtrer$/i }).click();
	await expect(page.getByTestId('media-grid-filter-panel')).toBeVisible();
	await page.getByRole('checkbox', { name: 'Action', exact: true }).check();
	await expect(page.getByTestId('media-grid-filter-chips')).toContainText('Action');
	await expect.poll(() => page.getByTestId('media-grid-item').count()).toBeLessThan(100);
	// Laisse les mises à jour post-filtre (puces, compteur) se terminer.
	await page.waitForTimeout(500);

	const state = await page.evaluate(
		() =>
			(window as unknown as {
				__perfMutations: {
					total: number;
					childList: number;
					maxBatch: number;
					removed: number;
					added: number;
					records: unknown[];
				};
			}).__perfMutations
	);
	const survived = await page.evaluate(() => ({
		page: document.querySelector('[data-perf-mark="page"]') !== null,
		header: document.querySelector('[data-perf-mark="header"]') !== null
	}));

	console.log(
		`[perf] filtre: total=${state.total}, childList=${state.childList}, plus gros lot=${state.maxBatch}, ` +
			`page conservée=${survived.page}, en-tête conservé=${survived.header}`
	);
	writeFileSync(
		join(REPORT, 'filter-mutations.json'),
		JSON.stringify({ ...state, survived }, null, 2)
	);

	expect(survived.page, 'la page de grille survit au changement de filtre').toBe(true);
	expect(survived.header, "l'en-tête de grille survit au changement de filtre").toBe(true);
	expect(state.childList, 'mutations childList pendant le filtre').toBeGreaterThan(0);
	// Le seuil porte sur le plus gros lot : sous la taille de la grille, la
	// liste est mise à jour carte par carte, jamais démontée puis remontée.
	expect(state.maxBatch, 'plus gros remplacement DOM sur un changement de filtre').toBeLessThan(
		FULL_GRID
	);
	expect(state.total, 'mutations DOM totales pendant le filtre').toBeLessThanOrEqual(
		budgets.filter.mutations.budget
	);
});
