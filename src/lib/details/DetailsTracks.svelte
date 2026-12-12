<script lang="ts">
	import type { MediaStream } from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';

	let {
		audio = [],
		subtitles = [],
		audioIndex = null,
		subtitleIndex = null,
		onSelectAudio = undefined,
		onSelectSubtitle = undefined
	}: {
		audio?: MediaStream[];
		subtitles?: MediaStream[];
		/** Index de la piste audio retenue (`null` : choix des préférences). */
		audioIndex?: number | null;
		/** Index du sous-titre retenu, `-1` pour désactivés. */
		subtitleIndex?: number | null;
		onSelectAudio?: (index: number | null) => void;
		onSelectSubtitle?: (index: number | null) => void;
	} = $props();

	const i18n = getI18nStore();

	function languageName(code: string | null | undefined): string {
		if (!code) return '';
		try {
			return new Intl.DisplayNames([i18n.locale], { type: 'language' }).of(code) ?? code;
		} catch {
			return code.toUpperCase();
		}
	}

	function channels(stream: MediaStream): string | null {
		if (!stream.Channels) return null;
		if (stream.ChannelLayout && /[0-9]\.[0-9]/.test(stream.ChannelLayout)) {
			return stream.ChannelLayout.split('(')[0];
		}
		return i18n.t('App.DetailsChannels', [stream.Channels]);
	}

	function trackMeta(stream: MediaStream, withChannels: boolean): string {
		return [
			languageName(stream.Language),
			stream.Codec?.toUpperCase(),
			withChannels ? channels(stream) : null
		]
			.filter((part): part is string => Boolean(part))
			.join(' · ');
	}

	/** Libellé d'option : le titre serveur, sinon langue + codec + canaux. */
	function optionLabel(stream: MediaStream, withChannels: boolean): string {
		return stream.DisplayTitle || stream.Title || trackMeta(stream, withChannels) || '—';
	}

	function indexOf(stream: MediaStream, fallback: number): number {
		return typeof stream.Index === 'number' ? stream.Index : fallback;
	}

	/** Piste retenue : le choix explicite, sinon la piste marquée défaut. */
	const selectedAudio = $derived(
		audioIndex !== null
			? (audio.find((stream) => stream.Index === audioIndex) ?? null)
			: (audio.find((stream) => stream.IsDefault) ?? null)
	);
	const selectedSubtitle = $derived(
		subtitleIndex !== null && subtitleIndex >= 0
			? (subtitles.find((stream) => stream.Index === subtitleIndex) ?? null)
			: null
	);

	/**
	 * Événement du `<select>` : l'index d'une piste, ou `-1` (sous-titres
	 * désactivés). Aucune option « Auto » : la fiche affiche toujours la piste
	 * qui sera demandée, comme les deux `<select>` de jellyfin-web.
	 */
	function audioChanged(event: Event): void {
		if (!(event.currentTarget instanceof HTMLSelectElement)) return;
		onSelectAudio?.(Number(event.currentTarget.value));
	}

	function subtitleChanged(event: Event): void {
		if (!(event.currentTarget instanceof HTMLSelectElement)) return;
		onSelectSubtitle?.(Number(event.currentTarget.value));
	}
</script>

{#if audio.length > 0}
	<section class="tracks" aria-labelledby="details-audio-title">
		<h2 id="details-audio-title" class="tracks-title">{i18n.t('Audio')}</h2>
		<select
			class="track-select"
			aria-labelledby="details-audio-title"
			data-testid="details-audio-select"
			value={audioIndex === null ? '' : String(audioIndex)}
			onchange={audioChanged}
		>
			{#each audio as stream, index (stream.Index ?? `audio-${index}`)}
				{@const value = indexOf(stream, index)}
				<option value={String(value)}>{optionLabel(stream, true)}</option>
			{/each}
		</select>
		{#if selectedAudio}
			<p class="track-badges">
				{#if selectedAudio.IsDefault}
					<span class="badge">{i18n.t('App.DetailsDefault')}</span>
				{/if}
				{#if selectedAudio.IsForced}
					<span class="badge">{i18n.t('App.DetailsForced')}</span>
				{/if}
			</p>
		{/if}
	</section>
{/if}

{#if subtitles.length > 0}
	<section class="tracks" aria-labelledby="details-subtitles-title">
		<h2 id="details-subtitles-title" class="tracks-title">{i18n.t('Subtitles')}</h2>
		<select
			class="track-select"
			aria-labelledby="details-subtitles-title"
			data-testid="details-subtitle-select"
			value={subtitleIndex === null ? '' : String(subtitleIndex)}
			onchange={subtitleChanged}
		>
			<option value="-1">{i18n.t('Off')}</option>
			{#each subtitles as stream, index (stream.Index ?? `subtitle-${index}`)}
				{@const value = indexOf(stream, index)}
				<option value={String(value)}>{optionLabel(stream, false)}</option>
			{/each}
		</select>
		{#if selectedSubtitle}
			<p class="track-badges">
				{#if selectedSubtitle.IsDefault}
					<span class="badge">{i18n.t('App.DetailsDefault')}</span>
				{/if}
				{#if selectedSubtitle.IsForced}
					<span class="badge">{i18n.t('App.DetailsForced')}</span>
				{/if}
			</p>
		{/if}
	</section>
{/if}

<style>
	.tracks {
		margin-top: var(--space-24);
	}

	.tracks-title {
		margin: 0 0 var(--space-8);
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-bold);
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}

	/* Même gabarit que les lignes passives d'avant : carte pleine largeur, 44 px. */
	.track-select {
		width: 100%;
		min-height: var(--control-min);
		padding: 0 var(--space-12);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font-size: var(--font-size-14);
		cursor: pointer;
	}

	.track-select:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
	}

	.track-badges {
		display: flex;
		gap: var(--space-4);
		margin: var(--space-8) 0 0;
	}

	.badge {
		padding: 0 var(--space-8);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		line-height: var(--space-24);
		white-space: nowrap;
	}
</style>
