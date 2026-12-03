<script lang="ts">
	/*
	 * Détail d'un programme, ouvert depuis la grille.
	 *
	 * La référence expose l'enregistrement programmé depuis la fiche programme
	 * (`recordingcreator/recordingfields.js`, itemDetails), pas depuis le guide :
	 * ce client n'ayant pas cette fiche, aucun bouton d'enregistrement n'est rendu
	 * ici (divergence documentée dans la PR de l'issue #39).
	 */
	import type { BaseItemDto } from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';

	import { formatProgramRange } from './format.js';
	import { isAiring } from './window.js';

	let {
		program,
		channelName,
		playHref,
		now = undefined,
		onClose
	}: {
		program: BaseItemDto;
		channelName: string;
		playHref: string;
		now?: number;
		onClose: () => void;
	} = $props();

	const i18n = getI18nStore();
	const airing = $derived(isAiring(program, now ?? Date.now()));
</script>

<section class="program-detail" data-testid="livetv-program-detail" aria-label={i18n.t('App.LiveTvProgramDetails')}>
	<div class="detail-heading">
		<h2>{i18n.t('App.LiveTvProgramDetails')}</h2>
		<button type="button" class="close" onclick={onClose}>{i18n.t('App.Close')}</button>
	</div>

	<h3 class="title">{program.Name}</h3>
	<p class="meta">
		<span>{channelName}</span>
		<span aria-hidden="true">·</span>
		<span class="time">{formatProgramRange(program, i18n.locale)}</span>
		{#if airing}
			<span class="live-badge">{i18n.t('Live')}</span>
		{/if}
	</p>

	{#if program.Overview}
		<p class="overview">{program.Overview}</p>
	{/if}

	<div class="actions">
		{#if airing}
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- destination fournie par l'appelant -->
			<a class="action primary" href={playHref}>{i18n.t('Play')}</a>
		{:else}
			<p class="not-airing">{i18n.t('App.LiveTvNotAiring')}</p>
		{/if}
	</div>
</section>

<style>
	.program-detail {
		display: flex;
		flex-direction: column;
		gap: var(--space-8);
		width: 100%;
		padding: var(--space-16);
		border: 1px solid var(--color-accent);
		border-radius: var(--radius-md);
		background: var(--color-surface);
	}

	.detail-heading {
		display: flex;
		gap: var(--space-16);
		align-items: center;
		justify-content: space-between;
	}

	.detail-heading h2 {
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-bold);
		letter-spacing: 0.04em;
		text-transform: uppercase;
	}

	.close {
		min-height: var(--control-min);
		padding: 0 var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--color-text);
		font: inherit;
		cursor: pointer;
	}

	.close:hover {
		border-color: var(--color-accent);
	}

	.close:focus-visible,
	.action:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
	}

	.title {
		margin: 0;
		font-size: var(--font-size-20);
		line-height: var(--line-height-tight);
	}

	.meta {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-8);
		align-items: baseline;
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
	}

	.time {
		font-variant-numeric: tabular-nums;
	}

	.live-badge {
		padding: 0 var(--space-8);
		border-radius: var(--radius-sm);
		background: var(--color-accent-soft);
		color: var(--color-accent-text);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-bold);
	}

	.overview {
		max-width: 75ch;
		margin: 0;
		font-size: var(--font-size-16);
		line-height: var(--line-height-body);
	}

	.actions {
		display: flex;
		gap: var(--space-12);
		margin-top: var(--space-8);
	}

	.not-airing {
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
	}

	.action {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-height: var(--control-min);
		padding: 0 var(--space-24);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface-raised);
		color: var(--color-text);
		font-weight: var(--font-weight-bold);
		text-decoration: none;
	}

	.action.primary {
		border-color: var(--color-accent);
		background: var(--color-accent);
		color: var(--color-on-accent);
	}

	@media (min-width: 1920px) {
		.close,
		.action {
			min-height: var(--control-tv);
			font-size: var(--font-size-16);
		}
	}
</style>
