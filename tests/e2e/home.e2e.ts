import { expect, test } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';

import { resumeResponse } from '../fixtures/api';
import { createHtmlValidator, messagesOf } from '../helpers/html';
import { mockHomeRoutes, signInWithFixture } from './session';

const BUILD_INDEX = 'build/index.html';
const SCREENSHOTS = 'qa/visual/home';
const MATRIX_ID = '7a6b5c4d3e2f10908172a3b4c5d6e7f8';
const SECTION_IDS = [
	'smalllibrarytiles',
	'resume',
	'nextup',
	'latest:11111111111111111111111111111111',
	'latest:22222222222222222222222222222222',
	'latest:33333333333333333333333333333333'
];

const HOME_HEADINGS = [
	'Mes médias',
	'Continuer de regarder',
	'À suivre',
	'Films, ajouts récents',
	'Séries, ajouts récents',
	'Musique, ajouts récents'
];

function watchConsole(page: import('@playwright/test').Page): {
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
		if (!url.startsWith('http://127.0.0.1:4173/')) externalRequests.push(url);
	});

	return { consoleErrors, pageErrors, externalRequests };
}

// Les images de cartes sont servies par le service worker (destination `image`) :
// on le bloque ici pour que `page.route` intercepte réellement les visuels. Le
// service worker a sa propre suite (`service-worker.e2e.ts`).
test.use({ serviceWorkers: 'block' });

// Depuis la garde de session (#12), l'accueil exige un utilisateur connecté.
test.beforeEach(async ({ page }) => {
	await signInWithFixture(page);
});

test('affiche les sections de la référence, dans l’ordre, sans erreur console', async ({
	page
}) => {
	const { consoleErrors, pageErrors, externalRequests } = watchConsole(page);

	await page.goto('/web/#/home');
	await expect(page.getByTestId('home-page')).toBeVisible();

	for (const heading of HOME_HEADINGS) {
		await expect(page.getByRole('heading', { level: 2, name: heading })).toBeVisible();
	}

	const sections = page.getByTestId('home-section');
	await expect(sections).toHaveCount(SECTION_IDS.length);
	expect(
		await sections.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-section-id')))
	).toEqual(SECTION_IDS);

	expect(consoleErrors).toEqual([]);
	expect(pageErrors).toEqual([]);
	expect(externalRequests).toEqual([]);
});

test('les tuiles de bibliothèque ouvrent leur vue, les médias leur fiche', async ({ page }) => {
	await page.goto('/web/#/home');
	await expect(page.getByTestId('home-page')).toBeVisible();

	const cards = page.getByTestId('home-card');
	await expect(cards.first()).toBeVisible();
	const hrefs = await cards.evaluateAll((nodes) =>
		nodes.map((node) => node.getAttribute('href') ?? '')
	);

	expect(hrefs.length).toBeGreaterThan(0);
	// Les trois tuiles « Mes médias » des fixtures ouvrent leur vue de bibliothèque,
	// pas la fiche du dossier (qui n'affiche aucune grille).
	expect(hrefs).toEqual(
		expect.arrayContaining([
			'#/movies?topParentId=11111111111111111111111111111111&collectionType=movies',
			'#/tv?topParentId=22222222222222222222222222222222&collectionType=tvshows',
			'#/music?topParentId=33333333333333333333333333333333&collectionType=music'
		])
	);

	await page.locator('[data-testid="home-card"][href^="#/movies?"]').first().click();
	await expect(page).toHaveURL(/#\/movies\?topParentId=/);
	await expect(page.getByTestId('media-grid-page')).toBeVisible();

	// Une carte de média garde la fiche détails.
	await page.goto('/web/#/home');
	await page.locator('[data-testid="home-card"][href^="#/details?id="]').first().click();
	await expect(page).toHaveURL(/#\/details\?id=.+$/);
	await expect(page.getByTestId('details-page')).toBeVisible();
});

test('une affiche en échec bascule sur le monogramme, jamais une boîte vide', async ({ page }) => {
	await page.route('**/Items/7a6b5c4d3e2f10908172a3b4c5d6e7f8/Images/**', (route) =>
		route.fulfill({ status: 404, body: '' })
	);

	await page.goto('/web/#/home');
	const card = page
		.locator('[data-section-id="resume"]')
		.getByRole('link', { name: /the matrix/i });

	await expect(card.locator('.card-fallback')).toHaveText('T');
	await expect(card.locator('img')).toHaveCount(0);
});

test('un clic sur une carte de reprise ouvre la page détails attendue par #28', async ({
	page
}) => {
	await page.goto('/web/#/home');
	const resumeSection = page.locator('[data-section-id="resume"]');
	await expect(resumeSection).toBeVisible();

	const matrix = resumeSection.getByRole('link', { name: /the matrix/i });
	await expect(matrix).toHaveAttribute('href', '#/details?id=7a6b5c4d3e2f10908172a3b4c5d6e7f8');
	await matrix.click();
	await expect(page).toHaveURL(/#\/details\?id=7a6b5c4d3e2f10908172a3b4c5d6e7f8$/);
});

test('aucun layout shift mesurable après l’arrivée des données', async ({ page }) => {
	await page.addInitScript(() => {
		(window as unknown as { __cls?: number }).__cls = 0;
		new PerformanceObserver((list) => {
			for (const entry of list.getEntries()) {
				const shift = entry as PerformanceEntry & { hadRecentInput?: boolean; value?: number };
				if (!shift.hadRecentInput) {
					(window as unknown as { __cls?: number }).__cls =
						((window as unknown as { __cls?: number }).__cls ?? 0) + (shift.value ?? 0);
				}
			}
		}).observe({ type: 'layout-shift', buffered: true });
	});

	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto('/web/#/home');
	await expect(page.getByRole('heading', { level: 2, name: 'Mes médias' })).toBeVisible();
	await page.waitForLoadState('networkidle');
	await page.waitForTimeout(300);

	const cls = await page.evaluate(() => (window as unknown as { __cls?: number }).__cls ?? 0);
	expect(cls).toBeLessThan(0.02);
});

test('le DOM rendu passe html-validate sans erreur', async ({ page }) => {
	await page.goto('/web/#/home');
	await expect(page.getByRole('heading', { level: 2, name: 'Mes médias' })).toBeVisible();

	const report = await createHtmlValidator({ frameworkShell: true }).validateString(
		await page.content()
	);

	expect(messagesOf(report)).toEqual([]);
	expect(report.valid).toBe(true);
});

test('aucun débordement horizontal aux trois largeurs', async ({ page }) => {
	for (const width of [390, 1440, 1920]) {
		await page.setViewportSize({ width, height: 900 });
		await page.goto('/web/#/home');
		await expect(page.getByRole('heading', { level: 2, name: 'Mes médias' })).toBeVisible();

		const overflow = await page.evaluate(
			() => document.documentElement.scrollWidth - document.documentElement.clientWidth
		);
		expect(overflow, `débordement à ${width}px`).toBe(0);
	}
});

test('le billboard met en avant la première reprise, une seule image ≤ 1920', async ({
	page
}) => {
	await page.goto('/web/#/home');

	const billboard = page.getByTestId('home-billboard');
	await expect(billboard).toBeVisible();
	await expect(billboard.getByRole('heading', { level: 2, name: 'The Matrix' })).toBeVisible();

	await expect(page.getByTestId('billboard-play')).toHaveAttribute(
		'href',
		new RegExp(`^#/video\\?id=${MATRIX_ID}`)
	);
	await expect(page.getByTestId('billboard-details')).toHaveAttribute(
		'href',
		`#/details?id=${MATRIX_ID}`
	);

	// Un seul item mis en avant, donc une seule image de fond, plafonnée à 1920.
	const images = billboard.locator('img.backdrop');
	await expect(images).toHaveCount(1);
	const srcset = (await images.getAttribute('srcset')) ?? '';
	const widths = [...srcset.matchAll(/\s(\d+)w/g)].map((match) => Number(match[1]));
	expect(widths).toEqual([960, 1440, 1920]);
	expect(Math.max(...widths)).toBeLessThanOrEqual(1920);
});

test('les rangées exposent des flèches qui font défiler, avec fondu aux bords', async ({
	page
}) => {
	// Douze reprises pour garantir un débordement à toutes les largeurs desktop.
	const many = {
		Items: Array.from({ length: 12 }, (_, index) => ({
			...resumeResponse.Items[0],
			Id: `copy-${index}`,
			Name: `Copy ${index + 1}`
		})),
		TotalRecordCount: 12,
		StartIndex: 0
	};
	await page.route('**/UserItems/Resume**', (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(many)
		})
	);

	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto('/web/#/home');

	const section = page.locator('[data-section-id="resume"]');
	const row = section.getByTestId('home-row');
	const next = section.getByTestId('home-row-next');
	const prev = section.getByTestId('home-row-prev');

	await expect(next).toBeEnabled();
	await expect(prev).toBeDisabled();
	await expect(row).toHaveAttribute('data-fade-end', 'true');
	await expect(row).toHaveAttribute('data-fade-start', 'false');

	expect(await row.evaluate((element) => element.scrollLeft)).toBe(0);
	await next.click();
	await expect
		.poll(() => row.evaluate((element) => Math.round(element.scrollLeft)))
		.toBeGreaterThan(0);

	await expect(prev).toBeEnabled();
	await expect(row).toHaveAttribute('data-fade-start', 'true');
});

test('les cartes portent un badge d’épisodes non vus et une action au focus', async ({
	page
}) => {
	await page.goto('/web/#/home');

	const seriesCard = page
		.locator('[data-section-id^="latest:22222222222222222222222222222222"]')
		.getByRole('link', { name: /severance/i });
	await expect(seriesCard.locator('.badge')).toHaveText('5');

	// L'overlay de lecture apparaît au focus clavier, pas seulement au survol.
	const overlay = seriesCard.locator('.card-overlay');
	await expect(overlay).toHaveCSS('opacity', '0');
	await seriesCard.focus();
	await expect(overlay).toHaveCSS('opacity', '1');
});

test('la coquille reste bornée et lisible à 2560, sans carte de 175 px figée', async ({
	page
}) => {
	await page.setViewportSize({ width: 2560, height: 1440 });
	await page.goto('/web/#/home');
	await expect(page.getByRole('heading', { level: 2, name: 'Mes médias' })).toBeVisible();

	const rows = page.locator('.home-rows');
	const box = await rows.boundingBox();
	expect(box).not.toBeNull();
	// Gouttière 48 px de chaque côté, contenu plafonné à 1800 px.
	expect(box!.width).toBeGreaterThan(1700);
	expect(box!.width).toBeLessThanOrEqual(1800.5);

	const card = await page.getByTestId('home-card').first().boundingBox();
	expect(card).not.toBeNull();
	expect(card!.width).toBeGreaterThan(175);

	const overflow = await page.evaluate(
		() => document.documentElement.scrollWidth - document.documentElement.clientWidth
	);
	expect(overflow).toBe(0);
});

test('les assets du fallback sont relatifs', () => {
	const index = readFileSync(BUILD_INDEX, 'utf8');

	expect(index).not.toMatch(/(?:src|href)="\/(?!\/)/);
	expect(index).not.toMatch(/import\("\/(?:_app|web)\//);
	expect(index).toMatch(/href="_app\//);
	expect(index).toMatch(/import\("\.\/_app\//);
});

test.describe('porte visuelle', () => {
	mkdirSync(SCREENSHOTS, { recursive: true });

	const viewports = [
		{ name: 'mobile-390x844', width: 390, height: 844 },
		{ name: 'desktop-1440x900', width: 1440, height: 900 },
		{ name: 'tv-1920x1080', width: 1920, height: 1080 }
	];

	for (const viewport of viewports) {
		test(`chargé ${viewport.name}`, async ({ page }) => {
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await page.goto('/web/#/home');
			await expect(page.getByRole('heading', { level: 2, name: 'Mes médias' })).toBeVisible();
			await page.waitForLoadState('networkidle');
			await page.waitForTimeout(200);

			await page.screenshot({ path: `${SCREENSHOTS}/${viewport.name}.png` });
		});
	}

	test('chargement squelette 390x844', async ({ page }) => {
		await page.setViewportSize({ width: 390, height: 844 });
		await mockHomeRoutes(page);
		await page.route('**/UserViews**', async (route) => {
			await new Promise((resolve) => setTimeout(resolve, 2_500));
			await route.continue();
		});

		await page.goto('/web/#/home');
		await expect(page.getByTestId('home-skeleton-card').first()).toBeVisible();
		await page.screenshot({ path: `${SCREENSHOTS}/chargement-mobile-390x844.png` });
	});

	test('erreur d’une section 1440x900', async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.route('**/Shows/NextUp**', (route) =>
			route.fulfill({
				status: 500,
				contentType: 'application/json',
				body: JSON.stringify({ message: 'boom' })
			})
		);

		await page.goto('/web/#/home');
		await expect(page.getByTestId('home-page')).toBeVisible();
		await expect(page.getByRole('alert')).toBeVisible();
		await expect(page.getByRole('heading', { level: 2, name: 'Mes médias' })).toBeVisible();
		await expect(
			page.getByRole('heading', { level: 2, name: 'Continuer de regarder' })
		).toBeVisible();

		await page.screenshot({ path: `${SCREENSHOTS}/erreur-section-1440x900.png` });
	});

	test('focus-clavier 1440x900', async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/web/#/home');
		await expect(page.getByTestId('home-card').first()).toBeVisible();

		for (let index = 0; index < 40; index += 1) {
			await page.keyboard.press('Tab');
			const focused = await page.evaluate(
				() => document.activeElement?.getAttribute('data-testid') ?? ''
			);
			if (focused === 'home-card') break;
		}

		await expect(page.getByTestId('home-card').first()).toBeFocused();
		await page.screenshot({ path: `${SCREENSHOTS}/focus-clavier-1440x900.png` });
	});
});
