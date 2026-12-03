<script lang="ts">
	/**
	 * Rendu partagé d'une grille de cartes : géométrie, responsive et cartes.
	 *
	 * Utilisé par `MediaGrid` (bibliothèques paginées) et par la recherche
	 * (`#/search`), pour ne pas dupliquer la grille ni la carte.
	 */
	import type { BaseItemDto } from '#lib/api/index.js';
	import MediaCard from '#lib/ui/media-card/MediaCard.svelte';
	import type { CardShape } from '#lib/ui/media-card/image.js';

	let {
		items = [],
		shape = 'portrait',
		baseUrl = '',
		accessToken = undefined,
		testId = 'media-grid',
		itemTestId = undefined,
		skeletonCount = 0,
		skeletonTestId = 'media-grid-skeleton',
		moreSkeletonCount = 0,
		ariaHidden = false,
		ariaBusy = false,
		hrefFor = undefined
	}: {
		items?: readonly BaseItemDto[];
		shape?: CardShape;
		baseUrl?: string;
		accessToken?: string;
		testId?: string;
		itemTestId?: string;
		skeletonCount?: number;
		skeletonTestId?: string;
		moreSkeletonCount?: number;
		ariaHidden?: boolean;
		ariaBusy?: boolean;
		/** Destination par item ; détails par défaut (dossiers de `#/list`). */
		hrefFor?: (item: BaseItemDto) => string | undefined;
	} = $props();

	const skeletons = $derived(Array.from({ length: skeletonCount }, (_, index) => index));
	const moreSkeletons = $derived(Array.from({ length: moreSkeletonCount }, (_, index) => index));
</script>

<ul
	class="grid"
	data-testid={testId}
	aria-busy={ariaBusy ? 'true' : undefined}
	aria-hidden={ariaHidden ? 'true' : undefined}
>
	{#each skeletons as index (index)}
		<li data-testid={skeletonTestId}>
			<MediaCard skeleton {shape} />
		</li>
	{/each}

	{#each items as item, index (item.Id ?? index)}
		<li data-testid={itemTestId}>
			<MediaCard
				{item}
				{shape}
				{baseUrl}
				{accessToken}
				link={hrefFor
					? hrefFor(item)
					: item.Id
						? `#/details?id=${encodeURIComponent(item.Id)}`
						: undefined}
			/>
		</li>
	{/each}

	{#each moreSkeletons as index (index)}
		<li data-testid={`${skeletonTestId}-more`} aria-hidden="true">
			<MediaCard skeleton {shape} />
		</li>
	{/each}
</ul>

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
</style>
