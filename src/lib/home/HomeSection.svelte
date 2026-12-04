<script lang="ts">
	import type { JellyfinApiClient } from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';

	import MediaCard from '#lib/ui/media-card/MediaCard.svelte';
	import type { CardShape } from '#lib/ui/media-card/image.js';
	import { sectionTitle, type HomeSectionSpec } from './sections.js';
	import type { HomeSectionState } from './store.svelte.js';

	const SKELETON_COUNT = 6;

	let {
		section,
		client,
		onRetry
	}: {
		section: HomeSectionState;
		client: JellyfinApiClient | null;
		onRetry: (key: string) => void;
	} = $props();

	const i18n = getI18nStore();

	const titleId = $derived(`home-section-title-${section.key.replace(/[^a-zA-Z0-9_-]/g, '-')}`);
	const title = $derived.by(() => {
		const descriptor = sectionTitle(section.spec);
		return descriptor.params ? i18n.t(descriptor.key, descriptor.params) : i18n.t(descriptor.key);
	});

	const visible = $derived(section.status !== 'ready' || section.items.length > 0);

	function shapeForItem(spec: HomeSectionSpec): CardShape {
		if (spec.kind === 'libraryTiles' || spec.kind === 'libraryButtons') return 'backdrop';

		if (spec.kind === 'resume') {
			return spec.mediaType === 'Book' ? 'portrait' : 'backdrop';
		}

		if (spec.kind === 'latest') {
			switch (spec.view.CollectionType) {
				case 'movies':
				case 'tvshows':
				case 'books':
					return 'portrait';
				case 'music':
				case 'homevideos':
					return 'square';
				default:
					return 'backdrop';
			}
		}

		return 'backdrop';
	}

	function skeletonShape(spec: HomeSectionSpec): CardShape {
		if (spec.kind === 'latest') {
			switch (spec.view.CollectionType) {
				case 'movies':
				case 'tvshows':
				case 'books':
					return 'portrait';
				case 'music':
				case 'homevideos':
					return 'square';
				default:
					return 'backdrop';
			}
		}

		if (spec.kind === 'resume' && spec.mediaType === 'Book') return 'portrait';

		return 'backdrop';
	}

	const shape = $derived(skeletonShape(section.spec));
	const skeletonIndexes = $derived(Array.from({ length: SKELETON_COUNT }, (_, index) => index));
</script>

{#if visible}
	<section
		class="section"
		data-testid="home-section"
		data-section-id={section.spec.id}
		data-section-status={section.status}
		aria-labelledby={titleId}
	>
		<h2 id={titleId} class="section-title">{title}</h2>

		{#if section.status === 'idle' || section.status === 'loading'}
			<div class="row" aria-hidden="true">
				{#each skeletonIndexes as index (index)}
					<MediaCard
						skeleton
						{shape}
						compact={section.spec.kind === 'libraryTiles' || section.spec.kind === 'libraryButtons'}
					/>
				{/each}
			</div>
		{:else if section.status === 'error'}
			<div class="section-error">
				<ErrorState error={section.error} headingLevel={3} onRetry={() => onRetry(section.key)} />
			</div>
		{:else}
			<div class="row">
				{#each section.items as item (item.Id ?? item.Name)}
					<MediaCard
						{item}
						shape={shapeForItem(section.spec)}
						baseUrl={client?.baseUrl ?? ''}
						accessToken={client?.accessToken}
						compact={section.spec.kind === 'libraryTiles' || section.spec.kind === 'libraryButtons'}
						library={section.spec.kind === 'libraryTiles' || section.spec.kind === 'libraryButtons'}
						collectionType={item.CollectionType}
					/>
				{/each}
			</div>
		{/if}
	</section>
{/if}

<style>
	.section {
		min-width: 0;
	}

	.section-title {
		margin: 0 0 var(--space-12);
		font-size: var(--font-size-20);
		font-weight: var(--font-weight-bold);
		line-height: var(--line-height-tight);
		letter-spacing: -0.01em;
		text-wrap: balance;
	}

	.section-error :global(.title) {
		font-size: var(--font-size-16);
	}

	.section-error :global(.message) {
		margin-top: var(--space-8);
		font-size: var(--font-size-14);
	}

	.section-error :global(.retry) {
		margin-top: var(--space-16);
	}

	.row {
		display: grid;
		grid-auto-flow: column;
		grid-auto-columns: var(--home-card-size, var(--home-card-width));
		gap: var(--space-16);
		overflow-x: auto;
		overscroll-behavior-x: contain;
		padding-right: var(--space-24);
		scroll-padding-inline: var(--space-16);
		scroll-snap-type: x proximity;
		scrollbar-width: thin;
	}

	.row > :global(*) {
		scroll-snap-align: start;
	}

	/*
	 * En TV, l'anneau de focus de la carte est peint à l'extérieur (`inset: -4px`).
	 * La rangée est un scroller `overflow-x: auto` qui rognerait cet anneau : on
	 * lui donne 8 px de marge intérieure, compensés par une marge négative pour
	 * garder l'alignement de colonne avec le titre et le bandeau.
	 */
	:global(.layout-tv-styled) .row {
		margin: calc(-1 * var(--space-8));
		padding: var(--space-8) var(--space-24) var(--space-8) var(--space-8);
	}

	@media (max-width: 767px) {
		.row {
			/* La carte suivante dépasse volontairement : le fondu rend le peek
			   lisible au lieu d'une coupe nette sur le bord du viewport. */
			mask-image: linear-gradient(
				to right,
				var(--color-text) 0,
				var(--color-text) calc(100% - var(--space-32)),
				transparent 100%
			);
		}
	}

	@media (min-width: 640px) {
		.section-title {
			font-size: var(--font-size-24);
		}
	}

	@media (min-width: 1920px) {
		.section-title {
			font-size: var(--font-size-32);
		}
	}
</style>
