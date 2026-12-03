import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

import { createHtmlValidator, messagesOf } from '../helpers/html';
import { signInWithFixture } from './session';

const SCREENSHOTS = join('qa', 'visual', 'devices');

interface MockDevice {
	Id: string;
	Name: string;
	CustomName?: string;
	AppName: string;
	AppVersion: string;
	LastUserName: string;
	LastUserId: string;
	DateLastActivity: string;
}

const USERS = [
	{ Id: 'user-1', Name: 'Alice' },
	{ Id: 'user-2', Name: 'Bob' }
];

function devices(): MockDevice[] {
	return [
		{
			Id: 'device-1',
			Name: 'Chrome',
			AppName: 'Jellyfin Web',
			AppVersion: '10.11.0',
			LastUserName: 'Alice',
			LastUserId: 'user-1',
			DateLastActivity: '2026-12-03T10:00:00.0000000Z'
		},
		{
			Id: 'device-2',
			Name: 'Jellyfin Android',
			CustomName: 'Téléphone de Bob',
			AppName: 'Jellyfin Android',
			AppVersion: '2.6.0',
			LastUserName: 'Bob',
			LastUserId: 'user-2',
			DateLastActivity: '2026-11-20T08:30:00.0000000Z'
		},
		{
			Id: 'device-3',
			Name: 'Jellyfin Web',
			CustomName: 'Salon',
			AppName: 'Jellyfin Web',
			AppVersion: '10.11.0',
			LastUserName: 'Alice',
			LastUserId: 'user-1',
			DateLastActivity: '2026-11-01T20:15:00.0000000Z'
		}
	];
}

interface DevicesMock {
	readonly state: { devices: MockDevice[] };
	readonly updates: Array<{ id: string; body: { CustomName?: string } }>;
	readonly deletes: string[][];
}

async function mockDevices(
	page: Page,
	options: { empty?: boolean; currentDeviceId?: string } = {}
): Promise<DevicesMock> {
	const state = { devices: options.empty ? [] : devices() };
	const updates: DevicesMock['updates'] = [];
	const deletes: string[][] = [];

	await page.route(/\/Devices(\?.*)?$/, (route) => {
		const request = route.request();
		const url = new URL(request.url());

		if (request.method() === 'DELETE') {
			const ids = url.searchParams.getAll('id');
			deletes.push(ids);
			state.devices = state.devices.filter((entry) => !ids.includes(entry.Id));
			return route.fulfill({ status: 204 });
		}

		return route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({
				Items: state.devices,
				TotalRecordCount: state.devices.length,
				StartIndex: 0
			})
		});
	});

	await page.route(/\/Devices\/Options(\?.*)?$/, async (route) => {
		const url = new URL(route.request().url());
		const id = url.searchParams.get('id') ?? '';
		const body = (await route.request().postDataJSON()) as { CustomName?: string };
		updates.push({ id, body });
		state.devices = state.devices.map((entry) =>
			entry.Id === id ? { ...entry, CustomName: body.CustomName ?? undefined } : entry
		);
		return route.fulfill({ status: 204 });
	});

	await page.route('**/Users', (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(USERS)
		})
	);

	return { state, updates, deletes };
}

test.use({ serviceWorkers: 'block' });

test.beforeEach(async ({ page }) => {
	await signInWithFixture(page);
	mkdirSync(SCREENSHOTS, { recursive: true });
});

test.describe('appareils — table du dashboard', () => {
	test('liste, renomme un appareil et rafraîchit la ligne', async ({ page }) => {
		const mock = await mockDevices(page);
		const consoleErrors: string[] = [];
		page.on('console', (message) => {
			if (message.type() === 'error') consoleErrors.push(message.text());
		});

		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/web/#/dashboard/devices');

		await expect(page.getByRole('heading', { level: 1, name: 'Appareils' })).toBeVisible();
		const row = page.getByRole('row', { name: /Chrome/ });
		await expect(row.getByText('Jellyfin Web 10.11.0')).toBeVisible();
		await expect(row.getByText('Alice')).toBeVisible();
		await expect(page.getByRole('row', { name: /Téléphone de Bob/ })).toBeVisible();
		await expect(page.getByRole('row', { name: /Salon/ })).toBeVisible();

		await row.getByRole('button', { name: 'Modifier Chrome' }).click();
		const input = page.getByRole('textbox', { name: 'Appareil' });
		await input.fill('Bureau');
		await page.getByRole('button', { name: 'Enregistrer le nom' }).click();

		await expect.poll(() => mock.updates.length).toBe(1);
		expect(mock.updates[0]).toEqual({ id: 'device-1', body: { CustomName: 'Bureau' } });
		await expect(page.getByRole('row', { name: /Bureau/ })).toBeVisible();
		await expect(page.getByRole('row', { name: /Chrome/ })).toHaveCount(0);

		expect(consoleErrors).toEqual([]);
	});

	test('supprime un appareil après confirmation, sans ligne fantôme', async ({ page }) => {
		const mock = await mockDevices(page);
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/web/#/dashboard/devices');

		const row = page.getByRole('row', { name: /Téléphone de Bob/ });
		await expect(row).toBeVisible();
		await row.getByRole('button', { name: 'Supprimer Téléphone de Bob' }).click();

		const dialog = page.getByRole('dialog', { name: "Supprimer l'appareil" });
		await expect(dialog).toBeVisible();
		await expect(dialog.getByText(/Voulez-vous vraiment supprimer cet appareil/)).toBeVisible();
		await dialog.getByRole('button', { name: 'Supprimer' }).click();

		await expect.poll(() => mock.deletes.length).toBe(1);
		expect(mock.deletes[0]).toEqual(['device-2']);
		await expect(page.getByRole('row', { name: /Téléphone de Bob/ })).toHaveCount(0);
		await expect(page.getByRole('row', { name: /Salon/ })).toBeVisible();
	});

	test('filtre la liste par nom et par utilisateur', async ({ page }) => {
		await mockDevices(page);
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/web/#/dashboard/devices');

		await expect(page.getByRole('row', { name: /Salon/ })).toBeVisible();
		await page.getByRole('button', { name: 'Filtrer' }).click();

		await page
			.getByRole('textbox', { name: "Nom de l'application", exact: true })
			.fill('android');
		await page.getByRole('button', { name: 'Appliquer' }).click();
		await expect(page.getByRole('row', { name: /Téléphone de Bob/ })).toBeVisible();
		await expect(page.getByRole('row', { name: /Salon/ })).toHaveCount(0);

		await page.getByRole('textbox', { name: "Nom de l'application", exact: true }).fill('');
		await page.getByRole('combobox', { name: 'Utilisateur' }).selectOption('Alice');
		await page.getByRole('button', { name: 'Appliquer' }).click();
		await expect(page.getByRole('row', { name: /Salon/ })).toBeVisible();
		await expect(page.getByRole('row', { name: /Téléphone de Bob/ })).toHaveCount(0);
	});

	test('le DOM rendu passe html-validate, sans erreur console ni débordement', async ({
		page
	}) => {
		await mockDevices(page);
		const consoleErrors: string[] = [];
		page.on('console', (message) => {
			if (message.type() === 'error') consoleErrors.push(message.text());
		});

		for (const width of [390, 1440]) {
			await page.setViewportSize({ width, height: 844 });
			await page.goto(`/web/?validation=${width}#/dashboard/devices`);
			await expect(page.getByRole('row', { name: /Salon/ })).toBeVisible();

			// La feuille de style de l'écran arrive avec le chunk dynamique : on
			// attend qu'elle soit appliquée avant de mesurer les débordements.
			await page.waitForFunction(() => {
				const sheet = [...document.styleSheets].find((entry) =>
					entry.href?.includes('DevicesPage')
				);
				return Boolean(sheet && sheet.cssRules.length > 0);
			});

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
			await mockDevices(page);
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await page.goto(`/web/?capture=liste-${viewport.name}#/dashboard/devices`);
			await expect(page.getByRole('row', { name: /Salon/ })).toBeVisible();
			await page.screenshot({
				path: join(SCREENSHOTS, `liste-${viewport.name}.png`),
				fullPage: true
			});
		}

		for (const viewport of [
			{ name: '390x844', width: 390, height: 844 },
			{ name: '1440x900', width: 1440, height: 900 }
		]) {
			await mockDevices(page);
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await page.goto(`/web/?capture=edition-${viewport.name}#/dashboard/devices`);
			const row = page.getByRole('row', { name: /Chrome/ });
			await expect(row).toBeVisible();
			await row.getByRole('button', { name: 'Modifier Chrome' }).click();
			await expect(page.getByRole('textbox', { name: 'Appareil' })).toBeVisible();
			await page.screenshot({
				path: join(SCREENSHOTS, `edition-${viewport.name}.png`),
				fullPage: true
			});
		}

		for (const viewport of [
			{ name: '390x844', width: 390, height: 844 },
			{ name: '1440x900', width: 1440, height: 900 }
		]) {
			await mockDevices(page);
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await page.goto(`/web/?capture=suppression-${viewport.name}#/dashboard/devices`);
			const row = page.getByRole('row', { name: /Chrome/ });
			await expect(row).toBeVisible();
			await row.getByRole('button', { name: 'Supprimer Chrome' }).click();
			await expect(page.getByRole('dialog', { name: "Supprimer l'appareil" })).toBeVisible();
			await page.screenshot({
				path: join(SCREENSHOTS, `suppression-${viewport.name}.png`),
				fullPage: true
			});
		}
	});
});
