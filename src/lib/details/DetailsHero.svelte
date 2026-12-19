<script lang="ts">
	/* eslint-disable svelte/no-navigation-without-resolve -- routes hash de la référence (#28) */
	// Couches 1→3 des tokens de la refonte. Importées avec l'écran (et non dans
	// app.css) pour ne pas alourdir le CSS initial : budget mesuré dans docs/perf.md.
	import '#lib/styles/tokens/primitive.css';
	import '#lib/styles/tokens/semantic.css';
	import '#lib/styles/tokens/cinema.css';
	import { onMount, untrack } from 'svelte';

	import type { BaseItemDto, JellyfinApiClient } from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import { getPluginState } from '#lib/plugins/runtime.svelte.js';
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
		userId = null,
		favorite,
		played,
		actionPending,
		trailerId,
		collections = [],
		addedCollectionIds = [],
		addPending = false,
		onToggleFavorite,
		onTogglePlayed,
		onAddToCollection,
		onAddToPlaylist = undefined,
		onEditPlaylist = undefined,
		onDeletePlaylist = undefined,
		onPlay,
		onRead,
		onInstantMix = undefined,
		audioIndex = null,
		subtitleIndex = null,
		overviewExpanded = false,
		onSelectAudio = undefined,
		onSelectSubtitle = undefined,
		onToggleOverview = undefined
	}: {
		item: BaseItemDto;
		client: JellyfinApiClient | null;
		userId?: string | null;
		favorite: boolean;
		played: boolean;
		actionPending: boolean;
		trailerId?: string;
		collections?: readonly BaseItemDto[];
		addedCollectionIds?: readonly string[];
		addPending?: boolean;
		/**
		 * Pistes retenues sur la fiche (`null` = préférences de l'utilisateur).
		 * L'état vit dans `DetailsPage` : il est mémorisé par item pour survivre
		 * à un aller-retour vers le lecteur.
		 */
		audioIndex?: number | null;
		subtitleIndex?: number | null;
		overviewExpanded?: boolean;
		onSelectAudio?: (index: number | null) => void;
		onSelectSubtitle?: (index: number | null) => void;
		onToggleOverview?: () => void;
		onToggleFavorite: () => void;
		onTogglePlayed: () => void;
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
		/**
		 * Audio, album, artiste ou genre : « Mix instantané » remplace la file
		 * audio par `GET /Items/{id}/InstantMix` (parité `btnInstantMix` de la
		 * référence).
		 */
		onInstantMix?: () => void;
	} = $props();

	const i18n = getI18nStore();
	/** Plugins internes actifs pour la rangée d'actions (aucun par défaut). */
	const actionPlugins = $derived(
		getPluginState().plugins.flatMap((plugin) => {
			const component = plugin.slots['details-actions'];
			return component ? [{ id: plugin.id, component }] : [];
		})
	);

	const baseUrl = $derived(client?.baseUrl ?? '');
	const accessToken = $derived(client?.accessToken);
	const backdrop = $derived(detailsBackdrop(item));
	const logo = $derived(detailsLogo(item));

	/*
	 * Affiche (M2) : l'image `Primary` de l'item dans une colonne de gauche à
	 * partir de 1024 px. Le rendu est conditionné à la largeur plutôt que masqué
	 * en CSS : un `<img>` en `display: none` est quand même téléchargé, et
	 * l'audit mobile interdit d'ajouter du poids image sur téléphone. La SPA est
	 * rendue côté client (ADR-0001), donc la bascule ne provoque aucun layout
	 * shift.
	 */
	const poster = $derived(detailsPoster(item));
	const POSTER_WIDTHS = [240, 320, 480, 560] as const;
	const POSTER_SIZES =
		'(min-width: 1920px) 280px, (min-width: 1600px) 260px, (min-width: 1280px) 240px, 220px';
	const posterUrl = $derived(
		poster && baseUrl
			? imageUrlFor(baseUrl, accessToken, poster, { width: 480, height: 720 })
			: null
	);
	const posterSrcset = $derived(
		poster && baseUrl
			? POSTER_WIDTHS.map((width) => {
					const url = imageUrlFor(baseUrl, accessToken, poster, {
						width,
						height: Math.round(width * 1.5)
					});
					return `${url} ${width}w`;
				}).join(', ')
			: null
	);

	const WIDE_QUERY = '(min-width: 1024px)';
	let wide = $state(
		untrack(
			() =>
				typeof window !== 'undefined' &&
				typeof window.matchMedia === 'function' &&
				window.matchMedia(WIDE_QUERY).matches
		)
	);
	$effect(() => {
		if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
		const media = window.matchMedia(WIDE_QUERY);
		const onChange = (event: MediaQueryListEvent): void => {
			wide = event.matches;
		};
		media.addEventListener('change', onChange);
		return () => media.removeEventListener('change', onChange);
	});
	const showPoster = $derived(wide && posterUrl !== null);

	/*
	 * Backdrop plein écran en `srcset` : le navigateur choisit la largeur selon
	 * le viewport et le DPR. L'ancienne fiche demandait 1920×1080 fixe, y compris
	 * sur mobile (poids transféré signalé dans docs/perf.md §5).
	 */
	const BACKDROP_WIDTHS = [640, 960, 1440, 1920] as const;
	const backdropUrl = $derived(
		backdrop && baseUrl
			? imageUrlFor(baseUrl, accessToken, backdrop, { width: 1920, height: 1080 })
			: null
	);
	const backdropSrcset = $derived(
		backdrop && baseUrl
			? BACKDROP_WIDTHS.map((width) => {
					const url = imageUrlFor(baseUrl, accessToken, backdrop, {
						width,
						height: Math.round((width * 9) / 16)
					});
					return `${url} ${width}w`;
				}).join(', ')
			: null
	);
	const logoUrl = $derived(
		logo && baseUrl ? imageUrlFor(baseUrl, accessToken, logo, { width: 480, height: 180 }) : null
	);
	const logoSrcset = $derived(
		logo && baseUrl
			? [320, 480, 640]
					.map((width) => {
						const url = imageUrlFor(baseUrl, accessToken, logo, {
							width,
							height: Math.round((width * 3) / 8)
						});
						return `${url} ${width}w`;
					})
					.join(', ')
			: null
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

	/**
	 * Sur TV, entrer dans une fiche doit poser le focus sur « Lire » : les
	 * flèches partent de l'action principale, pas de `<main>`. Le routeur garde
	 * un focus déjà posé dans `<main>` (garde `main.contains(active)`).
	 */
	let playLink = $state<HTMLAnchorElement | null>(null);
	onMount(() => {
		if (typeof document === 'undefined') return;
		if (!document.documentElement.classList.contains('layout-tv')) return;
		playLink?.focus({ preventScroll: true });
	});

	const overview = $derived(item.Overview ?? '');
	/** Élément du synopsis, mesuré après rendu pour savoir s'il est tronqué. */
	let overviewEl = $state<HTMLParagraphElement | null>(null);
	/**
	 * Le bouton « Afficher plus » ne doit exister que si le texte est réellement
	 * coupé par le clamp (`scrollHeight > clientHeight`). La longueur en
	 * caractères seule était fausse : à 1440 px un texte de 150 caractères tient
	 * sur une ligne et le bouton restait affiché sans effet (audit P2-1).
	 */
	let overviewClamped = $state(false);

	$effect(() => {
		const element = overviewEl;
		if (!element || overviewExpanded) return;

		const measure = (): void => {
			overviewClamped = element.scrollHeight > element.clientHeight + 1;
		};

		measure();
		// Le clamp dépend de la largeur, des polices et des images : on remesure
		// quand la boîte change, jamais sur `overviewExpanded` (déjà sorti plus haut).
		const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
		observer?.observe(element);
		return () => observer?.disconnect();
	});

	function toggleOverview(): void {
		onToggleOverview?.();
	}

	/*
	 * Menu « Plus… » : bouton de divulgation (`aria-expanded` + `aria-controls`)
	 * et panneau monté à l'ouverture. Un `<details>` natif coûtait 0,19 s de LCP
	 * mobile simulé sur un rendu par ailleurs identique (mesuré, 3 runs) ; le
	 * bouton donne le même contrat clavier (Entrée/Espace, Échap, focus rendu au
	 * déclencheur) avec un DOM plus léger.
	 */
	let moreOpen = $state(false);
	let moreEl = $state<HTMLDivElement | null>(null);
	let moreSummary = $state<HTMLElement | null>(null);

	function closeMore(returnFocus = true): void {
		if (!moreOpen) return;
		const active = typeof document === 'undefined' ? null : document.activeElement;
		moreOpen = false;
		if (returnFocus && active instanceof Node && moreEl?.contains(active)) {
			moreSummary?.focus({ preventScroll: true });
		}
	}

	function onMoreKeydown(event: KeyboardEvent): void {
		if (event.key !== 'Escape' || !moreOpen) return;
		event.preventDefault();
		event.stopPropagation();
		closeMore();
	}

	// Ouvert : un pointerdown hors du panneau referme. En capture, pour voir le
	// clic même si un autre gestionnaire l'arrête au passage.
	$effect(() => {
		if (!moreOpen || typeof window === 'undefined') return;
		const onPointerDown = (event: PointerEvent): void => {
			const target = event.target;
			if (target instanceof Node && moreEl?.contains(target)) return;
			closeMore();
		};
		window.addEventListener('pointerdown', onPointerDown, true);
		return () => window.removeEventListener('pointerdown', onPointerDown, true);
	});

	/**
	 * Actions du menu : ce qui n'est pas la lecture ni le favori. Sur une
	 * playlist, le favori n'est plus visible dans la barre (Éditer/Supprimer y
	 * prennent la place) et rejoint le menu.
	 */
	const moreActions = $derived(
		Boolean(
			trailerHrefValue ||
			canMarkPlayed(item) ||
			onInstantMix ||
			onAddToPlaylist ||
			(onAddToCollection && collections.length > 0) ||
			isPlaylist
		)
	);
	const favoriteLabel = $derived(
		favorite ? i18n.t('App.DetailsFavoriteRemove') : i18n.t('App.DetailsFavoriteAdd')
	);

	/**
	 * Initiales d'un nom, pour l'avatar des crédits. `Array.from` découpe par
	 * point de code : un nom non latin garde un glyphe entier.
	 */
	function initials(name: string): string {
		const parts = name.trim().split(/\s+/).filter(Boolean);
		if (parts.length === 0) return '?';
		const first = Array.from(parts[0])[0] ?? '';
		const last = parts.length > 1 ? (Array.from(parts[parts.length - 1])[0] ?? '') : '';
		return `${first}${last}`.toUpperCase();
	}
</script>

<div class="details-stage" data-has-poster={showPoster ? 'true' : 'false'}>
	<header
		class="hero"
		data-testid="details-hero"
		data-has-backdrop={backdropUrl ? 'true' : 'false'}
	>
		{#if backdropUrl}
			<img
				class="backdrop"
				src={backdropUrl}
				srcset={backdropSrcset}
				sizes="100vw"
				alt=""
				width="1920"
				height="1080"
				aria-hidden="true"
				decoding="async"
				fetchpriority="high"
			/>
		{/if}
		<div class="scrim" aria-hidden="true"></div>

		<div class="hero-inner">
			<a class="back-link" href="#/home">{i18n.t('App.DetailsBack')}</a>

			{#if showPoster && posterUrl}
				<!--
					Affiche 2:3 de la colonne de gauche (≥ 1024 px). Décorative : le
					titre (texte ou logo) porte déjà le nom accessible.
				-->
				<div class="poster" data-testid="details-poster">
					<img
						src={posterUrl}
						srcset={posterSrcset}
						sizes={POSTER_SIZES}
						alt=""
						width="480"
						height="720"
						decoding="async"
						fetchpriority="high"
					/>
				</div>
			{/if}

			<div class="hero-content">
				{#if showLogo && logoUrl}
					<img
						class="logo"
						src={logoUrl}
						srcset={logoSrcset}
						sizes="(min-width: 640px) 320px, 80vw"
						alt={item.Name ?? ''}
						width="480"
						height="180"
						decoding="async"
						fetchpriority="low"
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
						<a
							class="action primary"
							href={playHref}
							data-testid="details-play"
							bind:this={playLink}
						>
							{resumable ? i18n.t('ButtonResume') : i18n.t('Play')}
						</a>
					{/if}

					{#if isPlaylist}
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
					{:else}
						<!--
						Secondaire visible : le favori. À 390 px le libellé complet
						(« Ajouter aux favoris ») ne tient pas à côté de « Reprendre » et
						du menu ; le bouton devient une icône de 44 px, dont le nom
						accessible reste le libellé complet.
					-->
						<button
							class="action favorite"
							type="button"
							aria-pressed={favorite}
							aria-label={favoriteLabel}
							disabled={actionPending}
							onclick={onToggleFavorite}
						>
							<span class="action-label">{favoriteLabel}</span>
							<svg class="action-icon" viewBox="0 0 24 24" aria-hidden="true">
								<path
									d="M12 21s-7.5-4.6-9.6-9.2C1 8.6 3 5 6.3 5c2 0 3.3 1.1 4.2 2.4C11.4 6.1 12.7 5 14.7 5 18 5 20 8.6 18.6 11.8 16.5 16.4 12 21 12 21z"
								/>
							</svg>
						</button>
					{/if}

					{#if moreActions}
						<div class="more" bind:this={moreEl} onkeydown={onMoreKeydown}>
							<button
								class="action more-trigger"
								type="button"
								data-testid="details-more"
								bind:this={moreSummary}
								aria-expanded={moreOpen}
								aria-controls={`details-more-panel-${item.Id ?? 'item'}`}
								onclick={() => (moreOpen = !moreOpen)}
							>
								{i18n.t('App.MoreActions')}
							</button>
							{#if moreOpen}
								<!--
								Panneau monté seulement à l'ouverture : rendu en permanence, son
								contenu (collection, playlist) coûtait 0,19 s de LCP mobile sur un
								rendu autrement identique (mesuré).
							-->
								<div
									class="more-panel"
									id={`details-more-panel-${item.Id ?? 'item'}`}
									role="group"
									aria-label={i18n.t('App.DetailsMoreActions')}
									data-testid="details-more-panel"
								>
									{#if trailerHrefValue}
										<a class="menu-action" href={trailerHrefValue} onclick={() => closeMore(false)}>
											{i18n.t('ButtonTrailer')}
										</a>
									{/if}
									{#if isPlaylist}
										<button
											class="menu-action"
											type="button"
											aria-pressed={favorite}
											disabled={actionPending}
											onclick={onToggleFavorite}
										>
											{favoriteLabel}
										</button>
									{/if}
									{#if canMarkPlayed(item)}
										<button
											class="menu-action"
											type="button"
											aria-pressed={played}
											disabled={actionPending}
											onclick={onTogglePlayed}
										>
											{played
												? i18n.t('App.DetailsMarkUnwatched')
												: i18n.t('App.DetailsMarkWatched')}
										</button>
									{/if}
									{#if onInstantMix}
										<button
											class="menu-action"
											type="button"
											data-testid="details-instant-mix"
											onclick={onInstantMix}
										>
											{i18n.t('InstantMix')}
										</button>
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
											class="menu-action"
											type="button"
											data-testid="details-add-to-playlist"
											onclick={() => {
												closeMore(false);
												onAddToPlaylist?.();
											}}
										>
											{i18n.t('AddToPlaylist')}
										</button>
									{/if}
								</div>
							{/if}
						</div>
					{/if}
				</div>

				<!--
				Plugins internes (note 0-10, indicateur Simkl) : hors de la barre,
				leur propre rangée sous le verre. Ils gardent leur rendu et leurs
				testids ; seule leur place change.
			-->
				{#if actionPlugins.length > 0}
					<div class="action-plugins" data-testid="details-action-plugins">
						{#each actionPlugins as plugin (plugin.id)}
							{@const Plugin = plugin.component}
							<Plugin {item} {client} {userId} />
						{/each}
					</div>
				{/if}
			</div>
		</div>
	</header>

	<div class="details-body">
		{#if overview}
			<section class="overview-section" aria-labelledby="details-overview-title">
				<h2 id="details-overview-title" class="section-label">{i18n.t('Overview')}</h2>
				<p
					id="details-overview"
					class="overview"
					class:clamped={!overviewExpanded}
					bind:this={overviewEl}
				>
					{overview}
				</p>
				{#if overviewClamped || overviewExpanded}
					<button
						class="link-button"
						type="button"
						aria-expanded={overviewExpanded}
						aria-controls="details-overview"
						onclick={toggleOverview}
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
							<span class="credit-avatar" aria-hidden="true">{initials(credit.name)}</span>
							<span class="credit-text">
								<span class="credit-role">
									{credit.type === 'Director' ? i18n.t('Director') : i18n.t('Writer')}
								</span>
								<span class="credit-name">{credit.name}</span>
							</span>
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
							<span class="cast-avatar" aria-hidden="true">{initials(person.name)}</span>
							<span class="cast-text">
								<span class="cast-name">{person.name}</span>
								{#if person.role}<span class="cast-role">{person.role}</span>{/if}
							</span>
						</li>
					{/each}
				</ul>
			</section>
		{/if}

		{#if audio.length > 0 || subtitles.length > 0}
			<div class="tracks-block">
				<DetailsTracks
					{audio}
					{subtitles}
					{audioIndex}
					{subtitleIndex}
					{onSelectAudio}
					{onSelectSubtitle}
				/>
			</div>
		{/if}

		{#if chapters.length > 0}
			<div class="chapters-block">
				<DetailsChapters {chapters} itemId={item.Id ?? ''} />
			</div>
		{/if}
	</div>
</div>

<style>
	/*
	 * SALLE DE PROJECTION — plein écran sous l'en-tête : backdrop, scrim, puis
	 * titre + méta + barre d'actions. Aucun `backdrop-filter` hors de cette
	 * barre (jamais sur la zone vidéo, jamais sur les cartes).
	 *
	 * Pont de thème : le hero est sombre par construction. Les composants
	 * descendants (plugins d'actions, note, collection) lisent les tokens cinéma
	 * au lieu de la palette claire. Les `--color-*` globaux ne sont pas touchés :
	 * la surcharge ne vit que dans ce sous-arbre.
	 */
	.hero {
		position: relative;
		isolation: isolate;
		display: flex;
		min-height: clamp(420px, 62vh, 620px);
		overflow: hidden;
		background: var(--sf-scrim-bottom);

		--color-bg: var(--sf-scrim-bottom);
		--color-surface: var(--sf-cinema-surface);
		--color-surface-raised: var(--sf-cinema-surface-raised);
		--color-border: var(--sf-cinema-border);
		--color-text: var(--sf-cinema-text);
		--color-text-muted: var(--sf-cinema-muted);
		--color-accent-text: var(--sf-cinema-accent);
		--color-accent-soft: var(--sf-cinema-accent-soft);
		--color-focus: var(--color-accent);
		--color-focus-halo: var(--sf-scrim-bottom);

		--sf-text: var(--sf-cinema-text);
		--sf-text-muted: var(--sf-cinema-muted);
		--sf-border: var(--sf-cinema-border);
	}

	.backdrop {
		position: absolute;
		inset: 0;
		z-index: -2;
		width: 100%;
		height: 100%;
		object-fit: cover;
		object-position: center 30%;
	}

	/* Deux dégradés : vertical pour le texte, latéral pour la lisibilité desktop. */
	.scrim {
		position: absolute;
		inset: 0;
		z-index: -1;
		background:
			linear-gradient(90deg, var(--sf-scrim-side) 0%, transparent 62%),
			linear-gradient(
				to bottom,
				var(--sf-scrim-top) 0%,
				var(--sf-scrim-soft) 26%,
				var(--sf-scrim-mid) 58%,
				var(--sf-scrim-bottom) 76%,
				var(--sf-scrim-bottom) 100%
			);
	}

	.hero-inner {
		position: relative;
		display: flex;
		flex: 1;
		flex-direction: column;
		justify-content: space-between;
		gap: var(--space-24);
		width: 100%;
		max-width: var(--content-max);
		min-width: 0;
		margin: 0 auto;
		padding: var(--space-16) var(--space-16) var(--space-24);
	}

	/* Contrôle opaque : au-dessus du backdrop, aucune image ne doit traverser. */
	.back-link {
		align-self: flex-start;
		min-height: var(--control-min);
		padding: 0 var(--space-16);
		border: 1px solid var(--sf-glass-border);
		border-radius: var(--radius-sm);
		background: var(--sf-glass-fallback);
		color: var(--sf-cinema-text);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-medium);
		line-height: var(--control-min);
		text-decoration: none;
		transition:
			background-color var(--sf-dur-fast) var(--sf-ease-out),
			border-color var(--sf-dur-fast) var(--sf-ease-out);
	}

	.back-link:hover {
		border-color: var(--sf-cinema-accent);
		background: var(--sf-cinema-surface-raised);
	}

	.hero-content {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		width: 100%;
		max-width: 68ch;
		min-width: 0;
	}

	.logo {
		display: block;
		width: min(62vw, 320px);
		height: auto;
		max-height: 180px;
		margin-bottom: var(--space-8);
		object-fit: contain;
		object-position: left center;
		filter: drop-shadow(0 4px 24px var(--sf-scrim-bottom));
	}

	.title {
		margin: 0;
		color: var(--sf-cinema-text);
		font-size: var(--font-size-32);
		font-weight: var(--font-weight-bold);
		line-height: var(--line-height-tight);
		letter-spacing: -0.02em;
		text-wrap: balance;
		overflow-wrap: anywhere;
		text-shadow: 0 2px 24px var(--sf-scrim-bottom);
	}

	.original-title {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-8);
		margin: var(--space-8) 0 0;
		color: var(--sf-cinema-muted);
		font-size: var(--font-size-14);
	}

	.original-title .label {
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
		color: var(--sf-cinema-accent);
		font-weight: var(--font-weight-medium);
		text-decoration: underline;
		text-underline-offset: 0.2em;
	}

	.parent-link:hover {
		color: var(--sf-cinema-text);
	}

	.episode-code {
		color: var(--sf-cinema-muted);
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
		color: var(--sf-cinema-muted);
		font-size: var(--font-size-14);
		font-variant-numeric: tabular-nums;
	}

	.fact {
		display: inline-flex;
		align-items: center;
		min-height: var(--space-24);
	}

	/* Séparateur typographique, pas une pastille de verre. */
	.fact + .fact::before {
		margin-right: var(--space-8);
		color: var(--sf-cinema-muted);
		content: '·';
	}

	.rating-badge {
		padding: 0 var(--space-8);
		border: 1px solid var(--sf-cinema-border);
		border-radius: var(--radius-sm);
		color: var(--sf-cinema-text);
		font-weight: var(--font-weight-bold);
	}

	.meta-line {
		margin: var(--space-8) 0 0;
		color: var(--sf-cinema-muted);
		font-size: var(--font-size-14);
		overflow-wrap: anywhere;
	}

	.tagline {
		max-width: 60ch;
		margin: var(--space-12) 0 0;
		color: var(--sf-cinema-text);
		font-size: var(--font-size-16);
		font-style: italic;
		text-shadow: 0 2px 16px var(--sf-scrim-bottom);
	}

	/*
	 * Barre d'actions : UNE rangée. L'action primaire domine (plus haute, texte
	 * 16, aplat accent), une secondeaire visible au plus (le favori), et le
	 * reste vit dans le menu « Plus… » — jamais un défilement horizontal.
	 * Le verre reste le seul de l'écran ; le panneau du menu est opaque.
	 */
	/*
	 * Barre d'actions nue : chaque bouton porte sa propre matière.
	 * `position: relative` ancre le panneau « Plus… » en mobile (où `.more`
	 * redevient statique) ; `nowrap` garde une seule rangée à 390 px.
	 */
	.actions {
		position: relative;
		display: flex;
		flex-wrap: nowrap;
		gap: var(--space-8);
		align-items: center;
		width: fit-content;
		max-width: 100%;
		margin-top: var(--space-24);
	}

	.action {
		display: inline-flex;
		flex: 0 0 auto;
		align-items: center;
		justify-content: center;
		gap: var(--space-8);
		min-height: var(--control-min);
		padding: 0 var(--space-24);
		border: 1px solid var(--sf-cinema-border);
		border-radius: var(--radius-md);
		background: var(--sf-cinema-hover);
		background: color-mix(in srgb, var(--sf-cinema-surface) 55%, transparent);
		color: var(--sf-cinema-text);
		font: inherit;
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-bold);
		text-decoration: none;
		white-space: nowrap;
		cursor: pointer;
		transition:
			background-color var(--sf-dur-fast) var(--sf-ease-out),
			border-color var(--sf-dur-fast) var(--sf-ease-out);
	}

	.action:hover:not(:disabled) {
		border-color: var(--sf-cinema-text);
		background: var(--sf-cinema-hover);
	}

	.action:disabled {
		cursor: progress;
		opacity: 0.6;
	}

	/* Action primaire : plus haute, plus grande, aplat accent. */
	.action.primary {
		min-height: calc(var(--control-min) + var(--space-4));
		padding: 0 var(--space-32);
		border-color: transparent;
		background: var(--color-accent);
		color: var(--color-on-accent);
		font-size: var(--font-size-16);
	}

	.action.primary:hover:not(:disabled) {
		border-color: transparent;
		background: var(--color-accent);
		filter: brightness(1.08);
	}

	.action.danger {
		color: var(--sf-cinema-danger);
	}

	.action.danger:hover:not(:disabled) {
		border-color: var(--sf-cinema-danger);
		background: var(--sf-cinema-hover);
	}

	/* Icône du favori : seulement en mobile, où le libellé complet ne tient pas. */
	.action-icon {
		display: none;
		width: var(--space-24);
		height: var(--space-24);
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	.action.favorite[aria-pressed='true'] .action-icon {
		fill: currentColor;
	}

	/* --- Menu « Plus… » (divulgation native) --- */
	.more {
		position: relative;
		flex: 0 0 auto;
	}

	.more-trigger[aria-expanded='true'] {
		border-color: var(--sf-cinema-text);
		background: var(--sf-cinema-hover);
	}

	.more-panel {
		position: absolute;
		right: 0;
		bottom: calc(100% + var(--space-8));
		z-index: 3;
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		width: min(20rem, calc(100vw - var(--space-32)));
		max-height: min(60vh, 420px);
		overflow-y: auto;
		padding: var(--space-8);
		border: 1px solid var(--sf-cinema-border);
		border-radius: var(--radius-md);
		background: var(--sf-cinema-surface-raised);
		color: var(--sf-cinema-text);
		box-shadow: var(--sf-elev-2);
	}

	.menu-action {
		display: flex;
		align-items: center;
		width: 100%;
		min-height: var(--control-min);
		padding: 0 var(--space-12);
		border: 1px solid transparent;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--sf-cinema-text);
		font: inherit;
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-medium);
		text-align: left;
		text-decoration: none;
		cursor: pointer;
	}

	.menu-action:hover:not(:disabled) {
		background: var(--sf-cinema-hover);
	}

	.menu-action:disabled {
		cursor: progress;
		opacity: 0.6;
	}

	/* Rangée des plugins (note 0-10, état Simkl) : visible, hors du verre. */
	.action-plugins {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-12);
		align-items: center;
		margin-top: var(--space-12);
	}

	/* --- Sections sous la salle de projection : surfaces thémées, pas de verre. --- */
	/*
	 * Enveloppe de la fiche (hero + corps). Elle ne porte aucune mise en page
	 * avant 1024 px : mobile et tablette gardent exactement le rendu compact.
	 */
	.details-stage {
		width: 100%;
		min-width: 0;
	}

	.details-body {
		display: flex;
		flex-direction: column;
		width: 100%;
		max-width: var(--content-max);
		min-width: 0;
		margin: 0 auto;
		padding: var(--space-32) var(--space-16) 0;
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

	.overview-section:first-child,
	.people-section:first-child {
		margin-top: 0;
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

	/* Grille régulière : une colonne garde la même hauteur quel que soit le nom. */
	.credit-list,
	.cast-list {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 240px), 1fr));
		gap: var(--space-8);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.credit,
	.cast {
		display: flex;
		align-items: center;
		gap: var(--space-12);
		min-width: 0;
		padding: var(--space-8) var(--space-12);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
		background: color-mix(in srgb, var(--color-surface) 55%, transparent);
	}

	.credit-avatar,
	.cast-avatar {
		display: grid;
		place-items: center;
		width: var(--space-32);
		height: var(--space-32);
		flex: none;
		border: 1px solid var(--color-border);
		border-radius: 50%;
		background: var(--color-accent-soft);
		color: var(--color-text);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-bold);
		line-height: 1;
	}

	.credit-text,
	.cast-text {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}

	.credit-role,
	.cast-role {
		overflow: hidden;
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.credit-name,
	.cast-name {
		display: -webkit-box;
		overflow: hidden;
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-medium);
		line-height: var(--line-height-tight);
		overflow-wrap: anywhere;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
	}

	.tracks-block,
	.chapters-block {
		margin-top: var(--space-24);
	}

	/* --- Paliers --------------------------------------------------------- */

	@media (max-width: 639px) {
		/* Une seule rangée : primaire + favori (icône) + « Plus… ». Aucun
		   défilement horizontal, donc aucun contrôle hors d'atteinte. */
		.actions {
			width: 100%;
			gap: var(--space-8);
		}

		.action {
			padding: 0 var(--space-12);
		}

		.action.primary {
			padding: 0 var(--space-16);
		}

		.action-label {
			display: none;
		}

		.action-icon {
			display: block;
		}

		.action.favorite {
			width: var(--control-min);
			padding: 0;
		}

		/* Panneau ancré à la barre, pas au bouton : à 390 px une largeur calée
		   sur la droite de « Plus… » sortait par la gauche du hero. */
		.more {
			position: static;
		}

		.more-panel {
			right: 0;
			left: auto;
			width: min(20rem, 100%);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.action {
			transition: none;
		}
	}

	@media (min-width: 640px) {
		.hero {
			min-height: clamp(460px, 64vh, 700px);
		}

		.hero-inner {
			gap: var(--space-32);
			padding-right: var(--space-24);
			padding-left: var(--space-24);
		}

		.logo {
			width: min(48vw, 400px);
		}

		.title {
			font-size: var(--font-size-40);
		}

		.details-body {
			padding-right: var(--space-24);
			padding-left: var(--space-24);
		}
	}

	/*
	 * DEUX COLONNES (M2) : à partir de 1024 px, l'affiche 2:3 ouvre une colonne
	 * à gauche et le bloc meta (titre, faits, genres, actions) vit dans un
	 * panneau à droite. Le corps de fiche (synopsis, casting, pistes, chapitres)
	 * reprend la même colonne sous le hero : la fiche cesse de laisser ~70 % de
	 * la largeur vide sur grand écran. Le backdrop reste plein bord derrière, et
	 * le hero se termine avec son contenu (plus de min-height plein écran).
	 */
	@media (min-width: 1024px) {
		.details-stage {
			--poster-w: 220px;
			--poster-gap: var(--space-32);
		}

		/* Item sans image `Primary` : la colonne meta prend toute la largeur. */
		.details-stage[data-has-poster='false'] {
			--poster-w: 0px;
			--poster-gap: 0px;
		}

		.hero {
			min-height: clamp(360px, 44vh, 520px);
		}

		.hero-inner {
			display: grid;
			grid-template-columns: var(--poster-w) minmax(0, 1fr);
			grid-template-rows: auto auto;
			align-content: end;
			column-gap: var(--poster-gap);
			row-gap: var(--space-24);
			padding: var(--space-24) var(--space-32) var(--space-48);
		}

		.back-link {
			grid-column: 1 / -1;
			grid-row: 1;
			justify-self: start;
		}

		.poster {
			grid-column: 1;
			grid-row: 2;
			align-self: end;
			width: 100%;
			aspect-ratio: 2 / 3;
			overflow: hidden;
			border: 1px solid var(--sf-cinema-border);
			border-radius: var(--radius-md);
			background: var(--sf-cinema-surface);
			box-shadow: var(--sf-elev-2);
		}

		.poster img {
			display: block;
			width: 100%;
			height: 100%;
			object-fit: cover;
		}

		.hero-content {
			position: relative;
			isolation: isolate;
			grid-column: 2;
			grid-row: 2;
			align-self: end;
			max-width: min(100%, 1200px);
		}

		/* Le bloc meta vit directement sur le dégradé : aucun encadré rigide. */

		/* Le corps reprend le bord gauche et la largeur du bloc meta. */
		.details-body {
			padding-left: calc(var(--space-32) + var(--poster-w) + var(--poster-gap));
			padding-right: var(--space-32);
		}

		.overview-section,
		.people-section,
		.tracks-block,
		.chapters-block {
			max-width: 1200px;
		}

		.logo {
			width: min(36vw, 460px);
			max-height: 220px;
		}
	}

	@media (min-width: 1280px) {
		.details-stage {
			--poster-w: 240px;
		}
	}

	@media (min-width: 1600px) {
		.details-stage {
			--poster-w: 260px;
			--poster-gap: var(--space-48);
		}
	}

	@media (min-width: 1920px) {
		.details-stage {
			--poster-w: 280px;
		}

		.hero {
			min-height: clamp(420px, 46vh, 600px);
		}

		.hero-content {
			max-width: min(100%, 1200px);
		}

		.action,
		.back-link,
		.menu-action {
			min-height: var(--control-tv);
			font-size: var(--font-size-16);
			line-height: var(--control-tv);
		}

		.action,
		.more-trigger {
			padding: 0 var(--space-24);
		}

		.action.primary {
			min-height: calc(var(--control-tv) + var(--space-8));
		}

		.menu-action {
			padding: 0 var(--space-16);
		}

		.title {
			font-size: var(--font-size-40);
		}
	}
</style>
