<script lang="ts">
	/* eslint-disable svelte/no-navigation-without-resolve -- routes hash de la référence (#28) */
	import type { BaseItemDto, JellyfinApiClient } from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import MediaCard from '#lib/ui/media-card/MediaCard.svelte';
	import type { CardShape } from '#lib/ui/media-card/image.js';
	import Empty from '#lib/ui/states/Empty.svelte';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';

	import { episodeCode, isUnaired, playbackHref, trailerHref } from './model.js';
	import { playlistItemKey } from '../playlists/model.js';
	import type { DetailsSectionState } from './store.svelte.js';

	let {
		section,
		client,
		currentItemId,
		onRetry,
		onRemoveItem = undefined,
		removingIds = [],
		onPlayItem,
		canEditPlaylist = false,
		playlistPending = false,
		onMovePlaylistItem = undefined,
		onRemovePlaylistItem = undefined
	}: {
		section: DetailsSectionState;
		client: JellyfinApiClient | null;
		currentItemId?: string;
		onRetry: (key: string) => void;
		onRemoveItem?: (itemId: string) => void;
		removingIds?: readonly string[];
		/** Playlist uniquement : démarre la file à l'index de la ligne cliquée. */
		onPlayItem?: (index: number) => void;
		/** Playlist modifiable : glisser-déposer et boutons monter/descendre. */
		canEditPlaylist?: boolean;
		playlistPending?: boolean;
		onMovePlaylistItem?: (playlistItemId: string, newIndex: number) => void;
		onRemovePlaylistItem?: (playlistItemId: string) => void;
	} = $props();

	const i18n = getI18nStore();
	const reorderHintId = $derived(
		`playlist-reorder-hint-${section.key.replace(/[^a-zA-Z0-9_-]/g, '-')}`
	);

	let dragIndex = $state<number | null>(null);
	let overIndex = $state<number | null>(null);

	function startDrag(event: DragEvent, index: number): void {
		if (!canEditPlaylist) return;
		dragIndex = index;
		overIndex = index;
		if (event.dataTransfer) {
			event.dataTransfer.effectAllowed = 'move';
			event.dataTransfer.setData('text/plain', String(index));
		}
	}

	function dragOver(event: DragEvent, index: number): void {
		if (dragIndex === null) return;
		event.preventDefault();
		if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
		overIndex = index;
	}

	function drop(event: DragEvent, index: number): void {
		if (!canEditPlaylist) return;
		event.preventDefault();
		const from = dragIndex ?? Number.parseInt(event.dataTransfer?.getData('text/plain') ?? '', 10);
		dragIndex = null;
		overIndex = null;
		if (!Number.isInteger(from) || from === index) return;

		const entry = section.items[from];
		// Seul le `PlaylistItemId` du serveur part : jamais l'index local.
		if (entry?.PlaylistItemId) onMovePlaylistItem?.(entry.PlaylistItemId, index);
	}

	function endDrag(): void {
		dragIndex = null;
		overIndex = null;
	}

	// Une playlist vide garde sa section visible : l'utilisateur doit voir
	// « aucun article » plutôt qu'un écran sans section.
	const visible = $derived(
		section.status !== 'ready' || section.items.length > 0 || section.spec.kind === 'playlistItems'
	);
	const skeletonIndexes = $derived(Array.from({ length: 6 }, (_, index) => index));

	function isList(): boolean {
		return (
			section.spec.kind === 'episodes' ||
			section.spec.kind === 'tracks' ||
			section.spec.kind === 'playlistItems'
		);
	}

	function cardShape(item: BaseItemDto): CardShape {
		if (item.Type === 'Audio' || item.Type === 'MusicAlbum' || item.Type === 'MusicArtist') {
			return 'square';
		}
		if (item.Type === 'Episode') return 'backdrop';
		if (
			item.Type === 'Movie' ||
			item.Type === 'Series' ||
			item.Type === 'Season' ||
			item.Type === 'Person'
		) {
			return 'portrait';
		}
		return 'backdrop';
	}

	function duration(item: BaseItemDto): string {
		if (!item.RunTimeTicks) return '';
		return i18n.formatDuration(Math.round(item.RunTimeTicks / 10_000_000));
	}

	function trackLabel(item: BaseItemDto): string {
		const disc = item.ParentIndexNumber;
		const number = item.IndexNumber;
		if (disc && disc > 1 && number) return `${disc}.${number}`;
		return number ? String(number) : '';
	}

	/** Contexte d'un élément de playlist : série, album ou artiste (référence). */
	function playlistMeta(item: BaseItemDto): string {
		if (item.Type === 'Audio') {
			return (
				item.AlbumArtists?.map((artist) => artist.Name)
					.filter(Boolean)
					.join(', ') ||
				item.Album ||
				''
			);
		}

		return item.SeriesName ?? '';
	}
</script>

{#if visible}
	<section
		class="details-section"
		data-testid="details-section"
		data-section-id={section.spec.id}
		data-section-status={section.status}
		aria-labelledby={`details-section-${section.key.replace(/[^a-zA-Z0-9_-]/g, '-')}`}
	>
		<h2 id={`details-section-${section.key.replace(/[^a-zA-Z0-9_-]/g, '-')}`} class="section-title">
			{i18n.t(section.spec.titleKey)}
		</h2>

		{#if section.status === 'idle' || section.status === 'loading'}
			{#if isList()}
				<div class="skeleton-list" aria-hidden="true">
					{#each [0, 1, 2] as index (index)}
						<span class="skeleton-line"></span>
					{/each}
				</div>
			{:else}
				<div class="card-grid" aria-hidden="true">
					{#each skeletonIndexes as index (index)}
						<MediaCard skeleton shape="portrait" />
					{/each}
				</div>
			{/if}
		{:else if section.status === 'error'}
			<ErrorState error={section.error} headingLevel={3} onRetry={() => onRetry(section.key)} />
		{:else if section.spec.kind === 'tracks'}
			<ol class="track-list">
				{#each section.items as item, index (item.Id ?? index)}
					<li class="track-row">
						<span class="track-number">{trackLabel(item)}</span>
						<a class="track-title" href={playbackHref(item)}>{item.Name}</a>
						<span class="track-duration">{duration(item)}</span>
					</li>
				{/each}
			</ol>
		{:else if section.spec.kind === 'episodes'}
			<ul class="episode-list">
				{#each section.items as item, index (item.Id ?? index)}
					<li class="episode-row" class:current={item.Id === currentItemId}>
						<span class="episode-code">{episodeCode(item) ?? item.IndexNumber ?? index + 1}</span>
						<div class="episode-body">
							<a class="episode-title" href={`#/details?id=${encodeURIComponent(item.Id ?? '')}`}>
								{item.Name}
							</a>
							{#if isUnaired(item)}
								<span class="unaired-mark">{i18n.t('TabUpcoming')}</span>
							{:else if item.UserData?.Played}
								<span class="played-mark">{i18n.t('Played')}</span>
							{/if}
							{#if item.Overview}
								<p class="episode-overview">{item.Overview}</p>
							{/if}
						</div>
						<span class="episode-duration">{duration(item)}</span>
						<a
							class="episode-play"
							href={playbackHref(item)}
							aria-label={`${i18n.t('Play')} : ${item.Name ?? ''}`}
						>
							▶
						</a>
					</li>
				{/each}
			</ul>
		{:else if section.spec.kind === 'trailers'}
			<ul class="trailer-list">
				{#each section.items as item, index (item.Id ?? index)}
					<li class="trailer-row">
						<a
							class="trailer-title"
							href={trailerHref(item.Id ?? '')}
							aria-label={`${i18n.t('Play')} : ${item.Name ?? ''}`}
						>
							{item.Name}
						</a>
						<span class="trailer-duration">{duration(item)}</span>
					</li>
				{/each}
			</ul>
		{:else if section.spec.kind === 'playlistItems'}
			{#if section.items.length === 0}
				<Empty title={i18n.t('MessageNoItemsAvailable')} headingLevel={3} />
			{:else}
				{#if canEditPlaylist}
					<p id={reorderHintId} class="reorder-hint" data-testid="playlist-reorder-hint">
						{i18n.t('App.PlaylistReorderHint')}
					</p>
				{/if}
				<ol
					class="playlist-list"
					class:reorderable={canEditPlaylist}
					data-testid="playlist-items"
					aria-describedby={canEditPlaylist ? reorderHintId : undefined}
				>
					{#each section.items as item, index (playlistItemKey(item, index))}
						<li
							class="playlist-row"
							class:reorderable={canEditPlaylist}
							class:dragging={dragIndex === index}
							class:drop-target={overIndex === index && dragIndex !== index}
							data-testid="playlist-item"
							data-playlist-item-id={item.PlaylistItemId ?? undefined}
							draggable={canEditPlaylist ? 'true' : undefined}
							ondragstart={(event) => startDrag(event, index)}
							ondragover={(event) => dragOver(event, index)}
							ondrop={(event) => drop(event, index)}
							ondragend={endDrag}
						>
							<span class="playlist-index" aria-hidden="true">{index + 1}</span>
							<span class="drag-handle" aria-hidden="true" data-testid="playlist-drag-handle">
								{#if canEditPlaylist}⠿{/if}
							</span>
							<span class="playlist-body">
								<a
									class="playlist-title"
									href={`#/details?id=${encodeURIComponent(item.Id ?? '')}`}
								>
									{item.Name}
								</a>
								<span class="playlist-meta-line">
									{#if playlistMeta(item)}
										<span class="playlist-meta">{playlistMeta(item)}</span>
									{/if}
									<span class="playlist-duration">{duration(item)}</span>
								</span>
							</span>
							{#if canEditPlaylist}
								<span class="playlist-controls">
									<button
										class="row-control"
										type="button"
										aria-label={`${i18n.t('App.PlaylistMoveUp')} : ${item.Name ?? ''}`}
										title={i18n.t('App.PlaylistMoveUp')}
										disabled={index === 0 || playlistPending}
										onclick={() =>
											item.PlaylistItemId && onMovePlaylistItem?.(item.PlaylistItemId, index - 1)}
									>
										<span aria-hidden="true">↑</span>
									</button>
									<button
										class="row-control"
										type="button"
										aria-label={`${i18n.t('App.PlaylistMoveDown')} : ${item.Name ?? ''}`}
										title={i18n.t('App.PlaylistMoveDown')}
										disabled={index === section.items.length - 1 || playlistPending}
										onclick={() =>
											item.PlaylistItemId && onMovePlaylistItem?.(item.PlaylistItemId, index + 1)}
									>
										<span aria-hidden="true">↓</span>
									</button>
									<button
										class="row-control remove"
										type="button"
										aria-label={`${i18n.t('RemoveFromPlaylist')} : ${item.Name ?? ''}`}
										title={i18n.t('RemoveFromPlaylist')}
										disabled={playlistPending}
										data-testid="playlist-remove"
										onclick={() =>
											item.PlaylistItemId && onRemovePlaylistItem?.(item.PlaylistItemId)}
									>
										<span aria-hidden="true">✕</span>
									</button>
								</span>
							{/if}
							<button
								class="playlist-play"
								type="button"
								aria-label={i18n.t('PlayAllFromHere')}
								onclick={() => onPlayItem?.(index)}
							>
								<span aria-hidden="true">▶</span>
							</button>
						</li>
					{/each}
				</ol>
			{/if}
		{:else}
			<ul class="card-grid">
				{#each section.items as item, index (item.Id ?? index)}
					<li class="card-cell">
						<MediaCard
							{item}
							shape={cardShape(item)}
							baseUrl={client?.baseUrl ?? ''}
							accessToken={client?.accessToken}
							defaultText={item.Type === 'Season'}
						/>
						{#if section.spec.kind === 'children' && onRemoveItem && item.Id}
							<button
								class="remove-item"
								type="button"
								disabled={removingIds.includes(item.Id)}
								onclick={() => onRemoveItem?.(item.Id ?? '')}
							>
								{i18n.t('RemoveFromCollection')}
							</button>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}
	</section>
{/if}

<style>
	.details-section {
		width: 100%;
		max-width: var(--content-max);
		margin: 0 auto;
		padding: var(--space-24) var(--space-16) 0;
	}

	.section-title {
		margin: 0 0 var(--space-12);
		font-size: var(--font-size-20);
		font-weight: var(--font-weight-bold);
		line-height: var(--line-height-tight);
		letter-spacing: -0.01em;
		text-wrap: balance;
	}

	.card-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
		gap: var(--space-16);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.card-cell {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		min-width: 0;
	}

	.remove-item {
		min-height: var(--control-min);
		padding: 0 var(--space-8);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text-muted);
		font-family: var(--font-sans);
		font-size: var(--font-size-12);
		line-height: var(--line-height-tight);
		cursor: pointer;
	}

	.remove-item:hover:not(:disabled) {
		border-color: var(--color-accent);
		background: var(--color-surface-raised);
		color: var(--color-text);
	}

	.remove-item:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
	}

	.remove-item:disabled {
		cursor: progress;
		opacity: 0.6;
	}

	.skeleton-list {
		display: flex;
		flex-direction: column;
		gap: var(--space-8);
	}

	.skeleton-line {
		display: block;
		width: 100%;
		height: var(--space-48);
		border-radius: var(--radius-sm);
		background: var(--color-border);
		animation: pulse 1.2s ease-in-out infinite alternate;
	}

	.track-list,
	.episode-list,
	.trailer-list,
	.playlist-list {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.track-row,
	.trailer-row,
	.playlist-row {
		display: grid;
		grid-template-columns: var(--space-32) 1fr auto;
		gap: var(--space-12);
		align-items: center;
		min-height: var(--control-min);
		padding: var(--space-4) var(--space-12);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
	}

	.playlist-row {
		grid-template-columns: var(--space-24) var(--space-16) minmax(0, 1fr) auto;
	}

	.playlist-row.reorderable {
		grid-template-areas:
			'index handle body play'
			'index handle controls controls';
		grid-template-columns: var(--space-24) var(--space-16) minmax(0, 1fr) auto;
		row-gap: var(--space-8);
	}

	.playlist-row.reorderable .playlist-index,
	.playlist-row.reorderable .drag-handle {
		align-self: start;
		padding-top: var(--space-4);
		line-height: var(--line-height-tight);
	}

	.playlist-index {
		grid-area: index;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
		font-variant-numeric: tabular-nums;
	}

	.drag-handle {
		grid-area: handle;
		color: var(--color-text-muted);
		font-size: var(--font-size-16);
		text-align: center;
		cursor: grab;
	}

	.playlist-row.dragging {
		opacity: 0.6;
	}

	.playlist-row.drop-target {
		border-color: var(--color-accent);
		background: var(--color-surface-raised);
	}

	.reorder-hint {
		margin: 0 0 var(--space-8);
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		line-height: var(--line-height-body);
	}

	.playlist-controls {
		grid-area: controls;
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-4);
	}

	.row-control {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: var(--control-min);
		height: var(--control-min);
		padding: 0;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface-raised);
		color: var(--color-text);
		font-size: var(--font-size-14);
		cursor: pointer;
	}

	.row-control:hover:not(:disabled) {
		border-color: var(--color-accent);
	}

	.row-control:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
	}

	.row-control:disabled {
		cursor: not-allowed;
		opacity: 0.5;
	}

	.playlist-body {
		grid-area: body;
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		min-width: 0;
	}

	.playlist-meta-line {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-4) var(--space-8);
		min-width: 0;
	}

	.playlist-title {
		color: var(--color-text);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-medium);
		text-decoration: none;
		overflow-wrap: anywhere;
	}

	.playlist-title:hover {
		color: var(--color-accent-text);
		text-decoration: underline;
	}

	.playlist-meta,
	.playlist-duration {
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		font-variant-numeric: tabular-nums;
	}

	.playlist-play {
		grid-area: play;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: var(--control-min);
		height: var(--control-min);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface-raised);
		color: var(--color-text);
		cursor: pointer;
	}

	.playlist-play:hover {
		border-color: var(--color-accent);
	}

	.playlist-play:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
	}

	.trailer-row {
		grid-template-columns: 1fr auto;
	}

	.track-number,
	.track-duration,
	.trailer-duration {
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
		font-variant-numeric: tabular-nums;
	}

	.track-title,
	.trailer-title {
		min-width: 0;
		color: var(--color-text);
		font-size: var(--font-size-14);
		text-decoration: none;
		overflow-wrap: anywhere;
	}

	.track-title:hover,
	.trailer-title:hover {
		color: var(--color-accent-text);
		text-decoration: underline;
	}

	.episode-row {
		display: grid;
		grid-template-columns: auto 1fr auto auto;
		gap: var(--space-12);
		align-items: start;
		padding: var(--space-12);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
	}

	.episode-row.current {
		border-color: var(--color-accent);
		background: var(--color-surface-raised);
	}

	.episode-code {
		color: var(--color-accent-text);
		font-size: var(--font-size-14);
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}

	.episode-body {
		min-width: 0;
	}

	.episode-title {
		color: var(--color-text);
		font-size: var(--font-size-16);
		font-weight: var(--font-weight-medium);
		text-decoration: none;
		overflow-wrap: anywhere;
	}

	.episode-title:hover {
		color: var(--color-accent-text);
		text-decoration: underline;
	}

	.played-mark {
		margin-left: var(--space-8);
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
	}

	.unaired-mark {
		display: inline-block;
		margin-left: var(--space-8);
		padding: 0 var(--space-8);
		border: 1px solid var(--color-accent);
		border-radius: var(--radius-sm);
		color: var(--color-accent-text);
		font-size: var(--font-size-12);
		line-height: var(--space-24);
		white-space: nowrap;
	}

	.episode-overview {
		display: -webkit-box;
		max-width: 75ch;
		margin: var(--space-4) 0 0;
		overflow: hidden;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
		line-height: var(--line-height-body);
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 3;
		line-clamp: 3;
	}

	.episode-duration {
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}

	.episode-play {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: var(--control-min);
		height: var(--control-min);
		border: 1px solid var(--color-border);
		border-radius: 50%;
		color: var(--color-text);
		font-size: var(--font-size-12);
		text-decoration: none;
	}

	.episode-play:hover {
		border-color: var(--color-accent);
		background: var(--color-surface-raised);
	}

	@keyframes pulse {
		from {
			opacity: 0.55;
		}

		to {
			opacity: 1;
		}
	}

	@media (min-width: 640px) {
		.details-section {
			padding-right: var(--space-24);
			padding-left: var(--space-24);
		}

		.section-title {
			font-size: var(--font-size-24);
		}

		.card-grid {
			grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
		}
	}

	@media (min-width: 768px) {
		/*
		 * Éditeur dense : une seule ligne par élément, contrôles à droite.
		 * En dessous de 768 px la ligne s'empile (titre puis contrôles).
		 */
		.playlist-row.reorderable {
			grid-template-areas: 'index handle body controls play';
			grid-template-columns: var(--space-24) var(--space-16) minmax(0, 1fr) auto auto;
			row-gap: 0;
		}

		.playlist-row.reorderable .playlist-index,
		.playlist-row.reorderable .drag-handle {
			align-self: center;
			padding-top: 0;
		}

		.playlist-body {
			flex-direction: row;
			align-items: center;
			gap: var(--space-8);
		}

		.playlist-title {
			flex: 1 1 auto;
			min-width: 0;
			overflow: hidden;
			overflow-wrap: normal;
			text-overflow: ellipsis;
			white-space: nowrap;
		}

		.playlist-meta-line {
			flex: 0 1 auto;
			min-width: 0;
			overflow: hidden;
			flex-wrap: nowrap;
		}

		.playlist-meta,
		.playlist-duration {
			white-space: nowrap;
		}

		.playlist-meta {
			overflow: hidden;
			text-overflow: ellipsis;
		}

		.playlist-controls {
			flex-wrap: nowrap;
		}

		.row-control,
		.playlist-play {
			flex: none;
		}
	}

	@media (min-width: 1024px) {
		.details-section {
			padding-right: var(--space-32);
			padding-left: var(--space-32);
		}
	}

	@media (max-width: 639px) {
		.episode-row {
			grid-template-columns: auto 1fr auto;
		}

		.episode-play {
			grid-column: 3;
			grid-row: 1 / span 2;
			align-self: center;
		}

		.episode-duration {
			grid-column: 2;
			grid-row: 2;
		}
	}

	@media (min-width: 1920px) {
		.section-title {
			font-size: var(--font-size-32);
		}

		.track-title,
		.trailer-title,
		.episode-title {
			font-size: var(--font-size-16);
		}
	}
</style>
