<script lang="ts">
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import type { CardShape } from '#lib/ui/media-card/image.js';
	import Empty from '#lib/ui/states/Empty.svelte';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import type { BaseItemDto } from '#lib/api/index.js';
	import type { MediaListSelection } from '#lib/media-list/selection.svelte.js';

	import MediaGridList from './MediaGridList.svelte';
	import ScrollSentinel from './ScrollSentinel.svelte';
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
		emptyTitle = undefined,
		hrefFor = undefined,
		selection = undefined,
		onAddToPlaylist = undefined
	}: {
		grid: MediaGridStore;
		shape?: CardShape;
		skeletonShape?: CardShape;
		baseUrl?: string;
		accessToken?: string;
		emptyTitle?: string;
		/** Destination par item (dossiers de `#/list`) ; détails par défaut. */
		hrefFor?: (item: BaseItemDto) => string | undefined;
		/** Sélection multiple : case à cocher sur chaque carte. */
		selection?: Pick<MediaListSelection, 'isSelected' | 'setSelected'>;
		/** Action « Ajouter à une liste de lecture » sur chaque carte. */
		onAddToPlaylist?: (item: BaseItemDto) => void;
	} = $props();

	const i18n = getI18nStore();
	const SKELETON_COUNT = 12;
	const MORE_SKELETON_COUNT = 4;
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
		{hrefFor}
		{selection}
		{onAddToPlaylist}
		moreSkeletonCount={grid.loadingMore ? MORE_SKELETON_COUNT : 0}
		ariaBusy={grid.loadingMore}
	/>

	{#if grid.pageError}
		<div class="page-error" data-testid="media-grid-page-error">
			<ErrorState error={grid.pageError} headingLevel={3} onRetry={() => grid.retryPage()} />
		</div>
	{:else if grid.hasMore}
		<ScrollSentinel onVisible={() => void grid.loadMore()} />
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
</style>
