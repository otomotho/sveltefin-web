<script lang="ts">
	import type { BaseItemDto } from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import type { MediaGridStore } from '#lib/media-grid/store.svelte.js';
	import Empty from '#lib/ui/states/Empty.svelte';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	let {
		store,
		onPlay
	}: {
		store: MediaGridStore;
		onPlay?: (item: BaseItemDto) => void;
	} = $props();

	const i18n = getI18nStore();
	const skeletons = [0, 1, 2, 3, 4];

	function duration(ticks: number | null | undefined): string {
		if (!ticks || ticks <= 0) return '';
		const totalSeconds = Math.round(ticks / 10_000_000);
		const minutes = Math.floor(totalSeconds / 60);
		const seconds = totalSeconds % 60;
		return `${minutes}:${String(seconds).padStart(2, '0')}`;
	}

	function metaOf(item: BaseItemDto): string {
		return item.AlbumArtist || item.Album || '';
	}
</script>

{#if store.status === 'idle' || store.status === 'loading'}
	<div class="visually-hidden"><Loading /></div>
	<ul class="song-list" data-testid="music-song-loading" aria-hidden="true">
		{#each skeletons as index (index)}
			<li class="song skeleton" data-testid="music-song-skeleton">
				<span class="skeleton-line"></span>
			</li>
		{/each}
	</ul>
{:else if store.status === 'error'}
	<ErrorState error={store.error} headingLevel={2} onRetry={() => store.retry()} />
{:else if store.status === 'empty'}
	<Empty title={i18n.t('MessageNoItemsAvailable')} headingLevel={2} />
{:else}
	<ul class="song-list" data-testid="music-song-list" aria-busy={store.loadingMore}>
		{#each store.items as item, index (item.Id ?? index)}
			<li class="song" data-testid="music-song">
				<a class="song-link" href={`#/details?id=${encodeURIComponent(item.Id ?? '')}`}>
					<span class="song-index" aria-hidden="true">{item.IndexNumber ?? index + 1}</span>
					<span class="song-text">
						<span class="song-title">{item.Name}</span>
						<span class="song-meta">{metaOf(item)}</span>
					</span>
					<span class="song-duration">{duration(item.RunTimeTicks)}</span>
				</a>
				<button
					class="song-play"
					type="button"
					aria-label={i18n.t('Play')}
					onclick={() => onPlay?.(item)}
				>
					<span aria-hidden="true">▶</span>
				</button>
			</li>
		{/each}
	</ul>

	{#if store.pageError}
		<div class="page-error" data-testid="music-song-page-error">
			<ErrorState error={store.pageError} headingLevel={3} onRetry={() => store.retryPage()} />
		</div>
	{:else if store.hasMore}
		<div class="more">
			<button
				class="more-button"
				type="button"
				disabled={store.loadingMore}
				onclick={() => void store.loadMore()}
			>
				{i18n.t('ButtonMore')}
			</button>
		</div>
	{/if}
{/if}

<style>
	.song-list {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		width: 100%;
		max-width: 900px;
		margin: 0 auto;
		padding: 0;
		list-style: none;
	}

	.song {
		display: flex;
		align-items: stretch;
		min-width: 0;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
	}

	.song-link {
		display: flex;
		flex: 1;
		align-items: center;
		gap: var(--space-12);
		min-width: 0;
		min-height: var(--control-min);
		padding: var(--space-8) var(--space-12);
		color: var(--color-text);
		text-decoration: none;
	}

	.song-link:hover {
		background: var(--color-surface-raised);
	}

	.song-link:focus-visible,
	.song-play:focus-visible,
	.more-button:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: -2px;
	}

	.song-index {
		flex: none;
		width: var(--space-32);
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
		font-variant-numeric: tabular-nums;
		text-align: right;
	}

	.song-text {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		min-width: 0;
	}

	.song-title {
		overflow: hidden;
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-medium);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.song-meta {
		overflow: hidden;
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.song-duration {
		margin-left: auto;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
		font-variant-numeric: tabular-nums;
	}

	.song-play {
		flex: none;
		width: var(--control-min);
		border: 0;
		border-left: 1px solid var(--color-border);
		background: transparent;
		color: var(--color-text);
		font-size: var(--font-size-14);
		cursor: pointer;
	}

	.song-play:hover {
		background: var(--color-surface-raised);
	}

	.song.skeleton {
		min-height: var(--control-min);
	}

	.skeleton-line {
		width: 60%;
		height: var(--space-12);
		margin: var(--space-16) var(--space-12);
		border-radius: var(--radius-sm);
		background: var(--color-border);
		animation: pulse 1.2s ease-in-out infinite alternate;
	}

	.more {
		display: flex;
		justify-content: center;
		margin-top: var(--space-24);
	}

	.more-button {
		min-height: var(--control-min);
		padding: 0 var(--space-24);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font-family: var(--font-sans);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-bold);
		cursor: pointer;
	}

	.more-button:hover:not(:disabled) {
		border-color: var(--color-accent);
		background: var(--color-surface-raised);
	}

	.page-error {
		margin-top: var(--space-24);
	}

	@keyframes pulse {
		from {
			opacity: 0.55;
		}

		to {
			opacity: 1;
		}
	}

	@media (min-width: 1920px) {
		.song-link,
		.song-play,
		.more-button {
			min-height: var(--control-tv);
		}

		.song-title {
			font-size: var(--font-size-16);
		}

		.song-meta,
		.song-duration,
		.song-index {
			font-size: var(--font-size-14);
		}
	}
</style>
