import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { createHtmlValidator, messagesOf } from '../helpers/html';
import { signInWithFixture } from './session';

const SCREENSHOTS = join('qa', 'visual', 'backups');
const FR = JSON.parse(readFileSync(join('src', 'strings', 'fr.json'), 'utf8')) as Record<
	string,
	string
>;

interface BackupRow {
	ServerVersion: string;
	BackupEngineVersion: string;
	DateCreated: string;
	Path: string;
	Options: { Database: boolean; Metadata: boolean; Subtitles: boolean; Trickplay: boolean };
}

function backup(overrides: Partial<BackupRow> = {}): BackupRow {
	return {
		ServerVersion: '10.11.0',
		BackupEngineVersion: '1.0.0',
		DateCreated: '2026-12-01T10:00:00.0000000Z',
		Path: '/var/lib/jellyfin/backups/2026-12-01_10-00-00.zip',
		Options: { Database: true, Metadata: false, Subtitles: false, Trickplay: false },
		...overrides
	};
}

function initialBackups(): BackupRow[] {
	return [
		backup(),
		backup({
			DateCreated: '2026-11-15T08:30:00.0000000Z',
			Path: '/var/lib/jellyfin/backups/2026-11-15_08-30-00.zip',
			ServerVersion: '10.10.7',
			Options: { Database: true, Metadata: true, Subtitles: true, Trickplay: true }
		})
	];
}

interface BackupMock {
	backups: BackupRow[];
	createBodies: unknown[];
	restoreBodies: unknown[];
	serverInfoCalls: number;
	releaseCreate: () => void;
}

interface MockOptions {
	empty?: boolean;
	failList?: boolean;
	holdCreate?: boolean;
	runningTask?: boolean;
}

/** Mocks de la couche API des sauvegardes, sans serveur réel. */
async function mockBackups(page: Page, options: MockOptions = {}): Promise<BackupMock> {
	let releaseCreate: () => void = () => undefined;
	const createGate = new Promise<void>((resolve) => {
		releaseCreate = resolve;
	});

	const mock: BackupMock = {
		backups: options.empty ? [] : initialBackups(),
		createBodies: [],
		restoreBodies: [],
		serverInfoCalls: 0,
		releaseCreate: () => releaseCreate()
	};

	await page.route(
		(url) => url.pathname === '/Backup' || url.pathname.startsWith('/Backup/'),
		async (route) => {
			const request = route.request();
			const pathname = new URL(request.url()).pathname;

			if (pathname === '/Backup' && request.method() === 'GET') {
				if (options.failList) return route.fulfill({ status: 500, body: '' });
				return route.fulfill({
					status: 200,
					contentType: 'application/json',
					body: JSON.stringify(mock.backups)
				});
			}

			if (pathname === '/Backup/Create' && request.method() === 'POST') {
				mock.createBodies.push(JSON.parse(request.postData() ?? '{}'));
				if (options.holdCreate) await createGate;
				const created = backup({
					DateCreated: '2026-12-03T12:00:00.0000000Z',
					Path: '/var/lib/jellyfin/backups/2026-12-03_12-00-00.zip'
				});
				mock.backups = [created, ...mock.backups];
				return route.fulfill({
					status: 200,
					contentType: 'application/json',
					body: JSON.stringify(created)
				});
			}

			if (pathname === '/Backup/Restore' && request.method() === 'POST') {
				mock.restoreBodies.push(JSON.parse(request.postData() ?? '{}'));
				return route.fulfill({ status: 204, body: '' });
			}

			return route.fallback();
		}
	);

	await page.route(
		(url) => url.pathname === '/ScheduledTasks' || url.pathname === '/System/Info/Public',
		(route) => {
			const pathname = new URL(route.request().url()).pathname;
			if (pathname === '/ScheduledTasks') {
				const tasks = options.runningTask
					? [{ Id: 'scan', Name: 'Balayage des médiathèques', State: 'Running' }]
					: [];
				return route.fulfill({
					status: 200,
					contentType: 'application/json',
					body: JSON.stringify(tasks)
				});
			}

			mock.serverInfoCalls += 1;
			return route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({ ServerName: 'guinness' })
			});
		}
	);

	return mock;
}

async function openScreen(page: Page): Promise<void> {
	await page.goto('/web/#/dashboard/backups');
	await expect(page.getByRole('heading', { level: 1, name: 'Sauvegardes' })).toBeVisible();
}

function createForm(page: Page) {
	return page.getByRole('dialog', { name: 'Créer une sauvegarde' });
}

test.use({ serviceWorkers: 'block' });

test.beforeEach(async ({ page }) => {
	await signInWithFixture(page);
	mkdirSync(SCREENSHOTS, { recursive: true });
});

test.describe('sauvegardes — écran du dashboard', () => {
	test('liste les sauvegardes, du plus récent au plus ancien', async ({ page }) => {
		await mockBackups(page);
		const consoleErrors: string[] = [];
		page.on('console', (message) => {
			if (message.type() === 'error') consoleErrors.push(message.text());
		});

		await page.setViewportSize({ width: 1440, height: 900 });
		await openScreen(page);

		const rows = page.getByTestId('backup-row');
		await expect(rows).toHaveCount(2);
		await expect(rows.first()).toContainText('2026-12-01_10-00-00.zip');
		await expect(rows.first()).toContainText('10.11.0');
		await expect(rows.nth(1)).toContainText('2026-11-15_08-30-00.zip');
		await expect(page.getByRole('columnheader', { name: 'Sauvegarde' })).toBeVisible();
		await expect(page.getByRole('columnheader', { name: 'Version' })).toBeVisible();

		// Le chemin est l'information principale : il tient en entier à 1440
		// (une ellipse signifierait `scrollWidth > clientWidth`).
		const path = page.locator('code.path').first();
		await expect(path).toHaveText('/var/lib/jellyfin/backups/2026-12-01_10-00-00.zip');
		const overflow = await path.evaluate((element) => ({
			scroll: element.scrollWidth,
			client: element.clientWidth
		}));
		expect(overflow.scroll - overflow.client, 'chemin tronqué à 1440px').toBeLessThanOrEqual(0);

		expect(consoleErrors).toEqual([]);
	});

	test('état vide explicite puis création avec progression et options', async ({ page }) => {
		const mock = await mockBackups(page, { empty: true, holdCreate: true });
		await openScreen(page);

		await expect(page.getByRole('heading', { level: 2, name: 'Aucune sauvegarde disponible' })).toBeVisible();

		await page.getByRole('button', { name: 'Créer une sauvegarde' }).click();
		const form = createForm(page);
		await expect(form.getByLabel('Base de données')).toBeChecked();
		await expect(form.getByLabel('Base de données')).toBeDisabled();
		await expect(form.getByText(/le processus de sauvegarde peut prendre un certain temps/)).toBeVisible();
		await form.getByLabel('Métadonnées').check();
		await form.getByLabel('Sous-titres').check();
		await form.getByRole('button', { name: 'Créer' }).click();

		await expect(page.getByRole('dialog', { name: 'Sauvegarde en cours' })).toBeVisible();
		await expect(page.getByRole('progressbar', { name: 'Sauvegarde en cours' })).toBeVisible();

		mock.releaseCreate();

		await expect(page.getByRole('dialog', { name: 'Sauvegarde en cours' })).toHaveCount(0);
		await expect(page.getByTestId('backup-row')).toContainText('2026-12-03_12-00-00.zip');
		await expect.poll(() => mock.createBodies.length).toBe(1);
		expect(mock.createBodies).toEqual([
			{ Database: true, Metadata: true, Subtitles: true, Trickplay: false }
		]);
	});

	test('avertit quand une tâche planifiée tourne déjà', async ({ page }) => {
		const mock = await mockBackups(page, { empty: true, runningTask: true });
		await openScreen(page);

		await page.getByRole('button', { name: 'Créer une sauvegarde' }).click();
		await createForm(page).getByRole('button', { name: 'Créer' }).click();

		const warning = page.getByRole('dialog', {
			name: 'AVERTISSEMENT : Tâches planifiées en cours'
		});
		await expect(warning).toBeVisible();
		await expect(warning).toContainText('Des tâches planifiées sont en cours');
		await expect(warning).toContainText('- Balayage des médiathèques');

		await warning.getByRole('button', { name: 'Annuler' }).click();
		expect(mock.createBodies).toEqual([]);
		await expect(page.getByTestId('backup-row')).toHaveCount(0);

		await page.getByRole('button', { name: 'Créer une sauvegarde' }).click();
		await createForm(page).getByRole('button', { name: 'Créer' }).click();
		await page
			.getByRole('dialog', { name: 'AVERTISSEMENT : Tâches planifiées en cours' })
			.getByRole('button', { name: 'Créer' })
			.click();

		await expect(page.getByTestId('backup-row')).toHaveCount(1);
		expect(mock.createBodies).toHaveLength(1);
	});

	test('restaure après deux confirmations avec le texte exact de la référence', async ({
		page
	}) => {
		const mock = await mockBackups(page);
		await openScreen(page);

		const row = page.getByTestId('backup-row').first();
		await row.getByRole('button', { name: /Restaurer la sauvegarde du/ }).click();

		const confirm = page.getByRole('dialog', { name: 'Restaurer' });
		await expect(confirm).toBeVisible();
		await expect(confirm).toContainText(FR.MessageRestoreDisclaimer);
		// Le focus part sur « Annuler » : une validation accidentelle ne restaure rien.
		await expect(confirm.getByRole('button', { name: 'Annuler' })).toBeFocused();

		await confirm.getByRole('button', { name: 'Annuler' }).click();
		await expect(confirm).toHaveCount(0);
		expect(mock.restoreBodies).toEqual([]);

		await row.getByRole('button', { name: /Restaurer la sauvegarde du/ }).click();
		await page
			.getByRole('dialog', { name: 'Restaurer' })
			.getByRole('button', { name: 'Restaurer' })
			.click();

		await expect(page.getByRole('dialog', { name: 'Restauration en cours' })).toBeVisible();
		await expect(page.getByRole('progressbar', { name: 'Restauration en cours' })).toBeVisible();

		await expect.poll(() => mock.restoreBodies.length).toBe(1);
		expect(mock.restoreBodies).toEqual([
			{ ArchiveFileName: '/var/lib/jellyfin/backups/2026-12-01_10-00-00.zip' }
		]);
	});

	test('le DOM rendu passe html-validate, sans erreur console ni débordement', async ({
		page
	}) => {
		await mockBackups(page);
		const consoleErrors: string[] = [];
		page.on('console', (message) => {
			if (message.type() === 'error') consoleErrors.push(message.text());
		});

		for (const width of [390, 1440]) {
			await page.setViewportSize({ width, height: 844 });
			await page.goto(`/web/?validation=${width}#/dashboard/backups`);
			await expect(page.getByTestId('backup-row').first()).toBeVisible();

			const overflow = await page.evaluate(
				() => document.documentElement.scrollWidth - document.documentElement.clientWidth
			);
			expect(overflow, `débordement à ${width}px`).toBe(0);

			const report = await createHtmlValidator({ frameworkShell: true }).validateString(
				await page.content()
			);
			expect(messagesOf(report)).toEqual([]);
		}

		// Dialogue de restauration ouvert : même exigence sur le DOM modal.
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto('/web/?validation=dialog#/dashboard/backups');
		await page
			.getByTestId('backup-row')
			.first()
			.getByRole('button', { name: /Restaurer la sauvegarde du/ })
			.click();
		const report = await createHtmlValidator({ frameworkShell: true }).validateString(
			await page.content()
		);
		expect(messagesOf(report)).toEqual([]);

		expect(consoleErrors).toEqual([]);
	});

	test('captures de la porte visuelle', async ({ page }) => {
		const viewports = [
			{ name: '390x844', width: 390, height: 844 },
			{ name: '1440x900', width: 1440, height: 900 }
		];

		for (const viewport of viewports) {
			await mockBackups(page);
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await page.goto(`/web/?capture=liste-${viewport.name}#/dashboard/backups`);
			await expect(page.getByTestId('backup-row').first()).toBeVisible();
			await page.screenshot({
				path: join(SCREENSHOTS, `liste-${viewport.name}.png`),
				fullPage: true
			});
		}

		for (const viewport of viewports) {
			const mock = await mockBackups(page, { empty: true, holdCreate: true });
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await page.goto(`/web/?capture=creation-${viewport.name}#/dashboard/backups`);
			await expect(
				page.getByRole('heading', { level: 2, name: 'Aucune sauvegarde disponible' })
			).toBeVisible();

			await page.getByRole('button', { name: 'Créer une sauvegarde' }).click();
			await expect(createForm(page)).toBeVisible();
			await page.screenshot({ path: join(SCREENSHOTS, `formulaire-${viewport.name}.png`) });

			await createForm(page).getByLabel('Métadonnées').check();
			await createForm(page).getByRole('button', { name: 'Créer' }).click();
			await expect(page.getByRole('dialog', { name: 'Sauvegarde en cours' })).toBeVisible();

			await page.screenshot({ path: join(SCREENSHOTS, `creation-${viewport.name}.png`) });
			mock.releaseCreate();
			await expect(page.getByRole('dialog', { name: 'Sauvegarde en cours' })).toHaveCount(0);
		}

		for (const viewport of viewports) {
			await mockBackups(page);
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await page.goto(`/web/?capture=restauration-${viewport.name}#/dashboard/backups`);
			await expect(page.getByTestId('backup-row').first()).toBeVisible();

			await page
				.getByTestId('backup-row')
				.first()
				.getByRole('button', { name: /Restaurer la sauvegarde du/ })
				.click();
			await expect(page.getByRole('dialog', { name: 'Restaurer' })).toBeVisible();

			await page.screenshot({
				path: join(SCREENSHOTS, `restauration-${viewport.name}.png`)
			});
		}

		for (const viewport of viewports) {
			await mockBackups(page);
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await page.goto(`/web/?capture=details-${viewport.name}#/dashboard/backups`);
			await expect(page.getByTestId('backup-row').first()).toBeVisible();

			await page
				.getByTestId('backup-row')
				.first()
				.getByRole('button', { name: /Détails de la sauvegarde du/ })
				.click();
			await expect(page.getByRole('dialog', { name: /Détails de la sauvegarde du/ })).toBeVisible();

			await page.screenshot({ path: join(SCREENSHOTS, `details-${viewport.name}.png`) });
		}

		for (const viewport of viewports) {
			await mockBackups(page, { empty: true });
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await page.goto(`/web/?capture=vide-${viewport.name}#/dashboard/backups`);
			await expect(
				page.getByRole('heading', { level: 2, name: 'Aucune sauvegarde disponible' })
			).toBeVisible();
			await page.screenshot({ path: join(SCREENSHOTS, `vide-${viewport.name}.png`) });
		}

		for (const viewport of viewports) {
			await mockBackups(page, { failList: true });
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await page.goto(`/web/?capture=erreur-${viewport.name}#/dashboard/backups`);
			await expect(page.getByRole('alert')).toBeVisible();
			await page.screenshot({ path: join(SCREENSHOTS, `erreur-${viewport.name}.png`) });
		}
	});
});
