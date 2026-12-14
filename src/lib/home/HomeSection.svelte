<script lang="ts">
	/* eslint-disable svelte/no-navigation-without-resolve -- routes hash de la référence */
	import type { JellyfinApiClient } from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';

	import MediaCard from '#lib/ui/media-card/MediaCard.svelte';
	import type { CardShape } from '#lib/ui/media-card/image.js';
	import { sectionHref, sectionTitle, type HomeSectionSpec } from './sections.js';
	import type { HomeSectionState } from './store.svelte.js';

	const SKELETON_COUNT = 6;
	/** Marge de tolérance (px) pour les arrondis de `scrollLeft`/`scrollWidth`. */
	const EDGE_SLACK = 2;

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
	/** Lien « tout voir » de la rangée, quand une grille de bibliothèque existe. */
	const moreHref = $derived(sectionHref(section.spec));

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

	/*
	 * Flèches de défilement : l'état vient de la position réelle du scroller.
	 * `content-visibility: auto` (section hors viewport) peut rendre la mesure
	 * nulle tant que la rangée n'est pas peinte ; l'IntersectionObserver relance
	 * donc la mesure quand elle entre à l'écran.
	 */
	let row = $state<HTMLDivElement | null>(null);
	let canScrollLeft = $state(false);
	let canScrollRight = $state(false);

	function measure(): void {
		const element = row;
		if (!element) return;

		canScrollLeft = element.scrollLeft > EDGE_SLACK;
		canScrollRight =
			element.scrollLeft + element.clientWidth < element.scrollWidth - EDGE_SLACK;
	}

	function scrollRow(direction: -1 | 1): void {
		const element = row;
		if (!element) return;

		const step = Math.max(element.clientWidth * 0.8, 240);
		const reducedMotion =
			typeof window !== 'undefined' &&
			window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		element.scrollBy({ left: direction * step, behavior: reducedMotion ? 'auto' : 'smooth' });
	}

	/*
	 * Le scroller apparaît avec les données (le squelette n'a pas de flèches) :
	 * l'effet se réattache donc quand `row` change, et `section.items` le relance
	 * quand le contenu (donc `scrollWidth`) change sans redimensionnement.
	 */
	$effect(() => {
		const element = row;
		if (!element) return;

		void section.items.length;
		measure();
		element.addEventListener('scroll', measure, { passive: true });

		const resize = new ResizeObserver(() => measure());
		resize.observe(element);

		const intersection = new IntersectionObserver(
			(entries) => {
				if (entries.some((entry) => entry.isIntersecting)) measure();
			},
			{ rootMargin: '200px' }
		);
		intersection.observe(element);

		return () => {
			element.removeEventListener('scroll', measure);
			resize.disconnect();
			intersection.disconnect();
		};
	});</script>

{#if visible}
	<section
		class="section"
		data-testid="home-section"
		data-section-id={section.spec.id}
		data-section-status={section.status}
		aria-labelledby={titleId}
	>
		<h2 id={titleId} class="section-title">
			{#if moreHref}
				<a class="section-more" href={moreHref} data-testid="home-section-more">{title}</a>
			{:else}
				{title}
			{/if}
		</h2>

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
			<div class="row-shell">
				<div
					class="row"
					bind:this={row}
					data-testid="home-row"
					data-fade-start={canScrollLeft}
					data-fade-end={canScrollRight}
				>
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

				<button
					class="row-arrow prev"
					type="button"
					data-testid="home-row-prev"
					data-overlay
					data-spatial-skip
					tabindex="-1"
					aria-label={i18n.t('App.RowPrevious')}
					disabled={!canScrollLeft}
					onclick={() => scrollRow(-1)}
				>
					<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
						<path d="M15 5l-7 7 7 7" />
					</svg>
				</button>
				<button
					class="row-arrow next"
					type="button"
					data-testid="home-row-next"
					data-overlay
					data-spatial-skip
					tabindex="-1"
					aria-label={i18n.t('App.RowNext')}
					disabled={!canScrollRight}
					onclick={() => scrollRow(1)}
				>
					<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
						<path d="M9 5l7 7-7 7" />
					</svg>
				</button>
			</div>
		{/if}
	</section>
{/if}

<style>
	.section {
		min-width: 0;
		/*
		 * Rangées hors viewport : le navigateur saute leur mise en page jusqu'à
		 * approche de l'écran. `auto` mémorise la hauteur réelle une fois peinte,
		 * la valeur fixe n'est qu'une estimation du premier passage.
		 */
		content-visibility: auto;
		contain-intrinsic-size: auto 340px;
	}

	.section-title {
		display: flex;
		align-items: center;
		gap: var(--space-12);
		max-width: 68ch;
		margin: 0 0 var(--space-16);
		font-family: var(--sf-font-display);
		font-size: var(--font-size-20);
		font-weight: var(--font-weight-bold);
		line-height: var(--line-height-tight);
		letter-spacing: -0.02em;
		text-wrap: balance;
	}

	.section-title::before {
		width: var(--space-4);
		height: calc(var(--font-size-20) * 1.05);
		flex: none;
		border-radius: var(--sf-radius-pill);
		background: var(--sf-aurora-gradient);
		box-shadow: 0 0 16px color-mix(in srgb, var(--sf-aurora-violet) 45%, transparent);
		content: '';
	}

	/* Titre cliquable : cible agrandie sans décaler la rangée (padding compensé). */
	.section-more {
		display: inline-flex;
		gap: var(--space-4);
		align-items: center;
		margin-block: calc(var(--space-8) * -1);
		padding-block: var(--space-8);
		color: inherit;
		text-decoration: none;
	}

	.section-more:hover {
		color: var(--color-accent-text);
	}

	/* Chevron décoratif en pseudo-élément : hors du texte lu (parité, AT). */
	.section-more::after {
		content: '›';
		color: var(--color-text-muted);
		font-size: 0.8em;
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

	.row-shell {
		position: relative;
		min-width: 0;
	}

	.row {
		--fade-start: 0px;
		--fade-end: 0px;
		display: grid;
		grid-auto-flow: column;
		grid-auto-columns: var(--home-card-size, var(--home-card-width));
		gap: var(--space-24);
		overflow-x: auto;
		overscroll-behavior-x: contain;
		padding-top: var(--space-4);
		padding-right: var(--space-24);
		padding-bottom: var(--space-16);
		scroll-padding-inline: var(--space-16);
		scroll-snap-type: x proximity;
		scrollbar-width: none;
		/* Fondu aux bords : la carte suivante se devine au lieu d'être tranchée. */
		mask-image: linear-gradient(
			to right,
			transparent 0,
			var(--color-text) var(--fade-start),
			var(--color-text) calc(100% - var(--fade-end)),
			transparent 100%
		);
	}

	.row::-webkit-scrollbar {
		display: none;
	}

	.row[data-fade-start='true'] {
		--fade-start: var(--space-32);
	}

	.row[data-fade-end='true'] {
		--fade-end: var(--space-32);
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

	.row-arrow {
		position: absolute;
		top: 0;
		display: grid;
		place-items: center;
		width: var(--control-min);
		height: var(--control-min);
		padding: 0;
		border: 1px solid var(--sf-glass-border);
		border-radius: 50%;
		background: var(--sf-glass-bg-strong);
		box-shadow: var(--sf-shadow-soft);
		color: var(--color-text);
		cursor: pointer;
		backdrop-filter: blur(14px);
		transform: translateY(calc(-50% + 22px));
		transition:
			opacity var(--sf-dur-fast) var(--sf-ease-out),
			background-color var(--sf-dur-fast) var(--sf-ease-out),
			border-color var(--sf-dur-fast) var(--sf-ease-out),
			transform var(--sf-dur-fast) var(--sf-ease-spring);
	}

	.row-arrow:hover:not(:disabled) {
		background: var(--color-surface-raised);
		border-color: var(--color-accent);
		transform: translateY(calc(-50% + 22px)) scale(1.06);
	}

	.row-arrow:disabled {
		opacity: 0;
		pointer-events: none;
	}

	.row-arrow svg {
		width: var(--space-20);
		height: var(--space-20);
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	/* Les deux flèches vivent dans la gouttière de page, pas sur les affiches. */
	.row-arrow.prev {
		left: calc(-1 * var(--content-gutter) + var(--space-8));
	}

	.row-arrow.next {
		right: var(--space-8);
	}

	@media (max-width: 767px) {
		/* Sur mobile, le geste tactile suffit : les flèches ne mangent pas l'affiche. */
		.row-arrow {
			display: none;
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

		.row-arrow {
			width: var(--control-tv);
			height: var(--control-tv);
			transform: translateY(calc(-50% + 28px));
		}
	}
</style>
