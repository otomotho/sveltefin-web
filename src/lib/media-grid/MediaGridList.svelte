<script lang="ts">
	/**
	 * Rendu partagé d'une grille de cartes : géométrie, responsive et cartes.
	 *
	 * Utilisé par `MediaGrid` (bibliothèques paginées) et par la recherche
	 * (`#/search`), pour ne pas dupliquer la grille ni la carte.
	 */
	import type { BaseItemDto } from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import { supportsAddingToPlaylist } from '#lib/playlists/model.js';
	import MediaCard from '#lib/ui/media-card/MediaCard.svelte';
	import type { CardShape } from '#lib/ui/media-card/image.js';
	import type { MediaListSelection } from '#lib/media-list/selection.svelte.js';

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
		hrefFor = undefined,
		selection = undefined,
		onAddToPlaylist = undefined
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
		/** Sélection multiple : case à cocher sur chaque carte. */
		selection?: Pick<MediaListSelection, 'isSelected' | 'setSelected'>;
		/** Action « Ajouter à une liste de lecture » sur chaque carte. */
		onAddToPlaylist?: (item: BaseItemDto) => void;
	} = $props();

	const i18n = getI18nStore();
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
		{@const id = item.Id ?? ''}
		<li
			data-testid={itemTestId}
			class:selected={selection !== undefined && id.length > 0 && selection.isSelected(id)}
		>
			{#if selection}
				<span class="select-box" data-overlay>
					<input
						type="checkbox"
						data-testid="media-grid-checkbox"
						aria-label={i18n.t('App.SelectItem', [item.Name ?? ''])}
						checked={id.length > 0 && selection.isSelected(id)}
						disabled={id.length === 0}
						onchange={(event) => selection?.setSelected(id, event.currentTarget.checked)}
					/>
				</span>
			{/if}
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
				onAddToPlaylist={onAddToPlaylist && supportsAddingToPlaylist(item)
					? () => onAddToPlaylist(item)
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
		position: relative;
		min-width: 0;
	}

	.grid > :global(li.selected) {
		border-radius: var(--radius-md);
		outline: 2px solid var(--color-accent);
		outline-offset: 2px;
	}

	.select-box {
		position: absolute;
		top: var(--space-8);
		left: var(--space-8);
		z-index: 2;
		display: flex;
		align-items: center;
		justify-content: center;
		width: var(--space-32);
		height: var(--space-32);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: color-mix(in srgb, var(--color-surface) 90%, transparent);
	}

	.select-box input {
		width: var(--space-20);
		height: var(--space-20);
		margin: 0;
		accent-color: var(--color-accent);
		cursor: pointer;
	}

	.select-box input:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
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
