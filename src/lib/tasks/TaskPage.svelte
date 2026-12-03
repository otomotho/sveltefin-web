<script lang="ts">
	import { onDestroy, onMount, tick, untrack } from 'svelte';

	import type {
		DayOfWeek,
		JellyfinApiClient,
		TaskTriggerInfo,
		TaskTriggerInfoType
	} from '#lib/api/index.js';
	import DashboardShell from '#lib/dashboard/DashboardShell.svelte';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import type { MatchedResolution } from '#lib/router/match.js';
	import { errorMessageKey } from '#lib/ui/states/error-message.js';
	import Empty from '#lib/ui/states/Empty.svelte';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import { resolveTasksClient } from './client.js';
	import {
		INTERVAL_DURATIONS,
		TICKS_PER_HOUR,
		completionStatusKey,
		dayOfWeekOptions,
		executionDurationSeconds,
		formatTimeLimit,
		formatTrigger,
		intervalOptions,
		isTaskActive,
		taskStateKey,
		timeOfDayOptions,
		type Translate
	} from './model.js';
	import { createTaskStore, type TasksTimer } from './store.svelte.js';

	let {
		resolution,
		client: clientProp = undefined,
		timer = undefined,
		pollMs = undefined
	}: {
		resolution: MatchedResolution;
		client?: JellyfinApiClient | null;
		timer?: TasksTimer | undefined;
		pollMs?: number | undefined;
	} = $props();

	const i18n = getI18nStore();
	const translate: Translate = (key, params) => i18n.t(key, params);
	const taskId = untrack(() =>
		resolution.kind === 'route' ? String(resolution.params.id ?? '') : ''
	);

	const store = untrack(() => {
		const resolvedClient = clientProp !== undefined ? clientProp : resolveTasksClient();
		return createTaskStore({ client: resolvedClient, taskId, timer, pollMs });
	});

	let busy = $state(false);
	let actionError = $state<unknown>(null);
	let triggerType = $state<TaskTriggerInfoType>('DailyTrigger');
	let timeOfDay = $state('0');
	let dayOfWeek = $state<DayOfWeek>('Sunday');
	let interval = $state(String(INTERVAL_DURATIONS[0]));
	let timeLimit = $state('');
	let pendingRemoval = $state<{ index: number; label: string } | null>(null);
	let confirmButton = $state<HTMLButtonElement | null>(null);

	const task = $derived(store.task);
	const active = $derived(isTaskActive(task));
	const progress = $derived(task?.CurrentProgressPercentage ?? null);
	const result = $derived(task?.LastExecutionResult ?? null);
	const statusKey = $derived(completionStatusKey(result?.Status));
	const triggers = $derived(task?.Triggers ?? []);
	const timeOptions = $derived(timeOfDayOptions(i18n.locale));
	const intervalChoices = $derived(intervalOptions(translate));
	const days = $derived(dayOfWeekOptions(translate));
	const duration = $derived(
		result ? executionDurationSeconds(result.StartTimeUtc, result.EndTimeUtc) : null
	);

	onMount(() => {
		void store.load();
	});

	onDestroy(() => store.destroy());

	async function toggle(): Promise<void> {
		if (busy) return;

		busy = true;
		actionError = null;
		try {
			if (active) await store.stopTask();
			else await store.startTask();
		} catch (caught) {
			actionError = caught;
		} finally {
			busy = false;
		}
	}

	async function addTrigger(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		if (!task) return;

		const trigger: TaskTriggerInfo = { Type: triggerType };

		if (triggerType === 'WeeklyTrigger') trigger.DayOfWeek = dayOfWeek;
		if (triggerType === 'DailyTrigger' || triggerType === 'WeeklyTrigger') {
			trigger.TimeOfDayTicks = Number(timeOfDay);
		}
		if (triggerType === 'IntervalTrigger') trigger.IntervalTicks = Number(interval);

		const limit = Number(timeLimit);
		if (Number.isFinite(limit) && limit > 0) trigger.MaxRuntimeTicks = limit * TICKS_PER_HOUR;

		busy = true;
		actionError = null;
		try {
			await store.updateTriggers([...triggers, trigger]);
			timeLimit = '';
		} catch (caught) {
			actionError = caught;
		} finally {
			busy = false;
		}
	}

	async function askRemoval(index: number, label: string): Promise<void> {
		pendingRemoval = { index, label };
		await tick();
		confirmButton?.focus();
	}

	async function confirmRemoval(): Promise<void> {
		if (!pendingRemoval) return;

		const index = pendingRemoval.index;
		pendingRemoval = null;
		busy = true;
		actionError = null;
		try {
			await store.updateTriggers(triggers.filter((_, position) => position !== index));
		} catch (caught) {
			actionError = caught;
		} finally {
			busy = false;
		}
	}

	async function cancelRemoval(): Promise<void> {
		pendingRemoval = null;
		await tick();
	}

	function onDialogKeydown(event: KeyboardEvent): void {
		if (event.key === 'Escape') {
			event.preventDefault();
			void cancelRemoval();
		}
	}

	function formatDate(value: string | undefined): string | null {
		if (!value) return null;
		const date = new Date(value);
		if (Number.isNaN(date.getTime())) return null;
		return i18n.formatDate(date, { dateStyle: 'medium', timeStyle: 'short' });
	}
</script>

<DashboardShell {resolution}>
	{#if store.status === 'idle' || store.status === 'loading'}
		<Loading variant="detail" label={i18n.t('App.Loading')} />
	{:else if store.status === 'error'}
		<ErrorState error={store.error} headingLevel={2} onRetry={() => store.load()} />
	{:else if !task}
		<Empty
			title={i18n.t('App.AdminTasksEmptyTitle')}
			description={i18n.t('App.AdminTasksEmptyHelp')}
			headingLevel={2}
		/>
	{:else}
		<article class="task-detail" data-testid="task-detail">
			{#if actionError}
				<p class="action-error" role="alert">
					{i18n.t('App.ErrorTitle')} — {i18n.t(errorMessageKey(actionError))}
				</p>
			{/if}

			<header class="hero">
				<div class="hero-text">
					{#if task.Category}
						<p class="eyebrow">{task.Category}</p>
					{/if}
					<h2>{task.Name}</h2>
					{#if task.Description}
						<p class="description">{task.Description}</p>
					{/if}
				</div>

				<button
					type="button"
					class="primary-action"
					class:running={active}
					disabled={busy}
					onclick={toggle}
				>
					{#if active}
						<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
							<rect x="6" y="6" width="12" height="12" rx="1.5" fill="currentColor" />
						</svg>
						{i18n.t('App.AdminTaskStop')}
					{:else}
						<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
							<path d="M8 5.5v13l11-6.5z" fill="currentColor" />
						</svg>
						{i18n.t('App.AdminTaskStart')}
					{/if}
				</button>
			</header>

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
						<progress aria-label={i18n.t(taskStateKey(task.State))}></progress>
						<span class="percent">{i18n.t(taskStateKey(task.State))}</span>
					{/if}
				</div>
			{/if}

			<section class="panel" aria-labelledby="task-last-execution">
				<h2 id="task-last-execution">{i18n.t('App.AdminTaskLastExecution')}</h2>

				{#if result}
					<dl class="facts">
						<div>
							<dt>{i18n.t('LabelStatus')}</dt>
							<dd>
								{#if statusKey}
									<span class="status" class:failed={statusKey === 'LabelFailed'}>
										{i18n.t(statusKey)}
									</span>
								{:else}
									—
								{/if}
							</dd>
						</div>
						{#if formatDate(result.StartTimeUtc)}
							<div>
								<dt>{i18n.t('App.AdminTaskStartedAt')}</dt>
								<dd>{formatDate(result.StartTimeUtc)}</dd>
							</div>
						{/if}
						{#if formatDate(result.EndTimeUtc)}
							<div>
								<dt>{i18n.t('App.AdminTaskEndedAt')}</dt>
								<dd>{formatDate(result.EndTimeUtc)}</dd>
							</div>
						{/if}
						{#if duration !== null}
							<div>
								<dt>{i18n.t('App.AdminTaskDuration')}</dt>
								<dd>{i18n.formatDuration(duration)}</dd>
							</div>
						{/if}
					</dl>

					{#if result.ErrorMessage}
						<p class="failure">{result.ErrorMessage}</p>
					{/if}

					{#if result.LongErrorMessage}
						<div class="log">
							<h3>{i18n.t('App.AdminTaskLogs')}</h3>
							<pre>{result.LongErrorMessage}</pre>
						</div>
					{/if}
				{:else}
					<p class="muted">{i18n.t('App.AdminTaskNoExecution')}</p>
				{/if}
			</section>

			<section class="panel" aria-labelledby="task-triggers">
				<h2 id="task-triggers">{i18n.t('HeaderTaskTriggers')}</h2>

				{#if triggers.length > 0}
					<table>
						<caption class="visually-hidden">{i18n.t('HeaderTaskTriggers')}</caption>
						<thead>
							<tr>
								<th scope="col">{i18n.t('LabelTriggerType')}</th>
								<th scope="col" class="actions-column">
									<span class="visually-hidden">{i18n.t('ButtonRemove')}</span>
								</th>
							</tr>
						</thead>
						<tbody>
							{#each triggers as trigger, index (index)}
								{@const label = formatTrigger(trigger, i18n.locale, translate)}
								{@const limit = formatTimeLimit(trigger, translate)}
								<tr>
									<td>
										<span class="trigger-label">{label}</span>
										{#if limit}
											<span class="trigger-limit">{limit}</span>
										{/if}
									</td>
									<td class="actions-column">
										<button
											type="button"
											class="remove"
											disabled={busy}
											aria-label={`${i18n.t('ButtonRemove')} : ${label}`}
											onclick={() => askRemoval(index, label)}
										>
											{i18n.t('ButtonRemove')}
										</button>
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				{:else}
					<p class="muted">{i18n.t('App.AdminTaskTriggersEmpty')}</p>
				{/if}

				<form class="trigger-form" onsubmit={addTrigger}>
					<h3>{i18n.t('ButtonAddScheduledTaskTrigger')}</h3>

					<div class="field">
						<label for="trigger-type">{i18n.t('LabelTriggerType')}</label>
						<select
							id="trigger-type"
							value={triggerType}
							onchange={(event) => (triggerType = event.currentTarget.value as TaskTriggerInfoType)}
						>
							<option value="DailyTrigger">{i18n.t('OptionDaily')}</option>
							<option value="WeeklyTrigger">{i18n.t('OptionWeekly')}</option>
							<option value="IntervalTrigger">{i18n.t('OptionOnInterval')}</option>
							<option value="StartupTrigger">{i18n.t('OnApplicationStartup')}</option>
						</select>
					</div>

					{#if triggerType === 'WeeklyTrigger'}
						<div class="field">
							<label for="trigger-day">{i18n.t('LabelDay')}</label>
							<select
								id="trigger-day"
								value={dayOfWeek}
								onchange={(event) => (dayOfWeek = event.currentTarget.value as DayOfWeek)}
							>
								{#each days as day (day.value)}
									<option value={day.value}>{day.label}</option>
								{/each}
							</select>
						</div>
					{/if}

					{#if triggerType === 'DailyTrigger' || triggerType === 'WeeklyTrigger'}
						<div class="field">
							<label for="trigger-time">{i18n.t('LabelTime')}</label>
							<select
								id="trigger-time"
								value={timeOfDay}
								onchange={(event) => (timeOfDay = event.currentTarget.value)}
							>
								{#each timeOptions as option (option.value)}
									<option value={String(option.value)}>{option.label}</option>
								{/each}
							</select>
						</div>
					{/if}

					{#if triggerType === 'IntervalTrigger'}
						<div class="field">
							<label for="trigger-interval">{i18n.t('LabelEveryXMinutes')}</label>
							<select
								id="trigger-interval"
								value={interval}
								onchange={(event) => (interval = event.currentTarget.value)}
							>
								{#each intervalChoices as option (option.value)}
									<option value={String(option.value)}>{option.label}</option>
								{/each}
							</select>
						</div>
					{/if}

					<div class="field">
						<label for="trigger-limit">{i18n.t('LabelTimeLimitHours')}</label>
						<input
							id="trigger-limit"
							type="number"
							min="1"
							step="0.5"
							bind:value={timeLimit}
						/>
					</div>

					<div class="form-actions">
						<button type="submit" class="submit" disabled={busy}>
							{i18n.t('Add')}
						</button>
					</div>
				</form>
			</section>
		</article>
	{/if}
</DashboardShell>

{#if pendingRemoval}
	<div class="dialog-backdrop">
		<div
			class="dialog"
			role="dialog"
			aria-modal="true"
			aria-labelledby="remove-trigger-title"
			tabindex="-1"
			onkeydown={onDialogKeydown}
		>
			<h2 id="remove-trigger-title">{i18n.t('HeaderDeleteTaskTrigger')}</h2>
			<p>{i18n.t('MessageDeleteTaskTrigger')}</p>
			<p class="dialog-trigger">{pendingRemoval.label}</p>
			<div class="dialog-actions">
				<button type="button" class="cancel" onclick={cancelRemoval}>
					{i18n.t('ButtonCancel')}
				</button>
				<button
					bind:this={confirmButton}
					type="button"
					class="confirm"
					disabled={busy}
					onclick={confirmRemoval}
				>
					{i18n.t('ButtonRemove')}
				</button>
			</div>
		</div>
	</div>
{/if}

<style>
	.task-detail {
		display: flex;
		flex-direction: column;
		gap: var(--space-24);
	}

	.action-error {
		margin: 0;
		padding: var(--space-12) var(--space-16);
		border: 1px solid var(--color-danger);
		border-radius: var(--radius-sm);
		background: var(--color-danger-soft);
		color: var(--color-text);
	}

	.hero {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: var(--space-24);
		padding: var(--space-24);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
		box-shadow: var(--shadow-card);
	}

	.hero-text {
		min-width: 0;
	}

	.eyebrow {
		margin: 0 0 var(--space-8);
		color: var(--color-accent-text);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-bold);
		letter-spacing: 0.12em;
		text-transform: uppercase;
	}

	h2 {
		margin: 0;
		font-size: var(--font-size-24);
		line-height: var(--line-height-tight);
	}

	.hero h2 {
		font-size: var(--font-size-32);
	}

	.description {
		max-width: 62ch;
		margin: var(--space-12) 0 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-16);
	}

	.primary-action,
	.submit,
	.confirm {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: var(--space-8);
		min-height: var(--control-min);
		padding: 0 var(--space-24);
		border: 1px solid var(--color-accent);
		border-radius: var(--radius-sm);
		background: var(--color-accent);
		color: var(--color-on-accent);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-bold);
		cursor: pointer;
	}

	.primary-action:hover,
	.submit:hover,
	.confirm:hover {
		background: var(--color-accent-soft);
		color: var(--color-text);
	}

	.primary-action.running {
		border-color: var(--color-danger);
		background: var(--color-danger-soft);
		color: var(--color-text);
	}

	.primary-action:disabled,
	.submit:disabled,
	.confirm:disabled,
	.remove:disabled {
		opacity: 0.55;
		cursor: progress;
	}

	.progress-row {
		display: flex;
		align-items: center;
		gap: var(--space-12);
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
		font-variant-numeric: tabular-nums;
		text-align: right;
	}

	.panel {
		display: flex;
		flex-direction: column;
		gap: var(--space-16);
		padding: var(--space-24);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
	}

	.panel h2 {
		font-size: var(--font-size-20);
	}

	.panel h3 {
		margin: 0;
		font-size: var(--font-size-16);
	}

	.facts {
		display: grid;
		grid-template-columns: max-content 1fr;
		gap: var(--space-8) var(--space-24);
		margin: 0;
	}

	.facts div {
		display: contents;
	}

	dt {
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
	}

	dd {
		margin: 0;
		font-size: var(--font-size-14);
		font-variant-numeric: tabular-nums;
	}

	.status {
		display: inline-block;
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

	.failure {
		margin: 0;
		padding: var(--space-12);
		border-left: 4px solid var(--color-danger);
		background: var(--color-danger-soft);
		font-size: var(--font-size-14);
	}

	.log {
		display: flex;
		flex-direction: column;
		gap: var(--space-8);
	}

	pre {
		max-height: 320px;
		margin: 0;
		padding: var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-bg);
		font-size: var(--font-size-12);
		white-space: pre-wrap;
		overflow: auto;
	}

	table {
		width: 100%;
		border-collapse: collapse;
	}

	th,
	td {
		padding: var(--space-12) var(--space-8);
		border-bottom: 1px solid var(--color-border);
		text-align: left;
		vertical-align: middle;
	}

	th {
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-bold);
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}

	.actions-column {
		width: 1%;
		white-space: nowrap;
		text-align: right;
	}

	.trigger-label {
		display: block;
		font-size: var(--font-size-14);
	}

	.trigger-limit {
		display: block;
		margin-top: var(--space-4);
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
	}

	.remove {
		min-height: var(--control-min);
		padding: 0 var(--space-12);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface-raised);
		color: var(--color-text);
		font-size: var(--font-size-14);
		cursor: pointer;
	}

	.remove:hover {
		border-color: var(--color-danger);
		color: var(--color-danger);
	}

	.trigger-form {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--space-16);
		padding-top: var(--space-16);
		border-top: 1px solid var(--color-border);
	}

	.trigger-form h3 {
		grid-column: 1 / -1;
	}

	.field {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
	}

	label {
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-bold);
		letter-spacing: 0.06em;
		text-transform: uppercase;
	}

	select,
	input {
		min-height: var(--control-min);
		padding: 0 var(--space-12);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-bg);
		color: var(--color-text);
		font: inherit;
		font-size: var(--font-size-14);
	}

	select:focus-visible,
	input:focus-visible,
	button:focus-visible {
		outline: 2px solid var(--color-accent);
		outline-offset: 2px;
	}

	.form-actions {
		grid-column: 1 / -1;
	}

	.muted {
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
	}

	.dialog-backdrop {
		position: fixed;
		inset: 0;
		z-index: 20;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: var(--space-16);
		background: var(--color-scrim);
	}

	.dialog {
		display: flex;
		flex-direction: column;
		gap: var(--space-16);
		width: 100%;
		max-width: 420px;
		padding: var(--space-24);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
		box-shadow: var(--shadow-card);
	}

	.dialog h2 {
		font-size: var(--font-size-20);
	}

	.dialog p {
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
	}

	.dialog-trigger {
		color: var(--color-text) !important;
		font-weight: var(--font-weight-bold);
	}

	.dialog-actions {
		display: flex;
		justify-content: flex-end;
		gap: var(--space-8);
	}

	.cancel {
		min-height: var(--control-min);
		padding: 0 var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font-size: var(--font-size-14);
		cursor: pointer;
	}

	.confirm {
		border-color: var(--color-danger);
		background: var(--color-danger);
		color: var(--color-on-accent);
	}

	@media (max-width: 639px) {
		.hero {
			flex-direction: column;
		}

		.primary-action {
			width: 100%;
		}

		.trigger-form {
			grid-template-columns: 1fr;
		}

		.facts {
			grid-template-columns: 1fr;
		}

		.facts div {
			display: flex;
			flex-direction: column;
			gap: var(--space-4);
		}
	}
</style>
