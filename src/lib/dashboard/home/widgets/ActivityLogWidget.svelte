<script lang="ts">
	import type { ActivityLogEntry } from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';

	import { toActivityPreviews } from '../model.js';
	import ActivityPreviewList from './ActivityPreviewList.svelte';
	import Widget from './Widget.svelte';

	let {
		status,
		entries = [],
		nowMs = Date.now()
	}: {
		status: 'idle' | 'loading' | 'ready' | 'error';
		entries?: readonly ActivityLogEntry[];
		nowMs?: number;
	} = $props();

	const i18n = getI18nStore();
	const href = '#/dashboard/activity?useractivity=true';
	const previews = $derived(toActivityPreviews(entries, i18n.locale, nowMs));
</script>

<Widget title={i18n.t('HeaderActivity')} {href} testId="activity-log-widget">
	<div class="card">
		{#if status === 'error'}
			<p class="message" role="alert">{i18n.t('App.DashboardActivityError')}</p>
		{:else if status === 'loading'}
			<div class="skeletons" aria-busy="true" aria-label={i18n.t('HeaderActivity')}>
				{#each [1, 2, 3, 4, 5, 6, 7] as row (row)}
					<span class="skeleton" aria-hidden="true"></span>
				{/each}
			</div>
		{:else if previews.length === 0}
			<p class="message" data-testid="activity-empty">{i18n.t('App.DashboardNoActivity')}</p>
		{:else}
			<ActivityPreviewList entries={previews} {href} showOverview />
		{/if}
	</div>
</Widget>

<style>
	.card {
		padding: var(--space-8);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
		box-shadow: var(--shadow-card);
	}

	.skeletons {
		display: grid;
		gap: var(--space-8);
		padding: var(--space-8);
	}

	.skeleton {
		display: block;
		height: var(--control-min);
		border-radius: var(--radius-sm);
		background: var(--color-accent-soft);
	}

	.message {
		margin: 0;
		padding: var(--space-12);
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
	}

	@media (min-width: 1920px) {
		.message {
			font-size: var(--font-size-16);
		}
	}
</style>
