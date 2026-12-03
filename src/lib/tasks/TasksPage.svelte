<script lang="ts">
	import { onDestroy, onMount, untrack } from 'svelte';

	import type { JellyfinApiClient } from '#lib/api/index.js';
	import DashboardShell from '#lib/dashboard/DashboardShell.svelte';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import type { MatchedResolution } from '#lib/router/match.js';
	import { errorMessageKey } from '#lib/ui/states/error-message.js';
	import Empty from '#lib/ui/states/Empty.svelte';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import { resolveTasksClient } from './client.js';
	import {
		groupTasksByCategory,
		isTaskActive,
		taskStateKey,
		taskSummary
	} from './model.js';
	import { createTasksStore, type TasksTimer } from './store.svelte.js';

	let {
		resolution,
		client: clientProp = undefined,
		timer = undefined,
		pollMs = undefined,
		now = undefined
	}: {
		resolution: MatchedResolution;
		client?: JellyfinApiClient | null;
		timer?: TasksTimer | undefined;
		pollMs?: number | undefined;
		/** Horloge injectable en test ; `Date.now` sinon. */
		now?: (() => number) | undefined;
	} = $props();

	const i18n = getI18nStore();

	const store = untrack(() => {
		const resolvedClient = clientProp !== undefined ? clientProp : resolveTasksClient();
		return createTasksStore({ client: resolvedClient, timer, pollMs });
	});

	const clock = () => now?.() ?? Date.now();
	let busyId = $state<string | null>(null);
	let actionError = $state<unknown>(null);

	const groups = $derived(groupTasksByCategory(store.tasks));

	onMount(() => {
		void store.load();
	});

	onDestroy(() => store.destroy());

	async function toggle(taskId: string, active: boolean): Promise<void> {
		if (busyId) return;

		busyId = taskId;
		actionError = null;
		try {
			if (active) await store.stopTask(taskId);
			else await store.startTask(taskId);
		} catch (caught) {
			actionError = caught;
		} finally {
			busyId = null;
		}
	}

	function categoryId(index: number): string {
		return `task-category-${index}`;
	}
</script>

<DashboardShell {resolution}>
	{#if store.status === 'idle' || store.status === 'loading'}
		<Loading variant="cards" cards={4} label={i18n.t('App.Loading')} />
	{:else if store.status === 'error'}
		<ErrorState error={store.error} headingLevel={2} onRetry={() => store.load()} />
	{:else if store.status === 'empty'}
		<Empty
			title={i18n.t('App.AdminTasksEmptyTitle')}
			description={i18n.t('App.AdminTasksEmptyHelp')}
			headingLevel={2}
		/>
	{:else}
		<div class="tasks" data-testid="tasks-page">
			{#if actionError}
				<p class="action-error" role="alert">
					{i18n.t('App.ErrorTitle')} — {i18n.t(errorMessageKey(actionError))}
				</p>
			{/if}

			{#each groups as group, groupIndex (group.category)}
				<section class="task-group" aria-labelledby={categoryId(groupIndex)}>
					<h2 id={categoryId(groupIndex)}>
						{group.category || i18n.t('App.AdminTaskCategory')}
					</h2>

					<ul class="task-list">
						{#each group.tasks as task (task.Id)}
							{@const active = isTaskActive(task)}
							{@const summary = taskSummary(task, i18n.locale, clock())}
							{@const progress = task.CurrentProgressPercentage}
							<li class="task" data-testid="task-row">
								<div class="task-main">
									<a class="task-link" href={`#/dashboard/tasks/${task.Id ?? ''}`}>
										<span class="task-name">{task.Name}</span>
									</a>

									{#if active}
										<div class="progress-row">
											{#if progress != null}
												<progress
													max="100"
													value={progress}
													aria-label={i18n.t('App.AdminTaskProgress', [Math.round(progress)])}
												></progress>
												<span class="percent">{Math.round(progress)} %</span>
											{:else}
												<progress
													aria-label={i18n.t(taskStateKey(task.State))}
												></progress>
												<span class="percent">{i18n.t(taskStateKey(task.State))}</span>
											{/if}
										</div>
									{:else}
										<p class="summary">
											{#if summary.lastRun}
												{i18n.t('LabelScheduledTaskLastRan', [
													summary.lastRun,
													summary.duration ?? ''
												])}
											{:else}
												{i18n.t(taskStateKey(task.State))}
											{/if}
											{#if summary.statusKey}
												<span class="status" class:failed={summary.statusKey === 'LabelFailed'}>
													{i18n.t(summary.statusKey)}
												</span>
											{/if}
										</p>
									{/if}
								</div>

								<button
									type="button"
									class="task-action"
									class:running={active}
									disabled={busyId === task.Id}
									aria-label={`${i18n.t(active ? 'App.AdminTaskStop' : 'App.AdminTaskStart')} : ${task.Name ?? ''}`}
									onclick={() => toggle(task.Id ?? '', active)}
								>
									{#if active}
										<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
											<rect x="6" y="6" width="12" height="12" rx="1.5" fill="currentColor" />
										</svg>
									{:else}
										<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
											<path d="M8 5.5v13l11-6.5z" fill="currentColor" />
										</svg>
									{/if}
								</button>
							</li>
						{/each}
					</ul>
				</section>
			{/each}
		</div>
	{/if}
</DashboardShell>

<style>
	.tasks {
		display: flex;
		flex-direction: column;
		gap: var(--space-32);
	}

	.action-error {
		margin: 0;
		padding: var(--space-12) var(--space-16);
		border: 1px solid var(--color-danger);
		border-radius: var(--radius-sm);
		background: var(--color-danger-soft);
		color: var(--color-text);
	}

	.task-group {
		display: flex;
		flex-direction: column;
		gap: var(--space-12);
	}

	h2 {
		margin: 0;
		font-size: var(--font-size-20);
		line-height: var(--line-height-tight);
	}

	.task-list {
		display: flex;
		flex-direction: column;
		gap: var(--space-8);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.task {
		display: flex;
		align-items: center;
		gap: var(--space-12);
		min-height: 72px;
		padding: var(--space-12) var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
	}

	.task-main {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: var(--space-4);
		min-width: 0;
	}

	.task-link {
		color: var(--color-text);
		font-size: var(--font-size-16);
		font-weight: var(--font-weight-bold);
		text-decoration: none;
		overflow-wrap: anywhere;
	}

	.task-link:hover {
		text-decoration: underline;
	}

	.task-link:focus-visible,
	.task-action:focus-visible {
		outline: 2px solid var(--color-accent);
		outline-offset: 2px;
	}

	.summary {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: var(--space-8);
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
	}

	.status {
		padding: 0 var(--space-8);
		border-radius: var(--radius-sm);
		background: var(--color-accent-soft);
		color: var(--color-text);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-bold);
	}

	.status.failed {
		background: var(--color-danger-soft);
		color: var(--color-danger);
	}

	.progress-row {
		display: flex;
		align-items: center;
		gap: var(--space-8);
		max-width: 420px;
	}

	progress {
		flex: 1;
		width: 100%;
		height: var(--space-8);
		border: 0;
		border-radius: var(--radius-sm);
		background: var(--color-border);
		overflow: hidden;
	}

	progress::-webkit-progress-bar {
		background: var(--color-border);
	}

	progress::-webkit-progress-value {
		background: var(--color-accent);
	}

	progress::-moz-progress-bar {
		background: var(--color-accent);
	}

	.percent {
		min-width: 4ch;
		color: var(--color-text);
		font-size: var(--font-size-14);
		font-variant-numeric: tabular-nums;
		text-align: right;
	}

	.task-action {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex: none;
		width: var(--control-min);
		height: var(--control-min);
		border: 1px solid var(--color-border);
		border-radius: 50%;
		background: var(--color-surface-raised);
		color: var(--color-accent-text);
		cursor: pointer;
	}

	.task-action:hover {
		border-color: var(--color-accent);
		background: var(--color-accent-soft);
	}

	.task-action.running {
		color: var(--color-text);
	}

	.task-action:disabled {
		opacity: 0.55;
		cursor: progress;
	}

	@media (max-width: 479px) {
		.task {
			align-items: flex-start;
		}

		h2 {
			font-size: var(--font-size-16);
		}
	}
</style>
