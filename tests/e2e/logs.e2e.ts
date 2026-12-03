import { expect, test } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { createHtmlValidator, messagesOf } from '../helpers/html';
import { signInWithFixture } from './session';

const ORIGIN = 'http://127.0.0.1:4173';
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

const CONTENT = Array.from(
	{ length: 1_200 },
	(_, index) => `[2026-12-03 04:00:00.${String(index % 1000).padStart(3, '0')}] [INF] message ${index}`
).join('\n');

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

		await page.getByRole('button', { name: /^Nom/ }).click();
		await expect(page.getByTestId('log-name').first()).toHaveText(OLDER_LOG);
		await page.getByRole('button', { name: /^Nom/ }).click();
		await expect(page.getByTestId('log-name').first()).toHaveText(LOG_NAME);

		await page.getByRole('link', { name: `Ouvrir le journal ${LOG_NAME}` }).click();
		await expect(page.getByRole('heading', { level: 2, name: LOG_NAME })).toBeVisible();
		await expect(page.getByTestId('log-content')).toContainText('message 0');
		await expect(page.getByTestId('log-line')).toHaveCount(400);
		await expect(page.getByText('800 lignes restantes')).toBeVisible();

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
