import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

import { MATRIX_ID, mockDetailsRoutes } from './details';
import { mockHomeRoutes, signInWithFixture } from './session';
import { mockVideoRoutes } from './video';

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
	rect: { left: number; top: number; right: number; bottom: number };
}

async function readFocus(page: Page): Promise<FocusInfo> {
	return page.evaluate(() => {
		const active = document.activeElement as HTMLElement | null;
		const style = active ? getComputedStyle(active) : null;
		const box = active?.getBoundingClientRect();

		return {
			tag: active?.tagName ?? 'NONE',
			href: active?.getAttribute('href') ?? '',
			testId: active?.getAttribute('data-testid') ?? '',
			insideMain: !!active?.closest('#main-content'),
			insideOsd: !!active?.closest('[data-testid="player-osd"]'),
			outline: style?.outlineStyle ?? 'none',
			outlineWidth: style?.outlineWidth ?? '0px',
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
	await page.waitForFunction(
		() => {
			const active = document.activeElement;
			return !!active && active !== document.body && active !== document.documentElement;
		},
		null,
		{ timeout: 5_000 }
	);
	const info = await readFocus(page);

	expect(info.tag, `${step} : focus perdu sur body/html`).not.toBe('BODY');
	expect(info.tag, `${step} : focus perdu sur body/html`).not.toBe('HTML');
	expect(info.outline, `${step} : anneau de focus absent`).not.toBe('none');
	expect(info.outlineWidth, `${step} : anneau de focus de 0 px`).not.toBe('0px');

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

/** Flèche après flèche jusqu’à ce que le focus satisfasse le prédicat. */
async function arrowUntil(
	page: Page,
	step: string,
	predicate: (info: FocusInfo) => boolean,
	max = 80
): Promise<FocusInfo> {
	for (let index = 0; index < max; index += 1) {
		const key = index % 5 === 4 ? 'ArrowDown' : 'ArrowRight';
		const info = await press(page, key, `${step} — flèche ${index + 1}`);
		if (predicate(info)) return info;
	}
	throw new Error(`${step} : cible introuvable après ${max} flèches`);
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

	await page.goto('/web/?layout=tv#/home');
	await page.getByTestId('home-page').waitFor();
	await page.getByTestId('home-card').first().waitFor();

	// Le forçage par l’URL et la classe globale de la référence sont posés.
	expect(await page.evaluate(() => document.documentElement.classList.contains('layout-tv'))).toBe(
		true
	);
	await expect(page.locator('[data-layout]').first()).toHaveAttribute('data-layout', 'tv');
	await page.screenshot({ path: `${SCREENSHOTS}/accueil-1920x1080.png` });

	// Première flèche : on entre dans le contenu, pas dans le bandeau.
	const entered = await press(page, 'ArrowDown', 'accueil — entrée');
	expect(entered.insideMain, 'la première flèche doit entrer dans le contenu').toBe(true);

	// On rejoint une carte de la grille (identifiant du film de fixture).
	const card = await arrowUntil(
		page,
		'accueil',
		(info) => info.testId === 'home-card' && info.href.includes(MATRIX_ID)
	);
	await page.screenshot({ path: `${SCREENSHOTS}/accueil-focus-1920x1080.png` });

	// Entrée ouvre le détail du média (activation native du lien).
	await page.keyboard.press('Enter');
	await page.getByTestId('details-page').waitFor();
	await expect(page.getByRole('heading', { level: 1, name: 'The Matrix' })).toBeVisible();
	await expectVisibleFocus(page, 'détails');
	await page.screenshot({ path: `${SCREENSHOTS}/details-1920x1080.png` });

	// Flèches dans la fiche détail jusqu’au bouton de lecture, puis Entrée.
	const play = await arrowUntil(page, 'détails', (info) => info.href.includes(`/video?id=`));
	expect(play.href).toContain(MATRIX_ID);
	await page.keyboard.press('Enter');
	await page.getByTestId('player-shell').waitFor();
	await page.getByTestId('player-osd').waitFor();

	// OSD : la flèche donne le focus à un contrôle visible du lecteur.
	const osd = await press(page, 'ArrowDown', 'lecture — entrée OSD');
	expect(osd.insideOsd, 'la flèche doit entrer dans l’OSD').toBe(true);
	await page.screenshot({ path: `${SCREENSHOTS}/lecture-osd-1920x1080.png` });

	// Échap masque l’OSD, la seconde remonte au détail.
	await page.keyboard.press('Escape');
	await page.waitForURL(new RegExp(`#/details\\?id=${MATRIX_ID}`));
	await expect(page.getByTestId('details-page')).toBeVisible();
	await expectVisibleFocus(page, 'retour aux détails');

	// Échap sur le détail remonte d’un niveau : retour à l’accueil.
	await page.keyboard.press('Escape');
	await page.waitForURL(/#\/home$/);
	await page.getByTestId('home-page').waitFor();
	await expectVisibleFocus(page, 'accueil après retour');

	// Les actions de carte restent accessibles au clavier (jamais au survol seul).
	await press(page, 'ArrowDown', 'accueil — retour dans le contenu');
	await arrowUntil(page, 'accueil — actions', (info) => info.href.includes(MATRIX_ID));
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
