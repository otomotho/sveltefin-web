<script lang="ts">
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import type { CardShape } from '#lib/ui/media-card/image.js';
	import Empty from '#lib/ui/states/Empty.svelte';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import MediaGridList from './MediaGridList.svelte';
	import type { MediaGridStore } from './store.svelte.js';

	let {
		grid,
		shape = 'portrait',
		/**
		 * Forme du squelette du premier chargement quand elle ne peut pas encore
		 * être déduite des items (`CardShape.Auto`). Les squelettes de pagination
		 * gardent `shape` : la grille est déjà chargée.
		 */
		skeletonShape = shape,
		baseUrl = '',
		accessToken = undefined,
		emptyTitle = undefined
	}: {
		grid: MediaGridStore;
		shape?: CardShape;
		skeletonShape?: CardShape;
		baseUrl?: string;
		accessToken?: string;
		emptyTitle?: string;
	} = $props();

	const i18n = getI18nStore();
	const SKELETON_COUNT = 12;
	const MORE_SKELETON_COUNT = 4;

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
	<MediaGridList
		skeletonCount={SKELETON_COUNT}
		testId="media-grid-loading"
		skeletonTestId="media-grid-skeleton"
		ariaHidden
		shape={skeletonShape}
	/>
{:else if grid.status === 'error'}
	<ErrorState error={grid.error} headingLevel={2} onRetry={() => grid.retry()} />
{:else if grid.status === 'empty'}
	<Empty title={emptyTitle ?? i18n.t('MessageNoItemsAvailable')} headingLevel={2} />
{:else}
	<MediaGridList
		items={grid.items}
		{shape}
		{baseUrl}
		{accessToken}
		testId="media-grid"
		itemTestId="media-grid-item"
		moreSkeletonCount={grid.loadingMore ? MORE_SKELETON_COUNT : 0}
		ariaBusy={grid.loadingMore}
	/>

	{#if grid.pageError}
		<div class="page-error" data-testid="media-grid-page-error">
			<ErrorState error={grid.pageError} headingLevel={3} onRetry={() => grid.retryPage()} />
		</div>
	{:else if grid.hasMore}
		<div
			class="sentinel"
			bind:this={sentinel}
			data-testid="media-grid-sentinel"
			aria-hidden="true"
		></div>
	{/if}
{/if}

<style>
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
</style>
