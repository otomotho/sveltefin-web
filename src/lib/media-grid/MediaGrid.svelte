<script lang="ts">
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import MediaCard from '#lib/ui/media-card/MediaCard.svelte';
	import type { CardShape } from '#lib/ui/media-card/image.js';
	import Empty from '#lib/ui/states/Empty.svelte';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import type { MediaGridStore } from './store.svelte.js';

	let {
		grid,
		shape = 'portrait',
		baseUrl = '',
		accessToken = undefined,
		emptyTitle = undefined
	}: {
		grid: MediaGridStore;
		shape?: CardShape;
		baseUrl?: string;
		accessToken?: string;
		emptyTitle?: string;
	} = $props();

	const i18n = getI18nStore();
	const SKELETON_COUNT = 12;
	const MORE_SKELETON_COUNT = 4;
	const skeletons = Array.from({ length: SKELETON_COUNT }, (_, index) => index);
	const moreSkeletons = Array.from({ length: MORE_SKELETON_COUNT }, (_, index) => index);

	let sentinel = $state<HTMLElement | null>(null);

	// Scroll infini : le sentinelle reste absente en fin de liste, donc aucune
	// requête supplémentaire une fois `hasMore` faux.
	$effect(() => {
		const node = sentinel;
		const Observer = globalThis.IntersectionObserver;
		if (!node || typeof Observer !== 'function') return;

		const observer = new Observer(
			(entries) => {
				if (entries.some((entry) => entry.isIntersecting)) void grid.loadMore();
			},
			{ rootMargin: '600px 0px' }
		);

		observer.observe(node);
		return () => observer.disconnect();
	});
</script>

{#if grid.status === 'idle' || grid.status === 'loading'}
	<div class="visually-hidden">
		<Loading />
	</div>
	<ul class="grid" data-testid="media-grid-loading" aria-hidden="true">
		{#each skeletons as index (index)}
			<li data-testid="media-grid-skeleton">
				<MediaCard skeleton {shape} />
			</li>
		{/each}
	</ul>
{:else if grid.status === 'error'}
	<ErrorState error={grid.error} headingLevel={2} onRetry={() => grid.retry()} />
{:else if grid.status === 'empty'}
	<Empty title={emptyTitle ?? i18n.t('MessageNoItemsAvailable')} headingLevel={2} />
{:else}
	<ul class="grid" data-testid="media-grid" aria-busy={grid.loadingMore}>
		{#each grid.items as item, index (item.Id ?? index)}
			<li data-testid="media-grid-item">
				<MediaCard
					{item}
					{shape}
					{baseUrl}
					{accessToken}
					link={item.Id ? `#/details?id=${encodeURIComponent(item.Id)}` : undefined}
				/>
			</li>
		{/each}

		{#if grid.loadingMore}
			{#each moreSkeletons as index (index)}
				<li data-testid="media-grid-skeleton-more" aria-hidden="true">
					<MediaCard skeleton {shape} />
				</li>
			{/each}
		{/if}
	</ul>

	{#if grid.pageError}
		<div class="page-error" data-testid="media-grid-page-error">
			<ErrorState error={grid.pageError} headingLevel={3} onRetry={() => grid.retryPage()} />
		</div>
	{:else if grid.hasMore}
		<div class="sentinel" bind:this={sentinel} data-testid="media-grid-sentinel" aria-hidden="true"></div>
	{/if}
{/if}

<style>
	.grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--space-16);
		width: 100%;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.grid > :global(li) {
		min-width: 0;
	}

	.page-error {
		margin-top: var(--space-24);
	}

	.page-error :global(.title) {
		font-size: var(--font-size-16);
	}

	.page-error :global(.message) {
		margin-top: var(--space-8);
		font-size: var(--font-size-14);
	}

	.page-error :global(.retry) {
		margin-top: var(--space-16);
	}

	.sentinel {
		width: 100%;
		height: 1px;
	}

	@media (min-width: 640px) {
		.grid {
			grid-template-columns: repeat(3, minmax(0, 1fr));
			gap: var(--space-24);
		}
	}

	@media (min-width: 768px) {
		.grid {
			grid-template-columns: repeat(4, minmax(0, 1fr));
		}
	}

	@media (min-width: 1024px) {
		.grid {
			grid-template-columns: repeat(5, minmax(0, 1fr));
		}
	}

	@media (min-width: 1280px) {
		.grid {
			grid-template-columns: repeat(6, minmax(0, 1fr));
		}
	}

	@media (min-width: 1920px) {
		.grid {
			grid-template-columns: repeat(8, minmax(0, 1fr));
			gap: var(--space-32);
		}
	}
</style>
