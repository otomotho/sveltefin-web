import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models';

import { createHtmlValidator, messagesOf } from '../helpers/html';
import { QUEUE_ITEMS, clearQueue, mockQueueRoutes, seedQueue } from './queue';
import { signInWithFixture } from './session';

const SCREENSHOTS = 'qa/visual/queue';
// Même origine que `session.ts` : les worktrees parallèles peuvent changer de port.
const ORIGIN = process.env.E2E_ORIGIN ?? 'http://127.0.0.1:4173';

function watchConsole(page: Page): {
	consoleErrors: string[];
	pageErrors: string[];
	externalRequests: string[];
} {
	const consoleErrors: string[] = [];
	const pageErrors: string[] = [];
	const externalRequests: string[] = [];

	page.on('console', (message) => {
		if (message.type() === 'error') consoleErrors.push(message.text());
	});
	page.on('pageerror', (error) => pageErrors.push(error.message));
	page.on('request', (request) => {
		const url = request.url();
		if (!url.startsWith(`${ORIGIN}/`)) externalRequests.push(url);
	});

	return { consoleErrors, pageErrors, externalRequests };
}

/** File longue : prouve que l'élément courant est amené dans la vue. */
function longQueue(count: number): BaseItemDto[] {
	return Array.from({ length: count }, (_, index) => ({
		Id: `long-${index}`,
		Name: `Piste ${index + 1}`,
		Type: 'Audio',
		MediaType: 'Audio',
		Album: 'Longue file',
		ArtistItems: [{ Name: 'Artiste', Id: 'long-artist' }],
		RunTimeTicks: 200_000_000,
		ImageTags: { Primary: `long-tag-${index}` }
	}));
}

test.use({ serviceWorkers: 'block' });

test.beforeEach(async ({ page }) => {
	await signInWithFixture(page);
	// Après la session : son gestionnaire `**/Images/**` rend un 404 explicite
	// pour les identifiants inconnus, et le dernier gestionnaire enregistré gagne.
	await mockQueueRoutes(page);
	await seedQueue(page);
});

// Sans lecture en cours la page ne redirige pas : elle rend son état vide.
// La référence (`src/apps/legacy/controllers/playback/queue/index.js`) monte
// pour sa part un OSD de contrôle à distance : divergence de produit assumée
// dans `docs/adr/0015-routes-gate-divergences.md`.
test('sans lecture, ouvre #/queue sans redirection et affiche l’état vide', async ({ page }) => {
	await clearQueue(page);
	await page.goto('/web/#/queue');

	await expect(page).toHaveURL(/#\/queue$/);
	await expect(page.getByTestId('queue-page')).toBeVisible();
	await expect(page.getByRole('heading', { level: 1, name: 'File de lecture' })).toBeVisible();
	await expect(page.getByTestId('queue-empty')).toBeVisible();
	await expect(page.getByTestId('queue-item')).toHaveCount(0);
});

test('affiche la file restaurée avec audio et vidéo et l’élément courant', async ({ page }) => {
	const { consoleErrors, pageErrors, externalRequests } = watchConsole(page);
	const itemRequests: URL[] = [];
	page.on('request', (request) => {
		const url = new URL(request.url());
		if (
			url.pathname === '/Items' &&
			(url.searchParams.getAll('ids').length > 0 || url.searchParams.getAll('ids[]').length > 0)
		) {
			itemRequests.push(url);
		}
	});

	await page.goto('/web/#/queue');

	await expect(page.getByTestId('queue-page')).toBeVisible();
	await expect(page.getByRole('heading', { level: 1, name: 'File de lecture' })).toBeVisible();
	await expect(page.getByTestId('queue-count')).toHaveText('3 éléments');

	const rows = page.getByTestId('queue-item');
	await expect(rows).toHaveCount(3);
	await expect(rows.nth(0)).toContainText('One More Time');
	await expect(rows.nth(0)).toContainText('Daft Punk');
	await expect(rows.nth(1)).toContainText('Severance');
	await expect(rows.nth(1)).toContainText('1.2 - The Beginning');
	await expect(rows.nth(2)).toContainText('Aerodynamic');

	// L'élément en cours est identifiable une seule fois.
	await expect(rows.nth(0)).toHaveAttribute('aria-current', 'true');
	await expect(page.getByTestId('queue-current')).toHaveCount(1);
	await expect(rows.nth(0).getByTestId('queue-current')).toHaveText('En cours');

	// Une seule requête de métadonnées, bornée aux identifiants de la file.
	expect(itemRequests).toHaveLength(1);
	const ids = [
		...itemRequests[0]!.searchParams.getAll('ids'),
		...itemRequests[0]!.searchParams.getAll('ids[]')
	]
		.flatMap((value) => value.split(','))
		.filter(Boolean);
	for (const item of QUEUE_ITEMS) expect(ids).toContain(item.Id);

	expect(consoleErrors).toEqual([]);
	expect(pageErrors).toEqual([]);
	expect(externalRequests).toEqual([]);
});

test('réordonne au clavier, garde l’élément courant et annonce le déplacement', async ({
	page
}) => {
	await page.goto('/web/#/queue');
	const rows = page.getByTestId('queue-item');
	await expect(rows).toHaveCount(3);

	await rows.nth(0).getByTestId('queue-move-down').click();

	await expect(rows.nth(0)).toContainText('Severance');
	await expect(rows.nth(1)).toContainText('One More Time');
	await expect(rows.nth(1)).toHaveAttribute('aria-current', 'true');
	await expect(rows.nth(1).getByTestId('queue-move-down')).toBeFocused();
	await expect(page.getByTestId('queue-announcer')).toContainText(
		'One More Time déplacé en position 2'
	);

	await rows.nth(1).getByTestId('queue-move-up').click();

	await expect(rows.nth(0)).toContainText('One More Time');
	await expect(rows.nth(0)).toHaveAttribute('aria-current', 'true');
	// Monter depuis la première ligne rend « Monter » inactif : le focus reste
	// dans la ligne, sur « Descendre ».
	await expect(rows.nth(0).getByTestId('queue-move-down')).toBeFocused();
});

test('réordonne par glisser-déposer', async ({ page }) => {
	await page.goto('/web/#/queue');
	const rows = page.getByTestId('queue-item');
	await expect(rows).toHaveCount(3);

	await rows.nth(0).dragTo(rows.nth(2));

	await expect(rows.nth(0)).toContainText('Severance');
	await expect(rows.nth(1)).toContainText('Aerodynamic');
	await expect(rows.nth(2)).toContainText('One More Time');
	await expect(rows.nth(2)).toHaveAttribute('aria-current', 'true');
});

test('retire un élément et transfère le marqueur sans perdre la file', async ({ page }) => {
	await page.goto('/web/#/queue');
	const rows = page.getByTestId('queue-item');
	await expect(rows).toHaveCount(3);

	await rows.nth(1).getByTestId('queue-remove').click();

	await expect(rows).toHaveCount(2);
	await expect(page.getByTestId('queue-count')).toHaveText('2 éléments');
	await expect(rows.nth(0)).toContainText('One More Time');
	await expect(rows.nth(0)).toHaveAttribute('aria-current', 'true');
	// La ligne annonce le titre affiché (la série, comme `getItemTextLines`).
	await expect(page.getByTestId('queue-announcer')).toContainText(
		'Severance retiré de la file'
	);
});

test('saute à un élément et y déplace la lecture', async ({ page }) => {
	await page.goto('/web/#/queue');
	const rows = page.getByTestId('queue-item');
	await expect(rows).toHaveCount(3);

	await rows.nth(2).getByTestId('queue-item-main').click();

	await expect(rows.nth(2)).toHaveAttribute('aria-current', 'true');
	await expect(rows.nth(0)).not.toHaveAttribute('aria-current');
	await expect(page.getByTestId('queue-current')).toHaveCount(1);
});

test('amène l’élément courant dans la vue au chargement d’une longue file', async ({ page }) => {
	const items = longQueue(30);
	await seedQueue(page, items, 25);
	await mockQueueRoutes(page, items);

	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/web/#/queue');

	const rows = page.getByTestId('queue-item');
	await expect(rows).toHaveCount(30);
	await expect(rows.nth(25)).toHaveAttribute('aria-current', 'true');
	await expect(rows.nth(25)).toBeInViewport();
});

test('plein écran : occupe la hauteur et monte la règle de masquage', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto('/web/#/queue');
	await expect(page.getByTestId('queue-page')).toBeVisible();

	// Preuve complète (barre visible → cachée → visible à la sortie) dans
	// `queue-now-playing.e2e.ts`, qui démarre une vraie session audio.
	const hidesBar = await page.evaluate(
		() => document.head.querySelectorAll('style[data-queue-fullscreen]').length
	);
	expect(hidesBar).toBe(1);

	const box = await page.getByTestId('queue-page').boundingBox();
	expect(box?.height ?? 0).toBeGreaterThanOrEqual(800);
});

test('aucun débordement horizontal à 390, 1440 et 1920', async ({ page }) => {
	for (const width of [390, 1440, 1920]) {
		await page.setViewportSize({ width, height: 900 });
		await page.goto('/web/#/queue');
		await expect(page.getByTestId('queue-item').first()).toBeVisible();

		const overflow = await page.evaluate(
			() => document.documentElement.scrollWidth - document.documentElement.clientWidth
		);
		expect(overflow, `file à ${width}px`).toBe(0);
	}
});

test('le DOM rendu passe html-validate', async ({ page }) => {
	await page.goto('/web/#/queue');
	await expect(page.getByTestId('queue-item').first()).toBeVisible();

	const report = await createHtmlValidator({ frameworkShell: true }).validateString(
		await page.content()
	);
	expect(messagesOf(report), '#/queue').toEqual([]);
	expect(report.valid, '#/queue').toBe(true);
});

test.describe('porte visuelle', () => {
	mkdirSync(SCREENSHOTS, { recursive: true });

	const viewports = [
		{ name: '390x844', width: 390, height: 844 },
		{ name: '1440x900', width: 1440, height: 900 },
		{ name: '1920x1080', width: 1920, height: 1080 }
	];

	for (const viewport of viewports) {
		test(`file ${viewport.name}`, async ({ page }) => {
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await page.goto('/web/#/queue');
			await expect(page.getByTestId('queue-item').first()).toBeVisible();
			await page.screenshot({ path: `${SCREENSHOTS}/file-${viewport.name}.png` });
		});

		test(`file vide ${viewport.name}`, async ({ page }) => {
			await clearQueue(page);
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await page.goto('/web/#/queue');
			await expect(page.getByTestId('queue-empty')).toBeVisible();
			await page.screenshot({ path: `${SCREENSHOTS}/vide-${viewport.name}.png` });
		});
	}

	test('après réordonnancement 390x844', async ({ page }) => {
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto('/web/#/queue');
		await page.getByTestId('queue-item').first().getByTestId('queue-move-down').click();
		await expect(page.getByTestId('queue-item').nth(1)).toHaveAttribute('aria-current', 'true');
		await page.screenshot({ path: `${SCREENSHOTS}/reordonne-390x844.png` });
	});

	test('après réordonnancement 1440x900', async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/web/#/queue');
		await page.getByTestId('queue-item').first().getByTestId('queue-move-down').click();
		await expect(page.getByTestId('queue-item').nth(1)).toHaveAttribute('aria-current', 'true');
		await page.screenshot({ path: `${SCREENSHOTS}/reordonne-1440x900.png` });
	});

	test('focus clavier 1440x900', async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/web/#/queue');
		const button = page.getByTestId('queue-item').first().getByTestId('queue-move-down');
		await button.focus();
		await expect(button).toBeFocused();
		await page.screenshot({ path: `${SCREENSHOTS}/focus-clavier-1440x900.png` });
	});
});
