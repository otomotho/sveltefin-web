<script lang="ts">
	import type { ItemCounts } from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';

	import { itemCountCards } from '../model.js';

	let {
		status,
		counts = null
	}: {
		status: 'idle' | 'loading' | 'ready' | 'error';
		counts?: ItemCounts | null;
	} = $props();

	const i18n = getI18nStore();
	const cards = $derived(counts ? itemCountCards(counts) : []);
</script>

<section class="counts" aria-label={i18n.t('App.DashboardCounts')} data-testid="item-counts-widget">
	{#if status === 'error'}
		<p class="message" role="alert">{i18n.t('App.DashboardCountsError')}</p>
	{:else if status === 'loading' || !counts}
		<div class="grid" aria-busy="true">
			{#each ['movies', 'shows', 'music', 'music-videos', 'books', 'collections'] as id (id)}
				<div class="card skeleton" aria-hidden="true">
					<span></span>
					<span class="value"></span>
				</div>
			{/each}
		</div>
	{:else}
		<div class="grid">
			{#each cards as card (card.id)}
				<div class="card" data-testid={`item-count-${card.id}`}>
					<div class="metrics">
						{#each card.metrics as metric (metric.labelKey)}
							<div class="metric">
								<span class="label">{i18n.t(metric.labelKey)}</span>
								<span class="value">{i18n.formatNumber(metric.value)}</span>
							</div>
						{/each}
					</div>
					<span class="icon" aria-hidden="true">
						{#if card.icon === 'movie'}
							<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round">
								<rect x="3" y="5" width="18" height="14" rx="2" />
								<path d="M7 5v14M17 5v14M3 9h4M3 15h4M17 9h4M17 15h4" />
							</svg>
						{:else if card.icon === 'tv'}
							<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round">
								<rect x="2.5" y="5" width="19" height="13" rx="2" />
								<path d="M8 21h8M12 18v3" />
							</svg>
						{:else if card.icon === 'music'}
							<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
								<circle cx="7" cy="18" r="2.5" />
								<circle cx="18" cy="15" r="2.5" />
								<path d="M9.5 18V7l11-3v11" />
							</svg>
						{:else if card.icon === 'music-video'}
							<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round">
								<rect x="2.5" y="5" width="19" height="14" rx="2" />
								<path d="m10 9 5 3-5 3z" />
							</svg>
						{:else if card.icon === 'book'}
							<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round">
								<path d="M4 4.5A2.5 2.5 0 0 1 6.5 2H20v18H6.5A2.5 2.5 0 0 0 4 22z" />
								<path d="M4 17.5A2.5 2.5 0 0 1 6.5 15H20" />
							</svg>
						{:else}
							<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round">
								<rect x="3" y="3" width="8" height="8" rx="1.5" />
								<rect x="13" y="3" width="8" height="8" rx="1.5" />
								<rect x="3" y="13" width="8" height="8" rx="1.5" />
								<rect x="13" y="13" width="8" height="8" rx="1.5" />
							</svg>
						{/if}
					</span>
				</div>
			{/each}
		</div>
	{/if}
</section>

<style>
	.counts {
		min-width: 0;
	}

	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 150px), 1fr));
		gap: var(--space-12);
	}

	.card {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-12);
		min-height: 76px;
		padding: var(--space-12) var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
		box-shadow: var(--shadow-card);
		box-sizing: border-box;
	}

	.metrics {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-16);
		min-width: 0;
	}

	.metric {
		display: grid;
		gap: var(--space-4);
		min-width: 0;
	}

	.label {
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		white-space: nowrap;
	}

	.value {
		font-size: var(--font-size-20);
		font-weight: var(--font-weight-bold);
		font-variant-numeric: tabular-nums;
		line-height: 1.1;
	}

	.icon {
		flex: none;
		color: var(--color-text-muted);
	}

	.skeleton {
		justify-content: flex-start;
	}

	.skeleton > span:first-child {
		width: 4rem;
		height: 0.9em;
		border-radius: var(--space-4);
		background: var(--color-accent-soft);
	}

	.skeleton > .value {
		width: 2.5rem;
		height: 1.1em;
		margin-top: var(--space-8);
		border-radius: var(--space-4);
		background: var(--color-accent-soft);
	}

	.skeleton {
		flex-direction: column;
		align-items: flex-start;
	}

	.message {
		margin: 0;
		padding: var(--space-12) 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
	}

	@media (min-width: 1920px) {
		.value {
			font-size: var(--font-size-24);
		}
	}
</style>
