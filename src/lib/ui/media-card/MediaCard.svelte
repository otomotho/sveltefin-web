<script lang="ts">
	/* eslint-disable svelte/no-navigation-without-resolve -- route hash de la référence (#28) */
	import type { BaseItemDto } from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';

	import LibraryIcon from './LibraryIcon.svelte';
	import { cardImage, imageDimensions, imageUrl, type CardShape } from './image.js';

	let {
		item,
		shape = 'backdrop',
		baseUrl = '',
		accessToken,
		skeleton = false,
		compact = false,
		library = false,
		collectionType = null,
		link = undefined,
		defaultText = false
	}: {
		item?: BaseItemDto;
		shape?: CardShape;
		baseUrl?: string;
		accessToken?: string;
		skeleton?: boolean;
		/** Tuile de bibliothèque : titre seul, sans ligne série/année. */
		compact?: boolean;
		/** Vue de bibliothèque : repli sur l'icône de type, comme la référence. */
		library?: boolean;
		collectionType?: string | null;
		/** Destination explicite (bande-annonce, lecteur) ; détails par défaut. */
		link?: string;
		/**
		 * Repli texte de la référence (`getDefaultText`) quand le type n'a pas
		 * d'icône : une saison sans affiche montre son nom, pas un monogramme.
		 */
		defaultText?: boolean;
	} = $props();

	const i18n = getI18nStore();

	const title = $derived(item?.Name ?? '');
	// La référence affiche l'artiste d'album sous le titre d'un album et l'album
	// sous le titre d'un morceau ; les séries gardent leur nom.
	const parentTitle = $derived(
		item?.SeriesName ??
			(item?.Type === 'Audio' ? item.Album : undefined) ??
			(item?.Type === 'MusicAlbum' ? item.AlbumArtist : undefined) ??
			''
	);
	const year = $derived(item?.ProductionYear ?? null);
	const played = $derived(item?.UserData?.Played === true);

	const percentage = $derived.by(() => {
		const explicit = item?.UserData?.PlayedPercentage;
		if (typeof explicit === 'number') return explicit;

		const position = item?.UserData?.PlaybackPositionTicks;
		const runtime = item?.RunTimeTicks;
		if (typeof position === 'number' && typeof runtime === 'number' && runtime > 0) {
			return (position / runtime) * 100;
		}

		return 0;
	});
	const progress = $derived(Math.round(Math.max(0, Math.min(100, percentage))));

	const image = $derived(item ? cardImage(item, shape) : null);
	const source = $derived(image && baseUrl ? imageUrl(baseUrl, accessToken, image, shape) : null);
	const dimensions = $derived(imageDimensions(shape));
	const initial = $derived(title.trim().charAt(0).toUpperCase());
	// Une image qui échoue (404/401) ne laisse jamais une boîte vide : on revient
	// au monogramme (média) ou à l'icône de type (bibliothèque).
	let failedSource = $state<string | null>(null);
	const showImage = $derived(source !== null && source !== failedSource);
	const href = $derived(link ?? `#/details?id=${encodeURIComponent(item?.Id ?? '')}`);
</script>

{#if skeleton}
	<span
		class="card card-skeleton"
		class:portrait={shape === 'portrait'}
		class:square={shape === 'square'}
		data-testid="home-skeleton-card"
		aria-hidden="true"
	>
		<span class="card-art" class:portrait={shape === 'portrait'} class:square={shape === 'square'}>
			<span class="skeleton-image"></span>
		</span>
		<span class="card-text" class:compact aria-hidden="true">
			<span class="skeleton-line skeleton-title"></span>
			{#if !compact}
				<span class="skeleton-line skeleton-parent"></span>
				<span class="skeleton-line skeleton-meta"></span>
			{/if}
		</span>
	</span>
{:else}
	<a
		class="card card-link"
		{href}
		data-testid="home-card"
		data-item-id={item?.Id}
		data-context-menu-anchor={item?.Id}
	>
		<span class="card-art" class:portrait={shape === 'portrait'} class:square={shape === 'square'}>
			{#if showImage && source}
				<img
					class="card-image"
					src={source}
					alt=""
					width={dimensions.width}
					height={dimensions.height}
					loading="lazy"
					decoding="async"
					onerror={() => {
						if (source) failedSource = source;
					}}
				/>
			{:else if library}
				<LibraryIcon {collectionType} />
			{:else if defaultText}
				<span class="card-default-text">{title}</span>
			{:else}
				<span class="card-fallback" aria-hidden="true">{initial}</span>
			{/if}

			{#if !played && progress > 0}
				<progress class="progress" aria-label={`${title} — ${progress}%`} value={progress} max={100}
				></progress>
				<span class="visually-hidden">{progress}%</span>
			{/if}

			{#if played}
				<span class="played" aria-hidden="true">✓</span>
				<span class="visually-hidden">{i18n.t('Played')}</span>
			{/if}
		</span>

		<span class="card-text" class:compact>
			<span class="card-title">{title}</span>
			{#if !compact}
				{#if parentTitle}
					<span class="card-parent">{parentTitle}</span>
				{/if}
				<span class="card-meta">
					{#if year}{year}{/if}
				</span>
			{/if}
		</span>
	</a>
{/if}

<style>
	.card {
		display: flex;
		flex-direction: column;
		gap: var(--space-8);
		min-width: 0;
	}

	.card-link {
		color: var(--color-text);
		text-decoration: none;
		border-radius: var(--radius-md);
	}

	.card-link:hover .card-art {
		border-color: var(--color-accent);
	}

	.card-art {
		position: relative;
		display: block;
		width: 100%;
		aspect-ratio: 16 / 9;
		overflow: hidden;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
	}

	.card-art.portrait {
		aspect-ratio: 2 / 3;
	}

	.card-art.square {
		aspect-ratio: 1 / 1;
	}

	.card-image {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.card-fallback {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 100%;
		height: 100%;
		color: var(--color-text-muted);
		font-size: var(--font-size-32);
		font-weight: var(--font-weight-bold);
		background: var(--color-surface);
	}

	.card-default-text {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 100%;
		height: 100%;
		padding: var(--space-16);
		background: var(--color-surface);
		color: var(--color-text-muted);
		font-size: var(--font-size-16);
		font-weight: var(--font-weight-medium);
		line-height: var(--line-height-tight);
		text-align: center;
		overflow-wrap: anywhere;
	}

	.progress {
		position: absolute;
		right: var(--space-8);
		bottom: var(--space-8);
		left: var(--space-8);
		width: auto;
		height: var(--space-4);
		overflow: hidden;
		appearance: none;
		border: 0;
		border-radius: var(--space-4);
		background: var(--color-scrim);
	}

	.progress::-webkit-progress-bar {
		background: var(--color-scrim);
	}

	.progress::-webkit-progress-value {
		background: var(--color-accent);
	}

	.progress::-moz-progress-bar {
		background: var(--color-accent);
	}

	.played {
		position: absolute;
		top: var(--space-8);
		right: var(--space-8);
		display: flex;
		align-items: center;
		justify-content: center;
		width: var(--space-24);
		height: var(--space-24);
		border-radius: 50%;
		background: var(--color-accent);
		color: var(--color-on-accent);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-bold);
	}

	.card-text {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		min-height: calc(var(--space-64) + var(--space-8));
		min-width: 0;
	}

	.card-text.compact {
		min-height: calc(var(--font-size-14) * 1.2 * 2 + var(--space-4));
	}

	.card-title {
		display: -webkit-box;
		overflow: hidden;
		color: var(--color-text);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-medium);
		line-height: var(--line-height-tight);
		overflow-wrap: anywhere;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
	}

	.card-parent,
	.card-meta {
		overflow: hidden;
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		font-variant-numeric: tabular-nums;
		line-height: var(--line-height-tight);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.card-parent {
		min-height: var(--space-12);
	}

	.card-meta {
		min-height: var(--space-12);
	}

	.skeleton-image,
	.skeleton-line {
		display: block;
		background: var(--color-border);
		animation: pulse 1.2s ease-in-out infinite alternate;
	}

	.skeleton-image {
		width: 100%;
		height: 100%;
	}

	.skeleton-line {
		height: var(--space-12);
		border-radius: var(--radius-sm);
	}

	.skeleton-title {
		width: 85%;
		height: calc(var(--font-size-14) * 2);
	}

	.skeleton-parent {
		width: 60%;
	}

	.skeleton-meta {
		width: 35%;
	}

	@media (min-width: 1920px) {
		.card-title {
			font-size: var(--font-size-16);
		}

		.card-parent,
		.card-meta {
			font-size: var(--font-size-14);
		}

		.card-text {
			min-height: calc(var(--space-64) + var(--space-16));
		}

		.card-text.compact {
			min-height: calc(var(--font-size-16) * 1.2 * 2 + var(--space-4));
		}

		.skeleton-title {
			height: calc(var(--font-size-16) * 2);
		}
	}

	@keyframes pulse {
		from {
			opacity: 0.55;
		}

		to {
			opacity: 1;
		}
	}
</style>
