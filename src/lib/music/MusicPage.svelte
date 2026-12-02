<script lang="ts">
	import { onMount, untrack } from 'svelte';

	import {
		ApiRequestError,
		createJellyfinApiClient,
		type BaseItemDto,
		type ItemSortBy,
		type JellyfinApiClient
	} from '#lib/api/index.js';
	import {
		defaultStorage,
		getLastUsedServer,
		getServerAddress,
		readCredentials,
		type StorageLike
	} from '#lib/connection/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import MediaGrid from '#lib/media-grid/MediaGrid.svelte';
	import type { MediaGridSort } from '#lib/media-grid/routes.js';
	import { createMediaGridStore, type MediaGridStore } from '#lib/media-grid/store.svelte.js';
	import { createPrefsStore, libraryViewPref, type PrefsStore } from '#lib/prefs/index.js';
	import { DEVICE_NAME } from '#lib/session/device.js';
	import { getSessionStore } from '#lib/session/session.svelte.js';
	import { cardImage, imageUrl, type CardShape } from '#lib/ui/media-card/image.js';

	import MusicGenres from './MusicGenres.svelte';
	import MusicSongList from './MusicSongList.svelte';
	import MusicToolbar from './MusicToolbar.svelte';
	import {
		MUSIC_TABS,
		buildAlbumArtistsRequest,
		buildAlbumsRequest,
		buildSongsRequest,
		defaultMusicTab,
		musicSortOptions,
		resolveMusicSort,
		type MusicTab,
		type MusicTabId
	} from './model.js';
	import {
		createPlaybackRequest,
		shufflePlaybackRequest,
		type PlaybackRequest
	} from './playback.js';

	let {
		client: clientProp = undefined,
		userId: userIdProp = undefined,
		prefs: prefsProp = undefined,
		storage = undefined,
		onPlaybackRequest = undefined
	}: {
		client?: JellyfinApiClient | null;
		userId?: string | null;
		prefs?: PrefsStore;
		storage?: StorageLike | null;
		onPlaybackRequest?: (request: PlaybackRequest) => void;
	} = $props();

	const i18n = getI18nStore();
	const session = getSessionStore();

	const { resolvedClient, resolvedUserId, stores } = untrack(() => {
		const storageLike = storage === undefined ? defaultStorage() : storage;

		function resolveClient(): JellyfinApiClient | null {
			const credentials = readCredentials(storageLike);
			const server =
				(session.serverId
					? credentials.Servers.find((entry) => entry.Id === session.serverId)
					: undefined) ?? getLastUsedServer(credentials);
			const baseUrl = server ? getServerAddress(server) : undefined;

			if (!server?.AccessToken || !baseUrl) return null;

			return createJellyfinApiClient({
				baseUrl,
				accessToken: server.AccessToken,
				deviceInfo: { id: session.deviceId, name: DEVICE_NAME }
			});
		}

		const resolvedUserId = userIdProp ?? session.currentUser?.id ?? null;
		const resolvedClient = clientProp !== undefined ? clientProp : resolveClient();
		const prefsStore =
			prefsProp ?? createPrefsStore({ storage: storageLike, userId: resolvedUserId });

		function requireClient(): { client: JellyfinApiClient; userId: string } {
			if (!resolvedClient || !resolvedUserId) {
				throw new ApiRequestError('unauthorized', '/Items');
			}
			return { client: resolvedClient, userId: resolvedUserId };
		}

		function initialSort(tab: MusicTab): MediaGridSort {
			const pref = libraryViewPref(tab.viewType, null, ['SortName']);
			const stored = prefsStore.get(pref);
			return resolveMusicSort(tab.id, {
				sortBy: stored.SortBy as ItemSortBy[],
				sortOrder: stored.SortOrder
			});
		}

		const albumsTab = MUSIC_TABS[0]!;
		const songsTab = MUSIC_TABS[2]!;

		const albums = createMediaGridStore({
			fetchPage: (startIndex, sort) => {
				const { client, userId } = requireClient();
				return client.getAlbums(buildAlbumsRequest(userId, sort, startIndex));
			},
			initialSort: initialSort(albumsTab),
			onSortChange: (sort) =>
				prefsStore.set(libraryViewPref(albumsTab.viewType, null, ['SortName']), {
					SortBy: [...sort.sortBy],
					SortOrder: sort.sortOrder
				})
		});

		const albumArtists = createMediaGridStore({
			fetchPage: (startIndex) => {
				const { client, userId } = requireClient();
				return client.getArtists(buildAlbumArtistsRequest(userId, startIndex));
			}
		});

		const songs = createMediaGridStore({
			fetchPage: (startIndex, sort) => {
				const { client, userId } = requireClient();
				return client.getSongs(buildSongsRequest(userId, sort, startIndex));
			},
			initialSort: initialSort(songsTab),
			onSortChange: (sort) =>
				prefsStore.set(libraryViewPref(songsTab.viewType, null, ['SortName']), {
					SortBy: [...sort.sortBy],
					SortOrder: sort.sortOrder
				})
		});

		return {
			resolvedClient,
			resolvedUserId,
			stores: { albums, albumartists: albumArtists, songs } as Record<
				Exclude<MusicTabId, 'genres'>,
				MediaGridStore
			>
		};
	});

	const DEFAULT_SORT: MediaGridSort = { sortBy: ['SortName'], sortOrder: 'Ascending' };
	let activeTab = $state<MusicTabId>(defaultMusicTab.id);
	let queueMessage = $state('');
	let loadedTabs = $state.raw<MusicTabId[]>(['albums']);

	const tabDefinition = $derived(
		MUSIC_TABS.find((tab) => tab.id === activeTab) ?? defaultMusicTab
	);
	const activeStore = $derived(activeTab === 'genres' ? null : stores[activeTab]);
	const sortOptions = $derived(musicSortOptions(activeTab));
	const headerItem = $derived<BaseItemDto | null>(activeStore ? (activeStore.items[0] ?? null) : null);
	const headerImage = $derived(headerItem ? cardImage(headerItem, 'square') : null);
	const headerUrl = $derived(
		headerImage && resolvedClient?.baseUrl
			? imageUrl(resolvedClient.baseUrl, resolvedClient.accessToken, headerImage, 'square')
			: null
	);
	let failedHeader = $state<string | null>(null);
	const showHeader = $derived(headerUrl !== null && headerUrl !== failedHeader);

	function selectTab(tab: MusicTab): void {
		if (activeTab === tab.id) return;

		activeTab = tab.id;
		queueMessage = '';

		if (tab.id !== 'genres' && !loadedTabs.includes(tab.id)) {
			loadedTabs = [...loadedTabs, tab.id];
			void stores[tab.id].load();
		}
	}

	function onTabKeydown(event: KeyboardEvent, index: number): void {
		let next: number;

		switch (event.key) {
			case 'ArrowRight':
				next = (index + 1) % MUSIC_TABS.length;
				break;
			case 'ArrowLeft':
				next = (index - 1 + MUSIC_TABS.length) % MUSIC_TABS.length;
				break;
			case 'Home':
				next = 0;
				break;
			case 'End':
				next = MUSIC_TABS.length - 1;
				break;
			default:
				return;
		}

		event.preventDefault();
		const tab = MUSIC_TABS[next]!;
		selectTab(tab);
		document.getElementById(`music-tab-${tab.id}`)?.focus();
	}

	function changeSort(sort: MediaGridSort): void {
		void activeStore?.setSort(sort);
	}

	function toggleOrder(): void {
		const store = activeStore;
		if (!store) return;
		void store.setSort({
			sortBy: store.sortBy,
			sortOrder: store.sortOrder === 'Ascending' ? 'Descending' : 'Ascending'
		});
	}

	function prepareQueue(shuffle: boolean): void {
		const store = activeStore;
		if (!store) return;

		const request = createPlaybackRequest(store.items, {
			source: activeTab === 'songs' ? 'songs' : 'library'
		});
		if (!request) return;

		const prepared = shuffle ? shufflePlaybackRequest(request) : request;
		onPlaybackRequest?.(prepared);
		queueMessage = i18n.t('App.MusicQueueReady', [String(prepared.itemIds.length)]);
	}

	function playItem(item: BaseItemDto): void {
		const request = createPlaybackRequest([item], { source: 'songs' });
		if (!request) return;

		onPlaybackRequest?.(request);
		queueMessage = i18n.t('App.MusicQueueReady', [String(request.itemIds.length)]);
	}

	onMount(() => {
		void stores.albums.load();
	});
</script>

<div class="music-page" data-testid="music-page">
	<header class="music-header">
		{#if showHeader && headerUrl}
			<img
				class="header-art"
				src={headerUrl}
				alt=""
				width="120"
				height="120"
				onerror={() => (failedHeader = headerUrl)}
			/>
		{/if}
		<h1 class="page-title">{i18n.t('TabMusic')}</h1>
	</header>

	<div class="tabs" role="tablist" aria-label={i18n.t('TabMusic')}>
		{#each MUSIC_TABS as tab, index (tab.id)}
			<button
				id={`music-tab-${tab.id}`}
				class="tab"
				type="button"
				role="tab"
				aria-selected={activeTab === tab.id}
				aria-controls="music-panel"
				tabindex={activeTab === tab.id ? 0 : -1}
				onclick={() => selectTab(tab)}
				onkeydown={(event) => onTabKeydown(event, index)}
			>
				{i18n.t(tab.labelKey)}
			</button>
		{/each}
	</div>

	<div id="music-panel" class="panel" role="tabpanel" aria-labelledby={`music-tab-${activeTab}`}>
		{#if tabDefinition.sortable || tabDefinition.playable}
			<MusicToolbar
				tab={activeTab}
				{sortOptions}
				sort={activeStore?.sort ?? DEFAULT_SORT}
				canPlay={tabDefinition.playable && (activeStore?.items.length ?? 0) > 0}
				{queueMessage}
				onSortChange={changeSort}
				onToggleOrder={toggleOrder}
				onPlayAll={() => prepareQueue(false)}
				onShuffle={() => prepareQueue(true)}
			/>
		{/if}

		{#if activeTab === 'genres'}
			<MusicGenres
				client={resolvedClient}
				userId={resolvedUserId}
				baseUrl={resolvedClient?.baseUrl ?? ''}
				accessToken={resolvedClient?.accessToken}
			/>
		{:else if activeTab === 'songs'}
			<MusicSongList store={stores.songs} onPlay={playItem} />
		{:else if activeStore}
			<MediaGrid
				grid={activeStore}
				shape={tabDefinition.shape as CardShape}
				baseUrl={resolvedClient?.baseUrl ?? ''}
				accessToken={resolvedClient?.accessToken}
			/>
		{/if}
	</div>
</div>

<style>
	.music-page {
		display: flex;
		flex-direction: column;
		width: 100%;
		max-width: var(--content-max);
		min-width: 0;
		margin: 0 auto;
		padding: var(--space-24) var(--space-16) calc(var(--space-48) + var(--safe-area-bottom));
	}

	.music-header {
		display: flex;
		align-items: center;
		gap: var(--space-16);
		min-width: 0;
		margin-bottom: var(--space-24);
	}

	.header-art {
		flex: none;
		width: 88px;
		height: 88px;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
		object-fit: cover;
	}

	.page-title {
		margin: 0;
		font-size: var(--font-size-32);
		line-height: var(--line-height-tight);
		letter-spacing: -0.02em;
		text-wrap: balance;
	}

	.tabs {
		display: flex;
		gap: var(--space-4);
		overflow-x: auto;
		margin-bottom: var(--space-24);
		padding-bottom: var(--space-4);
		border-bottom: 1px solid var(--color-border);
		scrollbar-width: thin;
	}

	.tab {
		flex: none;
		min-height: var(--control-min);
		padding: 0 var(--space-16);
		border: 1px solid transparent;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--color-text-muted);
		font-family: var(--font-sans);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-bold);
		cursor: pointer;
	}

	.tab:hover {
		border-color: var(--color-border);
		background: var(--color-surface);
		color: var(--color-text);
	}

	.tab[aria-selected='true'] {
		border-color: var(--color-accent);
		background: var(--color-accent-soft);
		color: var(--color-text);
	}

	.tab:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
	}

	.panel {
		min-width: 0;
	}

	@media (min-width: 640px) {
		.music-page {
			padding-right: var(--space-24);
			padding-left: var(--space-24);
		}

		.header-art {
			width: 104px;
			height: 104px;
		}

		.page-title {
			font-size: var(--font-size-40);
		}

		.tab {
			font-size: var(--font-size-16);
		}
	}

	@media (min-width: 1024px) {
		.music-page {
			padding: var(--space-32) var(--space-32) calc(var(--space-64) + var(--safe-area-bottom));
		}

		.header-art {
			width: 120px;
			height: 120px;
		}
	}

	@media (min-width: 1920px) {
		.tab {
			min-height: var(--control-tv);
			font-size: var(--font-size-20);
		}
	}
</style>
