import { expect, test, type Page } from '@playwright/test';

import { publicSystemInfoResponse, userResponse } from '../fixtures/api';
import { MATRIX_ID, mockDetailsRoutes } from './details';
import { mockHomeRoutes, signInWithFixture } from './session';
import { mockVideoRoutes } from './video';

/**
 * Parcours clavier complet (issue #74) : connexion → accueil → détails →
 * lecture → retour, sans souris. Après chaque Tab, le focus doit rester sur un
 * élément réellement visible (boîte non nulle) avec un indicateur de focus.
 * L'ordre observé est documenté dans `docs/a11y.md`.
 */
const SERVER_ID = '9c8f0e0a1b2c4d3e8f7a6b5c4d3e2f10';
const TOKEN = 'e2e-keyboard-token';

interface FocusInfo {
	tag: string;
	type: string;
	id: string;
	href: string;
	text: string;
	visible: boolean;
	outline: string;
	outlineWidth: string;
}

async function seedCredentials(page: Page): Promise<void> {
	await page.addInitScript(
		({ serverId }) => {
			localStorage.setItem(
				'jellyfin_credentials',
				JSON.stringify({
					Servers: [
						{
							Id: serverId,
							Name: 'guinness',
							ManualAddress: 'http://127.0.0.1:4173',
							LastConnectionMode: 2,
							DateLastAccessed: 1
						}
					]
				})
			);
		},
		{ serverId: SERVER_ID }
	);
}

async function mockLogin(page: Page, origin = 'http://127.0.0.1:4173'): Promise<void> {
	await page.route('**/System/Info/Public', (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(publicSystemInfoResponse)
		})
	);
	await page.route('**/Users/AuthenticateByName', (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({ User: userResponse, AccessToken: TOKEN, ServerId: SERVER_ID })
		})
	);
	await page.route('**/Users/Me**', (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(userResponse)
		})
	);
	await page.route('**/Branding/Configuration', (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({ LoginDisclaimer: '', CustomCss: '', SplashscreenEnabled: false })
		})
	);
	await mockDetailsRoutes(page);
	await mockVideoRoutes(page);
	await mockHomeRoutes(page, origin);
}

async function readFocus(page: Page): Promise<FocusInfo> {
	return page.evaluate(() => {
		const element = document.activeElement as HTMLElement | null;
		if (!element) {
			return {
				tag: 'NONE',
				type: '',
				id: '',
				href: '',
				text: '',
				visible: false,
				outline: 'none',
				outlineWidth: '0px'
			};
		}
		const style = getComputedStyle(element);
		const box = element.getBoundingClientRect();
		return {
			tag: element.tagName,
			type: (element as HTMLInputElement).type ?? '',
			id: element.id,
			href: element.getAttribute('href') ?? '',
			text: (element.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 60),
			visible:
				box.width > 0 &&
				box.height > 0 &&
				style.display !== 'none' &&
				style.visibility !== 'hidden' &&
				style.opacity !== '0',
			outline: style.outlineStyle,
			outlineWidth: style.outlineWidth
		};
	});
}

async function expectSteadyFocus(page: Page, step: string): Promise<FocusInfo> {
	// Le focus est restauré sur <main> à la frame suivant la navigation : sous
	// charge, on laisse une courte fenêtre avant de conclure à une perte.
	await page
		.waitForFunction(
			() => {
				const active = document.activeElement;
				return !!active && active !== document.body && active !== document.documentElement;
			},
			null,
			{ timeout: 3_000 }
		)
		.catch(() => {});
	const info = await readFocus(page);
	expect(info.tag, `${step} : le focus est perdu sur body/html`).not.toBe('BODY');
	expect(info.tag, `${step} : le focus est perdu sur body/html`).not.toBe('HTML');
	expect(info.visible, `${step} : l'élément focalisé n'est pas visible`).toBe(true);
	return info;
}

async function expectVisibleFocusRing(page: Page, step: string): Promise<void> {
	const info = await expectSteadyFocus(page, step);
	expect(info.outline, `${step} : indicateur de focus absent (${info.tag})`).not.toBe('none');
	expect(info.outlineWidth, `${step} : indicateur de focus de 0 px`).not.toBe('0px');
}

/** Tab jusqu'à satisfaire le prédicat, en vérifiant le focus à chaque pas. */
async function tabUntil(
	page: Page,
	step: string,
	predicate: (info: FocusInfo) => boolean,
	max = 160
): Promise<FocusInfo> {
	for (let index = 0; index < max; index += 1) {
		await page.keyboard.press('Tab');
		await expectVisibleFocusRing(page, `${step} — Tab ${index + 1}`);
		const info = await readFocus(page);
		if (predicate(info)) return info;
	}
	throw new Error(`${step} : cible introuvable après ${max} Tab`);
}

test.use({ serviceWorkers: 'block' });

test('parcours clavier login → accueil → détails → lecture → retour', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await seedCredentials(page);
	await mockLogin(page);

	await page.goto('/web/#/login');
	await expect(
		page.getByRole('heading', { level: 1, name: /merci de vous identifier/i })
	).toBeVisible();
	await expect(page.getByLabel(/^utilisateur$/i)).toBeFocused();
	await expectVisibleFocusRing(page, 'login — champ utilisateur initial');
	await page.keyboard.type('thomas');

	await tabUntil(
		page,
		'login',
		(info) => info.tag === 'INPUT' && info.type === 'password'
	);
	await page.keyboard.type('mot-de-passe-e2e');
	await tabUntil(
		page,
		'login',
		(info) => info.tag === 'BUTTON' && /se connecter/i.test(info.text)
	);
	await page.keyboard.press('Enter');

	await page.waitForURL(/#\/home$/, { timeout: 25_000 });
	await page.getByTestId('home-page').waitFor();
	// L'accueil hydrate les préférences du serveur avant de résoudre ses
	// sections : le squelette n'est pas un écran de navigation stable. Le
	// parcours clavier commence quand les cartes sont là.
	await page.getByTestId('home-card').first().waitFor();
	await expectSteadyFocus(page, 'accueil après connexion');

	await tabUntil(page, 'accueil', (info) => info.href.includes(`#/details?id=${MATRIX_ID}`));
	await page.keyboard.press('Enter');

	await page.getByTestId('details-page').waitFor();
	await expect(page.getByRole('heading', { level: 1, name: 'The Matrix' })).toBeVisible();
	await expectSteadyFocus(page, 'détails');

	await tabUntil(page, 'détails', (info) =>
		info.href.includes(`#/video?id=${MATRIX_ID}`)
	);
	await page.keyboard.press('Enter');

	await page.getByTestId('player-shell').waitFor();
	await expectSteadyFocus(page, 'lecture');

	// Échap ferme d'abord l'OSD s'il est visible, puis le lecteur (historique).
	await page.keyboard.press('Escape');
	if (!/#\/details/.test(page.url())) await page.keyboard.press('Escape');
	await page.waitForURL(new RegExp(`#/details\\?id=${MATRIX_ID}`));
	await expect(page.getByTestId('details-page')).toBeVisible();
	await expectSteadyFocus(page, 'retour aux détails');

	await tabUntil(page, 'retour', (info) => info.tag === 'A' && /retour/i.test(info.text));
	await page.keyboard.press('Enter');

	await page.waitForURL(/#\/home$/);
	await page.getByTestId('home-page').waitFor();
	await expectSteadyFocus(page, 'accueil après retour');
});

test('zoom 200 % : l’accueil reste utilisable, aucun contrôle hors écran', async ({ page }) => {
	// Zoom navigateur 200 % sur 1440×900 = 720×450 pixels CSS.
	await page.setViewportSize({ width: 720, height: 450 });
	await signInWithFixture(page);
	await page.goto('/web/#/home');
	await page.getByTestId('home-page').waitFor();
	await page.getByTestId('home-card').first().waitFor();

	const overflow = await page.evaluate(
		() => document.documentElement.scrollWidth - document.documentElement.clientWidth
	);
	expect(overflow, 'débordement horizontal à 200 %').toBeLessThanOrEqual(1);

	const clipped = await page.evaluate(() => {
		const interactive = [...document.querySelectorAll<HTMLElement>('a, button, input, select, textarea')];
		return interactive
			.filter((element) => {
				if (element.closest('[inert], [aria-hidden="true"]')) return false;
				const style = getComputedStyle(element);
				if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
					return false;
				}
				const box = element.getBoundingClientRect();
				if (box.width <= 1 || box.height <= 1) return false;
				return box.left < -1 || box.right > window.innerWidth + 1;
			})
			.map((element) => {
				const box = element.getBoundingClientRect();
				return `${element.tagName.toLowerCase()} « ${(element.textContent ?? element.getAttribute('aria-label') ?? '').trim().slice(0, 30)} » ${Math.round(box.left)}…${Math.round(box.right)} / ${window.innerWidth}`;
			});
	});
	expect(clipped, 'contrôles partiellement hors écran').toEqual([]);

	// La fonction première de l'entête (ouvrir la navigation) reste atteignable.
	const menu = page.getByRole('button', { name: /ouvrir le menu/i });
	await expect(menu).toBeVisible();
	await menu.click();
	const drawer = page.getByRole('dialog', { name: /menu principal/i });
	await expect(drawer).toBeVisible();
	await expect(drawer.getByRole('link', { name: 'Films' })).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(drawer).toBeHidden();
	await expect(menu).toBeFocused();
});

test('contraste élevé : contrôles visibles et focus conservé', async ({ page }) => {
	await page.emulateMedia({ forcedColors: 'active' });
	await page.setViewportSize({ width: 1440, height: 900 });
	await signInWithFixture(page);
	await page.goto('/web/#/home');
	await page.getByTestId('home-page').waitFor();
	await page.getByTestId('home-card').first().waitFor();

	// Le premier point d'entrée clavier (lien d'évitement) garde un indicateur.
	await page.keyboard.press('Tab');
	await expectVisibleFocusRing(page, 'contraste élevé — premier Tab');

	// Les contrôles structurants restent affichés, pas masqués par le mode.
	await expect(page.getByRole('navigation', { name: /navigation principale/i })).toBeVisible();
	await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
	await expect(page.getByTestId('home-card').first()).toBeVisible();

	const unnamed = await page.evaluate(() =>
		[...document.querySelectorAll<HTMLElement>('button, a[href]')]
			.filter((element) => {
				if (element.closest('[inert], [aria-hidden="true"]')) return false;
				const box = element.getBoundingClientRect();
				if (box.width <= 1 || box.height <= 1) return false;
				const name =
					element.getAttribute('aria-label') ??
					element.getAttribute('title') ??
					(element.textContent ?? '').trim();
				return name.length === 0;
			})
			.map((element) => element.outerHTML.slice(0, 80))
	);
	expect(unnamed, 'contrôles sans nom accessible en contraste élevé').toEqual([]);
});
