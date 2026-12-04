<script lang="ts">
	import { onDestroy, onMount, untrack } from 'svelte';

	import type { JellyfinApiClient } from '#lib/api/index.js';
	import DashboardShell from '#lib/dashboard/DashboardShell.svelte';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import type { MatchedResolution } from '#lib/router/match.js';
	import { createTasksStore, type TasksTimer } from '#lib/tasks/store.svelte.js';

	import { resolveHomeClient } from './client.js';
	import { serverPaths as pathsOfStorage } from './model.js';
	import {
		createLiveSessionsStore,
		type LiveSessionsTimer
	} from './sessions.svelte.js';
	import { createHomeStore } from './store.svelte.js';
	import ActivityLogWidget from './widgets/ActivityLogWidget.svelte';
	import AlertsLogWidget from './widgets/AlertsLogWidget.svelte';
	import DevicesWidget from './widgets/DevicesWidget.svelte';
	import ItemCountsWidget from './widgets/ItemCountsWidget.svelte';
	import RunningTasksWidget from './widgets/RunningTasksWidget.svelte';
	import ServerInfoWidget from './widgets/ServerInfoWidget.svelte';
	import ServerPathWidget from './widgets/ServerPathWidget.svelte';

	let {
		resolution,
		client: clientProp = undefined,
		sessionsTimer = undefined,
		sessionsPollMs = undefined,
		tasksTimer = undefined,
		tasksPollMs = undefined,
		now = undefined
	}: {
		resolution: MatchedResolution;
		client?: JellyfinApiClient | null;
		sessionsTimer?: LiveSessionsTimer | undefined;
		sessionsPollMs?: number | undefined;
		tasksTimer?: TasksTimer | undefined;
		tasksPollMs?: number | undefined;
		/** Horloge injectable en test ; `Date.now` sinon. */
		now?: (() => number) | undefined;
	} = $props();

	const i18n = getI18nStore();

	const client = untrack(() =>
		clientProp !== undefined ? clientProp : resolveHomeClient()
	);
	const home = untrack(() => createHomeStore({ client, now }));
	const sessions = untrack(() =>
		createLiveSessionsStore({
			client,
			timer: sessionsTimer,
			pollMs: sessionsPollMs,
			now
		})
	);
	const tasks = untrack(() =>
		createTasksStore({
			client,
			timer: tasksTimer,
			pollMs: tasksPollMs
		})
	);

	const nowMs = untrack(() => (now ?? Date.now)());

	let serverBusy = $state(false);
	let serverNotice = $state<string | null>(null);
	let serverError = $state<string | null>(null);

	const librariesTask = $derived(tasks.tasks.find((task) => task.Key === 'RefreshLibrary'));
	const scanning = $derived(
		librariesTask?.State === 'Running' || librariesTask?.State === 'Cancelling'
	);
	const canScan = $derived(Boolean(librariesTask?.Id));
	const paths = $derived(pathsOfStorage(home.storage));

	onMount(() => {
		void home.load();
		void sessions.load();
		void tasks.load();
	});

	onDestroy(() => {
		sessions.destroy();
		tasks.destroy();
		home.destroy();
	});

	function clearServerFeedback(): void {
		serverNotice = null;
		serverError = null;
	}

	async function scanLibraries(): Promise<void> {
		const taskId = librariesTask?.Id;
		if (!taskId) return;

		clearServerFeedback();
		try {
			await tasks.startTask(taskId);
			serverNotice = i18n.t('App.DashboardScanQueued');
		} catch {
			serverError = i18n.t('App.DashboardServerActionError');
		}
	}

	async function restartServer(): Promise<void> {
		if (!client) return;

		clearServerFeedback();
		serverBusy = true;
		try {
			await client.restartServer();
			serverNotice = i18n.t('App.DashboardRestartQueued');
		} catch {
			serverError = i18n.t('App.DashboardServerActionError');
		} finally {
			serverBusy = false;
		}
	}

	async function shutdownServer(): Promise<void> {
		if (!client) return;

		clearServerFeedback();
		serverBusy = true;
		try {
			await client.shutdownServer();
			serverNotice = i18n.t('App.DashboardShutdownQueued');
		} catch {
			serverError = i18n.t('App.DashboardServerActionError');
		} finally {
			serverBusy = false;
		}
	}
</script>

<DashboardShell {resolution}>
	<div
		class="home"
		data-testid="dashboard-page"
		data-route-id={resolution.route.id}
	>
		<div class="main">
			<ServerInfoWidget
				status={home.systemInfoStatus}
				info={home.systemInfo}
				{scanning}
				{canScan}
				busy={serverBusy}
				actionError={serverError}
				notice={serverNotice}
				onScanLibraries={scanLibraries}
				onRestart={restartServer}
				onShutdown={shutdownServer}
			/>
			<ItemCountsWidget status={home.countsStatus} counts={home.counts} />
			<RunningTasksWidget tasks={tasks.tasks} />
			<DevicesWidget store={sessions} />
		</div>

		<div class="activity">
			<ActivityLogWidget
				status={home.activityStatus}
				entries={home.activityEntries}
				{nowMs}
			/>
		</div>

		<div class="side">
			<AlertsLogWidget entries={home.alertsEntries} {nowMs} />
			<ServerPathWidget status={home.storageStatus} paths={paths} />
		</div>
	</div>
</DashboardShell>

<style>
	.home {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-32);
		align-items: start;
		min-width: 0;
	}

	.main,
	.activity,
	.side {
		display: flex;
		flex-direction: column;
		gap: var(--space-24);
		min-width: 0;
	}

	@media (min-width: 900px) {
		.home {
			grid-template-columns: minmax(0, 7fr) minmax(0, 5fr);
		}

		.main {
			grid-row: 1 / span 2;
		}

		.activity,
		.side {
			grid-column: 2;
		}
	}

	@media (min-width: 1440px) {
		.home {
			grid-template-columns: minmax(0, 6fr) minmax(0, 3fr) minmax(0, 3fr);
		}

		.main,
		.activity,
		.side {
			grid-row: 1;
		}

		.activity {
			grid-column: 2;
		}

		.side {
			grid-column: 3;
		}
	}
</style>
