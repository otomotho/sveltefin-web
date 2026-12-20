<script lang="ts">
	import { onMount, untrack } from 'svelte';

	import {
		ApiRequestError,
		createJellyfinApiClient,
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
	import { createMediaListSelection } from '#lib/media-list/selection.svelte.js';
	import AddToPlaylistDialog from '#lib/playlists/AddToPlaylistDialog.svelte';
	import PlaylistBulkBar from '#lib/playlists/PlaylistBulkBar.svelte';
	import PlaylistDialog from '#lib/playlists/PlaylistDialog.svelte';
	import {
		createPlaybackRequest,
		shufflePlaybackRequest,
		type PlaybackRequest
	} from '#lib/music/playback.js';
	import { createPrefsStore, libraryViewPref, type PrefsStore } from '#lib/prefs/index.js';
	import { DEVICE_NAME } from '#lib/session/device.js';
	import { getSessionStore } from '#lib/session/session.svelte.js';
	import { getUserDataStore } from '#lib/userdata/store.svelte.js';
	import UserDataAlert from '#lib/userdata/UserDataAlert.svelte';

	import MediaGrid from './MediaGrid.svelte';
	import MediaGridAlphaPicker from './MediaGridAlphaPicker.svelte';
	import MediaGridFilterControls from './MediaGridFilterControls.svelte';
	import { isFilterActive, type MediaGridFilters } from './filters.js';
	import {
		MEDIA_GRID_ROUTES,
		buildMediaGridRequest,
		getMediaGridSortOptions,
		sortOptionId,
		type MediaGridRoute,
		type MediaGridRouteId,
		type MediaGridSort
	} from './routes.js';
	import { autoCardShape } from './shape.js';
	import { createMediaGridStore } from './store.svelte.js';
	import { parseMediaGridUrlState, setMediaGridUrlState, type MediaGridUrlChanges } from './url.js';

	let {
		routeId,
		client: clientProp = undefined,
		userId: userIdProp = undefined,
		prefs: prefsProp = undefined,
		storage = undefined,
		url = undefined,
		onPlaybackRequest = undefined
	}: {
		routeId: MediaGridRouteId;
		client?: JellyfinApiClient | null;
		userId?: string | null;
		prefs?: PrefsStore;
		storage?: StorageLike | null;
		/** Point d’écriture du hash ; remplaçable en test. */
		url?: MediaGridUrlAdapter;
		onPlaybackRequest?: (request: PlaybackRequest) => void;
	} = $props();

	interface MediaGridUrlAdapter {
		read(): string;
		write(hash: string, mode: 'push' | 'replace'): void;
	}

	const defaultUrl: MediaGridUrlAdapter = {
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
	const route: MediaGridRoute = $derived(MEDIA_GRID_ROUTES[routeId]);
	const sortOptions = $derived(getMediaGridSortOptions(route));

	const initialUrl = (() => {
		const hash = urlAdapter.read();
		// Un composant monté hors de sa route (tests, aperçu) n’hérite pas de l’état
		// d’URL d’un autre écran.
		if (hash.length > 0 && hash.split('?')[0] !== `#/${routeId}`) {
			return parseMediaGridUrlState('');
		}
		return parseMediaGridUrlState(hash);
	})();
	let activeParentId = initialUrl.topParentId;
	let storeRef: ReturnType<typeof createMediaGridStore> | null = null;

	// Comme l'accueil : les injections ne sont lues qu'au montage, une session qui
	// change ne reconstruit pas la grille sous le rendu.
	const { resolvedClient, resolvedUserId, prefsStore, sortPref, store } = untrack(() => {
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
		const prefsStore =
			prefsProp ?? createPrefsStore({ storage: storageLike, userId: resolvedUserId });
		const sortPref = libraryViewPref(route.viewType, null, route.defaultSortBy);
		const stored = prefsStore.get(sortPref);
		// Une valeur de préférence inconnue (version future, ancien écran) ne doit
		// pas désynchroniser la liste déroulante et la requête.
		const storedSortValid = sortOptionId(stored.SortBy, sortOptions) !== null;
		const urlSortValid = initialUrl.sortBy
			? sortOptionId(initialUrl.sortBy, sortOptions) !== null
			: false;
		const initialSort: MediaGridSort = urlSortValid
			? {
					sortBy: initialUrl.sortBy as ItemSortBy[],
					sortOrder: initialUrl.sortOrder ?? stored.SortOrder
				}
			: {
					sortBy: storedSortValid ? (stored.SortBy as ItemSortBy[]) : route.defaultSortBy,
					sortOrder: initialUrl.sortOrder ?? stored.SortOrder
				};
		const initialFilters = initialUrl.hasFilterParam ? initialUrl.filters : (stored.Filters ?? {});

		const store = createMediaGridStore({
			// Les playlists passent par `getPlaylists` (même `/Items`, types et
			// récursivité forcés) ; les autres routes gardent `getItems`.
			fetchPage: async (startIndex, sort, filters, nameStartsWith) => {
				if (!resolvedClient || !resolvedUserId) {
					throw new ApiRequestError('unauthorized', '/Items');
				}
				const request = buildMediaGridRequest(
					route,
					resolvedUserId,
					sort,
					startIndex,
					filters,
					activeParentId,
					nameStartsWith
				);
				return routeId === 'playlists'
					? resolvedClient.getPlaylists(request)
					: resolvedClient.getItems(request);
			},
			initialSort,
			initialFilters,
			initialNameStartsWith: initialUrl.nameStartsWith,
			initialStartIndex: initialUrl.startIndex,
			onSortChange: (sort) => {
				const filters = storeRef?.filters ?? initialFilters;
				writePreference(sort, filters);
				writeUrl(
					{
						sortBy: [...sort.sortBy],
						sortOrder: sort.sortOrder,
						filters,
						startIndex: 0
					},
					'push'
				);
			},
			onFiltersChange: (filters) => {
				const currentSort = storeRef?.sort ?? initialSort;
				writePreference(currentSort, filters);
				writeUrl(
					{
						sortBy: [...currentSort.sortBy],
						sortOrder: currentSort.sortOrder,
						filters,
						startIndex: 0
					},
					'push'
				);
			},
			onPageChange: (startIndex) => {
				// La première page d’une grille neuve garde une URL nue ; les pages
				// suivantes sont partageables.
				if (startIndex > 0) writeUrl({ startIndex }, 'replace');
			}
		});

		return { resolvedClient, resolvedUserId, prefsStore, sortPref, store };
	});
	storeRef = store;

	const title = $derived(i18n.t(route.titleKey));
	const selectedSort = $derived(sortOptionId(store.sortBy, sortOptions) ?? 'name');
	const orderLabel = $derived(
		store.sortOrder === 'Descending' ? i18n.t('Descending') : i18n.t('Ascending')
	);
	// `CardShape.Auto` de la référence : la forme suit les items une fois chargés.
	const shape = $derived(route.autoShape ? autoCardShape(store.items, route.shape) : route.shape);
	const canPlay = $derived(route.playable === true && store.items.length > 0);
	let queueMessage = $state('');

	// Sélection multiple des bibliothèques : un seul lot pour la playlist.
	const selection = untrack(() => createMediaListSelection());
	let selectMode = $state(false);
	let standaloneAddItems = $state<readonly string[] | null>(null);
	let standaloneCreateItems = $state<readonly string[]>([]);
	let standaloneCreateOpen = $state(false);
	let newPlaylistOpen = $state(false);
	const isPlaylists = $derived(routeId === 'playlists');

	function toggleSelectMode(): void {
		selectMode = !selectMode;
		if (!selectMode) selection.clear();
	}

	function addSingleToPlaylist(item: { Id?: string | null }): void {
		if (!item.Id) return;
		standaloneAddItems = [item.Id];
	}

	function createFromStandalone(): void {
		standaloneCreateItems = standaloneAddItems ?? [];
		standaloneAddItems = null;
		standaloneCreateOpen = true;
	}

	function readHash(): string {
		return urlAdapter.read();
	}

	function writeUrl(changes: MediaGridUrlChanges, mode: 'push' | 'replace'): void {
		const current = readHash().startsWith('#/') ? readHash() : `#/${routeId}`;
		const next = setMediaGridUrlState(current, changes);
		if (next === readHash()) return;

		urlAdapter.write(next, mode);
	}

	function writePreference(sort: MediaGridSort, filters: MediaGridFilters): void {
		prefsStore.set(sortPref, {
			SortBy: [...sort.sortBy],
			SortOrder: sort.sortOrder,
			...(isFilterActive(filters) ? { Filters: filters } : {})
		});
	}

	function sameSort(left: MediaGridSort, right: MediaGridSort): boolean {
		return (
			left.sortOrder === right.sortOrder &&
			left.sortBy.length === right.sortBy.length &&
			left.sortBy.every((value, index) => value === right.sortBy[index])
		);
	}

	function onSortChange(event: Event): void {
		const value = (event.currentTarget as HTMLSelectElement).value;
		const option = sortOptions.find((candidate) => candidate.id === value);
		if (!option) return;

		void store.setSort({ sortBy: option.sortBy, sortOrder: store.sortOrder });
	}

	function toggleOrder(): void {
		void store.setSort({
			sortBy: store.sortBy,
			sortOrder: store.sortOrder === 'Ascending' ? 'Descending' : 'Ascending'
		});
	}

	/** Prépare la file de lecture (#22) ; aucun lecteur en M2/M3. */
	function prepareQueue(shuffle: boolean): void {
		const request = createPlaybackRequest(store.items, { source: 'library' });
		if (!request) return;

		const prepared = shuffle ? shufflePlaybackRequest(request) : request;
		onPlaybackRequest?.(prepared);
		queueMessage = i18n.t('App.MusicQueueReady', [String(prepared.itemIds.length)]);
	}

	onMount(() => {
		void store.load();

		// Une préférence non triviale sans état d'URL rend l'entrée d'historique
		// partageable, sans ajouter de paramètres aux grilles neuves.
		if (
			!initialUrl.hasFilterParam &&
			!initialUrl.sortBy &&
			!initialUrl.sortOrder &&
			(isFilterActive(storeRef?.filters) ||
				!sameSort(
					{
						sortBy: (storeRef?.sortBy ?? route.defaultSortBy) as readonly ItemSortBy[],
						sortOrder: storeRef?.sortOrder ?? 'Ascending'
					},
					{ sortBy: route.defaultSortBy, sortOrder: 'Ascending' }
				))
		) {
			writeUrl(
				{
					sortBy: [...(storeRef?.sortBy ?? route.defaultSortBy)],
					sortOrder: storeRef?.sortOrder ?? 'Ascending',
					filters: storeRef?.filters ?? {},
					startIndex: initialUrl.startIndex
				},
				'replace'
			);
		}
	});
</script>

<div class="library-page" data-testid="media-grid-page" data-route-id={routeId}>
	<UserDataAlert />
	<div class="page-header">
		<h1 class="page-title">{title}</h1>

		<!-- État de pagination, comme la référence (« 1-100 sur 298 ») : la grille
		     charge par pages successives, l'utilisateur doit savoir où il en est. -->
		{#if store.total !== null && store.items.length > 0}
			<p class="range-status" data-testid="media-grid-range">
				{i18n.t('App.ItemsRange', [1, store.items.length, store.total])}
			</p>
		{/if}

		<div class="toolbar">
			<div class="sort-group" role="group" aria-label={i18n.t('Sort')}>
				<label class="sort-label" for={`${routeId}-sort`}>{i18n.t('Sort')}</label>
				<select
					id={`${routeId}-sort`}
					class="sort-select"
					value={selectedSort}
					onchange={onSortChange}
				>
					{#each sortOptions as option (option.id)}
						<option value={option.id}>{i18n.t(option.labelKey)}</option>
					{/each}
				</select>
				<button class="order-button" type="button" onclick={toggleOrder}>
					{orderLabel}
				</button>
			</div>

			<MediaGridFilterControls
				{store}
				{route}
				client={resolvedClient}
				userId={resolvedUserId}
				parentId={activeParentId}
				idPrefix={routeId}
			/>

			{#if route.playable}
				<div class="play-group" role="group" aria-label={i18n.t('Play')}>
					<button
						class="play-button primary"
						type="button"
						disabled={!canPlay}
						onclick={() => prepareQueue(false)}
					>
						{i18n.t('HeaderPlayAll')}
					</button>
					<button
						class="play-button"
						type="button"
						disabled={!canPlay}
						onclick={() => prepareQueue(true)}
					>
						{i18n.t('Shuffle')}
					</button>
				</div>
			{/if}

			{#if isPlaylists}
				<button
					class="play-button primary"
					type="button"
					data-testid="new-playlist-button"
					onclick={() => (newPlaylistOpen = true)}
				>
					{i18n.t('NewPlaylist')}
				</button>
			{:else}
				<button
					class="order-button"
					type="button"
					aria-pressed={selectMode}
					data-testid="select-mode-toggle"
					onclick={toggleSelectMode}
				>
					{selectMode ? i18n.t('App.PlaylistSelectDone') : i18n.t('Select')}
				</button>
			{/if}
		</div>

		{#if route.playable}
			<p class="queue-status" role="status" aria-live="polite">{queueMessage}</p>
		{/if}
	</div>

	{#if selectMode && selection.count > 0}
		<PlaylistBulkBar
			{selection}
			client={resolvedClient}
			userId={resolvedUserId}
			onDone={() => (selectMode = false)}
		/>
	{/if}

	<div class="grid-layout">
		<div class="grid-main">
			<MediaGrid
				grid={store}
				{shape}
				skeletonShape={route.autoShape ? 'backdrop' : shape}
				baseUrl={resolvedClient?.baseUrl ?? ''}
				accessToken={resolvedClient?.accessToken}
				selection={selectMode ? selection : undefined}
				onAddToPlaylist={isPlaylists ? undefined : addSingleToPlaylist}
			/>
		</div>

		<div class="alpha-slot">
			<MediaGridAlphaPicker
				value={store.nameStartsWith}
				onSelect={(letter) => {
					void store.setNameStartsWith(letter);
					writeUrl({ nameStartsWith: letter, startIndex: 0 }, 'push');
				}}
			/>
		</div>
	</div>

	{#if newPlaylistOpen}
		<PlaylistDialog
			open={newPlaylistOpen}
			mode="create"
			client={resolvedClient}
			userId={resolvedUserId}
			onClose={() => (newPlaylistOpen = false)}
			onSaved={(playlistId) => {
				newPlaylistOpen = false;
				if (playlistId && typeof window !== 'undefined') {
					window.location.hash = `#/details?id=${playlistId}`;
				}
			}}
		/>
	{/if}

	{#if standaloneAddItems}
		<AddToPlaylistDialog
			open={standaloneAddItems !== null}
			itemIds={standaloneAddItems}
			client={resolvedClient}
			userId={resolvedUserId}
			onClose={() => (standaloneAddItems = null)}
			onAdded={() => (standaloneAddItems = null)}
			onCreateNew={createFromStandalone}
		/>
	{/if}

	{#if standaloneCreateOpen}
		<PlaylistDialog
			open={standaloneCreateOpen}
			mode="create"
			itemIds={standaloneCreateItems}
			client={resolvedClient}
			userId={resolvedUserId}
			onClose={() => (standaloneCreateOpen = false)}
			onSaved={() => (standaloneCreateOpen = false)}
		/>
	{/if}
</div>

<style>
	.library-page {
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
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-12) var(--space-24);
		margin-bottom: var(--space-24);
	}

	.page-title {
		margin: 0;
		font-size: var(--font-size-32);
		line-height: var(--line-height-tight);
		letter-spacing: -0.02em;
		text-wrap: balance;
	}

	.range-status {
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
	}

	.toolbar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-12) var(--space-24);
	}

	.sort-group,
	.play-group {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-8);
	}

	.sort-label {
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-medium);
	}

	.sort-select,
	.order-button,
	.play-button {
		min-height: var(--control-min);
		padding: 0 var(--space-12);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font-family: var(--font-sans);
		font-size: var(--font-size-14);
	}

	.order-button,
	.play-button {
		font-weight: var(--font-weight-bold);
		cursor: pointer;
	}

	.play-button {
		padding: 0 var(--space-16);
	}

	.play-button.primary {
		border-color: var(--color-accent);
		background: var(--color-accent);
		color: var(--color-on-accent);
	}

	.order-button:hover,
	.play-button:hover:not(:disabled) {
		border-color: var(--color-accent);
		background: var(--color-surface-raised);
	}

	.play-button.primary:hover:not(:disabled) {
		background: var(--color-accent-soft);
		color: var(--color-text);
	}

	.play-button:disabled {
		border-color: var(--color-border);
		background: var(--color-surface);
		color: var(--color-text-muted);
		cursor: not-allowed;
	}

	.sort-select:focus-visible,
	.order-button:focus-visible,
	.play-button:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
	}

	.queue-status {
		flex-basis: 100%;
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
	}

	.queue-status:empty {
		display: none;
	}

	/*
	 * Index alphabétique : rail vertical collant à droite en desktop, bande
	 * horizontale au-dessus de la grille en mobile. Aucune logique changée :
	 * mêmes boutons, mêmes filtres, mêmes attributs ARIA.
	 */
	.grid-layout {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		grid-template-areas: 'grid alpha';
		gap: var(--space-16);
		align-items: start;
	}

	.grid-main {
		grid-area: grid;
		min-width: 0;
	}

	.alpha-slot {
		position: sticky;
		top: var(--space-16);
		grid-area: alpha;
		align-self: start;
	}

	@media (min-width: 768px) {
		/*
		 * Le rail est une commande de la vue, pas un bloc du flux : `fixed` le
		 * centre dès le premier rendu et le garde centré au défilement. `sticky`
		 * ne le déplaçait qu'après scroll, donc il restait en haut à l'ouverture.
		 */
		.grid-layout {
			grid-template-columns: minmax(0, 1fr);
			grid-template-areas: 'grid';
		}

		.alpha-slot {
			position: fixed;
			top: 50%;
			right: max(var(--space-16), var(--safe-area-right));
			z-index: 15;
			transform: translateY(-50%);
		}

		.alpha-slot :global(.alpha-picker) {
			flex-direction: column;
			flex-wrap: nowrap;
			max-height: calc(100dvh - var(--space-32));
			overflow-x: hidden;
			overflow-y: auto;
			padding: var(--space-4);
			border: 1px solid var(--color-border);
			border-radius: var(--radius-md);
			background: var(--color-surface);
		}

		.alpha-slot :global(.alpha-letter) {
			min-block-size: var(--space-20);
			line-height: 1;
		}
	}

	@media (max-width: 767px) {
		.grid-layout {
			grid-template-columns: minmax(0, 1fr);
			grid-template-areas: 'alpha' 'grid';
		}

		.alpha-slot {
			position: static;
		}
	}

	@media (min-width: 640px) {
		.library-page {
			padding-right: var(--space-24);
			padding-left: var(--space-24);
		}

		.page-title {
			font-size: var(--font-size-40);
		}
	}

	@media (min-width: 1024px) {
		.library-page {
			padding: var(--space-32) var(--space-32) calc(var(--space-64) + var(--safe-area-bottom));
		}
	}

	@media (min-width: 1920px) {
		.sort-select,
		.order-button,
		.play-button {
			min-height: var(--control-tv);
			font-size: var(--font-size-20);
		}
	}
</style>
