<script lang="ts">
	import { getI18nStore } from '#lib/i18n/runtime.js';

	type Variant = 'text' | 'cards' | 'detail';

	let {
		label,
		variant = 'text',
		rows = 3,
		cards = 6
	}: {
		label?: string;
		variant?: Variant;
		rows?: number;
		cards?: number;
	} = $props();

	const i18n = getI18nStore();
	const announcement = $derived(label ?? i18n.t('App.Loading'));
	const lineIndexes = $derived(Array.from({ length: rows }, (_, index) => index));
	const cardIndexes = $derived(Array.from({ length: cards }, (_, index) => index));
</script>

<section class="loading" role="status" aria-label={announcement} aria-busy="true">
	<span class="visually-hidden">{announcement}</span>

	{#if variant === 'cards'}
		<div class="skeleton-cards" aria-hidden="true">
			{#each cardIndexes as index (index)}
				<span class="skeleton-card" data-skeleton="card">
					<span class="line line-title" data-skeleton="line"></span>
					<span class="line" data-skeleton="line"></span>
					<span class="line line-short" data-skeleton="line"></span>
				</span>
			{/each}
		</div>
	{:else if variant === 'detail'}
		<div class="skeleton-detail" aria-hidden="true">
			<span class="poster" data-skeleton="poster"></span>
			<div class="skeleton-lines">
				<span class="line line-title" data-skeleton="line"></span>
				{#each lineIndexes as index (index)}
					<span class="line" data-skeleton="line"></span>
				{/each}
			</div>
		</div>
	{:else}
		<div class="skeleton-text" aria-hidden="true">
			<span class="line line-title" data-skeleton="line"></span>
			{#each lineIndexes as index (index)}
				<span class="line" data-skeleton="line"></span>
			{/each}
		</div>
	{/if}
</section>

<style>
	.loading {
		width: 100%;
	}

	.skeleton-text,
	.skeleton-lines {
		display: flex;
		flex-direction: column;
		gap: var(--space-16);
		max-width: 62ch;
	}

	.line {
		display: block;
		width: 100%;
		height: var(--space-16);
		border-radius: var(--radius-sm);
		background: var(--color-border);
		animation: pulse 1.2s ease-in-out infinite alternate;
	}

	.line-title {
		width: 60%;
		height: var(--space-32);
	}

	.line-short {
		width: 35%;
	}

	.skeleton-cards {
		display: grid;
		grid-template-columns: 1fr;
		gap: var(--space-16);
	}

	.skeleton-card {
		display: flex;
		flex-direction: column;
		gap: var(--space-8);
		padding: var(--space-24);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
	}

	.skeleton-card .line {
		height: var(--space-12);
	}

	.skeleton-card .line-title {
		width: 70%;
		height: var(--space-24);
	}

	.skeleton-detail {
		display: grid;
		grid-template-columns: minmax(96px, 160px) 1fr;
		gap: var(--space-24);
		align-items: start;
	}

	.poster {
		display: block;
		width: 100%;
		aspect-ratio: 2 / 3;
		border-radius: var(--radius-md);
		background: var(--color-border);
		animation: pulse 1.2s ease-in-out infinite alternate;
	}

	@keyframes pulse {
		from {
			opacity: 0.55;
		}

		to {
			opacity: 1;
		}
	}

	@media (min-width: 640px) {
		.skeleton-cards {
			grid-template-columns: repeat(2, minmax(0, 1fr));
			gap: var(--space-24);
		}
	}

	@media (min-width: 768px) {
		.skeleton-cards {
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}
	}
</style>
