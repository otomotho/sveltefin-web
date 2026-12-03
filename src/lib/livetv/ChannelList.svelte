<script lang="ts">
	import type { CardImage } from '#lib/ui/media-card/image.js';
	import { imageUrlFor } from '#lib/ui/media-card/image.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';

	import { formatProgramRange } from './format.js';
	import type { LiveTvChannelEntry } from './store.svelte.js';

	let {
		entries,
		baseUrl,
		accessToken
	}: {
		entries: readonly LiveTvChannelEntry[];
		baseUrl: string;
		accessToken: string | undefined;
	} = $props();

	const i18n = getI18nStore();

	/** Les logos de chaînes sont carrés ; on réserve la taille pour éviter le reflow. */
	function logoUrl(channel: LiveTvChannelEntry['channel']): string | null {
		const tag = channel.ImageTags?.Primary;
		if (!channel.Id || !tag) return null;

		const image: CardImage = { id: channel.Id, type: 'Primary', tag };
		return imageUrlFor(baseUrl, accessToken, image, { width: 80, height: 80 });
	}
</script>

<ul class="channel-list" data-testid="livetv-channels" aria-label={i18n.t('App.LiveTvChannelsLabel')}>
	{#each entries as entry (entry.channel.Id)}
		{@const logo = logoUrl(entry.channel)}
		<li class="channel-item">
			<a
				class="channel-card"
				data-testid="livetv-channel"
				href={`#/video?${new URLSearchParams({ id: entry.channel.Id ?? '' }).toString()}`}
			>
				<span class="channel-badge" aria-hidden="true">
					{#if logo}
						<img
							src={logo}
							alt=""
							width="40"
							height="40"
							loading="lazy"
							decoding="async"
						/>
					{:else}
						<span class="channel-number">{entry.channel.ChannelNumber ?? '—'}</span>
					{/if}
				</span>

				<span class="channel-body">
					<span class="channel-heading">
						<span class="channel-name">{entry.channel.Name}</span>
						{#if entry.channel.ChannelNumber && logo}
							<span class="channel-number-inline">{entry.channel.ChannelNumber}</span>
						{/if}
					</span>

					{#if entry.current}
						<span class="current-program">
							<span class="live-badge">{i18n.t('Live')}</span>
							<span class="current-name" title={entry.current.Name ?? undefined}>
								{entry.current.Name}
							</span>
							<span class="current-time">
								{formatProgramRange(entry.current, i18n.locale)}
							</span>
						</span>
					{:else}
						<span class="current-program muted">{i18n.t('App.LiveTvNoProgram')}</span>
					{/if}

					{#if entry.next}
						<span class="next-program">
							<span class="next-label">{i18n.t('App.LiveTvNextProgram')}</span>
							<span class="next-name" title={entry.next.Name ?? undefined}>
								{entry.next.Name}
							</span>
							<span class="next-time">{formatProgramRange(entry.next, i18n.locale)}</span>
						</span>
					{/if}
				</span>
			</a>
		</li>
	{/each}
</ul>

<style>
	.channel-list {
		display: grid;
		grid-template-columns: 1fr;
		gap: var(--space-12);
		width: 100%;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.channel-item {
		min-width: 0;
	}

	.channel-card {
		display: flex;
		gap: var(--space-16);
		align-items: center;
		min-height: var(--control-min);
		padding: var(--space-12) var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
		color: var(--color-text);
		text-decoration: none;
	}

	.channel-card:hover {
		border-color: var(--color-accent);
		background: var(--color-surface-raised);
	}

	.channel-card:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
	}

	.channel-badge {
		display: flex;
		flex: 0 0 auto;
		align-items: center;
		justify-content: center;
		width: var(--space-48);
		height: var(--space-48);
		border-radius: var(--radius-sm);
		background: var(--color-accent-soft);
		overflow: hidden;
	}

	.channel-badge img {
		width: 100%;
		height: 100%;
		object-fit: contain;
	}

	.channel-number {
		color: var(--color-text);
		font-size: var(--font-size-14);
		font-variant-numeric: tabular-nums;
		font-weight: var(--font-weight-bold);
	}

	.channel-body {
		display: flex;
		flex: 1 1 auto;
		flex-direction: column;
		gap: var(--space-4);
		min-width: 0;
	}

	.channel-heading {
		display: flex;
		gap: var(--space-8);
		align-items: baseline;
		min-width: 0;
	}

	.channel-name {
		overflow: hidden;
		font-size: var(--font-size-16);
		font-weight: var(--font-weight-bold);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.channel-number-inline {
		flex: 0 0 auto;
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		font-variant-numeric: tabular-nums;
	}

	.current-program,
	.next-program {
		display: flex;
		gap: var(--space-8);
		align-items: baseline;
		min-width: 0;
		font-size: var(--font-size-14);
	}

	.current-program.muted {
		color: var(--color-text-muted);
	}

	.live-badge {
		flex: 0 0 auto;
		padding: 0 var(--space-8);
		border-radius: var(--radius-sm);
		background: var(--color-accent-soft);
		color: var(--color-accent-text);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-bold);
		line-height: var(--line-height-tight);
	}

	.current-name,
	.next-name {
		display: -webkit-box;
		flex: 1 1 auto;
		overflow: hidden;
		min-width: 0;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
	}

	.current-time,
	.next-time,
	.next-label {
		flex: 0 0 auto;
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		font-variant-numeric: tabular-nums;
	}

	@media (min-width: 768px) {
		.channel-list {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}

	@media (min-width: 1280px) {
		.channel-list {
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}
	}

	@media (min-width: 1920px) {
		.channel-card {
			min-height: var(--control-tv);
		}
	}
</style>
