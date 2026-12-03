import { expect, test } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { createHtmlValidator, messagesOf } from '../helpers/html';
import { signInWithFixture } from './session';

const ORIGIN = 'http://127.0.0.1:4173';
const SCREENSHOTS = join('qa', 'visual', 'tasks');
const QA_ORIGIN = process.env.TASKS_QA_ORIGIN?.replace(/\/+$/, '');
const QA_IDS = process.env.TASKS_QA_IDS ?? 'qa/ids.json';

const TASK_ID = '0f9c2c6e5b7a4d1e8f3a2b4c6d8e0f1a';
const OTHER_ID = '1a2b3c4d5e6f708192a3b4c5d6e7f809';

test.use({ serviceWorkers: 'block' });

function watchConsole(page: import('@playwright/test').Page) {
	const consoleErrors: string[] = [];
	const pageErrors: string[] = [];
	const externalRequests: string[] = [];

	page.on('console', (message) => {
		if (message.type() === 'error') consoleErrors.push(message.text());
	});
	page.on('pageerror', (error) => pageErrors.push(error.message));
	page.on('request', (request) => {
		const url = request.url();
		if (!url.startsWith(`${ORIGIN}/`) && !url.startsWith(`${QA_ORIGIN ?? '---'}/`)) {
			externalRequests.push(url);
		}
	});

	return { consoleErrors, pageErrors, externalRequests };
}

async function expectValidHtml(page: import('@playwright/test').Page): Promise<void> {
	const report = await createHtmlValidator({ frameworkShell: true }).validateString(
		await page.content()
	);
	expect(messagesOf(report)).toEqual([]);
	expect(report.valid).toBe(true);
}

function baseTask(overrides: Record<string, unknown> = {}) {
	return {
		Name: 'Analyse de la médiathèque',
		Key: 'RefreshLibrary',
		Id: TASK_ID,
		State: 'Idle',
		Category: 'Bibliothèque',
		Description: 'Analyse les médiathèques et met à jour les métadonnées.',
		CurrentProgressPercentage: null,
		IsHidden: false,
		Triggers: [{ Type: 'IntervalTrigger', IntervalTicks: 432_000_000_000 }],
		LastExecutionResult: {
			Status: 'Completed',
			StartTimeUtc: '2026-12-01T04:00:00.0000000Z',
			EndTimeUtc: '2026-12-01T04:03:20.0000000Z'
		},
		...overrides
	};
}

interface TasksMock {
	readonly calls: string[];
	readonly postedTriggers: unknown[];
	setRunning(running: boolean): void;
}

async function mockTasks(page: import('@playwright/test').Page): Promise<TasksMock> {
	const calls: string[] = [];
	const postedTriggers: unknown[] = [];
	let running = false;
	let progress = 0;
	let triggers: unknown[] = [{ Type: 'IntervalTrigger', IntervalTicks: 432_000_000_000 }];

	function snapshot() {
		return [
			baseTask({
				State: running ? 'Running' : 'Idle',
				CurrentProgressPercentage: running ? progress : null,
				Triggers: triggers,
				LastExecutionResult: running
					? undefined
					: {
							Status: 'Completed',
							StartTimeUtc: '2026-12-02T04:00:00.0000000Z',
							EndTimeUtc: '2026-12-02T04:03:20.0000000Z'
						}
			}),
			baseTask({
				Id: OTHER_ID,
				Name: 'Nettoyage des logs',
				Key: 'CleanLogDirectory',
				Category: 'Maintenance',
				Description: 'Supprime les anciens fichiers de journal.',
				Triggers: [{ Type: 'DailyTrigger', TimeOfDayTicks: 14_400_000_000 }]
			})
		];
	}

	await page.route('**/ScheduledTasks**', async (route) => {
		const request = route.request();
		const path = new URL(request.url()).pathname;
		const method = request.method();

		if (path === '/ScheduledTasks' && method === 'GET') {
			calls.push('list');
			if (running) {
				progress = Math.min(100, progress + 34);
				if (progress >= 100) running = false;
			}
			return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(snapshot()) });
		}

		if (path === `/ScheduledTasks/${TASK_ID}` && method === 'GET') {
			calls.push('detail');
			return route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({
					...baseTask({
						State: running ? 'Running' : 'Idle',
						CurrentProgressPercentage: running ? progress : null,
						Triggers: triggers
					})
				})
			});
		}

		if (path === `/ScheduledTasks/Running/${TASK_ID}` && method === 'POST') {
			calls.push('start');
			running = true;
			progress = 12;
			return route.fulfill({ status: 204, body: '' });
		}

		if (path === `/ScheduledTasks/Running/${TASK_ID}` && method === 'DELETE') {
			calls.push('stop');
			running = false;
			return route.fulfill({ status: 204, body: '' });
		}

		if (path === `/ScheduledTasks/${TASK_ID}/Triggers` && method === 'POST') {
			calls.push('triggers');
			triggers = (await request.postDataJSON()) as unknown[];
			postedTriggers.push(triggers);
			return route.fulfill({ status: 204, body: '' });
		}

		return route.fallback();
	});

	return {
		calls,
		postedTriggers,
		setRunning(value: boolean) {
			running = value;
		}
	};
}

test.beforeEach(async ({ page }) => {
	await signInWithFixture(page);
	mkdirSync(SCREENSHOTS, { recursive: true });
});

test.describe('tâches planifiées — serveur simulé', () => {
	test('liste, lance une tâche, voit la progression puis l’état final', async ({ page }) => {
		const mock = await mockTasks(page);
		const { consoleErrors, pageErrors } = watchConsole(page);

		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/web/#/dashboard/tasks');

		await expect(page.getByRole('heading', { level: 1, name: 'Tâches planifiées' })).toBeVisible();
		await expect(page.getByRole('heading', { level: 2, name: 'Bibliothèque' })).toBeVisible();
		await expect(page.getByText('Analyse de la médiathèque')).toBeVisible();

		await page.getByRole('button', { name: /lancer la tâche/i }).first().click();
		await expect(page.getByRole('progressbar')).toBeVisible();
		await expect(page.getByRole('button', { name: /arrêter la tâche/i }).first()).toBeVisible();
		await page.screenshot({ path: join(SCREENSHOTS, 'en-cours-1440x900.png'), fullPage: true });

		await expect(page.getByRole('button', { name: /lancer la tâche/i }).first()).toBeVisible({
			timeout: 10_000
		});
		expect(mock.calls.filter((call) => call === 'list').length).toBeGreaterThan(1);

		await expectValidHtml(page);
		expect(consoleErrors).toEqual([]);
		expect(pageErrors).toEqual([]);
	});

	test('ajoute un déclencheur depuis le détail et le persiste', async ({ page }) => {
		const mock = await mockTasks(page);

		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto(`/web/#/dashboard/tasks/${TASK_ID}`);

		await expect(page.getByText('Toutes les 12 heures')).toBeVisible();
		await page.locator('#trigger-type').selectOption('IntervalTrigger');
		await page.locator('#trigger-interval').selectOption('9000000000');
		await page.getByRole('button', { name: 'Ajouter' }).click();

		await expect.poll(() => mock.postedTriggers.length).toBe(1);
		expect(mock.postedTriggers[0]).toEqual([
			{ Type: 'IntervalTrigger', IntervalTicks: 432_000_000_000 },
			{ Type: 'IntervalTrigger', IntervalTicks: 9_000_000_000 }
		]);
	});

	test('quitter l’écran coupe toute requête de polling', async ({ page }) => {
		await mockTasks(page);
		const requests: string[] = [];
		page.on('request', (request) => {
			if (new URL(request.url()).pathname.startsWith('/ScheduledTasks')) {
				requests.push(request.url());
			}
		});

		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/web/#/dashboard/tasks');
		await page.getByRole('button', { name: /lancer la tâche/i }).first().click();
		await expect(page.getByRole('progressbar')).toBeVisible();
		await page.waitForTimeout(1_200);

		await page.goto('/web/#/home');
		await expect(page.getByRole('link', { name: /quitter l’administration/i })).toHaveCount(0);
		const count = requests.length;
		await page.waitForTimeout(2_000);

		expect(requests.length).toBe(count);
	});

	test('captures de la porte visuelle', async ({ page }) => {
		for (const viewport of [
			{ name: '390x844', width: 390, height: 844 },
			{ name: '1440x900', width: 1440, height: 900 }
		]) {
			await mockTasks(page);
			await page.setViewportSize({ width: viewport.width, height: viewport.height });

			// Chaque largeur part d'un serveur simulé neuf : une query différente force
			// un chargement complet, sinon `goto` sur la même URL ne recharge pas et la
			// tâche lancée pour la capture précédente fausserait l'état « au repos ».
			await page.goto(`/web/?capture=${viewport.name}#/dashboard/tasks`);
			await expect(page.getByText('Analyse de la médiathèque')).toBeVisible();
			await page.screenshot({
				path: join(SCREENSHOTS, `liste-${viewport.name}.png`),
				fullPage: true
			});

			await page.goto(`/web/#/dashboard/tasks/${TASK_ID}`);
			await expect(page.getByText('Toutes les 12 heures')).toBeVisible();
			await page.screenshot({
				path: join(SCREENSHOTS, `detail-${viewport.name}.png`),
				fullPage: true
			});

			await page.goto('/web/#/dashboard/tasks');
			await page.getByRole('button', { name: /lancer la tâche/i }).first().click();
			await expect(page.getByRole('progressbar')).toBeVisible();
			await page.screenshot({
				path: join(SCREENSHOTS, `en-cours-${viewport.name}.png`),
				fullPage: true
			});
		}
	});
});

test.describe('tâches planifiées — serveur QA réel', () => {
	test('liste les tâches du serveur QA, en lance une et coupe le polling en sortant', async ({
		page,
		request
	}) => {
		test.skip(!QA_ORIGIN, 'TASKS_QA_ORIGIN absent : lance la stack QA pour ce test « réel ».');

		const ids = JSON.parse(readFileSync(QA_IDS, 'utf8')) as {
			server: { id: string; name: string };
			users: { admin: { id: string; name: string; password: string } };
		};

		const auth = await request.post(`${QA_ORIGIN}/Users/AuthenticateByName`, {
			headers: {
				'Content-Type': 'application/json',
				Authorization:
					'MediaBrowser Client="sveltefin-e2e", Device="Playwright", DeviceId="sveltefin-tasks-e2e", Version="1.0.0"'
			},
			data: { Username: ids.users.admin.name, Pw: ids.users.admin.password }
		});
		expect(auth.ok()).toBe(true);
		const { AccessToken } = (await auth.json()) as { AccessToken: string };
		const apiHeaders = {
			Authorization: `MediaBrowser Token="${AccessToken}", Client="sveltefin-e2e", Device="Playwright", DeviceId="sveltefin-tasks-e2e", Version="1.0.0"`
		};

		const tasksResponse = await request.get(`${QA_ORIGIN}/ScheduledTasks`, {
			headers: apiHeaders
		});
		expect(tasksResponse.ok()).toBe(true);
		const tasks = (await tasksResponse.json()) as {
			Id: string;
			Name: string;
			Key?: string;
			State?: string;
		}[];
		expect(tasks.length).toBeGreaterThan(0);

		// Tâche courte : nettoyage des logs ou du cache de transcodage.
		const shortTask = tasks.find(
			(task) => task.State === 'Idle' && /clean|nettoy|log|transcod/i.test(`${task.Key} ${task.Name}`)
		);
		test.skip(!shortTask, 'Aucune tâche courte de nettoyage exposée par le serveur QA.');

		await page.addInitScript(
			({ serverId, userId, origin, token, serverName }) => {
				localStorage.setItem(
					'jellyfin_credentials',
					JSON.stringify({
						Servers: [
							{
								Id: serverId,
								Name: serverName,
								ManualAddress: origin,
								LastConnectionMode: 2,
								DateLastAccessed: 1,
								AccessToken: token,
								UserId: userId
							}
						]
					})
				);
			},
			{
				serverId: ids.server.id,
				userId: ids.users.admin.id,
				serverName: ids.server.name,
				origin: QA_ORIGIN,
				token: AccessToken
			}
		);

		let scheduledRequests = 0;
		page.on('request', (requestEvent) => {
			if (new URL(requestEvent.url()).pathname.startsWith('/ScheduledTasks')) {
				scheduledRequests += 1;
			}
		});

		const { consoleErrors, pageErrors } = watchConsole(page);
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/web/#/dashboard/tasks');
		await expect(page.getByRole('heading', { level: 1, name: 'Tâches planifiées' })).toBeVisible();
		const taskLink = page.locator(`a[href="#/dashboard/tasks/${shortTask!.Id}"]`);
		await expect(taskLink).toBeVisible();

		const taskRow = taskLink.locator('xpath=ancestor::li[1]');
		await taskRow.getByRole('button', { name: /lancer la tâche/i }).click();

		// La tâche courte peut finir avant le premier poll : on accepte les deux issues,
		// puis on vérifie que l'écran cesse d'appeler le serveur une fois quitté.
		await expect
			.poll(
				async () => {
					const response = await request.get(`${QA_ORIGIN}/ScheduledTasks/${shortTask!.Id}`, {
						headers: apiHeaders
					});
					const current = (await response.json()) as { State?: string };
					return current.State;
				},
				{ timeout: 60_000 }
			)
			.toBe('Idle');

		// Les 404 d'images de l'accueil QA ne concernent pas cet écran : on vérifie
		// la console avant de quitter les tâches planifiées.
		expect(consoleErrors).toEqual([]);

		await page.goto('/web/#/home');
		await expect(page.getByRole('link', { name: /quitter l’administration/i })).toHaveCount(0);
		const count = scheduledRequests;
		await page.waitForTimeout(2_000);

		expect(scheduledRequests).toBe(count);
		expect(pageErrors).toEqual([]);
	});
});
