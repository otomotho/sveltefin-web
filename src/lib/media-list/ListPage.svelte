<script lang="ts">
	/* eslint-disable svelte/no-navigation-without-resolve -- routes hash de la référence (#30) */
	import { onMount, untrack } from 'svelte';

	import {
		ApiRequestError,
		createJellyfinApiClient,
		type BaseItemDto,
		type BaseItemKind,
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
	import MediaGridFilterControls from '#lib/media-grid/MediaGridFilterControls.svelte';
	import ScrollSentinel from '#lib/media-grid/ScrollSentinel.svelte';
	import { createMediaGridStore } from '#lib/media-grid/store.svelte.js';
	import type { MediaGridSort } from '#lib/media-grid/routes.js';
	import { DEVICE_NAME } from '#lib/session/device.js';
	import { getSessionStore } from '#lib/session/session.svelte.js';
	import Empty from '#lib/ui/states/Empty.svelte';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import { getUserDataStore } from '#lib/userdata/store.svelte.js';
	import UserDataAlert from '#lib/userdata/UserDataAlert.svelte';

	import MediaList from './MediaList.svelte';
	import type { MediaListColumn } from './columns.js';
	import { buildMediaListRequest } from './request.js';
	import {
		createMediaListSelection,
		type MediaListSelection
	} from './selection.svelte.js';
	import { fetchFolderTrail, type FolderCrumb } from './trail.js';
	import {
		parseMediaListUrlState,
		setMediaListUrlState,
		type MediaListUrlChanges,
		type MediaListViewMode
	} from './url.js';

	interface MediaListUrlAdapter {
		read(): string;
		write(hash: string, mode: 'push' | 'replace'): void;
	}

	let {
		parentId = null,
		type: typeProp = null,
		client: clientProp = undefined,
		userId: userIdProp = undefined,
		storage = undefined,
		url = undefined,
		selection: selectionProp = undefined
	}: {
		/** `parentId` résolu par le routeur ; l'URL partagée reste prioritaire. */
		parentId?: string | null;
		/** `?type=` de `list.js` (Movie, Series, Episode…). */
		type?: string | null;
		client?: JellyfinApiClient | null;
		userId?: string | null;
		storage?: StorageLike | null;
		/** Point d'écriture du hash ; remplaçable en test. */
		url?: MediaListUrlAdapter;
		/** Sélection injectable pour #43 ; une sélection locale par défaut. */
		selection?: MediaListSelection;
	} = $props();

	const defaultUrl: MediaListUrlAdapter = {
		read: () => (typeof window === 'undefined' ? '' : window.location.hash),
		write: (hash, mode) => {
			if (typeof window === 'undefined') return;
			if (mode === 'push') window.history.pushState(window.history.state, '', hash);
			else window.history.replaceState(window.history.state, '', hash);
		}
	};
	const urlAdapter = untrack(() => url ?? defaultUrl);
	const i18n = getI18nStore();
	const session = getSessionStore();

	const initial = (() => {
		const hash = urlAdapter.read();
		return hash.startsWith('#/list') ? parseMediaListUrlState(hash) : parseMediaListUrlState('');
	})();
	const { folderId, listType, initialView } = untrack(() => ({
		folderId: initial.parentId ?? (parentId?.length ? parentId : null),
		listType: initial.type ?? (typeProp?.length ? typeProp : null),
		initialView: initial.view
	}));
	let view = $state<MediaListViewMode>(initialView ?? 'list');

	const { resolvedClient, resolvedUserId, store } = untrack(() => {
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
		getUserDataStore().configure({
			client: resolvedClient,
			userId: resolvedUserId,
			storage: storageLike
		});
		const defaultSort: readonly ItemSortBy[] = folderId
			? ['IsFolder', 'SortName']
			: ['SortName'];
		const initialSort: MediaGridSort = {
			sortBy: (initial.sortBy ?? defaultSort) as ItemSortBy[],
			sortOrder: initial.sortOrder ?? 'Ascending'
		};
		const initialFilters = initial.hasFilterParam ? initial.filters : {};

		const store = createMediaGridStore({
			fetchPage: async (startIndex, sort, filters) => {
				if (!resolvedClient || !resolvedUserId) {
					throw new ApiRequestError('unauthorized', '/Items');
				}
				const request = buildMediaListRequest(
					{ parentId: folderId, type: listType },
					resolvedUserId,
					sort,
					startIndex,
					filters
				);
				return folderId
					? resolvedClient.getDirectoryContents({ ...request, parentId: folderId })
					: resolvedClient.getItems(request);
			},
			initialSort,
			initialFilters,
			initialStartIndex: initial.startIndex,
			onSortChange: (sort) => {
				mediaSelection.clear();
				writeUrl(
					{
						parentId: folderId,
						type: listType,
						sortBy: [...sort.sortBy],
						sortOrder: sort.sortOrder,
						filters: storeRef?.filters ?? initialFilters,
						startIndex: 0
					},
					'push'
				);
			},
			onFiltersChange: (filters) => {
				mediaSelection.clear();
				const currentSort = storeRef?.sort ?? initialSort;
				writeUrl(
					{
						parentId: folderId,
						type: listType,
						sortBy: [...currentSort.sortBy],
						sortOrder: currentSort.sortOrder,
						filters,
						startIndex: 0
					},
					'push'
				);
			},
			onPageChange: (startIndex) => {
				if (startIndex > 0) writeUrl({ startIndex }, 'replace');
			}
		});

		return { resolvedClient, resolvedUserId, store };
	});

	let storeRef: ReturnType<typeof createMediaGridStore> | null = null;
	storeRef = store;

	const mediaSelection = untrack(
		() => selectionProp ?? createMediaListSelection()
	);

	let folderStatus = $state<'idle' | 'loading' | 'ready' | 'error'>(folderId ? 'idle' : 'ready');
	let folderError = $state<unknown>(null);
	let folderItem = $state.raw<BaseItemDto | null>(null);
	let trail = $state.raw<FolderCrumb[]>([]);

	const filterRoute = $derived({
		viewType: 'mixed' as const,
		includeItemTypes: (listType ? [listType as BaseItemKind] : []) as readonly BaseItemKind[]
	});

	const loading = $derived(
		folderStatus === 'loading' || store.status === 'idle' || store.status === 'loading'
	);

	function typeTitle(type: string | null): string | null {
		switch (type) {
			case 'Movie':
				return i18n.t('Movies');
			case 'Series':
				return i18n.t('Shows');
			case 'Season':
				return i18n.t('HeaderSeasons');
			case 'Episode':
				return i18n.t('Episodes');
			case 'Video':
				return i18n.t('HeaderVideos');
			case 'MusicArtist':
				return i18n.t('Artists');
			case 'MusicAlbum':
				return i18n.t('Albums');
			case 'Audio':
				return i18n.t('Songs');
			case 'Playlist':
				return i18n.t('Playlists');
			case 'BoxSet':
				return i18n.t('Collections');
			case 'Book':
				return i18n.t('Books');
			case 'Folder':
				return i18n.t('Folders');
			default:
				return null;
		}
	}

	const title = $derived(folderItem?.Name ?? typeTitle(listType) ?? i18n.t('List'));

	function readHash(): string {
		return urlAdapter.read();
	}

	function writeUrl(changes: MediaListUrlChanges, mode: 'push' | 'replace'): void {
		const current = readHash();
		const base = current.startsWith('#/list') ? current : '#/list';
		const next = setMediaListUrlState(base, changes);
		if (next === current) return;
		urlAdapter.write(next, mode);
	}

	function listHref(id: string): string {
		const parent = `parentId=${encodeURIComponent(id)}`;
		return listType
			? `#/list?${parent}&type=${encodeURIComponent(listType)}`
			: `#/list?${parent}`;
	}

	function itemHref(item: BaseItemDto): string | undefined {
		if (!item.Id) return undefined;
		return item.IsFolder ? listHref(item.Id) : `#/details?id=${encodeURIComponent(item.Id)}`;
	}

	const backHref = $derived.by(() => {
		if (!folderId) return null;
		const parent = trail.length > 1 ? trail[trail.length - 2] : null;
		return parent ? listHref(parent.id) : '#/home';
	});

	async function loadFolder(): Promise<void> {
		if (!folderId) return;

		if (!resolvedClient || !resolvedUserId) {
			folderError = new ApiRequestError('unauthorized', `/Items/${folderId}`);
			folderStatus = 'error';
			return;
		}

		folderStatus = 'loading';
		try {
			const item = await resolvedClient.getItem(folderId, { userId: resolvedUserId });
			if (!item?.Id) throw new ApiRequestError('notFound', `/Items/${folderId}`);
			folderItem = item;
			trail = await fetchFolderTrail(resolvedClient, resolvedUserId, item);
			folderStatus = 'ready';
		} catch (caught) {
			folderError = caught;
			folderStatus = 'error';
		}
	}

	function retryFolder(): void {
		void loadFolder().then(() => {
			if (folderStatus !== 'error') void store.load();
		});
	}

	function onSort(column: MediaListColumn): void {
		const active = store.sortBy.length === column.sortBy.length &&
			store.sortBy.every((value, index) => value === column.sortBy[index]);
		void store.setSort({
			sortBy: column.sortBy,
			sortOrder: active && store.sortOrder === 'Ascending' ? 'Descending' : 'Ascending'
		});
	}

	function onToggle(id: string, selected: boolean): void {
		mediaSelection.setSelected(id, selected);
	}

	function onToggleAll(selected: boolean): void {
		if (selected) {
			mediaSelection.selectAll(
				store.items.map((item) => item.Id).filter((id): id is string => typeof id === 'string')
			);
		}
		else mediaSelection.clear();
	}

	function toggleView(next: MediaListViewMode): void {
		if (view === next) return;
		view = next;
		mediaSelection.clear();
		writeUrl({ view: next === 'grid' ? 'grid' : null }, 'push');
	}

	onMount(() => {
		if (folderId) {
			void loadFolder().then(() => {
				if (folderStatus !== 'error') void store.load();
			});
		} else {
			void store.load();
		}

		// Un `parentId` fourni par le routeur (lien sans query) rend l'URL
		// partageable, comme les grilles de #29.
		const current = readHash();
		const parsed = current.startsWith('#/list') ? parseMediaListUrlState(current) : null;
		if (
			parsed?.parentId !== folderId ||
			parsed?.type !== listType ||
			(!current.startsWith('#/list') && (folderId !== null || listType !== null))
		) {
			writeUrl({ parentId: folderId, type: listType }, 'replace');
		}
	});
</script>

<div class="list-page" data-testid="media-list-page">
	<UserDataAlert />
	<div class="page-header">
		<div class="title-row">
			{#if backHref}
				<a class="back" href={backHref} data-testid="media-list-back" aria-label={i18n.t('ButtonBack')}>
					<svg viewBox="0 0 20 20" aria-hidden="true">
						<path
							d="M12.5 4.5 7 10l5.5 5.5"
							fill="none"
							stroke="currentColor"
							stroke-width="1.8"
							stroke-linecap="round"
							stroke-linejoin="round"
						/>
					</svg>
				</a>
			{/if}

			<div class="title-stack">
				{#if trail.length > 1}
					<nav
						class="breadcrumb"
						data-testid="media-list-breadcrumb"
						aria-label={i18n.t('App.Breadcrumb')}
					>
						<ol>
							{#each trail as crumb, index (crumb.id)}
								<li>
									{#if index < trail.length - 1}
										<a href={listHref(crumb.id)}>{crumb.name}</a>
									{:else}
										<span aria-current="page">{crumb.name}</span>
									{/if}
								</li>
							{/each}
						</ol>
					</nav>
				{/if}
				<h1 class="page-title">{title}</h1>
			</div>

			<div class="view-toggle" role="group" aria-label={i18n.t('ViewSettings')}>
				<button
					class="view-button"
					type="button"
					data-testid="media-list-view-list"
					aria-pressed={view === 'list'}
					aria-label={i18n.t('ListView')}
					onclick={() => toggleView('list')}
				>
					<svg viewBox="0 0 20 20" aria-hidden="true">
						<path
							d="M3 5h14M3 10h14M3 15h14"
							fill="none"
							stroke="currentColor"
							stroke-width="1.8"
							stroke-linecap="round"
						/>
					</svg>
				</button>
				<button
					class="view-button"
					type="button"
					data-testid="media-list-view-grid"
					aria-pressed={view === 'grid'}
					aria-label={i18n.t('GridView')}
					onclick={() => toggleView('grid')}
				>
					<svg viewBox="0 0 20 20" aria-hidden="true">
						<path d="M3 3h6v6H3zM11 3h6v6h-6zM3 11h6v6H3zM11 11h6v6h-6z" fill="currentColor" />
					</svg>
				</button>
			</div>
		</div>

		<div class="toolbar">
			<MediaGridFilterControls
				store={store}
				route={filterRoute}
				client={resolvedClient}
				userId={resolvedUserId}
				parentId={folderId}
				idPrefix="list"
				panelAlign="start"
			/>
		</div>
	</div>

	{#if folderStatus === 'error'}
		<ErrorState error={folderError} headingLevel={2} onRetry={retryFolder} />
	{:else}
		{#if mediaSelection.count > 0}
			<div class="selection-bar" data-testid="media-list-selection-count" aria-live="polite">
				<span>{i18n.t('App.SelectionCount', [String(mediaSelection.count)])}</span>
				<button class="clear-selection" type="button" onclick={() => mediaSelection.clear()}>
					{i18n.t('App.ClearSelection')}
				</button>
			</div>
		{/if}

		{#if view === 'grid'}
			<MediaGrid
				grid={store}
				shape="portrait"
				hrefFor={itemHref}
				baseUrl={resolvedClient?.baseUrl ?? ''}
				accessToken={resolvedClient?.accessToken}
			/>
		{:else if loading}
			<MediaList
				skeletonCount={10}
				testId="media-list-loading"
				sort={store.sort}
				selection={mediaSelection}
				hrefFor={itemHref}
				onSort={onSort}
				onToggle={onToggle}
				onToggleAll={onToggleAll}
			/>
		{:else if store.status === 'error'}
			<ErrorState error={store.error} headingLevel={2} onRetry={() => store.retry()} />
		{:else if store.status === 'empty'}
			<Empty title={i18n.t('MessageNoItemsAvailable')} headingLevel={2} />
		{:else}
			<MediaList
				items={store.items}
				sort={store.sort}
				selection={mediaSelection}
				hrefFor={itemHref}
				onSort={onSort}
				onToggle={onToggle}
				onToggleAll={onToggleAll}
			/>

			{#if store.pageError}
				<div class="page-error" data-testid="media-list-page-error">
					<ErrorState error={store.pageError} headingLevel={3} onRetry={() => store.retryPage()} />
				</div>
			{:else if store.hasMore}
				<ScrollSentinel
					testId="media-list-sentinel"
					onVisible={() => void store.loadMore()}
				/>
			{/if}
		{/if}
	{/if}
</div>

<style>
	.list-page {
		display: flex;
		flex-direction: column;
		width: 100%;
		max-width: var(--content-max);
		min-width: 0;
		margin: 0 auto;
		padding: var(--space-24) var(--space-16) calc(var(--space-48) + var(--safe-area-bottom));
	}

	.page-header {
		display: flex;
		flex-direction: column;
		gap: var(--space-12);
		margin-bottom: var(--space-16);
	}

	.title-row {
		display: flex;
		align-items: center;
		gap: var(--space-8);
	}

	.back {
		display: inline-flex;
		flex: none;
		align-items: center;
		justify-content: center;
		width: var(--control-min);
		height: var(--control-min);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
	}

	.back:hover {
		border-color: var(--color-accent);
		background: var(--color-surface-raised);
	}

	.back:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
	}

	.back svg {
		width: 20px;
		height: 20px;
	}

	.title-stack {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: var(--space-4);
		min-width: 0;
	}

	.breadcrumb ol {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-4);
		margin: 0;
		padding: 0;
		list-style: none;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
	}

	.breadcrumb li {
		display: inline-flex;
		align-items: center;
		gap: var(--space-4);
		min-width: 0;
	}

	.breadcrumb li + li::before {
		content: '/';
		color: var(--color-text-muted);
	}

	.breadcrumb a {
		color: var(--color-accent-text);
		text-decoration: none;
	}

	.breadcrumb a:hover {
		text-decoration: underline;
	}

	.breadcrumb a:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
		border-radius: var(--radius-sm);
	}

	.breadcrumb [aria-current='page'] {
		color: var(--color-text);
	}

	.page-title {
		margin: 0;
		overflow: hidden;
		font-size: var(--font-size-32);
		line-height: var(--line-height-tight);
		letter-spacing: -0.02em;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.view-toggle {
		display: inline-flex;
		flex: none;
		gap: var(--space-4);
	}

	.view-button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: var(--control-min);
		height: var(--control-min);
		padding: 0;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text-muted);
		cursor: pointer;
	}

	.view-button svg {
		width: 20px;
		height: 20px;
	}

	.view-button:hover {
		border-color: var(--color-accent);
		color: var(--color-text);
	}

	.view-button[aria-pressed='true'] {
		border-color: var(--color-accent);
		background: var(--color-accent-soft);
		color: var(--color-text);
	}

	.view-button:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
	}

	.toolbar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-8);
		min-width: 0;
	}

	.selection-bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-12);
		margin-bottom: var(--space-8);
		padding: var(--space-8) var(--space-12);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-accent-soft);
		font-size: var(--font-size-14);
	}

	.clear-selection {
		min-height: 32px;
		padding: 0 var(--space-12);
		border: 1px solid transparent;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--color-accent-text);
		font-family: var(--font-sans);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-bold);
		cursor: pointer;
	}

	.clear-selection:hover {
		border-color: var(--color-accent);
	}

	.clear-selection:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
	}

	.page-error {
		margin-top: var(--space-24);
	}

	.page-error :global(.title) {
		font-size: var(--font-size-16);
	}

	.page-error :global(.message) {
		margin-top: var(--space-8);
		font-size: var(--font-size-14);
	}

	@media (min-width: 640px) {
		.list-page {
			padding-right: var(--space-24);
			padding-left: var(--space-24);
		}

		.page-header {
			flex-direction: row;
			flex-wrap: wrap;
			align-items: center;
			justify-content: space-between;
			gap: var(--space-12) var(--space-24);
		}

		.title-row {
			flex: 1;
			min-width: 0;
		}

		.page-title {
			font-size: var(--font-size-40);
		}

		.toolbar {
			flex-basis: 100%;
		}
	}

	@media (min-width: 1024px) {
		.list-page {
			padding: var(--space-32) var(--space-32) calc(var(--space-64) + var(--safe-area-bottom));
		}
	}

	@media (min-width: 1920px) {
		.back,
		.view-button {
			width: var(--control-tv);
			height: var(--control-tv);
		}

		.breadcrumb ol {
			font-size: var(--font-size-20);
		}
	}
</style>
