import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';

import { createHtmlValidator, messagesOf } from '../helpers/html';
import { signInWithFixture } from './session';

const require = createRequire(import.meta.url);
const AXE_PATH = require.resolve('axe-core/axe.min.js');
const SCREENSHOTS = 'qa/visual/shell';

// Le contenu d'accueil et le shell authentifié exigent une session (#12).
test.beforeEach(async ({ page }) => {
	await signInWithFixture(page);
});

interface AxeViolation {
	id: string;
	impact: string | null;
	help: string;
	nodes: Array<{ target: string[] }>;
}

interface AxeReport {
	violations: AxeViolation[];
}

async function runAxe(page: Page): Promise<AxeReport> {
	await page.addScriptTag({ path: AXE_PATH });

	return page.evaluate(async () => {
		const axe = (
			window as unknown as {
				axe: {
					run: (context: Document, options: unknown) => Promise<{ violations: unknown[] }>;
				};
			}
		).axe;

		return (await axe.run(document, {
			runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] }
		})) as unknown as {
			violations: Array<{
				id: string;
				impact: string | null;
				help: string;
				nodes: Array<{ target: string[] }>;
			}>;
		};
	});
}

test('le shell ne contient aucune violation axe critique ou sérieuse', async ({ page }) => {
	for (const viewport of [
		{ name: 'desktop', width: 1440, height: 900 },
		{ name: 'mobile', width: 390, height: 844 }
	]) {
		await page.setViewportSize({ width: viewport.width, height: viewport.height });
		await page.goto('/web/');
		await expect(page.getByRole('main')).toBeVisible();

		const report = await runAxe(page);
		const blocking = report.violations
			.filter((violation) => violation.impact === 'critical' || violation.impact === 'serious')
			.map((violation) => `${violation.id}: ${violation.help} (${violation.nodes.length})`);

		expect(blocking, `violations critiques ou sérieuses en ${viewport.name}`).toEqual([]);
	}
});

test('le drawer mobile piège le focus, se ferme à Échap et le rend au déclencheur', async ({
	page
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/web/');

	const trigger = page.getByRole('button', { name: /ouvrir le menu/i });
	await expect(trigger).toHaveAttribute('aria-expanded', 'false');
	await trigger.click();

	const dialog = page.getByRole('dialog', { name: /menu principal/i });
	await expect(dialog).toBeVisible();
	await expect(trigger).toHaveAttribute('aria-expanded', 'true');

	const close = dialog.getByRole('button', { name: /fermer le menu/i });
	await expect(close).toBeFocused();

	const links = dialog.getByRole('link');
	await links.last().focus();
	await page.keyboard.press('Tab');
	await expect(close).toBeFocused();

	await close.focus();
	await page.keyboard.press('Shift+Tab');
	await expect(links.last()).toBeFocused();

	await page.keyboard.press('Escape');
	await expect(dialog).toBeHidden();
	await expect(trigger).toBeFocused();
	await expect(trigger).toHaveAttribute('aria-expanded', 'false');
});

test('la navigation hash marque la route active avec aria-current', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto('/web/');

	const films = page.getByRole('link', { name: 'Films' });
	await films.click();

	await expect(page).toHaveURL(/#\/movies$/);
	await expect(films).toHaveAttribute('aria-current', 'page');
	await expect(page.getByRole('link', { name: 'Accueil', exact: true })).not.toHaveAttribute(
		'aria-current',
		'page'
	);
});

test('le DOM rendu avec drawer ouvert passe html-validate sans erreur', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/web/');

	await page.getByRole('button', { name: /ouvrir le menu/i }).click();
	await expect(page.getByRole('dialog', { name: /menu principal/i })).toBeVisible();

	const report = await createHtmlValidator({ frameworkShell: true }).validateString(
		await page.content()
	);

	expect(messagesOf(report)).toEqual([]);
	expect(report.valid).toBe(true);
});

test('le bandeau s’aligne exactement sur la colonne de contenu', async ({ page }) => {
	for (const viewport of [
		{ width: 390, height: 844, left: 16 },
		{ width: 1440, height: 900, left: 192 },
		// Bords du conteneur border-box : (1920 − 1120) / 2 + 32 px de gouttière = 432.
		// Un scrollbar classique de 8 px décale les deux colonnes ensemble à 428.
		{ width: 1920, height: 1080, left: 432 }
	]) {
		await page.setViewportSize({ width: viewport.width, height: viewport.height });
		await page.goto('/web/');
		await page.waitForSelector('#hero-title');

		// Mesure dans un seul snapshot : deux boundingBox successifs peuvent tomber de
		// part et d'autre de l'apparition/disparition d'une barre de défilement.
		const offsets = await page.evaluate(() => {
			const x = (selector: string): number | null => {
				const element = document.querySelector(selector);
				return element ? element.getBoundingClientRect().x : null;
			};

			return {
				menu: x('button[aria-label="Ouvrir le menu"]'),
				brand: x('a.brand'),
				hero: x('#hero-title')
			};
		});

		// En mobile le premier élément du bandeau est le déclencheur du drawer ; en
		// desktop/TV c'est la marque. Les deux doivent tomber sur la gouttière du contenu.
		const anchor = viewport.width === 390 ? offsets.menu : offsets.brand;

		expect(anchor, `bandeau à ${viewport.width}px`).toBeCloseTo(viewport.left, 0);
		expect(offsets.hero, `contenu à ${viewport.width}px`).toBeCloseTo(viewport.left, 0);
	}
});

test('le pied de page est ancré en bas de l’écran', async ({ page }) => {
	for (const viewport of [
		{ width: 1440, height: 900 },
		{ width: 1920, height: 1080 }
	]) {
		await page.setViewportSize({ width: viewport.width, height: viewport.height });
		await page.goto('/web/');

		const footer = await page.locator('footer').boundingBox();
		expect(footer).not.toBeNull();
		expect(footer!.y + footer!.height).toBeGreaterThan(viewport.height - 64);
	}
});

test('la zone utilisateur connectée est nommée et mesure au moins 44 px', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto('/web/');

	await expect(page.getByText(/connecté en tant que thomas/i)).toBeAttached();

	const avatar = page.locator('.avatar');
	await expect(avatar).toBeVisible();

	const box = await avatar.boundingBox();
	expect(box?.width).toBeGreaterThanOrEqual(44);
	expect(box?.height).toBeGreaterThanOrEqual(44);
});

test('aucun débordement horizontal du shell aux largeurs de référence', async ({ page }) => {
	for (const width of [390, 768, 1024, 1440, 1920]) {
		await page.setViewportSize({ width, height: 900 });
		await page.goto('/web/');
		await expect(page.getByRole('main')).toBeVisible();

		const overflow = await page.evaluate(
			() => document.documentElement.scrollWidth - document.documentElement.clientWidth
		);
		expect(overflow, `débordement à ${width}px`).toBe(0);
	}
});

test('aucun layout shift mesurable au chargement', async ({ page }) => {
	await page.addInitScript(() => {
		const state = window as unknown as { __cls?: number };
		state.__cls = 0;

		new PerformanceObserver((list) => {
			for (const entry of list.getEntries()) {
				const shift = entry as PerformanceEntry & { hadRecentInput?: boolean; value?: number };
				if (!shift.hadRecentInput) state.__cls = (state.__cls ?? 0) + (shift.value ?? 0);
			}
		}).observe({ type: 'layout-shift', buffered: true });
	});

	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto('/web/');
	await page.waitForLoadState('networkidle');

	const cls = await page.evaluate(() => (window as unknown as { __cls?: number }).__cls ?? 0);
	expect(cls).toBeLessThan(0.1);
});

test.describe('captures de la porte visuelle', () => {
	mkdirSync(SCREENSHOTS, { recursive: true });

	const viewports = [
		{ name: 'mobile-390x844', width: 390, height: 844 },
		{ name: 'desktop-1440x900', width: 1440, height: 900 },
		{ name: 'tv-1920x1080', width: 1920, height: 1080 }
	];

	for (const viewport of viewports) {
		test(`${viewport.name}`, async ({ page }) => {
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await page.goto('/web/');
			await expect(
				page.getByRole('heading', { level: 1, name: /squelette prêt pour la parité/i })
			).toBeVisible();

			await page.screenshot({ path: `${SCREENSHOTS}/${viewport.name}.png` });
		});
	}

	test('drawer-ouvert-390x844', async ({ page }) => {
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto('/web/');
		await page.getByRole('button', { name: /ouvrir le menu/i }).click();
		await expect(page.getByRole('dialog', { name: /menu principal/i })).toBeVisible();

		await page.screenshot({
			path: `${SCREENSHOTS}/drawer-ouvert-390x844.png`,
			animations: 'disabled'
		});
	});

	test('focus-clavier-1440x900', async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/web/');

		const toggle = page.getByRole('button', { name: /thème/i });
		for (let index = 0; index < 12; index += 1) {
			await page.keyboard.press('Tab');
			if (await toggle.evaluate((element) => element === document.activeElement)) break;
		}
		await expect(toggle).toBeFocused();

		await page.screenshot({ path: `${SCREENSHOTS}/focus-clavier-1440x900.png` });
	});
});
