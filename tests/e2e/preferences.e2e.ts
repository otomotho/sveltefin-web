import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

import { createHtmlValidator, messagesOf } from '../helpers/html';
import { DEMO_USER_ID, userResponse } from '../fixtures/api';
import { signInAsStandardUser } from './session';

const ORIGIN = process.env.E2E_ORIGIN ?? 'http://127.0.0.1:4173';
const SCREENSHOTS = join('qa', 'visual', 'preferences');
const USER_ID = DEMO_USER_ID;

const PAGES = [
	{ id: 'menu', hash: '#/mypreferencesmenu', heading: 'Paramètres' },
	{ id: 'display', hash: '#/mypreferencesdisplay', heading: 'Affichage' },
	{ id: 'home', hash: '#/mypreferenceshome', heading: 'Accueil' },
	{ id: 'playback', hash: '#/mypreferencesplayback', heading: 'Lecture' },
	{ id: 'subtitles', hash: '#/mypreferencessubtitles', heading: 'Sous-titres' },
	{ id: 'controls', hash: '#/mypreferencescontrols', heading: 'Contrôles' }
] as const;

interface Recorder {
	readonly configurationPosts: Record<string, unknown>[];
	readonly displayPosts: Record<string, unknown>[];
}

async function installPreferences(page: Page): Promise<Recorder> {
	const recorder: Recorder = { configurationPosts: [], displayPosts: [] };

	await page.route(`${ORIGIN}/Users/${USER_ID}**`, (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(userResponse)
		})
	);
	await page.route(`${ORIGIN}/DisplayPreferences/usersettings**`, (route) => {
		if (route.request().method() === 'POST') {
			recorder.displayPosts.push(JSON.parse(route.request().postData() ?? '{}'));
			return route.fulfill({ status: 204, body: '' });
		}
		return route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({ Id: 'usersettings', CustomPrefs: {} })
		});
	});
	await page.route(`${ORIGIN}/Users/*/Configuration**`, (route) => {
		recorder.configurationPosts.push(JSON.parse(route.request().postData() ?? '{}'));
		return route.fulfill({ status: 204, body: '' });
	});
	await page.route(`${ORIGIN}/Localization/Cultures`, (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify([
				{ ThreeLetterISOLanguageName: 'fre', DisplayName: 'Français' },
				{ ThreeLetterISOLanguageName: 'eng', DisplayName: 'English' }
			])
		})
	);
	await page.route(`${ORIGIN}/System/Info**`, (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({ CastReceiverApplications: [] })
		})
	);
	await page.route(`${ORIGIN}/System/Endpoint**`, (route) =>
		route.fulfill({ status: 200, contentType: 'application/json', body: '{"IsInNetwork":true}' })
	);
	await page.route(`${ORIGIN}/QuickConnect/Enabled**`, (route) =>
		route.fulfill({ status: 200, contentType: 'application/json', body: 'true' })
	);
	await page.route(`${ORIGIN}/UserViews**`, (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({
				Items: [
					{ Id: 'movies', Name: 'Films', Type: 'CollectionFolder', CollectionType: 'movies' },
					{ Id: 'shows', Name: 'Séries', Type: 'CollectionFolder', CollectionType: 'tvshows' }
				],
				TotalRecordCount: 2
			})
		})
	);
	await page.route(`${ORIGIN}/Users/*/GroupingOptions**`, (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify([{ Id: 'boxsets', Name: 'Collections' }])
		})
	);

	return recorder;
}

function watchConsole(page: Page): string[] {
	const errors: string[] = [];
	page.on('console', (message) => {
		if (message.type() === 'error') errors.push(message.text());
	});
	page.on('pageerror', (error) => errors.push(error.message));
	return errors;
}

test.beforeEach(async ({ page }) => {
	await signInAsStandardUser(page);
});

async function preferFrench(page: Page): Promise<void> {
	await page.addInitScript(() => localStorage.setItem('language', 'fr'));
}

test('chaque page se rend sans erreur console ni débordement, captures 390/1440', async ({
	page
}) => {
	mkdirSync(SCREENSHOTS, { recursive: true });
	await preferFrench(page);
	const consoleErrors = watchConsole(page);
	await installPreferences(page);

	for (const entry of PAGES) {
		for (const [width, height] of [
			[390, 844],
			[1440, 900]
		] as const) {
			await page.setViewportSize({ width, height });
			await page.goto(`/web/${entry.hash}`);
			await expect(page.locator('.preferences-page')).toBeVisible();
			await expect(page.getByRole('heading', { level: 1 }).first()).toContainText(entry.heading);

			const overflow = await page.evaluate(
				() => document.documentElement.scrollWidth - document.documentElement.clientWidth
			);
			expect(overflow, `${entry.id} déborde à ${width}px`).toBe(0);

			await page.screenshot({
				path: join(SCREENSHOTS, `${entry.id}-${width}x${height}.png`),
				fullPage: true
			});
		}
	}

	expect(consoleErrors).toEqual([]);

	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto('/web/#/mypreferencesdisplay');
	await expect(page.locator('.preferences-page')).toBeVisible();
	const report = await createHtmlValidator({ frameworkShell: true }).validateString(
		await page.content()
	);
	expect(messagesOf(report)).toEqual([]);
});

test('le thème choisi est appliqué puis relu après rechargement', async ({ page }) => {
	await preferFrench(page);
	await installPreferences(page);
	await page.goto('/web/#/mypreferencesdisplay');
	await expect(page.locator('.preferences-page')).toBeVisible();

	await page.getByRole('combobox', { name: 'Thème', exact: true }).selectOption('light');
	await page.getByRole('button', { name: 'Sauvegarder' }).click();
	await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
	await expect(page.getByText('Paramètres enregistrés')).toBeVisible();

	await page.setViewportSize({ width: 1440, height: 900 });
	await page.evaluate(() => {
		window.scrollTo(0, 0);
		(document.activeElement as HTMLElement | null)?.blur?.();
	});
	await page.screenshot({ path: join(SCREENSHOTS, 'display-light-1440x900.png'), fullPage: true });

	await page.reload();
	await expect(page.locator('.preferences-page')).toBeVisible();
	await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
	await expect(page.getByRole('combobox', { name: 'Thème', exact: true })).toHaveValue('light');
});

test('la langue choisie change les libellés et survit au rechargement', async ({ page }) => {
	await installPreferences(page);
	await page.goto('/web/#/mypreferencesdisplay');
	await expect(page.locator('.preferences-page')).toBeVisible();

	await page
		.getByRole('combobox', { name: "Langue d'affichage", exact: true })
		.selectOption('en-US');
	await page.getByRole('button', { name: 'Sauvegarder' }).click();

	await expect(page.locator('html')).toHaveAttribute('lang', 'en-us');
	await expect(page.getByRole('heading', { level: 1, name: 'Display' })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeVisible();

	await page.setViewportSize({ width: 1440, height: 900 });
	await page.evaluate(() => {
		window.scrollTo(0, 0);
		(document.activeElement as HTMLElement | null)?.blur?.();
	});
	await page.screenshot({ path: join(SCREENSHOTS, 'display-en-us-1440x900.png'), fullPage: true });

	await page.reload();
	await expect(page.getByRole('heading', { level: 1, name: 'Display' })).toBeVisible();
	await expect(page.locator('html')).toHaveAttribute('lang', 'en-us');
});
