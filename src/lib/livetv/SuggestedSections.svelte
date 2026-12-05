<script lang="ts">
	/* eslint-disable svelte/no-navigation-without-resolve -- routes hash de la référence (#28) */
	/*
	 * Onglet « Programmes » de `#/livetv` : les six sections de la référence
	 * (`livetvsuggested.js`). Chaque titre est un lien vers la liste filtrée
	 * (`#/list?type=Programs&IsSeries=true…`) et chaque carte mène à la lecture
	 * (programme en direct) ou au détail du programme.
	 */
	import type { BaseItemDto } from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import { cardImage, imageUrl } from '#lib/ui/media-card/image.js';
	import Loading from '#lib/ui/states/Loading.svelte';

	import { formatProgramRange } from './format.js';
	import { SUGGESTION_SECTIONS, type SuggestionSectionKey } from './suggestions.js';
	import type { SuggestionSectionState } from './store.svelte.js';

	let {
		sections,
		baseUrl,
		accessToken
	}: {
		sections: readonly SuggestionSectionState[];
		baseUrl: string;
		accessToken: string | undefined;
	} = $props();

	const i18n = getI18nStore();

	function definition(key: SuggestionSectionKey) {
		const found = SUGGESTION_SECTIONS.find((section) => section.key === key);
		if (!found) throw new Error(`Section Live TV inconnue : ${key}`);
		return found;
	}

	function cardHref(key: SuggestionSectionKey, program: BaseItemDto): string {
		// « En ce moment » joue la chaîne (overlay play de la référence) ; les
		// autres sections ouvrent la fiche du programme.
		if (key === 'onnow' && program.ChannelId) {
			return `#/video?${new URLSearchParams({ id: program.ChannelId }).toString()}`;
		}
		return `#/details?${new URLSearchParams({ id: program.Id ?? '' }).toString()}`;
	}

	function cardImageUrl(program: BaseItemDto): string | null {
		const image = cardImage(program, 'backdrop');
		return image ? imageUrl(baseUrl, accessToken, image, 'backdrop') : null;
	}

	function channelLine(program: BaseItemDto): string {
		// La référence affiche la chaîne sous le titre ; `SeriesName` répéterait
		// le titre pour un programme de série (« Night Watch » / « Night Watch »).
		return program.ChannelName?.trim() || '';
	}

	/** Repli sans image : numéro de chaîne, sinon initiale (jamais un point nu). */
	function cardFallback(program: BaseItemDto): string {
		return (
			program.ChannelNumber?.trim() ||
			program.ChannelName?.trim().charAt(0) ||
			program.Name?.trim().charAt(0) ||
			'·'
		);
	}
</script>

<div class="suggestions" data-testid="livetv-suggestions">
	{#each sections as section (section.key)}
		{@const def = definition(section.key)}
		<!--
			Comme `homesections/sections/liveTv.ts:199-203`, une section n'existe
			que si elle a des programmes : pas de titre nu. Pendant le chargement
			et en erreur, le titre reste porté par un squelette / un message.
		-->
		{#if section.status !== 'ready' || section.items.length > 0}
			<section class="suggestion-section" data-testid={`livetv-section-${section.key}`}>
				<div class="section-heading">
					<a class="section-link" href={def.href}>
						<h2>{i18n.t(def.titleKey)}</h2>
						<span class="chevron" aria-hidden="true">›</span>
					</a>
				</div>

				{#if section.status === 'loading' || section.status === 'idle'}
					<Loading variant="cards" />
				{:else if section.status === 'error'}
					<p class="section-message" role="status">{i18n.t('App.LiveTvErrorHelp')}</p>
				{:else}
					<ul class="card-row">
						{#each section.items as program (program.Id ?? `${section.key}-${program.Name}`)}
							{@const image = cardImageUrl(program)}
							{@const meta = channelLine(program)}
							<li class="card-item">
								<a class="card" href={cardHref(section.key, program)}>
									<span class="card-image">
										{#if image}
											<img
												src={image}
												alt=""
												width="320"
												height="180"
												loading="lazy"
												decoding="async"
											/>
										{:else}
											<span class="card-image-fallback" aria-hidden="true">
												{cardFallback(program)}
											</span>
										{/if}
										{#if section.key === 'onnow'}
											<span class="live-badge">{i18n.t('Live')}</span>
										{/if}
									</span>
									<span class="card-body">
										<span class="card-title" title={program.Name ?? undefined}>{program.Name}</span>
										{#if meta}
											<span class="card-meta">{meta}</span>
										{/if}
										<span class="card-meta">{formatProgramRange(program, i18n.locale)}</span>
									</span>
								</a>
							</li>
						{/each}
					</ul>
				{/if}
			</section>
		{/if}
	{/each}
</div>

<style>
	.suggestions {
		display: flex;
		flex-direction: column;
		gap: var(--space-24);
	}

	.suggestion-section {
		display: flex;
		flex-direction: column;
		gap: var(--space-12);
		min-width: 0;
	}

	.section-heading {
		display: flex;
	}

	.section-link {
		display: inline-flex;
		gap: var(--space-4);
		align-items: center;
		color: inherit;
		text-decoration: none;
	}

	.section-link:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 4px;
	}

	h2 {
		margin: 0;
		font-size: var(--font-size-20);
		line-height: var(--line-height-tight);
	}

	.chevron {
		color: var(--color-text-muted);
		font-size: var(--font-size-20);
	}

	.card-row {
		display: grid;
		grid-auto-flow: column;
		grid-auto-columns: minmax(180px, 1fr);
		gap: var(--space-12);
		margin: 0;
		padding: 0 0 var(--space-4);
		overflow-x: auto;
		list-style: none;
		scrollbar-width: thin;
	}

	.card-item {
		min-width: 0;
	}

	.card {
		display: flex;
		flex-direction: column;
		gap: var(--space-8);
		height: 100%;
		border-radius: var(--radius-md);
		color: inherit;
		text-decoration: none;
	}

	.card:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
	}

	.card-image {
		position: relative;
		display: flex;
		aspect-ratio: 16 / 9;
		align-items: center;
		justify-content: center;
		overflow: hidden;
		border-radius: var(--radius-md);
		background: var(--color-surface-raised);
	}

	.card-image img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.card-image-fallback {
		color: var(--color-text-muted);
		font-size: var(--font-size-32);
		font-weight: var(--font-weight-bold);
	}

	.live-badge {
		position: absolute;
		top: var(--space-8);
		left: var(--space-8);
		padding: 0 var(--space-8);
		border-radius: var(--radius-sm);
		background: var(--color-danger-soft);
		color: var(--color-danger);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-bold);
		line-height: var(--control-min);
	}

	.card-body {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}

	.card-title {
		overflow: hidden;
		font-size: var(--font-size-16);
		font-weight: var(--font-weight-bold);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.card-meta {
		overflow: hidden;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.section-message {
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
	}

	@media (min-width: 768px) {
		.card-row {
			grid-auto-flow: row;
			grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
			overflow-x: visible;
		}
	}

	@media (min-width: 1920px) {
		h2 {
			font-size: var(--font-size-24);
		}

		.card-title {
			font-size: var(--font-size-20);
		}

		.card-meta {
			font-size: var(--font-size-16);
		}
	}
</style>
