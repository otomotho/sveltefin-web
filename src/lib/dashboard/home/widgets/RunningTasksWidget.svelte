<script lang="ts">
	import type { TaskInfo } from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';

	import { runningTasks, taskPercent } from '../model.js';
	import Widget from './Widget.svelte';

	let { tasks = [] }: { tasks?: readonly TaskInfo[] } = $props();

	const i18n = getI18nStore();
	const running = $derived(runningTasks(tasks));
</script>

{#if running.length > 0}
	<Widget
		title={i18n.t('HeaderRunningTasks')}
		href="#/dashboard/tasks"
		testId="running-tasks-widget"
	>
		<div class="card">
			<ul class="list">
				{#each running as task (task.Id)}
					{@const percent = taskPercent(task)}
					<li>
						<div class="head">
							<span class="name">{task.Name?.trim() || i18n.t('App.AdminScheduledTask')}</span>
							{#if percent !== null}
								<span class="percent">{percent} %</span>
							{/if}
						</div>
						{#if percent !== null}
							<progress
								max="100"
								value={percent}
								aria-label={i18n.t('App.DashboardTaskProgress', [
									task.Name?.trim() || i18n.t('App.AdminScheduledTask')
								])}
							></progress>
						{:else}
							<progress
								aria-label={i18n.t('App.DashboardTaskProgress', [
									task.Name?.trim() || i18n.t('App.AdminScheduledTask')
								])}
							></progress>
						{/if}
					</li>
				{/each}
			</ul>
		</div>
	</Widget>
{/if}

<style>
	.card {
		padding: var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
		box-shadow: var(--shadow-card);
	}

	.list {
		display: grid;
		gap: var(--space-16);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.list li {
		display: grid;
		gap: var(--space-8);
	}

	.head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--space-12);
	}

	.name {
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-medium);
		overflow-wrap: anywhere;
	}

	.percent {
		flex: none;
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		font-variant-numeric: tabular-nums;
	}

	progress {
		width: 100%;
		height: var(--space-4);
		accent-color: var(--color-accent);
	}

	@media (min-width: 1920px) {
		.name {
			font-size: var(--font-size-16);
		}
	}
</style>
