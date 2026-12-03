<script lang="ts">
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import type { MatchedResolution } from '#lib/router/match.js';
	import type { QueryValue } from '#lib/router/match.js';

	import DashboardShell from './DashboardShell.svelte';
	import { dashboardRouteMeta } from './navigation.js';

	let { resolution }: { resolution: MatchedResolution } = $props();

	const i18n = getI18nStore();
	const meta = $derived(dashboardRouteMeta(resolution.route.id));
	const paramEntries = $derived(Object.entries(resolution.params));
	const queryEntries = $derived(Object.entries(resolution.query));

	function formatValue(value: QueryValue): string {
		return typeof value === 'string' ? value : JSON.stringify(value);
	}
</script>

<DashboardShell {resolution}>
	<section
		class="placeholder"
		aria-labelledby="dashboard-placeholder-title"
		data-testid="dashboard-page"
		data-route-id={resolution.route.id}
	>
		<p class="eyebrow">{meta ? i18n.t(meta.labelKey) : i18n.t('TabDashboard')}</p>
		<h2 id="dashboard-placeholder-title">{i18n.t('App.AdminPlaceholderTitle')}</h2>
		<p class="lede">{i18n.t('App.AdminPlaceholderHelp')}</p>

		{#if paramEntries.length > 0 || queryEntries.length > 0}
			<dl class="route-facts">
				{#if paramEntries.length > 0}
					<div>
						<dt>{i18n.t('App.Parameters')}</dt>
						<dd>
							{#each paramEntries as [key, value] (key)}
								<code>{key}={value}</code>
							{/each}
						</dd>
					</div>
				{/if}
				{#if queryEntries.length > 0}
					<div>
						<dt>{i18n.t('App.TypedQuery')}</dt>
						<dd>
							{#each queryEntries as [key, value] (key)}
								<code>{key}={formatValue(value)}</code>
							{/each}
						</dd>
					</div>
				{/if}
			</dl>
		{/if}
	</section>
</DashboardShell>

<style>
	.placeholder {
		padding: var(--space-24);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
		box-shadow: var(--shadow-card);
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
		font-size: var(--font-size-20);
		line-height: var(--line-height-tight);
	}

	.lede {
		max-width: 62ch;
		margin: var(--space-12) 0 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-16);
	}

	.route-facts {
		display: grid;
		gap: var(--space-12);
		margin: var(--space-24) 0 0;
		padding-top: var(--space-16);
		border-top: 1px solid var(--color-border);
	}

	.route-facts div {
		display: grid;
		grid-template-columns: minmax(9rem, auto) 1fr;
		gap: var(--space-12);
		align-items: baseline;
	}

	dt {
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-bold);
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}

	dd {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-8);
		margin: 0;
		min-width: 0;
	}

	code {
		padding: 0 var(--space-4);
		border-radius: var(--space-4);
		background: var(--color-accent-soft);
		color: var(--color-text);
		font-size: var(--font-size-14);
		overflow-wrap: anywhere;
	}
</style>
