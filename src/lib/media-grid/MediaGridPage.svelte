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
	import {
		createPlaybackRequest,
		shufflePlaybackRequest,
		type PlaybackRequest
	} from '#lib/music/playback.js';
	import { createPrefsStore, libraryViewPref, type PrefsStore } from '#lib/prefs/index.js';
	import { DEVICE_NAME } from '#lib/session/device.js';
	import { getSessionStore } from '#lib/session/session.svelte.js';

	import MediaGrid from './MediaGrid.svelte';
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

	let {
		routeId,
		client: clientProp = undefined,
		userId: userIdProp = undefined,
		prefs: prefsProp = undefined,
		storage = undefined,
		onPlaybackRequest = undefined
	}: {
		routeId: MediaGridRouteId;
		client?: JellyfinApiClient | null;
		userId?: string | null;
		prefs?: PrefsStore;
		storage?: StorageLike | null;
		onPlaybackRequest?: (request: PlaybackRequest) => void;
	} = $props();

	const i18n = getI18nStore();
	const session = getSessionStore();
	const route: MediaGridRoute = $derived(MEDIA_GRID_ROUTES[routeId]);

	// Comme l'accueil : les injections ne sont lues qu'au montage, une session qui
	// change ne reconstruit pas la grille sous le rendu.
	const { resolvedClient, sortOptions, store } = untrack(() => {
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
		const sortPref = libraryViewPref(route.viewType, null, route.defaultSortBy);
		const sortOptions = getMediaGridSortOptions(route);
		const stored = prefsStore.get(sortPref);
		// Une valeur de préférence inconnue (version future, ancien écran) ne doit
		// pas désynchroniser la liste déroulante et la requête.
		const initialSort: MediaGridSort =
			sortOptionId(stored.SortBy, sortOptions) === null
				? { sortBy: route.defaultSortBy, sortOrder: stored.SortOrder }
				: { sortBy: stored.SortBy as ItemSortBy[], sortOrder: stored.SortOrder };

		const store = createMediaGridStore({
			// Les playlists passent par `getPlaylists` (même `/Items`, types et
			// récursivité forcés) ; les autres routes gardent `getItems`.
			fetchPage:
				routeId === 'playlists'
					? async (startIndex, sort) => {
							if (!resolvedClient || !resolvedUserId) {
								throw new ApiRequestError('unauthorized', '/Items');
							}
							return resolvedClient.getPlaylists(
								buildMediaGridRequest(route, resolvedUserId, sort, startIndex)
							);
						}
					: undefined,
			client: resolvedClient,
			userId: resolvedUserId,
			query: route,
			initialSort,
			onSortChange: (sort) =>
				prefsStore.set(sortPref, {
					SortBy: [...sort.sortBy],
					SortOrder: sort.sortOrder
				})
		});

		return { resolvedClient, sortOptions, store };
	});

	const title = $derived(i18n.t(route.titleKey));
	const selectedSort = $derived(sortOptionId(store.sortBy, sortOptions) ?? 'name');
	const orderLabel = $derived(
		store.sortOrder === 'Descending' ? i18n.t('Descending') : i18n.t('Ascending')
	);
	// `CardShape.Auto` de la référence : la forme suit les items une fois chargés.
	const shape = $derived(route.autoShape ? autoCardShape(store.items, route.shape) : route.shape);
	const canPlay = $derived(route.playable === true && store.items.length > 0);
	let queueMessage = $state('');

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
	});
</script>

<div class="library-page" data-testid="media-grid-page" data-route-id={routeId}>
	<div class="page-header">
		<h1 class="page-title">{title}</h1>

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
		</div>

		{#if route.playable}
			<p class="queue-status" role="status" aria-live="polite">{queueMessage}</p>
		{/if}
	</div>

	<MediaGrid
		grid={store}
		{shape}
		skeletonShape={route.autoShape ? 'backdrop' : shape}
		baseUrl={resolvedClient?.baseUrl ?? ''}
		accessToken={resolvedClient?.accessToken}
	/>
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
