<script lang="ts">
	/* eslint-disable svelte/no-navigation-without-resolve -- route hash de la référence (#28) */
	import type { BaseItemDto } from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import { itemHref } from '#lib/router/item-route.js';
	import { canMarkPlayed, canRate } from '#lib/userdata/model.js';
	import { getUserDataStore } from '#lib/userdata/store.svelte.js';

	import LibraryIcon from './LibraryIcon.svelte';
	import {
		cardImage,
		imageDimensions,
		imageSizes,
		imageSrcSet,
		imageUrl,
		type CardShape
	} from './image.js';
	import { prefetchHref } from '#lib/router/prefetch.js';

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
		defaultText = false,
		onAddToPlaylist = undefined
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
		/**
		 * Action « Ajouter à une liste de lecture », posée sur l'affiche comme
		 * les boutons favori/vu. La référence l'expose dans son menu contextuel ;
		 * ici elle reste atteignable au clavier (pas de clic droit seul).
		 */
		onAddToPlaylist?: () => void;
	} = $props();

	const i18n = getI18nStore();
	const userData = getUserDataStore();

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
	// L'état vient du store partagé : une bascule dans une autre section, la
	// page détails ou un autre onglet met la carte à jour sans refetch.
	const snapshot = $derived(item ? userData.snapshot(item) : null);
	const played = $derived(snapshot?.Played ?? false);
	const favorite = $derived(snapshot?.IsFavorite ?? false);
	const interactive = $derived(
		Boolean(item && userData.interactive && (canRate(item) || canMarkPlayed(item)))
	);
	const pending = $derived(item?.Id ? userData.isPending(item.Id) : false);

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
	const srcSet = $derived(
		image && baseUrl ? imageSrcSet(baseUrl, accessToken, image, shape) : undefined
	);
	const dimensions = $derived(imageDimensions(shape));
	const initial = $derived(title.trim().charAt(0).toUpperCase());
	// Épisodes/sons non vus : la référence pose une pastille sur l'affiche.
	const unplayed = $derived(item?.UserData?.UnplayedItemCount ?? 0);
	// Une image qui échoue (404/401) ne laisse jamais une boîte vide : on revient
	// au monogramme (média) ou à l'icône de type (bibliothèque).
	let failedSource = $state<string | null>(null);
	const showImage = $derived(source !== null && source !== failedSource);
	const href = $derived(link ?? itemHref(item));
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
	<div class="card-shell">
		<a
			class="card card-link"
			{href}
			data-testid="home-card"
			data-item-id={item?.Id}
			data-context-menu-anchor={item?.Id}
			onpointerenter={() => prefetchHref(href)}
			onfocus={() => prefetchHref(href)}
		>
			<span
				class="card-art"
				class:portrait={shape === 'portrait'}
				class:square={shape === 'square'}
			>
				{#if showImage && source}
					<img
						class="card-image"
						src={source}
						srcset={srcSet}
						sizes={imageSizes(shape)}
						alt=""
						width={dimensions.width}
						height={dimensions.height}
						loading="lazy"
						decoding="async"
						fetchpriority="low"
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

				<!--
					Affordance d'action : voile + lecture au survol ET au focus
					(clavier/TV). Purement visuel, sans nouveau point de tabulation.
				-->
				<span class="card-overlay" aria-hidden="true">
					<svg viewBox="0 0 24 24" focusable="false">
						<circle cx="12" cy="12" r="10" />
						<path d="M10 8.5l6 3.5-6 3.5z" />
					</svg>
				</span>

				{#if !played && progress > 0}
					<progress
						class="progress"
						aria-label={`${title} — ${progress}%`}
						value={progress}
						max={100}
					></progress>
					<span class="visually-hidden">{progress}%</span>
				{/if}

				{#if !played && unplayed > 0}
					<span class="badge" aria-hidden="true">{unplayed}</span>
					<span class="visually-hidden">{i18n.t('App.UnwatchedCount', [unplayed])}</span>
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

		{#if item && (interactive || onAddToPlaylist)}
			<!-- Boutons de la référence (cardBuilder) : favori, vu et ajout à une
			     liste de lecture, posés sur l'affiche. Hors du lien pour ne pas
			     imbriquer d'interactifs. -->
			<div class="card-actions" data-overlay data-testid="card-actions">
				{#if item && onAddToPlaylist}
					<button
						class="card-action"
						type="button"
						data-testid="card-add-to-playlist"
						aria-label={i18n.t('AddToPlaylist')}
						title={i18n.t('AddToPlaylist')}
						onclick={onAddToPlaylist}
					>
						<svg viewBox="0 0 24 24" aria-hidden="true">
							<path d="M4 6h10M4 12h10M4 18h7" />
							<path d="M17 14v6M14 17h6" />
						</svg>
					</button>
				{/if}
				{#if interactive && item}
					{#if canRate(item)}
						<button
							class="card-action"
							class:active={favorite}
							type="button"
							data-testid="card-favorite"
							aria-pressed={favorite}
							aria-label={favorite
								? i18n.t('App.DetailsFavoriteRemove')
								: i18n.t('App.DetailsFavoriteAdd')}
							title={favorite
								? i18n.t('App.DetailsFavoriteRemove')
								: i18n.t('App.DetailsFavoriteAdd')}
							disabled={pending}
							onclick={() => void userData.toggleFavorite(item!)}
						>
							<svg viewBox="0 0 24 24" aria-hidden="true">
								<path
									d="M12 21s-7.5-4.6-9.6-9.2C1 8.6 3 5 6.3 5c2 0 3.3 1.1 4.2 2.4C11.4 6.1 12.7 5 14.7 5 18 5 20 8.6 18.6 11.8 16.5 16.4 12 21 12 21z"
								/>
							</svg>
						</button>
					{/if}
					{#if canMarkPlayed(item)}
						<button
							class="card-action"
							class:active={played}
							type="button"
							data-testid="card-played"
							aria-pressed={played}
							aria-label={played
								? i18n.t('App.DetailsMarkUnwatched')
								: i18n.t('App.DetailsMarkWatched')}
							title={played ? i18n.t('App.DetailsMarkUnwatched') : i18n.t('App.DetailsMarkWatched')}
							disabled={pending}
							onclick={() => void userData.togglePlayed(item!)}
						>
							<svg viewBox="0 0 24 24" aria-hidden="true">
								<path d="M5 12.5l4.5 4.5L19 7" />
							</svg>
						</button>
					{/if}
				{/if}
			</div>
		{/if}
	</div>
{/if}

<style>
	.card {
		display: flex;
		flex-direction: column;
		gap: var(--space-8);
		min-width: 0;
	}

	.card-shell {
		position: relative;
		display: flex;
		flex-direction: column;
		min-width: 0;
	}

	.card-actions {
		position: absolute;
		top: var(--space-8);
		right: var(--space-8);
		z-index: 1;
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		opacity: 0;
		pointer-events: none;
		transition: opacity 120ms ease;
	}

	/* Une action active reste visible sans survol (mobile, clavier, capture). */
	.card-shell:hover .card-actions,
	.card-shell:focus-within .card-actions,
	.card-actions:has(.card-action.active) {
		opacity: 1;
		pointer-events: auto;
	}

	.card-action {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		/* Cible tactile de l'audit P1-3 : 32 px était sous le minimum de 44 px. */
		width: var(--control-min);
		height: var(--control-min);
		padding: 0;
		border: 1px solid var(--color-border);
		border-radius: 50%;
		background: var(--color-surface);
		background: color-mix(in srgb, var(--color-surface) 85%, transparent);
		color: var(--color-text-muted);
		cursor: pointer;
	}

	.card-action svg {
		width: var(--space-16);
		height: var(--space-16);
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	.card-action.active {
		border-color: var(--color-accent);
		background: var(--color-accent);
		color: var(--color-on-accent);
	}

	.card-action.active[data-testid='card-favorite'] svg {
		fill: currentColor;
	}

	.card-action:hover:not(:disabled) {
		border-color: var(--color-accent);
	}

	.card-action:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
	}

	.card-action:disabled {
		cursor: progress;
		opacity: 0.6;
	}

	/* Sur tactile il n'y a pas de survol : les deux actions restent visibles.
	   `pointer: coarse` évite d'afficher toutes les actions dans un navigateur
	   de capture sans pointeur fin (headless), où `hover: none` est vrai. */
	@media (hover: none) and (pointer: coarse) {
		.card-actions {
			opacity: 1;
			pointer-events: auto;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.card-actions {
			transition: none;
		}
	}

	.card-link {
		color: var(--color-text);
		text-decoration: none;
		border-radius: var(--radius-md);
	}

	.card-link:hover .card-art {
		border-color: var(--color-accent);
		box-shadow: var(--shadow-card);
		transform: translateY(-2px);
	}

	@media (prefers-reduced-motion: reduce) {
		.card-link:hover .card-art,
		.card-link:hover .card-image {
			transform: none;
		}
	}

	.card-link:hover .card-image {
		transform: scale(1.03);
	}

	.card-link:hover .card-title {
		color: var(--color-accent-text);
	}

	/*
	 * Focus TV : l'anneau générique (inset) passe sous l'image et n'entoure que
	 * la zone de texte. On peint un anneau au-dessus de toute la carte via un
	 * pseudo-élément, dernier enfant peint : l'affiche ET le titre sont cadrés.
	 * L'anneau générique est neutralisé pour ce lien (pas de double trait).
	 */
	:global(.layout-tv-styled) .card-link {
		position: relative;
	}

	:global(.layout-tv-styled) .card-link:focus-visible {
		outline: none;
		box-shadow: none;
	}

	:global(.layout-tv-styled) .card-link:focus-visible::after {
		position: absolute;
		inset: -4px;
		z-index: 2;
		border: 4px solid var(--color-focus);
		border-radius: var(--radius-md);
		box-shadow: 0 0 0 3px var(--color-focus-halo);
		pointer-events: none;
		content: '';
	}

	.card-art {
		position: relative;
		display: block;
		width: 100%;
		aspect-ratio: 16 / 9;
		overflow: hidden;
		border: 1px solid var(--sf-glass-border);
		border-radius: var(--sf-radius-lg);
		background: var(--color-surface);
		box-shadow: var(--sf-shadow-soft);
		transition:
			transform var(--sf-dur-base) var(--sf-ease),
			border-color var(--sf-dur-base) var(--sf-ease),
			box-shadow var(--sf-dur-base) var(--sf-ease);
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
		transition: transform var(--sf-dur-base) var(--sf-ease);
	}

	/* Repli pour les moteurs sans `aspect-ratio` (Chromium 87 / JMP 1.12) : le
	   rapport est tenu par un pseudo-élément et l'image remplit la boîte. */
	@supports not (aspect-ratio: 16 / 9) {
		.card-art::before {
			display: block;
			padding-top: 56.25%;
			content: '';
		}

		.card-art.portrait::before {
			padding-top: 150%;
		}

		.card-art.square::before {
			padding-top: 100%;
		}

		.card-image {
			position: absolute;
			inset: 0;
		}
	}

	/*
	 * Voile de lecture : visible au survol et au focus (clavier/TV), jamais au
	 * survol seul. Il reste décoratif (`pointer-events: none`) pour ne pas
	 * intercepter le clic du lien.
	 */
	.card-overlay {
		position: absolute;
		inset: 0;
		display: flex;
		align-items: flex-end;
		justify-content: flex-start;
		padding: var(--space-12);
		background: linear-gradient(to top, var(--color-scrim) 0%, transparent 62%);
		opacity: 0;
		pointer-events: none;
		transition: opacity var(--sf-dur-base) var(--sf-ease);
	}

	/*
	 * Matériau du bouton lecture (issue 263) : un disque accent plein, pas un
	 * tracé clair posé sur l'affiche. Sur une jaquette sombre, un contour blanc
	 * à 78 % disparaissait ; un aplat accent + glyphe `on-accent` tient 3:1 sur
	 * n'importe quelle image, dans les dix thèmes.
	 */
	.card-overlay svg {
		width: var(--control-min);
		height: var(--control-min);
		filter: drop-shadow(0 2px 10px var(--color-scrim));
	}

	.card-overlay svg circle {
		fill: var(--color-accent);
		stroke: none;
	}

	.card-overlay svg path {
		fill: var(--color-on-accent);
		stroke: none;
	}

	.card-shell:hover .card-overlay,
	.card-shell:focus-within .card-overlay,
	.card-link:focus-visible .card-overlay {
		opacity: 1;
	}

	/* Pastille des épisodes non vus (coin opposé aux actions). */
	.badge {
		position: absolute;
		top: var(--space-8);
		left: var(--space-8);
		display: grid;
		place-items: center;
		min-width: var(--space-24);
		height: var(--space-24);
		padding: 0 var(--space-4);
		border-radius: var(--space-12);
		background: var(--color-accent);
		color: var(--color-on-accent);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-bold);
		font-variant-numeric: tabular-nums;
		line-height: 1;
	}

	@media (prefers-reduced-motion: reduce) {
		.card-overlay {
			transition: none;
		}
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

	/*
	 * Progression collée au bord bas de l'affiche (issue 263) : elle ne partage
	 * plus la zone du bouton lecture ni celle des actions, et se lit comme une
	 * jauge de carte plutôt que comme un contrôle.
	 */
	/* Collée au bord bas : elle ne croise jamais le bouton lecture du survol. */
	.progress {
		position: absolute;
		right: 0;
		bottom: 0;
		left: 0;
		z-index: 2;
		width: auto;
		height: var(--space-4);
		overflow: hidden;
		appearance: none;
		border: 0;
		border-radius: 0;
		background: color-mix(in srgb, var(--color-text) 30%, transparent);
	}

	.progress::-webkit-progress-bar {
		background: color-mix(in srgb, var(--color-text) 30%, transparent);
	}

	.progress::-webkit-progress-value {
		border-radius: 999px;
		background: var(--color-accent);
	}

	.progress::-moz-progress-bar {
		border-radius: 999px;
		background: var(--color-accent);
	}

	.played {
		position: absolute;
		right: var(--space-8);
		bottom: var(--space-8);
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
		align-items: center;
		gap: var(--space-4);
		min-height: calc(var(--space-64) + var(--space-8));
		min-width: 0;
		text-align: center;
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
		transition: color var(--sf-dur-fast) var(--sf-ease);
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
		text-align: center;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.card-parent {
		min-height: var(--space-12);
	}

	.card-meta {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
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
			overflow: hidden;
			text-overflow: ellipsis;
			white-space: nowrap;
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
