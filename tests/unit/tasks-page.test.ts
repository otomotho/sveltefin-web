import { describe, expect, it } from 'bun:test';
import { fireEvent, waitFor, within } from '@testing-library/svelte';
import { tick } from 'svelte';
import { http, HttpResponse } from 'msw';

import { createJellyfinApiClient, type TaskInfo, type TaskTriggerInfo } from '../../src/lib/api/index.js';
import { createManualTimer } from '../helpers/manual-timer';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';
import { renderWithProviders } from '../helpers/render';
import TaskPage from '../../src/lib/tasks/TaskPage.svelte';
import TasksPage from '../../src/lib/tasks/TasksPage.svelte';
import { resolveLocation, type MatchedResolution } from '../../src/lib/router/match.js';

setupJellyfinApi();

const TASK_ID = '0f9c2c6e5b7a4d1e8f3a2b4c6d8e0f1a';
const OTHER_ID = '1a2b3c4d5e6f708192a3b4c5d6e7f809';

function resolution(hash: string): MatchedResolution {
	const matched = resolveLocation(hash);
	expect(matched.kind, `route attendue pour ${hash}`).toBe('route');
	if (matched.kind !== 'route') throw new Error('route attendue');
	return matched;
}

function createClient() {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'tasks-token',
		deviceInfo: { id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 }
	});
}

function task(overrides: Partial<TaskInfo> = {}): TaskInfo {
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

function renderTasks(client = createClient(), timer = createManualTimer()) {
	return renderWithProviders(TasksPage, {
		props: { client, resolution: resolution('#/dashboard/tasks'), timer }
	});
}

function renderTask(client = createClient(), timer = createManualTimer()) {
	return renderWithProviders(TaskPage, {
		props: { client, resolution: resolution(`#/dashboard/tasks/${TASK_ID}`), timer }
	});
}

describe('page des tâches planifiées — liste', () => {
	it('groupe les tâches par catégorie avec leur dernière exécution', async () => {
		window.innerWidth = 1440;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/ScheduledTasks`, () =>
				HttpResponse.json([
					task(),
					task({ Id: OTHER_ID, Name: 'Nettoyage des logs', Category: 'Maintenance' })
				])
			)
		);

		const view = await renderTasks();

		expect(await view.findByRole('heading', { level: 2, name: 'Bibliothèque' })).toBeInTheDocument();
		expect(view.getByRole('heading', { level: 2, name: 'Maintenance' })).toBeInTheDocument();
		const link = view.getByRole('link', { name: /Analyse de la médiathèque/ });
		expect(link).toHaveAttribute('href', `#/dashboard/tasks/${TASK_ID}`);
		expect(view.getAllByText(/Dernière exécution/)).toHaveLength(2);
	});

	it('affiche la progression live et le bouton d’arrêt d’une tâche en cours', async () => {
		window.innerWidth = 1440;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/ScheduledTasks`, () =>
				HttpResponse.json([task({ State: 'Running', CurrentProgressPercentage: 42 })])
			)
		);

		const view = await renderTasks();

		expect(await view.findByText('42 %')).toBeInTheDocument();
		const progress = view.getByRole('progressbar');
		expect(progress).toHaveAttribute('value', '42');
		expect(view.getByRole('button', { name: /arrêter la tâche/i })).toBeInTheDocument();
		expect(view.queryByRole('button', { name: /lancer la tâche/i })).not.toBeInTheDocument();
	});

	it('lance une tâche puis bascule sur l’arrêt sans recharger l’écran', async () => {
		window.innerWidth = 1440;
		let running = false;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/ScheduledTasks`, () =>
				HttpResponse.json([
					task({ State: running ? 'Running' : 'Idle', CurrentProgressPercentage: running ? 3 : null })
				])
			),
			http.post(`${JELLYFIN_ORIGIN}/ScheduledTasks/Running/:taskId`, () => {
				running = true;
				return new HttpResponse(null, { status: 204 });
			})
		);

		const view = await renderTasks();
		const start = await view.findByRole('button', { name: /lancer la tâche/i });
		await fireEvent.click(start);

		expect(await view.findByRole('button', { name: /arrêter la tâche/i })).toBeInTheDocument();
		expect(await view.findByText('3 %')).toBeInTheDocument();
	});

	it('arrête une tâche en cours', async () => {
		window.innerWidth = 1440;
		let running = true;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/ScheduledTasks`, () =>
				HttpResponse.json([
					task({ State: running ? 'Running' : 'Idle', CurrentProgressPercentage: running ? 60 : null })
				])
			),
			http.delete(`${JELLYFIN_ORIGIN}/ScheduledTasks/Running/:taskId`, () => {
				running = false;
				return new HttpResponse(null, { status: 204 });
			})
		);

		const view = await renderTasks();
		const stop = await view.findByRole('button', { name: /arrêter la tâche/i });
		await fireEvent.click(stop);

		expect(await view.findByRole('button', { name: /lancer la tâche/i })).toBeInTheDocument();
		expect(view.queryByRole('progressbar')).not.toBeInTheDocument();
	});

	it('affiche l’état vide quand le serveur ne renvoie aucune tâche', async () => {
		window.innerWidth = 1440;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/ScheduledTasks`, () => HttpResponse.json([] satisfies TaskInfo[]))
		);

		const view = await renderTasks();

		expect(await view.findByText('Aucune tâche planifiée')).toBeInTheDocument();
		expect(view.queryByTestId('task-row')).not.toBeInTheDocument();
	});

	it('affiche une erreur avec une action de reprise', async () => {
		window.innerWidth = 1440;
		let attempts = 0;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/ScheduledTasks`, () => {
				attempts += 1;
				if (attempts === 1) return HttpResponse.json({ message: 'boom' }, { status: 500 });
				return HttpResponse.json([task()]);
			})
		);

		const view = await renderTasks();

		expect(await view.findByRole('alert')).toBeInTheDocument();
		await fireEvent.click(view.getByRole('button', { name: 'Réessayer' }));
		expect(await view.findByText('Analyse de la médiathèque')).toBeInTheDocument();
	});

	it('coupe le polling quand l’écran est démonté', async () => {
		window.innerWidth = 1440;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/ScheduledTasks`, () =>
				HttpResponse.json([task({ State: 'Running', CurrentProgressPercentage: 12 })])
			)
		);

		const timer = createManualTimer();
		const view = await renderTasks(createClient(), timer);
		await view.findByText('12 %');
		expect(timer.pendingCount).toBe(1);

		view.unmount();

		expect(timer.pendingCount).toBe(0);
	});
});

describe('page du détail d’une tâche', () => {
	it('affiche la description, les déclencheurs et la dernière exécution', async () => {
		window.innerWidth = 1440;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/ScheduledTasks/:taskId`, () =>
				HttpResponse.json(task({ Triggers: [{ Type: 'IntervalTrigger', IntervalTicks: 432_000_000_000 }] }))
			)
		);

		const view = await renderTask();

		expect(
			await view.findByText('Analyse les médiathèques et met à jour les métadonnées.')
		).toBeInTheDocument();
		expect(view.getByText('Toutes les 12 heures')).toBeInTheDocument();
		expect(view.getByRole('heading', { level: 2, name: 'Dernière exécution' })).toBeInTheDocument();
		expect(view.getByText('Terminée')).toBeInTheDocument();
	});

	it('ajoute un déclencheur et persiste la liste complète', async () => {
		window.innerWidth = 1440;
		const posted = { triggers: null as TaskTriggerInfo[] | null };
		const existing: TaskTriggerInfo = { Type: 'IntervalTrigger', IntervalTicks: 432_000_000_000 };
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/ScheduledTasks/:taskId`, () =>
				HttpResponse.json(task({ Triggers: posted.triggers ?? [existing] }))
			),
			http.post(`${JELLYFIN_ORIGIN}/ScheduledTasks/:taskId/Triggers`, async ({ request }) => {
				posted.triggers = (await request.json()) as TaskTriggerInfo[];
				return new HttpResponse(null, { status: 204 });
			})
		);

		const view = await renderTask();
		await view.findByText('Toutes les 12 heures');

		const type = view.getByLabelText('Type de déclencheur') as HTMLSelectElement;
		type.value = 'IntervalTrigger';
		await fireEvent.change(type);
		await tick();

		const every = view.getByLabelText('Toutes les') as HTMLSelectElement;
		every.value = '9000000000';
		await fireEvent.change(every);
		await fireEvent.click(view.getByRole('button', { name: 'Ajouter' }));

		await waitFor(() => expect(posted.triggers).toHaveLength(2));
		expect(posted.triggers).toEqual([
			existing,
			{ Type: 'IntervalTrigger', IntervalTicks: 9_000_000_000 }
		]);
	});

	it('supprime un déclencheur après confirmation', async () => {
		window.innerWidth = 1440;
		const posted = { triggers: null as TaskTriggerInfo[] | null };
		const trigger: TaskTriggerInfo = { Type: 'DailyTrigger', TimeOfDayTicks: 14_400_000_000 };
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/ScheduledTasks/:taskId`, () =>
				HttpResponse.json(task({ Triggers: posted.triggers ?? [trigger] }))
			),
			http.post(`${JELLYFIN_ORIGIN}/ScheduledTasks/:taskId/Triggers`, async ({ request }) => {
				posted.triggers = (await request.json()) as TaskTriggerInfo[];
				return new HttpResponse(null, { status: 204 });
			})
		);

		const view = await renderTask();
		await view.findByText(/Tous les jours/);

		await fireEvent.click(view.getByRole('button', { name: /^Supprimer/ }));
		const dialog = view.getByRole('dialog', { name: 'Supprimer le déclencheur de tâche' });
		await fireEvent.click(within(dialog).getByRole('button', { name: 'Supprimer' }));

		await waitFor(() => expect(posted.triggers).toEqual([]));
	});

	it('affiche le statut d’échec et le journal d’erreur', async () => {
		window.innerWidth = 1440;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/ScheduledTasks/:taskId`, () =>
				HttpResponse.json(
					task({
						LastExecutionResult: {
							Status: 'Failed',
							ErrorMessage: 'Disque plein',
							LongErrorMessage: 'IOException: No space left on device',
							StartTimeUtc: '2026-12-02T04:00:00.0000000Z',
							EndTimeUtc: '2026-12-02T04:00:05.0000000Z'
						}
					})
				)
			)
		);

		const view = await renderTask();

		expect(await view.findByText('Échoué')).toBeInTheDocument();
		expect(view.getByText('Disque plein')).toBeInTheDocument();
		expect(view.getByText('IOException: No space left on device')).toBeInTheDocument();
	});

	it('coupe le polling de la tâche à la sortie de l’écran', async () => {
		window.innerWidth = 1440;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/ScheduledTasks/:taskId`, () =>
				HttpResponse.json(task({ State: 'Running', CurrentProgressPercentage: 7 }))
			)
		);

		const timer = createManualTimer();
		const view = await renderTask(createClient(), timer);
		await view.findByText('7 %');
		expect(timer.pendingCount).toBe(1);

		view.unmount();

		expect(timer.pendingCount).toBe(0);
	});
});
