<script lang="ts">
	/* eslint-disable svelte/no-navigation-without-resolve -- route hash de la référence (#28) */
	// Couches 1→3 des tokens cinéma, importées avec l'écran (jamais dans le CSS
	// initial) : budget mesuré dans docs/perf.md.
	import '#lib/styles/tokens/primitive.css';
	import '#lib/styles/tokens/semantic.css';
	import '#lib/styles/tokens/cinema.css';

	import type { BaseItemDto, JellyfinApiClient } from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import { imageUrlFor, type CardImage } from '#lib/ui/media-card/image.js';

	/*
	 * Sélection d'image et lien de lecture : mêmes règles que la fiche détail,
	 * mais locales au billboard. Importer `details/model.ts` ferait entrer tout
	 * le modèle détail dans le chunk partagé de toutes les routes (~12 Ko gzip
	 * mesurés) alors que le billboard n'en utilise que ces quatre règles.
	 */
	function backdropOf(item: BaseItemDto): CardImage | null {
		const tag = item.BackdropImageTags?.[0];
		if (item.Id && tag) return { id: item.Id, type: 'Backdrop', tag };

		const parentTag = item.ParentBackdropImageTags?.[0];
		if (item.ParentBackdropItemId && parentTag) {
			return { id: item.ParentBackdropItemId, type: 'Backdrop', tag: parentTag };
		}

		if (item.Id && item.ImageTags?.Primary) {
			return { id: item.Id, type: 'Primary', tag: item.ImageTags.Primary };
		}

		return null;
	}

	function logoOf(item: BaseItemDto): CardImage | null {
		if (item.Id && item.ImageTags?.Logo) {
			return { id: item.Id, type: 'Logo', tag: item.ImageTags.Logo };
		}

		if (item.ParentLogoItemId && item.ParentLogoImageTag) {
			return { id: item.ParentLogoItemId, type: 'Logo', tag: item.ParentLogoImageTag };
		}

		return null;
	}

	function playHrefOf(item: BaseItemDto): string {
		const id = encodeURIComponent(item.Id ?? '');
		const start = item.UserData?.PlaybackPositionTicks ?? 0;
		return start > 0 ? `#/video?id=${id}&startPositionTicks=${start}` : `#/video?id=${id}`;
	}

	/**
	 * Billboard de l'accueil : l'item mis en avant (première reprise, sinon
	 * dernier film ajouté) occupe la première affiche, comme le hero de la fiche
	 * détail. Un seul item, donc **une seule image de fond** : le `srcset` monte
	 * jusqu'à 1920 w puis s'arrête.
	 */
	let {
		item,
		client
	}: {
		item: BaseItemDto;
		client: JellyfinApiClient | null;
	} = $props();

	const i18n = getI18nStore();

	const backdrop = $derived(backdropOf(item));
	const logo = $derived(logoOf(item));
	const baseUrl = $derived(client?.baseUrl ?? '');
	const accessToken = $derived(client?.accessToken);

	const BACKDROP_WIDTHS = [960, 1440, 1920] as const;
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
			? [320, 480]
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

	// Une image absente ou en échec ne laisse jamais une boîte cassée : le titre
	// visible (ou le dégradé de scrim) prend le relais.
	let logoFailed = $state(false);
	let backdropFailed = $state(false);
	const showLogo = $derived(logoUrl !== null && !logoFailed);
	const showBackdrop = $derived(backdropUrl !== null && !backdropFailed);

	const overview = $derived((item.Overview ?? '').trim());
	const resumable = $derived((item.UserData?.PlaybackPositionTicks ?? 0) > 0);
	const playHref = $derived(playHrefOf(item));
	const detailsHref = $derived(`#/details?id=${encodeURIComponent(item.Id ?? '')}`);

	const year = $derived(item.ProductionYear ?? null);
	const runtimeMinutes = $derived(
		item.RunTimeTicks ? Math.round(item.RunTimeTicks / 600_000_000) : null
	);
	const officialRating = $derived(item.OfficialRating ?? null);
	const genres = $derived((item.Genres ?? []).filter(Boolean).slice(0, 3));
	const eyebrow = $derived(genres.length > 0 ? genres.join(' · ') : i18n.t('App.FeaturedMedia'));
</script>

<section class="billboard" data-testid="home-billboard" aria-labelledby="home-billboard-title">
	{#if showBackdrop && backdropUrl}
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
			onerror={() => (backdropFailed = true)}
		/>
	{/if}
	<div class="scrim" aria-hidden="true"></div>

	<div class="billboard-inner">
		<div class="billboard-content">
			<p class="eyebrow">{eyebrow}</p>

			{#if showLogo && logoUrl}
				<img
					class="logo"
					src={logoUrl}
					srcset={logoSrcset}
					sizes="(min-width: 1024px) 440px, 70vw"
					alt={item.Name ?? ''}
					width="480"
					height="180"
					decoding="async"
					fetchpriority="low"
					onerror={() => (logoFailed = true)}
				/>
				<h2 id="home-billboard-title" class="visually-hidden">{item.Name}</h2>
			{:else}
				<h2 id="home-billboard-title" class="title">{item.Name}</h2>
			{/if}

			<ul class="facts">
				{#if year}<li>{year}</li>{/if}
				{#if runtimeMinutes}
					<li>{i18n.t('App.DetailsRuntime', [runtimeMinutes])}</li>
				{/if}
				{#if officialRating}<li class="rating">{officialRating}</li>{/if}
			</ul>

			{#if overview}
				<p class="overview">{overview}</p>
			{/if}

			<div class="actions">
				<a class="action primary" href={playHref} data-testid="billboard-play">
					{resumable ? i18n.t('ButtonResume') : i18n.t('Play')}
				</a>
				<a class="action" href={detailsHref} data-testid="billboard-details">
					{i18n.t('App.MoreInfo')}
				</a>
			</div>
		</div>
	</div>
</section>

<style>
	/*
	 * Billboard : plein écran sous le bandeau, backdrop + scrim + texte. Le pont
	 * de tokens cinéma est local à ce sous-arbre (les rangées restent thémées).
	 * Aucun verre sur les cartes : ici, seulement le scrim de lisibilité.
	 */
	.billboard {
		position: relative;
		isolation: isolate;
		display: flex;
		width: 100%;
		min-height: clamp(440px, 66vh, 760px);
		overflow: hidden;
		background: var(--sf-scrim-bottom);

		--color-bg: var(--sf-scrim-bottom);
		--color-surface: var(--sf-cinema-surface);
		--color-surface-raised: var(--sf-cinema-surface-raised);
		--color-border: var(--sf-cinema-border);
		--color-text: var(--sf-cinema-text);
		--color-text-muted: var(--sf-cinema-muted);
		--color-accent-text: var(--sf-cinema-accent);
		--color-focus: var(--sf-cinema-focus);
		--color-focus-halo: var(--sf-scrim-bottom);
	}

	.backdrop {
		position: absolute;
		inset: 0;
		z-index: -2;
		width: 100%;
		height: 100%;
		object-fit: cover;
		object-position: center 28%;
		animation: sf-kenburns 26s var(--sf-ease-out) infinite alternate;
	}

	.scrim {
		position: absolute;
		inset: 0;
		z-index: -1;
		background:
			radial-gradient(
				55% 70% at 86% 12%,
				color-mix(in srgb, var(--sf-aurora-violet) 26%, transparent),
				transparent 72%
			),
			radial-gradient(
				45% 60% at 10% 26%,
				color-mix(in srgb, var(--sf-aurora-coral) 20%, transparent),
				transparent 70%
			),
			linear-gradient(90deg, var(--sf-scrim-side) 0%, transparent 68%),
			linear-gradient(
				to bottom,
				var(--sf-scrim-top) 0%,
				var(--sf-scrim-soft) 24%,
				var(--sf-scrim-mid) 56%,
				var(--sf-scrim-bottom) 84%,
				var(--sf-scrim-bottom) 100%
			);
	}

	.billboard-inner {
		display: flex;
		align-items: flex-end;
		width: 100%;
		max-width: var(--content-max);
		min-width: 0;
		margin: 0 auto;
		padding: var(--space-64) var(--content-gutter) var(--space-48);
	}

	.billboard-content {
		/* Texte borné : sur 2560 l'œil ne parcourt pas une ligne de 2000 px. */
		width: 100%;
		max-width: 60ch;
		min-width: 0;
		animation: sf-rise var(--sf-dur-slow) var(--sf-ease-out) both;
	}

	.eyebrow {
		display: inline-flex;
		align-items: center;
		gap: var(--space-8);
		margin: 0 0 var(--space-12);
		padding: var(--space-4) var(--space-12);
		border: 1px solid var(--sf-cinema-border);
		border-radius: var(--sf-radius-pill);
		background: color-mix(in srgb, var(--sf-cinema-surface) 66%, transparent);
		color: var(--sf-cinema-text);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-bold);
		letter-spacing: 0.14em;
		text-transform: uppercase;
		backdrop-filter: blur(12px);
	}

	.eyebrow::before {
		width: var(--space-8);
		height: var(--space-8);
		border-radius: 50%;
		background: var(--sf-aurora-gradient);
		box-shadow: 0 0 14px var(--sf-aurora-coral);
		content: '';
	}

	.logo {
		display: block;
		width: min(70vw, 440px);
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
		font-family: var(--sf-font-display);
		font-size: clamp(var(--font-size-32), 7vw, calc(var(--font-size-40) * 1.5));
		font-weight: var(--font-weight-bold);
		line-height: 0.98;
		letter-spacing: -0.03em;
		text-wrap: balance;
		overflow-wrap: anywhere;
		text-shadow: 0 2px 30px var(--sf-scrim-bottom);
	}

	.facts {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-8);
		align-items: center;
		margin: var(--space-16) 0 0;
		padding: 0;
		list-style: none;
		color: var(--sf-cinema-text);
		font-size: var(--font-size-14);
		font-variant-numeric: tabular-nums;
	}

	.facts li {
		padding: var(--space-4) var(--space-12);
		border: 1px solid var(--sf-cinema-border);
		border-radius: var(--sf-radius-pill);
		background: color-mix(in srgb, var(--sf-cinema-surface) 60%, transparent);
		backdrop-filter: blur(10px);
	}

	.facts li + li::before {
		content: none;
	}

	.facts .rating {
		color: var(--sf-cinema-text);
		font-weight: var(--font-weight-bold);
	}

	.overview {
		display: -webkit-box;
		max-width: 58ch;
		margin: var(--space-16) 0 0;
		overflow: hidden;
		color: var(--sf-cinema-muted);
		font-size: var(--font-size-16);
		line-height: 1.55;
		overflow-wrap: anywhere;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 3;
		line-clamp: 3;
		text-shadow: 0 1px 12px var(--sf-scrim-bottom);
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-12);
		margin-top: var(--space-24);
	}

	.action {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-height: calc(var(--control-min) + var(--space-4));
		padding: 0 var(--space-24);
		border: 1px solid var(--sf-cinema-border);
		border-radius: var(--sf-radius-pill);
		background: color-mix(in srgb, var(--sf-cinema-surface) 58%, transparent);
		color: var(--sf-cinema-text);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-bold);
		text-decoration: none;
		white-space: nowrap;
		backdrop-filter: blur(12px);
		transition:
			background-color var(--sf-dur-fast) var(--sf-ease-out),
			border-color var(--sf-dur-fast) var(--sf-ease-out),
			transform var(--sf-dur-fast) var(--sf-ease-spring),
			box-shadow var(--sf-dur-fast) var(--sf-ease-out);
	}

	.action:hover {
		border-color: var(--sf-cinema-text);
		background: var(--sf-cinema-hover);
		transform: translateY(-2px);
	}

	.action.primary {
		border-color: transparent;
		background: var(--sf-aurora-cta);
		box-shadow: 0 14px 38px color-mix(in srgb, var(--sf-aurora-violet) 34%, transparent);
		color: var(--sf-aurora-ink);
	}

	.action.primary:hover {
		filter: brightness(1.06);
		box-shadow: 0 20px 48px color-mix(in srgb, var(--sf-aurora-violet) 42%, transparent);
	}

	@media (min-width: 640px) {
		.title {
			font-size: calc(var(--font-size-40) * 1.45);
		}

		.logo {
			width: min(46vw, 400px);
		}
	}

	@media (min-width: 1024px) {
		.billboard-inner {
			padding-bottom: var(--space-64);
		}

		.logo {
			width: min(34vw, 440px);
			max-height: 200px;
		}
	}

	@media (min-width: 1920px) {
		.action {
			min-height: var(--control-tv);
			padding: 0 var(--space-32);
			font-size: var(--font-size-16);
		}
	}
</style>
