import { expect, test } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { createHtmlValidator, messagesOf } from '../helpers/html';
import { signInWithFixture } from './session';

const SCREENSHOTS = join('qa', 'visual', 'logs');

const LOG_NAME = 'log_20261203.log';
const OLDER_LOG = 'log_20261202.log';

const LOGS = [
	{
		Name: LOG_NAME,
		Size: 20_480,
		DateCreated: '2026-12-03T04:00:00.0000000Z',
		DateModified: '2026-12-03T04:05:12.0000000Z'
	},
	{
		Name: OLDER_LOG,
		Size: 4_096,
		DateCreated: '2026-12-02T04:00:00.0000000Z',
		DateModified: '2026-12-02T04:01:00.0000000Z'
	}
];

const CONTENT = Array.from({ length: 1_200 }, (_, index) => {
	const level = ['INF', 'WRN', 'ERR', 'DBG'][index % 4];
	return `[2026-12-03 04:00:00.${String(index % 1000).padStart(3, '0')}] [${level}] message ${index}`;
}).join('\n');

test.use({ serviceWorkers: 'block' });

function watchConsole(page: import('@playwright/test').Page) {
	const consoleErrors: string[] = [];
	const pageErrors: string[] = [];

	page.on('console', (message) => {
		if (message.type() === 'error') consoleErrors.push(message.text());
	});
	page.on('pageerror', (error) => pageErrors.push(error.message));

	return { consoleErrors, pageErrors };
}

async function expectValidHtml(page: import('@playwright/test').Page): Promise<void> {
	const report = await createHtmlValidator({ frameworkShell: true }).validateString(
		await page.content()
	);
	expect(messagesOf(report)).toEqual([]);
	expect(report.valid).toBe(true);
}

async function mockLogs(page: import('@playwright/test').Page, fileStatus = 200): Promise<void> {
	await page.route('**/System/Logs**', (route) => {
		const url = new URL(route.request().url());

		if (url.pathname === '/System/Logs') {
			return route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify(LOGS)
			});
		}

		if (url.pathname === '/System/Logs/Log') {
			if (fileStatus !== 200) return route.fulfill({ status: fileStatus, body: '' });
			return route.fulfill({
				status: 200,
				contentType: 'text/plain; charset=utf-8',
				body: CONTENT
			});
		}

		return route.fallback();
	});
}

/**
 * Vérifie que chaque en-tête est aligné sur sa colonne : bord gauche pour
 * « Nom », bord droit pour « Taille » et « Modifié » (valeurs alignées à droite).
 */
async function expectHeaderAlignment(page: import('@playwright/test').Page): Promise<void> {
	const deltas = await page.evaluate(() => {
		const headings = [...document.querySelectorAll<HTMLElement>('.log-head .sort')];
		const row = document.querySelector<HTMLElement>('[data-testid="log-row"]');
		if (!row) return [999];

		const cells = [
			row.querySelector<HTMLElement>('.log-name'),
			row.querySelector<HTMLElement>('.log-size'),
			row.querySelector<HTMLElement>('.log-date')
		];

		return headings.map((heading, index) => {
			const cell = cells[index];
			if (!cell) return 999;
			const head = heading.getBoundingClientRect();
			const box = cell.getBoundingClientRect();
			// La colonne est alignée à droite (valeur `text-align: right`) ou à gauche ;
			// l'en-tête doit partager le même bord.
			const rightAligned = getComputedStyle(cell).textAlign === 'right';
			return Math.abs(
				index === 0 || !rightAligned
					? head.left - box.left
					: head.right - box.right
			);
		});
	});

	expect(deltas.every((delta) => delta <= 1), JSON.stringify(deltas)).toBe(true);
}

/**
 * Contrôle mécanique de contraste sur le rendu réel : le texte du badge de
 * niveau reste `--color-text` sur `--color-accent-soft` composé sur la surface
 * du panneau. Exige AA (≥ 4,5:1) pour chaque niveau effectivement affiché.
 */
async function logLevelContrasts(
	page: import('@playwright/test').Page
): Promise<Array<{ level: string; ratio: number }>> {
	return page.evaluate(() => {
		type Rgba = { r: number; g: number; b: number; a: number };
		const parse = (value: string): Rgba => {
			const match = value.match(/rgba?\(([^)]+)\)/);
			if (!match) return { r: 0, g: 0, b: 0, a: 1 };
			const parts = match[1]
				.split(/[\s,/]+/)
				.map((part) => Number.parseFloat(part))
				.filter((part) => Number.isFinite(part));
			return { r: parts[0] ?? 0, g: parts[1] ?? 0, b: parts[2] ?? 0, a: parts[3] ?? 1 };
		};
		const composite = (top: Rgba, bottom: Rgba): Rgba => {
			const alpha = top.a + bottom.a * (1 - top.a);
			if (alpha === 0) return { r: 0, g: 0, b: 0, a: 0 };
			return {
				r: (top.r * top.a + bottom.r * bottom.a * (1 - top.a)) / alpha,
				g: (top.g * top.a + bottom.g * bottom.a * (1 - top.a)) / alpha,
				b: (top.b * top.a + bottom.b * bottom.a * (1 - top.a)) / alpha,
				a: alpha
			};
		};
		const luminance = (color: Rgba): number => {
			const channel = (value: number) => {
				const linear = value / 255;
				return linear <= 0.04045 ? linear / 12.92 : ((linear + 0.055) / 1.055) ** 2.4;
			};
			return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);
		};
		const ratio = (foreground: Rgba, background: Rgba): number => {
			const lighter = Math.max(luminance(foreground), luminance(background));
			const darker = Math.min(luminance(foreground), luminance(background));
			return (lighter + 0.05) / (darker + 0.05);
		};
		const backgroundOf = (element: Element): Rgba => {
			const layers: Rgba[] = [];
			for (let node: Element | null = element; node; node = node.parentElement) {
				const color = parse(getComputedStyle(node).backgroundColor);
				if (color.a > 0) layers.push(color);
				if (color.a === 1) break;
			}
			let background: Rgba = { r: 16, g: 16, b: 16, a: 1 };
			for (let index = layers.length - 1; index >= 0; index -= 1) {
				background = composite(layers[index], background);
			}
			return background;
		};

		const badges = [...document.querySelectorAll<HTMLElement>('[data-level]')];
		const levels = [...new Set(badges.map((badge) => badge.dataset.level ?? ''))].filter(Boolean);

		return levels.map((level) => {
			const badge = badges.find((candidate) => candidate.dataset.level === level) as HTMLElement;
			const foreground = parse(getComputedStyle(badge).color);
			const background = backgroundOf(badge);
			return { level, ratio: ratio(foreground, background) };
		});
	});
}

test.beforeEach(async ({ page }) => {
	await signInWithFixture(page);
	mkdirSync(SCREENSHOTS, { recursive: true });
});

test.describe('journaux du serveur', () => {
	test('liste triable, fichier lu par tranches et téléchargement fidèle', async ({ page }) => {
		await mockLogs(page);
		const { consoleErrors, pageErrors } = watchConsole(page);

		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/web/#/dashboard/logs');

		await expect(page.getByRole('heading', { level: 1, name: 'Journaux' })).toBeVisible();
		await expect(page.getByTestId('log-row')).toHaveCount(2);
		await expect(page.getByTestId('log-name').first()).toHaveText(LOG_NAME);
		await expect(page.getByText('20 KiB')).toBeVisible();
		await expectHeaderAlignment(page);

		await page.getByRole('button', { name: /^Nom/ }).click();
		await expect(page.getByTestId('log-name').first()).toHaveText(OLDER_LOG);
		await page.getByRole('button', { name: /^Nom/ }).click();
		await expect(page.getByTestId('log-name').first()).toHaveText(LOG_NAME);

		await page.getByRole('link', { name: `Ouvrir le journal ${LOG_NAME}` }).click();
		await expect(page.getByRole('heading', { level: 2, name: LOG_NAME })).toBeVisible();
		await expect(page.getByTestId('log-content')).toContainText('message 0');
		await expect(page.getByTestId('log-line')).toHaveCount(400);
		await expect(page.getByText('800 lignes restantes')).toBeVisible();

		// Les quatre niveaux sont mesurés sur le rendu réel, pas seulement sur les tokens.
		const contrasts = await logLevelContrasts(page);
		expect(contrasts.map((entry) => entry.level).sort()).toEqual(['DBG', 'ERR', 'INF', 'WRN']);
		for (const entry of contrasts) {
			expect(entry.ratio, entry.level).toBeGreaterThanOrEqual(4.5);
		}

		// Une tranche de plus seulement : le DOM ne reçoit pas les 1 200 lignes d'un coup.
		await page.getByRole('button', { name: 'Afficher les 400 lignes suivantes' }).click();
		await expect(page.getByTestId('log-line')).toHaveCount(800);

		const downloadPromise = page.waitForEvent('download');
		await page.getByRole('button', { name: 'Télécharger' }).click();
		const download = await downloadPromise;
		expect(download.suggestedFilename()).toBe(LOG_NAME);
		const path = await download.path();
		expect(path).not.toBeNull();
		expect(readFileSync(path!, 'utf8')).toBe(CONTENT);

		await expectValidHtml(page);
		expect(consoleErrors).toEqual([]);
		expect(pageErrors).toEqual([]);
	});

	test('un fichier supprimé affiche une erreur propre, sans écran blanc', async ({ page }) => {
		await mockLogs(page, 404);
		const { consoleErrors, pageErrors } = watchConsole(page);

		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto(`/web/#/dashboard/logs/${LOG_NAME}`);

		await expect(page.getByRole('alert')).toContainText(
			'Le fichier de journal n’a pas pu être chargé'
		);
		await expect(page.getByRole('button', { name: 'Réessayer' })).toBeVisible();
		await expect(page.getByTestId('log-content')).toHaveCount(0);
		await expect(page.getByRole('heading', { level: 1, name: 'Fichier de journal' })).toBeVisible();

		await expectValidHtml(page);
		// Le 404 volontaire du fichier supprimé est journalisé par Chromium : c'est
		// l'erreur attendue, aucun autre message ne doit apparaître.
		expect(consoleErrors.filter((message) => !message.includes('404'))).toEqual([]);
		expect(pageErrors).toEqual([]);
	});

	test('captures de la porte visuelle', async ({ page }) => {
		for (const viewport of [
			{ name: '390x844', width: 390, height: 844 },
			{ name: '1440x900', width: 1440, height: 900 }
		]) {
			await mockLogs(page);
			await page.setViewportSize({ width: viewport.width, height: viewport.height });

			await page.goto(`/web/?capture=${viewport.name}#/dashboard/logs`);
			await expect(page.getByTestId('log-row')).toHaveCount(2);
			await expectHeaderAlignment(page);
			await page.screenshot({
				path: join(SCREENSHOTS, `liste-${viewport.name}.png`),
				fullPage: true
			});

			await page.goto(`/web/#/dashboard/logs/${LOG_NAME}`);
			await expect(page.getByTestId('log-content')).toContainText('message 0');
			await page.screenshot({
				path: join(SCREENSHOTS, `fichier-${viewport.name}.png`),
				fullPage: true
			});
		}
	});

	test('captures de l’état d’erreur', async ({ page }) => {
		await mockLogs(page, 404);

		for (const viewport of [
			{ name: '390x844', width: 390, height: 844 },
			{ name: '1440x900', width: 1440, height: 900 }
		]) {
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await page.goto(`/web/#/dashboard/logs/${LOG_NAME}`);
			await expect(page.getByRole('alert')).toContainText(
				'Le fichier de journal n’a pas pu être chargé'
			);
			await page.screenshot({
				path: join(SCREENSHOTS, `erreur-${viewport.name}.png`),
				fullPage: true
			});
		}
	});
});
