<script lang="ts">
	import type { ActivityLogEntry } from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';

	import { toActivityPreviews } from '../model.js';
	import ActivityPreviewList from './ActivityPreviewList.svelte';
	import Widget from './Widget.svelte';

	let {
		entries = [],
		nowMs = Date.now()
	}: {
		entries?: readonly ActivityLogEntry[];
		nowMs?: number;
	} = $props();

	const i18n = getI18nStore();
	const href = '#/dashboard/activity?useractivity=false';
	const previews = $derived(toActivityPreviews(entries, i18n.locale, nowMs));
</script>

{#if previews.length > 0}
	<Widget title={i18n.t('Alerts')} {href} testId="alerts-log-widget">
		<div class="card">
			<ActivityPreviewList entries={previews} {href} />
		</div>
	</Widget>
{/if}

<style>
	.card {
		padding: var(--space-8);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
		box-shadow: var(--shadow-card);
	}
</style>
