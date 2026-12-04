<script lang="ts">
	/* eslint-disable svelte/no-navigation-without-resolve -- routes hash de la référence (#28) */
	import type { BaseItemDto, JellyfinApiClient } from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import { imageUrlFor } from '#lib/ui/media-card/image.js';

	import CollectionMenu from './CollectionMenu.svelte';
	import DetailsChapters from './DetailsChapters.svelte';
	import DetailsTracks from './DetailsTracks.svelte';
	import {
		audioStreams,
		canMarkPlayed,
		crewCredits,
		detailsBackdrop,
		detailsKind,
		detailsLogo,
		detailsPoster,
		episodeCode,
		isResumable,
		mediaChapters,
		playbackHref,
		subtitleStreams,
		topCast,
		trailerHref
	} from './model.js';

	let {
		item,
		client,
		favorite,
		played,
		likes = null,
		actionPending,
		trailerId,
		collections = [],
		addedCollectionIds = [],
		addPending = false,
		onToggleFavorite,
		onTogglePlayed,
		onToggleRating = undefined,
		onAddToCollection,
		onAddToPlaylist = undefined,
		onEditPlaylist = undefined,
		onDeletePlaylist = undefined,
		onPlay,
		onRead
	}: {
		item: BaseItemDto;
		client: JellyfinApiClient | null;
		favorite: boolean;
		played: boolean;
		/** Note utilisateur : true = j'aime, false = je n'aime pas, null = aucune. */
		likes?: boolean | null;
		actionPending: boolean;
		trailerId?: string;
		collections?: readonly BaseItemDto[];
		addedCollectionIds?: readonly string[];
		addPending?: boolean;
		onToggleFavorite: () => void;
		onTogglePlayed: () => void;
		onToggleRating?: (likes: boolean) => void;
		onAddToCollection?: (collectionId: string) => void;
		/** Média isolé : ouvre le dialogue « Ajouter à une liste de lecture ». */
		onAddToPlaylist?: () => void;
		/** Playlist modifiable : renommage et visibilité. */
		onEditPlaylist?: () => void;
		/** Playlist supprimable (`CanDelete` côté serveur). */
		onDeletePlaylist?: () => void;
		/** Playlist : « Lire » démarre la file locale au lieu d'ouvrir le lecteur. */
		onPlay?: () => void;
		/** Livre : « Lire » ouvre le lecteur EPUB au lieu du lecteur vidéo. */
		onRead?: () => void;
	} = $props();

	const i18n = getI18nStore();

	const baseUrl = $derived(client?.baseUrl ?? '');
	const accessToken = $derived(client?.accessToken);
	const poster = $derived(detailsPoster(item));
	const backdrop = $derived(detailsBackdrop(item));
	const logo = $derived(detailsLogo(item));
	const posterUrl = $derived(
		poster && baseUrl
			? imageUrlFor(baseUrl, accessToken, poster, { width: 400, height: 600 })
			: null
	);
	const backdropUrl = $derived(
		backdrop && baseUrl
			? imageUrlFor(baseUrl, accessToken, backdrop, { width: 1920, height: 1080 })
			: null
	);
	const logoUrl = $derived(
		logo && baseUrl ? imageUrlFor(baseUrl, accessToken, logo, { width: 480, height: 180 }) : null
	);
	// Un logo absent côté serveur ne doit pas laisser une image cassée : le titre prend le relais.
	let logoFailed = $state(false);
	const showLogo = $derived(logoUrl !== null && !logoFailed);

	const resumable = $derived(isResumable(item));
	const isPlaylist = $derived(detailsKind(item) === 'playlist');
	const isBook = $derived(detailsKind(item) === 'book');
	const playHref = $derived(playbackHref(item));
	const trailerHrefValue = $derived(trailerId ? trailerHref(trailerId) : null);
	const cast = $derived(topCast(item));
	const crew = $derived(crewCredits(item));
	const audio = $derived(audioStreams(item));
	const subtitles = $derived(subtitleStreams(item));
	const chapters = $derived(mediaChapters(item));
	const code = $derived(episodeCode(item));

	const year = $derived(item.ProductionYear ?? null);
	const runtimeMinutes = $derived(
		item.RunTimeTicks ? Math.round(item.RunTimeTicks / 600_000_000) : null
	);
	const officialRating = $derived(item.OfficialRating ?? null);
	const communityRating = $derived(
		typeof item.CommunityRating === 'number' ? item.CommunityRating : null
	);
	const genres = $derived((item.Genres ?? []).filter(Boolean));
	const studios = $derived((item.Studios ?? []).map((studio) => studio.Name).filter(Boolean));
	const originalTitle = $derived(
		item.OriginalTitle && item.OriginalTitle !== item.Name ? item.OriginalTitle : null
	);

	const parentLink = $derived.by(() => {
		if (item.Type === 'Episode' || item.Type === 'Season') {
			return item.SeriesId && item.SeriesName
				? { href: `#/details?id=${encodeURIComponent(item.SeriesId)}`, label: item.SeriesName }
				: null;
		}

		if (item.Type === 'Audio' && item.AlbumId && item.Album) {
			return { href: `#/details?id=${encodeURIComponent(item.AlbumId)}`, label: item.Album };
		}

		return null;
	});

	let overviewExpanded = $state(false);
	const overview = $derived(item.Overview ?? '');
	const overviewLong = $derived(overview.length > 320);
</script>

<header class="hero" data-testid="details-hero">
	{#if backdropUrl}
		<img class="backdrop" src={backdropUrl} alt="" width="1920" height="1080" aria-hidden="true" />
		<span class="backdrop-scrim" aria-hidden="true"></span>
	{/if}

	<div class="hero-inner">
		<a class="back-link" href="#/home">{i18n.t('App.DetailsBack')}</a>

		<div class="hero-main">
			{#if posterUrl}
				<div class="poster-frame">
					<img class="poster" src={posterUrl} alt="" width="400" height="600" />
				</div>
			{/if}

			<div class="info">
				{#if showLogo && logoUrl}
					<img
						class="logo"
						src={logoUrl}
						alt={item.Name ?? ''}
						width="480"
						height="180"
						onerror={() => (logoFailed = true)}
					/>
					<h1 class="visually-hidden">{item.Name}</h1>
				{:else}
					<h1 class="title">{item.Name}</h1>
				{/if}

				{#if originalTitle}
					<p class="original-title">
						<span class="label">{i18n.t('App.DetailsOriginalTitle')}</span>
						<span>{originalTitle}</span>
					</p>
				{/if}

				{#if parentLink}
					<p class="parent-line">
						<a class="parent-link" href={parentLink.href}>{parentLink.label}</a>
						{#if code}<span class="episode-code">{code}</span>{/if}
					</p>
				{:else if code}
					<p class="parent-line"><span class="episode-code">{code}</span></p>
				{/if}

				<ul class="fact-list">
					{#if year}<li class="fact">{year}</li>{/if}
					{#if runtimeMinutes}
						<li class="fact">{i18n.t('App.DetailsRuntime', [runtimeMinutes])}</li>
					{/if}
					{#if officialRating}<li class="fact rating-badge">{officialRating}</li>{/if}
					{#if communityRating !== null}
						<li class="fact">{i18n.t('App.DetailsRating', [communityRating.toFixed(1)])}</li>
					{/if}
				</ul>

				{#if genres.length > 0}
					<p class="meta-line genres">{genres.join(' · ')}</p>
				{/if}
				{#if studios.length > 0}
					<p class="meta-line studios">{studios.join(' · ')}</p>
				{/if}

				{#if item.Taglines?.length}
					<p class="tagline">{item.Taglines[0]}</p>
				{/if}

				<div class="actions" role="group" aria-label={i18n.t('App.DetailsActions')}>
					{#if isBook}
						<button class="action primary" type="button" onclick={() => onRead?.()}>
							{i18n.t('Play')}
						</button>
					{:else if isPlaylist}
						<button class="action primary" type="button" onclick={() => onPlay?.()}>
							{i18n.t('Play')}
						</button>
					{:else}
						<a class="action primary" href={playHref}>
							{resumable ? i18n.t('ButtonResume') : i18n.t('Play')}
						</a>
					{/if}
					{#if trailerHrefValue}
						<a class="action" href={trailerHrefValue}>{i18n.t('ButtonTrailer')}</a>
					{/if}
					<button
						class="action"
						type="button"
						aria-pressed={favorite}
						disabled={actionPending}
						onclick={onToggleFavorite}
					>
						{favorite ? i18n.t('App.DetailsFavoriteRemove') : i18n.t('App.DetailsFavoriteAdd')}
					</button>
					{#if canMarkPlayed(item)}
						<button
							class="action"
							type="button"
							aria-pressed={played}
							disabled={actionPending}
							onclick={onTogglePlayed}
						>
							{played ? i18n.t('App.DetailsMarkUnwatched') : i18n.t('App.DetailsMarkWatched')}
						</button>
					{/if}
					{#if onToggleRating}
						<!-- Note Jellyfin : like/dislike (l’API ne connaît pas de 1–10). -->
						<div class="rating-actions" role="group" aria-label={i18n.t('App.UserRating')}>
							<button
								class="action rating"
								class:active={likes === true}
								type="button"
								aria-pressed={likes === true}
								disabled={actionPending}
								onclick={() => onToggleRating(true)}
							>
								{i18n.t('App.UserLike')}
							</button>
							<button
								class="action rating"
								class:active={likes === false}
								type="button"
								aria-pressed={likes === false}
								disabled={actionPending}
								onclick={() => onToggleRating(false)}
							>
								{i18n.t('App.UserDislike')}
							</button>
						</div>
					{/if}
					{#if onAddToCollection && collections.length > 0}
						<CollectionMenu
							{collections}
							addedIds={addedCollectionIds}
							pending={addPending}
							onAdd={onAddToCollection}
						/>
					{/if}
					{#if onAddToPlaylist}
						<button
							class="action"
							type="button"
							data-testid="details-add-to-playlist"
							onclick={onAddToPlaylist}
						>
							{i18n.t('AddToPlaylist')}
						</button>
					{/if}
					{#if onEditPlaylist}
						<button
							class="action"
							type="button"
							data-testid="details-edit-playlist"
							disabled={actionPending}
							onclick={onEditPlaylist}
						>
							{i18n.t('Edit')}
						</button>
					{/if}
					{#if onDeletePlaylist}
						<button
							class="action danger"
							type="button"
							data-testid="details-delete-playlist"
							disabled={actionPending}
							onclick={onDeletePlaylist}
						>
							{i18n.t('Delete')}
						</button>
					{/if}
				</div>

				{#if overview}
					<section class="overview-section" aria-labelledby="details-overview-title">
						<h2 id="details-overview-title" class="section-label">{i18n.t('Overview')}</h2>
						<p class="overview" class:clamped={overviewLong && !overviewExpanded}>{overview}</p>
						{#if overviewLong}
							<button
								class="link-button"
								type="button"
								onclick={() => (overviewExpanded = !overviewExpanded)}
							>
								{overviewExpanded ? i18n.t('ShowLess') : i18n.t('ShowMore')}
							</button>
						{/if}
					</section>
				{/if}

				{#if crew.length > 0}
					<section class="people-section" aria-labelledby="details-crew-title">
						<h2 id="details-crew-title" class="section-label">{i18n.t('App.DetailsCrew')}</h2>
						<ul class="credit-list">
							{#each crew as credit, index (credit.name + index)}
								<li class="credit">
									<span class="credit-role">
										{credit.type === 'Director' ? i18n.t('Director') : i18n.t('Writer')}
									</span>
									<span class="credit-name">{credit.name}</span>
								</li>
							{/each}
						</ul>
					</section>
				{/if}

				{#if cast.length > 0}
					<section class="people-section" aria-labelledby="details-cast-title">
						<h2 id="details-cast-title" class="section-label">{i18n.t('App.DetailsCast')}</h2>
						<ul class="cast-list">
							{#each cast as person, index (person.name + index)}
								<li class="cast">
									<span class="cast-name">{person.name}</span>
									{#if person.role}<span class="cast-role">{person.role}</span>{/if}
								</li>
							{/each}
						</ul>
					</section>
				{/if}

				{#if audio.length > 0 || subtitles.length > 0}
					<div class="tracks-block">
						<DetailsTracks {audio} {subtitles} />
					</div>
				{/if}

				{#if chapters.length > 0}
					<div class="chapters-block">
						<DetailsChapters {chapters} itemId={item.Id ?? ''} />
					</div>
				{/if}
			</div>
		</div>
	</div>
</header>

<style>
	.hero {
		position: relative;
		overflow: hidden;
		background: var(--color-bg);
		border-bottom: 1px solid var(--color-border);
	}

	/*
	 * Le header sticky est opaque ; le backdrop commence 80 px plus bas, sous la
	 * barre « Retour », pour ne jamais laisser passer l'affiche derrière la nav.
	 * Flou + opacité faible + voile qui devient solide à 60 % : le texte garde
	 * un contraste ≥ 4,5:1 sur les thèmes clair et sombre.
	 */
	.backdrop {
		position: absolute;
		top: calc(var(--space-64) + var(--space-16));
		left: 0;
		width: 100%;
		height: calc(100% - var(--space-64) - var(--space-16));
		object-fit: cover;
		opacity: 0.2;
		filter: blur(10px);
		transform: scale(1.06);
		transform-origin: center top;
		mask-image: linear-gradient(to bottom, transparent 0, var(--color-text) var(--space-32));
	}

	.backdrop-scrim {
		position: absolute;
		inset: 0;
		background: linear-gradient(
			to bottom,
			color-mix(in srgb, var(--color-bg) 55%, transparent) 0%,
			var(--color-bg) 60%,
			var(--color-bg) 100%
		);
	}

	.hero-inner {
		position: relative;
		display: flex;
		flex-direction: column;
		gap: var(--space-16);
		width: 100%;
		max-width: var(--content-max);
		margin: 0 auto;
		padding: var(--space-16) var(--space-16) var(--space-32);
	}

	.back-link {
		align-self: flex-start;
		min-height: var(--control-min);
		padding: 0 var(--space-12);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-medium);
		line-height: var(--control-min);
		text-decoration: none;
	}

	.back-link:hover {
		border-color: var(--color-accent);
		background: var(--color-surface-raised);
	}

	.hero-main {
		display: grid;
		grid-template-columns: 1fr;
		gap: var(--space-24);
		align-items: start;
	}

	.poster-frame {
		display: none;
		width: 100%;
		max-width: 220px;
		aspect-ratio: 2 / 3;
		overflow: hidden;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
		box-shadow: var(--shadow-card);
	}

	.poster {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.info {
		min-width: 0;
	}

	.logo {
		display: block;
		width: min(100%, 320px);
		height: auto;
		margin-bottom: var(--space-8);
		object-fit: contain;
		object-position: left center;
	}

	.title {
		margin: 0;
		font-size: var(--font-size-32);
		line-height: var(--line-height-tight);
		letter-spacing: -0.02em;
		text-wrap: balance;
		overflow-wrap: anywhere;
	}

	.original-title {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-8);
		margin: var(--space-4) 0 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
	}

	.original-title .label {
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-bold);
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}

	.parent-line {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-8);
		align-items: baseline;
		margin: var(--space-8) 0 0;
		font-size: var(--font-size-16);
	}

	.parent-link {
		color: var(--color-accent-text);
		text-decoration: none;
	}

	.parent-link:hover {
		text-decoration: underline;
	}

	.episode-code {
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
		font-variant-numeric: tabular-nums;
	}

	.fact-list {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-8);
		align-items: center;
		margin: var(--space-12) 0 0;
		padding: 0;
		list-style: none;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
		font-variant-numeric: tabular-nums;
	}

	.fact {
		display: inline-flex;
		align-items: center;
		min-height: var(--space-24);
		padding: 0 var(--space-8);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
	}

	.rating-badge {
		border-color: var(--color-accent);
		color: var(--color-text);
		font-weight: var(--font-weight-bold);
	}

	.meta-line {
		margin: var(--space-8) 0 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
		overflow-wrap: anywhere;
	}

	.tagline {
		margin: var(--space-16) 0 0;
		color: var(--color-text);
		font-size: var(--font-size-16);
		font-style: italic;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-8);
		margin-top: var(--space-16);
	}

	.action {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-height: var(--control-min);
		padding: 0 var(--space-24);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font: inherit;
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-bold);
		text-decoration: none;
		cursor: pointer;
	}

	.action:hover:not(:disabled) {
		border-color: var(--color-accent);
		background: var(--color-surface-raised);
	}

	.action:disabled {
		cursor: progress;
		opacity: 0.6;
	}

	.action.primary {
		border-color: var(--color-accent);
		background: var(--color-accent);
		color: var(--color-on-accent);
	}

	.action.danger {
		border-color: var(--color-accent);
		color: var(--color-accent-text);
	}

	.rating-actions {
		display: inline-flex;
		gap: var(--space-4);
	}

	.action.active {
		border-color: var(--color-accent);
		background: var(--color-accent-soft);
		color: var(--color-text);
	}

	.action.primary:hover {
		background: var(--color-accent-soft);
		color: var(--color-text);
	}

	.section-label {
		margin: 0 0 var(--space-8);
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-bold);
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}

	.overview-section,
	.people-section {
		margin-top: var(--space-24);
	}

	.overview {
		max-width: 75ch;
		margin: 0;
		font-size: var(--font-size-16);
		line-height: var(--line-height-body);
		overflow-wrap: anywhere;
	}

	.overview.clamped {
		display: -webkit-box;
		overflow: hidden;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 5;
		line-clamp: 5;
	}

	.link-button {
		min-height: var(--control-min);
		margin-top: var(--space-4);
		padding: 0;
		border: 0;
		background: none;
		color: var(--color-accent-text);
		font: inherit;
		font-size: var(--font-size-14);
		cursor: pointer;
	}

	.link-button:hover {
		text-decoration: underline;
	}

	.credit-list,
	.cast-list {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-8);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.credit,
	.cast {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		min-width: 0;
		padding: var(--space-8) var(--space-12);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
	}

	.credit-role,
	.cast-role {
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
	}

	.credit-name,
	.cast-name {
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-medium);
		overflow-wrap: anywhere;
	}

	@media (max-width: 639px) {
		/* Mobile : pas de backdrop, la lisibilité prime sur l'effet. */
		.backdrop,
		.backdrop-scrim {
			display: none;
		}
	}

	@media (min-width: 640px) {
		.hero-inner {
			padding-right: var(--space-24);
			padding-left: var(--space-24);
		}

		.hero-main {
			grid-template-columns: minmax(140px, 220px) 1fr;
		}

		.poster-frame {
			display: block;
		}

		.title {
			font-size: var(--font-size-40);
		}
	}

	@media (min-width: 1024px) {
		.hero-inner {
			padding-right: var(--space-32);
			padding-left: var(--space-32);
		}

		.hero-main {
			grid-template-columns: minmax(180px, 260px) 1fr;
		}
	}

	@media (min-width: 1920px) {
		.action,
		.back-link {
			min-height: var(--control-tv);
			font-size: var(--font-size-16);
			line-height: var(--control-tv);
		}

		.title {
			font-size: var(--font-size-40);
		}
	}
</style>
