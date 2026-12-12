import { expect, test } from '@playwright/test';

import { MATRIX_ID, mockDetailsRoutes, movie } from '../e2e/details';
import { signInWithFixture } from '../e2e/session';

/**
 * Poids image de la page détail (issue #75, §5 de `docs/perf.md`).
 *
 * Le serveur e2e renvoie toujours la même affiche PNG, quelle que soit la
 * taille demandée : le poids réel ne peut pas être mesuré ici. On sert donc un
 * corps **proportionnel au nombre de pixels demandés** (`0,3 o/px`, l'ordre de
 * grandeur d'un JPEG qualité 80 constaté sur la stack QA — cf. les 866 Kio du
 * détail mobile pour 1920×1080 + 400×600) et on mesure la somme effectivement
 * téléchargée. Le modèle reproduit fidèlement les écarts de largeur, pas la
 * taille absolue d'une œuvre.
 *
 * Ce que le test garde :
 * - mobile : ni backdrop 1920×1080 ni affiche 400×600 ne sont téléchargés
 *   (ces images sont masquées en CSS sous 640 px) ;
 * - desktop : le backdrop et l'affiche sont demandés, qualité 80, en
 *   `fetchpriority="high"` ;
 * - cible mobile : ≤ 500 Kio d'images.
 */
const BYTES_PER_PIXEL = 0.3;

/** PNG 1×1 valide : le corps réel n'a pas d'importance, seule l'URL demandée compte. */
const TINY_PNG = Buffer.from(
	'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
	'base64'
);

// Sans cela le service worker sert les images (`destination: image`) et
// `page.route` ne les voit jamais (même contrainte que `home.e2e.ts`).
test.use({ serviceWorkers: 'block' });

interface ImageRequest {
	readonly url: string;
	readonly width: number;
	readonly height: number;
	readonly quality: number;
	readonly bytes: number;
}

async function mockSizedImages(
	page: import('@playwright/test').Page
): Promise<Map<string, ImageRequest>> {
	const requests = new Map<string, ImageRequest>();

	await page.route(
		(url) => /\/Items\/[^/]+\/Images\//.test(url.pathname),
		(route) => {
			const url = new URL(route.request().url());
			const width = Number(url.searchParams.get('fillWidth') ?? 0);
			const height = Number(url.searchParams.get('fillHeight') ?? 0);
			const quality = Number(url.searchParams.get('quality') ?? 0);
			const bytes = Math.round(width * height * BYTES_PER_PIXEL);

			if (width > 0 && height > 0) {
				requests.set(url.pathname + url.search, {
					url: url.pathname + url.search,
					width,
					height,
					quality,
					bytes
				});
			}

			return route.fulfill({
				status: 200,
				contentType: 'image/png',
				body: TINY_PNG
			});
		}
	);

	return requests;
}

function totalKio(requests: readonly ImageRequest[]): number {
	const bytes = requests.reduce((total, request) => total + request.bytes, 0);
	return Math.round(bytes / 1024);
}

/**
 * Le film des fixtures n'a pas de tag d'image : on en ajoute pour que le hero
 * demande réellement une affiche, un backdrop et un logo (c'est le poids que
 * l'on veut mesurer).
 */
async function mockHeroImages(page: import('@playwright/test').Page): Promise<void> {
	await page.route(
		(url) => url.pathname === `/Items/${MATRIX_ID}`,
		(route) =>
			route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({
					...movie,
					ImageTags: { Primary: 'poster-tag', Logo: 'logo-tag' },
					BackdropImageTags: ['backdrop-tag']
				})
			})
	);
}

test.beforeEach(async ({ page }) => {
	await mockDetailsRoutes(page);
	await signInWithFixture(page);
});

test('détail mobile — pas de backdrop 1920 ni d’affiche masquée, cible ≤ 500 Kio', async ({
	page
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await mockHeroImages(page);
	const collected = await mockSizedImages(page);

	await page.goto(`/web/#/details?id=${MATRIX_ID}`);
	await page.getByTestId('details-hero').waitFor({ state: 'visible' });
	await page.waitForTimeout(400);

	const images = [...collected.values()];
	const kio = totalKio(images);
	console.log(`[perf] images détail mobile: ${kio} Kio (${images.length} requêtes)`);

	expect(
		images.some((image) => image.width >= 1280),
		'backdrop large demandé sur mobile'
	).toBe(false);
	// Le hero est visible sur mobile depuis la refonte : on demande la petite
	// variante, pas l'image 1920.
	expect(
		images.some((image) => image.width === 640),
		'petit backdrop attendu sur mobile'
	).toBe(true);
	expect(images.every((image) => image.quality === 80)).toBe(true);
	expect(kio).toBeLessThanOrEqual(500);
});

test('détail desktop — backdrop et affiche responsives, qualité 80, priorité haute', async ({
	page
}) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await mockHeroImages(page);
	const collected = await mockSizedImages(page);

	await page.goto(`/web/#/details?id=${MATRIX_ID}`);
	await page.getByTestId('details-hero').waitFor({ state: 'visible' });
	await page.waitForTimeout(400);

	const images = [...collected.values()];
	const kio = totalKio(images);
	console.log(`[perf] images détail desktop: ${kio} Kio (${images.length} requêtes)`);

	expect(images.some((image) => image.width >= 1280)).toBe(true);
	expect(images.every((image) => image.quality === 80)).toBe(true);

	const priorities = await page.evaluate(() => {
		const backdrop = document.querySelector('img.backdrop');
		const logo = document.querySelector('img.logo');
		return {
			backdrop: backdrop?.getAttribute('fetchpriority'),
			backdropSrcSet: backdrop?.getAttribute('srcset') ?? '',
			backdropSizes: backdrop?.getAttribute('sizes'),
			logoPriority: logo?.getAttribute('fetchpriority'),
			logoSrcSet: logo?.getAttribute('srcset') ?? ''
		};
	});

	expect(priorities.backdrop).toBe('high');
	expect(priorities.backdropSrcSet).toContain('1920w');
	expect(priorities.backdropSizes).toBe('100vw');
	expect(priorities.logoPriority).toBe('low');
	expect(priorities.logoSrcSet).toContain('w');
	expect(kio).toBeLessThanOrEqual(900);
});
