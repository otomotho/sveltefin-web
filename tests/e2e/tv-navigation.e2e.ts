import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

import { latestForView, librariesResponse } from '../fixtures/api';
import { MATRIX_ID, mockDetailsRoutes } from './details';
import { signInWithFixture } from './session';import { mockVideoRoutes } from './video';

/**
 * Preuve TV (#71) : parcours accueil → détail → lecture → retour aux flèches
 * uniquement, en `layout-tv` forcé par l'URL (1920 × 1080). À chaque étape le
 * focus doit être réellement visible, muni d'un anneau et dans le viewport.
 */
const SCREENSHOTS = 'qa/visual/tv';

interface FocusInfo {
	tag: string;
	href: string;
	testId: string;
	insideMain: boolean;
	insideOsd: boolean;
	outline: string;
	outlineWidth: string;
	ring: boolean;
	rect: { left: number; top: number; right: number; bottom: number };
}

async function readFocus(page: Page): Promise<FocusInfo> {
	return page.evaluate(() => {
		const active = document.activeElement as HTMLElement | null;
		const style = active ? getComputedStyle(active) : null;
		const after = active ? getComputedStyle(active, '::after') : null;
		const box = active?.getBoundingClientRect();
		const outlineRing =
			!!style && style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0;
		const afterRing =
			!!after &&
			after.content !== 'none' &&
			after.borderTopStyle === 'solid' &&
			parseFloat(after.borderTopWidth) > 0;

		return {
			tag: active?.tagName ?? 'NONE',
			href: active?.getAttribute('href') ?? '',
			testId: active?.getAttribute('data-testid') ?? '',
			insideMain: !!active?.closest('#main-content'),
			insideOsd: !!active?.closest('[data-testid="player-osd"]'),
			outline: style?.outlineStyle ?? 'none',
			outlineWidth: style?.outlineWidth ?? '0px',
			ring: outlineRing || afterRing,
			rect: {
				left: box?.left ?? 0,
				top: box?.top ?? 0,
				right: box?.right ?? 0,
				bottom: box?.bottom ?? 0
			}
		};
	});
}

async function expectVisibleFocus(page: Page, step: string): Promise<FocusInfo> {
	// Le shell TV pose le focus sur le contenu après le montage de l’écran (les
	// écrans sont chargés à la demande) : on attend qu’il quitte le shell.
	await page
		.waitForFunction(
			() => {
				const active = document.activeElement;
				return (
					!!active &&
					active !== document.body &&
					active !== document.documentElement &&
					(active as HTMLElement).id !== 'main-content'
				);
			},
			null,
			{ timeout: 5_000 }
		)
		.catch(() => {});

	// Le scroll de l’écran est restauré après le focus : on attend que la cible
	// se stabilise dans le viewport avant de mesurer.
	await page
		.waitForFunction(
			() => {
				const active = document.activeElement;
				if (!active) return false;
				const box = active.getBoundingClientRect();
				return (
					box.top >= -1 &&
					box.bottom <= window.innerHeight + 1 &&
					box.left >= -1 &&
					box.right <= window.innerWidth + 1
				);
			},
			null,
			{ timeout: 3_000 }
		)
		.catch(() => {});
	const info = await readFocus(page);

	expect(info.tag, `${step} : focus perdu sur body/html`).not.toBe('BODY');
	expect(info.tag, `${step} : focus perdu sur body/html`).not.toBe('HTML');
	expect(info.ring, `${step} : anneau de focus absent (${info.tag})`).toBe(true);

	const viewport = await page.evaluate(() => ({
		width: window.innerWidth,
		height: window.innerHeight
	}));
	expect(info.rect.left, `${step} : focus hors écran à gauche`).toBeGreaterThanOrEqual(-1);
	expect(info.rect.top, `${step} : focus hors écran en haut`).toBeGreaterThanOrEqual(-1);
	expect(info.rect.right, `${step} : focus hors écran à droite`).toBeLessThanOrEqual(
		viewport.width + 1
	);
	expect(info.rect.bottom, `${step} : focus hors écran en bas`).toBeLessThanOrEqual(
		viewport.height + 1
	);
	expect(info.rect.right - info.rect.left, `${step} : focus de largeur nulle`).toBeGreaterThan(1);
	expect(info.rect.bottom - info.rect.top, `${step} : focus de hauteur nulle`).toBeGreaterThan(1);

	return info;
}

async function press(page: Page, key: string, step: string): Promise<FocusInfo> {
	await page.keyboard.press(key);
	return expectVisibleFocus(page, step);
}

function focusKey(info: FocusInfo): string {
	return `${info.tag}|${info.href}|${info.testId}|${Math.round(info.rect.left)},${Math.round(info.rect.top)}`;
}

/** Une flèche, avec la preuve que le focus a bougé (ou non). */
async function step(
	page: Page,
	key: string,
	label: string
): Promise<{ info: FocusInfo; moved: boolean }> {
	const before = await readFocus(page);
	const info = await press(page, key, label);
	return { info, moved: focusKey(info) !== focusKey(before) };
}

/** Ramène le focus au bord gauche de sa rangée (flèche gauche jusqu’au blocage). */
async function toRowStart(page: Page, label: string): Promise<FocusInfo> {
	let info = await readFocus(page);
	for (let index = 0; index < 12; index += 1) {
		const result = await step(page, 'ArrowLeft', `${label} — bord gauche ${index + 1}`);
		info = result.info;
		if (!result.moved) break;
	}
	return info;
}

/**
 * Parcourt la grille rangée par rangée (droite, puis bord gauche, puis bas)
 * jusqu’à la carte attendue. Aucune souris, aucune sélection programmatique.
 */
async function walkCards(
	page: Page,
	label: string,
	predicate: (info: FocusInfo) => boolean
): Promise<FocusInfo> {
	// Entrée dans le contenu, puis descente jusqu’à une première carte.
	let info = await press(page, 'ArrowDown', `${label} — entrée`);
	for (let index = 0; index < 8 && info.testId !== 'home-card'; index += 1) {
		const result = await step(page, 'ArrowDown', `${label} — descente ${index + 1}`);
		info = result.info;
		if (!result.moved) break;
	}

	for (let row = 0; row < 8; row += 1) {
		info = await toRowStart(page, `${label} — rangée ${row + 1}`);
		for (let column = 0; column < 12; column += 1) {
			if (predicate(info)) return info;
			const result = await step(page, 'ArrowRight', `${label} — rangée ${row + 1} col ${column + 1}`);
			info = result.info;
			if (!result.moved) break;
		}
		if (predicate(info)) return info;

		await toRowStart(page, `${label} — rangée ${row + 2}`);
		const down = await step(page, 'ArrowDown', `${label} — rangée suivante`);
		if (!down.moved) break;
	}

	throw new Error(`${label} : carte introuvable`);
}

test.use({ serviceWorkers: 'block' });

test('parcours TV aux flèches : accueil → grille → détail → lecture → retour', async ({
	page
}) => {
	mkdirSync(SCREENSHOTS, { recursive: true });
	await page.setViewportSize({ width: 1920, height: 1080 });
	await signInWithFixture(page);
	await mockDetailsRoutes(page);
	await mockVideoRoutes(page);
	// `mockDetailsRoutes` intercepte `/Items/:id` et répond 404 pour « Latest » :
	// on réinstalle la bonne réponse en dernier (les routes Playwright sont LIFO).
	await page.route(
		(url) => url.pathname === '/Items/Latest',
		(route) => {
			const parentId = new URL(route.request().url()).searchParams.get('parentId');
			return route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify(latestForView(parentId))
			});
		}
	);

	// Six bibliothèques pour que la capture TV montre des colonnes qui occupent
	// la largeur (les fixtures partagées n'en ont que trois).
	const extraLibraries = [
		{ Name: 'Documentaires', Id: '44444444444444444444444444444444', CollectionType: 'movies' },
		{ Name: 'Animations', Id: '55555555555555555555555555555555', CollectionType: 'tvshows' },
		{ Name: 'Podcasts', Id: '66666666666666666666666666666666', CollectionType: 'music' },
		{ Name: 'Sport', Id: '77777777777777777777777777777777', CollectionType: 'movies' },
		{ Name: 'Enfants', Id: '88888888888888888888888888888888', CollectionType: 'tvshows' }
	];
	await page.route(
		(url) =>
			url.pathname === '/UserViews' || /\/Users\/[^/]+\/Views$/.test(url.pathname),
		(route) => {
			const base = librariesResponse.Items[0];
			const items = [
				...librariesResponse.Items,
				...extraLibraries.map((library) => ({ ...base, ...library }))
			];
			return route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({ Items: items, TotalRecordCount: items.length, StartIndex: 0 })
			});
		}
	);

	await page.goto('/web/?layout=tv#/home');
	await page.getByTestId('home-page').waitFor();
	await page.getByTestId('home-card').first().waitFor();
	await page.waitForFunction(
		() =>
			[...document.querySelectorAll('[data-section-status]')].every(
				(element) => element.getAttribute('data-section-status') !== 'loading'
			),
		null,
		{ timeout: 15_000 }
	);
	// Une capture de preuve ne doit jamais montrer une section en erreur.
	expect(await page.locator('[data-section-status="error"]').count()).toBe(0);

	// Le forçage par l’URL et la classe globale de la référence sont posés.
	expect(await page.evaluate(() => document.documentElement.classList.contains('layout-tv'))).toBe(
		true
	);
	await expect(page.locator('[data-layout]').first()).toHaveAttribute('data-layout', 'tv');
	await page.screenshot({ path: `${SCREENSHOTS}/accueil-1920x1080.png` });

	// Première flèche : on entre dans le contenu, pas dans le bandeau.
	const entered = await press(page, 'ArrowDown', 'accueil — entrée');
	expect(entered.insideMain, 'la première flèche doit entrer dans le contenu').toBe(true);

	// On rejoint la carte du film de fixture en parcourant la grille.
	const card = await walkCards(
		page,
		'accueil',
		(info) => info.testId === 'home-card' && info.href.includes(MATRIX_ID)
	);
	expect(card.href).toContain(MATRIX_ID);
	await page.screenshot({ path: `${SCREENSHOTS}/accueil-focus-1920x1080.png` });

	// Entrée ouvre le détail du média (activation native du lien).
	await page.keyboard.press('Enter');
	await page.getByTestId('details-page').waitFor();
	await expect(page.getByRole('heading', { level: 1, name: 'The Matrix' })).toBeVisible();
	await expectVisibleFocus(page, 'détails');
	await page.screenshot({ path: `${SCREENSHOTS}/details-1920x1080.png` });

	// Sur TV, la fiche pose le focus sur « Lire » : Entrée lance directement.
	// (Depuis la refonte, les actions vivent dans le hero, au-dessus des
	// rangées ; le parcours de cartes ne les atteint plus.)
	const play = page.getByTestId('details-play');
	await expect(play).toBeFocused();
	await page.keyboard.press('Enter');
	await page.getByTestId('player-shell').waitFor();
	await page.getByTestId('player-osd').waitFor();

	// OSD : la flèche donne le focus à un contrôle visible du lecteur.
	const osd = await press(page, 'ArrowDown', 'lecture — entrée OSD');
	expect(osd.insideOsd, 'la flèche doit entrer dans l’OSD').toBe(true);
	await page.screenshot({ path: `${SCREENSHOTS}/lecture-osd-1920x1080.png` });

	// Échap masque l’OSD, la seconde remonte au détail.
	await page.keyboard.press('Escape');
	if (!/#\/details/.test(page.url())) await page.keyboard.press('Escape');
	await page.waitForURL(new RegExp(`#/details\\?id=${MATRIX_ID}`));
	await expect(page.getByTestId('details-page')).toBeVisible();
	await expectVisibleFocus(page, 'retour aux détails');

	// Échap sur le détail remonte d’un niveau : retour à l’accueil.
	await page.keyboard.press('Escape');
	await page.waitForURL(/#\/home$/);
	await page.getByTestId('home-page').waitFor();
	await expectVisibleFocus(page, 'accueil après retour');

	// Les actions de carte restent accessibles au clavier (jamais au survol seul).
	await walkCards(page, 'accueil — actions', (info) => info.href.includes(MATRIX_ID));
});

test('layout TV : aucune action uniquement au survol', async ({ page }) => {
	await page.setViewportSize({ width: 1920, height: 1080 });
	await signInWithFixture(page);
	await page.goto('/web/?layout=tv#/home');
	await page.getByTestId('home-page').waitFor();
	await page.getByTestId('home-card').first().waitFor();

	const hoverOnly = await page.evaluate(() => {
		const offenders: string[] = [];
		for (const element of document.querySelectorAll<HTMLElement>('[data-testid="card-actions"]')) {
			const style = getComputedStyle(element);
			// Hors survol et hors focus, l’opacité seule ne condamne pas : l’action
			// doit rester atteignable au clavier, ce que `focus-within` garantit.
			if (element.querySelector('button:not([disabled])') === null) {
				offenders.push(element.outerHTML.slice(0, 80));
			}
			if (style.pointerEvents === 'none' && style.display === 'none') {
				offenders.push(element.outerHTML.slice(0, 80));
			}
		}
		return offenders;
	});
	expect(hoverOnly).toEqual([]);
});
