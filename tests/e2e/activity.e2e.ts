import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

import { createHtmlValidator, messagesOf } from '../helpers/html';
import { signInWithFixture } from './session';

const SCREENSHOTS = join('qa', 'visual', 'activity');

interface MockEntry {
	Id: number;
	Name: string;
	ShortOverview?: string;
	Overview?: string;
	Type: string;
	Date: string;
	Severity: string;
	UserId?: string;
	ItemId?: string;
}

interface ActivityMock {
	readonly queries: URLSearchParams[];
	setEmpty(empty: boolean): void;
}

function entries(): MockEntry[] {
	return [
		{
			Id: 1,
			Name: 'Analyse de la médiathèque',
			ShortOverview: 'Scan des films',
			Overview: 'Scan complet de la médiathèque Films.',
			Type: 'LibraryScan',
			Date: '2026-12-03T10:00:00.0000000Z',
			Severity: 'Information',
			UserId: 'user-1',
			ItemId: 'movie-1'
		},
		{
			Id: 2,
			Name: 'Échec de connexion',
			ShortOverview: 'Mot de passe invalide',
			Type: 'Authentication',
			Date: '2026-12-03T09:00:00.0000000Z',
			Severity: 'Warning',
			UserId: 'user-2'
		},
		{
			Id: 3,
			Name: 'Espace disque faible',
			Overview: 'Le disque de transcodage est presque plein.',
			Type: 'Storage',
			Date: '2026-12-03T08:00:00.0000000Z',
			Severity: 'Error'
		}
	];
}

async function mockActivity(page: Page, options: { empty?: boolean } = {}): Promise<ActivityMock> {
	const queries: URLSearchParams[] = [];
	let empty = options.empty ?? false;

	await page.route('**/System/ActivityLog/Entries**', (route) => {
		const query = new URL(route.request().url()).searchParams;
		queries.push(query);
		return route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({
				Items: empty ? [] : entries(),
				TotalRecordCount: empty ? 0 : 120,
				StartIndex: Number(query.get('startIndex') ?? 0)
			})
		});
	});

	await page.route('**/Users', (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify([
				{ Id: 'user-1', Name: 'Alice' },
				{ Id: 'user-2', Name: 'Bob' }
			])
		})
	);

	return {
		queries,
		setEmpty(value: boolean) {
			empty = value;
		}
	};
}

test.use({ serviceWorkers: 'block' });

test.beforeEach(async ({ page }) => {
	await signInWithFixture(page);
	mkdirSync(SCREENSHOTS, { recursive: true });
});

test.describe('journal d’activité — table serveur', () => {
	test('liste, colore les sévérités, déplie un synopsis et lie le média', async ({ page }) => {
		await mockActivity(page);
		const consoleErrors: string[] = [];
		page.on('console', (message) => {
			if (message.type() === 'error') consoleErrors.push(message.text());
		});

		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/web/#/dashboard/activity');

		await expect(page.getByRole('heading', { level: 1, name: 'Activité' })).toBeVisible();
		const row = page.getByRole('row', { name: /Analyse de la médiathèque/ });
		await expect(row.getByText('Information')).toBeVisible();
		await expect(row.getByText('Scan des films')).toBeVisible();
		await expect(row.getByText('LibraryScan')).toBeVisible();
		await expect(page.getByText('Avertissement')).toBeVisible();
		await expect(page.getByText('Erreur')).toBeVisible();
		await expect(
			row.getByRole('link', { name: 'Détails du média pour Analyse de la médiathèque' })
		).toHaveAttribute('href', '#/details?id=movie-1');

		await row.getByRole('button', { name: 'Afficher le synopsis' }).click();
		await expect(row.getByText('Scan complet de la médiathèque Films.')).toBeVisible();
		await expect(
			row.getByRole('button', { name: 'Masquer le synopsis' })
		).toHaveAttribute('aria-expanded', 'true');

		expect(consoleErrors).toEqual([]);
	});

	test('partage la vue dans l’URL et recharge la même vue', async ({ page }) => {
		const mock = await mockActivity(page);
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/web/#/dashboard/activity');

		await expect(page.getByRole('row', { name: /Analyse de la médiathèque/ })).toBeVisible();
		await expect.poll(() => mock.queries.length).toBe(1);
		expect(mock.queries[0]?.has('hasUserId')).toBe(false);

		await page.getByRole('link', { name: 'Utilisateur', exact: true }).click();
		await expect(page).toHaveURL(/#\/dashboard\/activity\?useractivity=true$/);
		await expect.poll(() => mock.queries.length).toBe(2);
		expect(mock.queries[1]?.get('hasUserId')).toBe('true');

		const before = mock.queries.length;
		await page.reload();
		await expect.poll(() => mock.queries.length).toBeGreaterThan(before);
		await expect(page.getByRole('link', { name: 'Utilisateur', exact: true })).toHaveAttribute(
			'aria-current',
			'page'
		);
		expect(mock.queries.at(-1)?.get('hasUserId')).toBe('true');

		await page.getByRole('link', { name: 'Système', exact: true }).click();
		await expect(page).toHaveURL(/#\/dashboard\/activity\?useractivity=false$/);
		await expect.poll(() => mock.queries.at(-1)?.get('hasUserId')).toBe('false');
		await expect(page.getByRole('columnheader', { name: 'Utilisateur' })).toHaveCount(0);
	});

	test('filtre par niveau et pagine par 25', async ({ page }) => {
		const mock = await mockActivity(page);
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/web/#/dashboard/activity');
		await expect(page.getByRole('row', { name: /Analyse de la médiathèque/ })).toBeVisible();
		await expect(page.getByText('1–3 sur 120')).toBeVisible();

		await page.getByRole('button', { name: 'Filtrer' }).click();
		await page.getByLabel('Niveau').selectOption('Warning');
		await page.getByRole('button', { name: 'Appliquer' }).click();
		await expect.poll(() => mock.queries.at(-1)?.get('severity')).toBe('Warning');
		expect(mock.queries.at(-1)?.get('startIndex')).toBe('0');

		await page.getByRole('button', { name: 'Suivant' }).click();
		await expect.poll(() => mock.queries.at(-1)?.get('startIndex')).toBe('25');
		await expect(page.getByText('26–28 sur 120')).toBeVisible();
	});

	test('ne laisse aucune requête après la sortie de l’écran', async ({ page }) => {
		await mockActivity(page);
		const requests: string[] = [];
		page.on('request', (request) => {
			if (new URL(request.url()).pathname.startsWith('/System/ActivityLog/Entries')) {
				requests.push(request.url());
			}
		});

		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/web/#/dashboard/activity');
		await expect(page.getByRole('row', { name: /Analyse de la médiathèque/ })).toBeVisible();
		await page.waitForTimeout(500);

		await page.goto('/web/#/home');
		await expect(page.getByRole('link', { name: /quitter l’administration/i })).toHaveCount(0);
		const count = requests.length;
		await page.waitForTimeout(1_500);

		expect(requests.length).toBe(count);
	});

	test('le DOM rendu passe html-validate, sans erreur console ni débordement', async ({
		page
	}) => {
		await mockActivity(page);
		const consoleErrors: string[] = [];
		page.on('console', (message) => {
			if (message.type() === 'error') consoleErrors.push(message.text());
		});

		for (const width of [390, 1440]) {
			await page.setViewportSize({ width, height: 844 });
			await page.goto(`/web/?validation=${width}#/dashboard/activity`);
			await expect(page.getByRole('row', { name: /Analyse de la médiathèque/ })).toBeVisible();

			const overflow = await page.evaluate(
				() => document.documentElement.scrollWidth - document.documentElement.clientWidth
			);
			expect(overflow, `débordement à ${width}px`).toBe(0);

			const report = await createHtmlValidator({ frameworkShell: true }).validateString(
				await page.content()
			);
			expect(messagesOf(report)).toEqual([]);
		}

		expect(consoleErrors).toEqual([]);
	});

	test('captures de la porte visuelle', async ({ page }) => {
		for (const viewport of [
			{ name: '390x844', width: 390, height: 844 },
			{ name: '1440x900', width: 1440, height: 900 }
		]) {
			await mockActivity(page);
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await page.goto(`/web/?capture=${viewport.name}#/dashboard/activity`);
			const row = page.getByRole('row', { name: /Analyse de la médiathèque/ });
			await expect(row).toBeVisible();
			await row.getByRole('button', { name: 'Afficher le synopsis' }).click();
			await expect(row.getByText('Scan complet de la médiathèque Films.')).toBeVisible();
			// Le clic focalise le bouton et fait défiler la table : la capture repart
			// du début pour montrer les colonnes Date / Niveau.
			await page.locator('.table-wrap').evaluate((element) => {
				element.scrollLeft = 0;
			});
			await page.screenshot({
				path: join(SCREENSHOTS, `liste-${viewport.name}.png`),
				fullPage: true
			});
		}

		for (const viewport of [
			{ name: '390x844', width: 390, height: 844 },
			{ name: '1440x900', width: 1440, height: 900 }
		]) {
			await mockActivity(page, { empty: true });
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await page.goto(`/web/?capture=vide-${viewport.name}#/dashboard/activity`);
			await expect(page.getByText('Aucune entrée d’activité')).toBeVisible();
			await page.screenshot({
				path: join(SCREENSHOTS, `vide-${viewport.name}.png`),
				fullPage: true
			});
		}
	});
});
