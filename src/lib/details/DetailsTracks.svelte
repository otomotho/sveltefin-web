<script lang="ts">
	import type { MediaStream } from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';

	let { audio = [], subtitles = [] }: { audio?: MediaStream[]; subtitles?: MediaStream[] } =
		$props();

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

	function titleOf(stream: MediaStream): string {
		return stream.DisplayTitle || stream.Title || stream.Codec || '';
	}
</script>

{#if audio.length > 0}
	<section class="tracks" aria-labelledby="details-audio-title">
		<h2 id="details-audio-title" class="tracks-title">{i18n.t('Audio')}</h2>
		<ul class="track-list">
			{#each audio as stream, index (stream.Index ?? index)}
				<li class="track">
					<span class="track-name">{titleOf(stream)}</span>
					<span class="track-meta">{trackMeta(stream, true)}</span>
					<span class="badges">
						{#if stream.IsDefault}
							<span class="badge">{i18n.t('App.DetailsDefault')}</span>
						{/if}
						{#if stream.IsForced}
							<span class="badge">{i18n.t('App.DetailsForced')}</span>
						{/if}
					</span>
				</li>
			{/each}
		</ul>
	</section>
{/if}

{#if subtitles.length > 0}
	<section class="tracks" aria-labelledby="details-subtitles-title">
		<h2 id="details-subtitles-title" class="tracks-title">{i18n.t('Subtitles')}</h2>
		<ul class="track-list">
			{#each subtitles as stream, index (stream.Index ?? index)}
				<li class="track">
					<span class="track-name">{titleOf(stream)}</span>
					<span class="track-meta">{trackMeta(stream, false)}</span>
					<span class="badges">
						{#if stream.IsDefault}
							<span class="badge">{i18n.t('App.DetailsDefault')}</span>
						{/if}
						{#if stream.IsForced}
							<span class="badge">{i18n.t('App.DetailsForced')}</span>
						{/if}
					</span>
				</li>
			{/each}
		</ul>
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

	.track-list {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.track {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-8);
		align-items: baseline;
		padding: var(--space-8) var(--space-12);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
	}

	.track-name {
		min-width: 0;
		font-size: var(--font-size-14);
		overflow-wrap: anywhere;
	}

	.track-meta {
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		font-variant-numeric: tabular-nums;
	}

	.badges {
		display: flex;
		gap: var(--space-4);
		margin-left: auto;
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
