<script lang="ts">
	import { onMount, untrack } from 'svelte';

	import { createJellyfinApiClient, type JellyfinApiClient } from '#lib/api/index.js';
	import BookReader from '#lib/books/BookReader.svelte';
	import { detectBookFormat } from '#lib/books/format.js';
	import { resumePercentageFromItem } from '#lib/books/progress.js';
	import {
		defaultStorage,
		getLastUsedServer,
		getServerAddress,
		readCredentials,
		type StorageLike
	} from '#lib/connection/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import { DEVICE_NAME } from '#lib/session/device.js';
	import { getSessionStore } from '#lib/session/session.svelte.js';
	import Empty from '#lib/ui/states/Empty.svelte';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';
	import { getUserDataStore } from '#lib/userdata/store.svelte.js';
	import UserDataAlert from '#lib/userdata/UserDataAlert.svelte';

	import { getAudioEngine } from '#lib/playback/audio-engine.svelte.js';
	import {
		albumPlaybackRequest,
		createPlaybackRequest,
		type PlaybackRequest
	} from '../music/playback.js';
	import DetailsHero from './DetailsHero.svelte';
	import DetailsSection from './DetailsSection.svelte';
	import { detailsKind } from './model.js';
	import { createDetailsStore } from './store.svelte.js';

	let {
		itemId,
		client: clientProp = undefined,
		userId: userIdProp = undefined,
		storage = undefined,
		onPlaybackRequest = undefined,
		audioDev = false
	}: {
		itemId: string;
		client?: JellyfinApiClient | null;
		userId?: string | null;
		storage?: StorageLike | null;
		/** M3 branchera le lecteur ; M2 ne fait que produire la file. */
		onPlaybackRequest?: (request: PlaybackRequest) => void;
		/**
		 * Déclencheur DEV-only du lecteur audio (#38) : le bouton « Lire » d'un
		 * album arrive avec la barre now-playing (#47). Jamais rendu en prod.
		 */
		audioDev?: boolean;
	} = $props();

	const i18n = getI18nStore();
	const session = getSessionStore();

	// Les props d'injection ne sont lues qu'au montage : le store est construit
	// une fois pour cet item, comme la page d'accueil.
	const { resolvedClient, store, userData } = untrack(() => {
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
		const userData = getUserDataStore();
		userData.configure({
			client: resolvedClient,
			userId: resolvedUserId,
			storage: storageLike
		});
		const store = createDetailsStore({
			client: resolvedClient,
			userId: resolvedUserId,
			itemId,
			userData
		});

		return { resolvedClient, store, userData };
	});

	const trailerId = $derived(
		store.sections.find((section) => section.spec.id === 'trailers')?.items[0]?.Id
	);
	const kind = $derived(store.item ? detailsKind(store.item) : null);
	const canAddToCollection = $derived(kind === 'movie' || kind === 'series');
	const collections = $derived(
		store.collectionsStatus === 'ready' ? store.collections : []
	);
	const childrenSection = $derived(
		store.sections.find((section) => section.spec.kind === 'children')
	);
	const emptyCollection = $derived(
		store.item?.Type === 'BoxSet' &&
			childrenSection?.status === 'ready' &&
			childrenSection.items.length === 0
	);
	const playlistSection = $derived(
		store.sections.find((section) => section.spec.kind === 'playlistItems')
	);
	const tracksSection = $derived(store.sections.find((section) => section.spec.kind === 'tracks'));

	let queueMessage = $state('');
	let queueStartIndex = $state(0);
	let readerOpen = $state(false);

	const isBook = $derived(store.item ? detailsKind(store.item) === 'book' : false);
	const bookFormat = $derived(store.item ? detectBookFormat(store.item) : null);
	const bookPercentage = $derived(resumePercentageFromItem(store.item));

	/** File d'une playlist : l'ordre du rendu est celui du serveur. */
	function playPlaylist(startIndex: number): void {
		const request = createPlaybackRequest(playlistSection?.items ?? [], {
			source: 'playlist',
			startIndex
		});
		if (!request) return;

		queueStartIndex = request.startIndex;
		onPlaybackRequest?.(request);
		queueMessage = i18n.t('App.PlaylistQueueReady', [String(request.itemIds.length)]);
	}

	/** e2e/dev : joue les pistes de l'album via le moteur audio global. */
	function playAlbumDev(): void {
		const request = albumPlaybackRequest(tracksSection?.items ?? []);
		if (!request) return;

		getAudioEngine().playRequest(request);
	}

	onMount(() => {
		void store.load().then(() => {
			if (!store.item) return;
			const loadedKind = detailsKind(store.item);
			if (loadedKind === 'movie' || loadedKind === 'series') void store.loadCollections();
		});
	});
</script>

<div class="details-page" data-testid="details-page">
	<UserDataAlert />
	{#if store.status === 'idle' || store.status === 'loading'}
		<div class="state-block">
			<Loading variant="detail" />
		</div>
	{:else if store.status === 'error'}
		<div class="state-block">
			<ErrorState
				error={store.error}
				title={i18n.t('App.DetailsErrorTitle')}
				headingLevel={1}
				onRetry={() => store.retry()}
			/>
		</div>
	{:else if store.item}
		<DetailsHero
			item={store.item}
			client={resolvedClient}
			favorite={store.favorite}
			played={store.played}
			likes={store.likes}
			actionPending={store.actionPending}
			{trailerId}
			collections={canAddToCollection ? collections : []}
			addedCollectionIds={store.addedCollectionIds}
			addPending={store.addPending}
			onToggleFavorite={() => store.toggleFavorite()}
			onTogglePlayed={() => store.togglePlayed()}
			onToggleRating={(likes) => store.toggleRating(likes)}
			onAddToCollection={canAddToCollection
				? (collectionId) => store.addToCollection(collectionId)
				: undefined}
			onPlay={() => playPlaylist(0)}
			onRead={isBook ? () => (readerOpen = true) : undefined}
		/>

		{#if store.actionError && !userData.error}
			<p class="action-error" role="alert">{i18n.t('App.DetailsActionError')}</p>
		{/if}

		{#if queueMessage}
			<p
				class="queue-message"
				role="status"
				data-testid="playlist-queue-message"
				data-start-index={queueStartIndex}
			>
				{queueMessage}
			</p>
		{/if}

		{#each store.sections as section (section.key)}
			<DetailsSection
				{section}
				client={resolvedClient}
				currentItemId={store.item.Id}
				onRetry={(key) => store.retrySection(key)}
				onPlayItem={(index) => playPlaylist(index)}
				removingIds={store.removingIds}
				onRemoveItem={store.item.Type === 'BoxSet'
					? (itemId) => store.removeFromCollection(itemId)
					: undefined}
			/>
		{/each}

		{#if audioDev && kind === 'album' && (tracksSection?.items.length ?? 0) > 0}
			<!-- Déclencheur DEV-only (#38) : l'UI album arrive avec #47. -->
			<div class="audio-dev-controls" data-testid="audio-dev-controls">
				<button
					type="button"
					class="audio-dev-button"
					data-testid="audio-dev-play-album"
					onclick={playAlbumDev}
				>
					{i18n.t('Play')} · {i18n.t('HeaderTracks')}
				</button>
			</div>
		{/if}

		{#if emptyCollection}
			<div class="state-block" data-testid="details-empty-collection">
				<Empty
					title={i18n.t('App.CollectionEmpty')}
					description={i18n.t('App.CollectionEmptyHelp')}
					headingLevel={2}
				/>
			</div>
		{/if}
	{/if}

	{#if readerOpen && store.item}
		<BookReader
			itemId={store.item.Id ?? ''}
			title={store.item.Name ?? ''}
			client={resolvedClient}
			format={bookFormat}
			{storage}
			initialPercentage={bookPercentage}
			onClose={() => (readerOpen = false)}
		/>
	{/if}
</div>

<style>
	.details-page {
		display: flex;
		flex-direction: column;
		width: 100%;
		min-width: 0;
		padding-bottom: calc(var(--space-48) + var(--safe-area-bottom));
	}

	.state-block {
		width: 100%;
		max-width: var(--content-max);
		margin: 0 auto;
		padding: var(--space-48) var(--space-16) var(--space-32);
	}

	.action-error {
		width: 100%;
		max-width: var(--content-max);
		margin: var(--space-16) auto 0;
		padding: var(--space-12) var(--space-16);
		border: 1px solid var(--color-accent);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font-size: var(--font-size-14);
	}

	.audio-dev-controls {
		width: 100%;
		max-width: var(--content-max);
		margin: var(--space-16) auto 0;
		padding: 0 var(--space-16);
	}

	.audio-dev-button {
		min-height: var(--control-min);
		padding: 0 var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface-raised);
		color: var(--color-text);
		font-size: var(--font-size-14);
		cursor: pointer;
	}

	.queue-message {
		width: 100%;
		max-width: var(--content-max);
		margin: var(--space-16) auto 0;
		padding: var(--space-12) var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface-raised);
		color: var(--color-text);
		font-size: var(--font-size-14);
	}

	@media (min-width: 640px) {
		.state-block,
		.action-error,
		.queue-message {
			padding-right: var(--space-24);
			padding-left: var(--space-24);
		}
	}

	@media (min-width: 1024px) {
		.state-block,
		.action-error,
		.queue-message {
			padding-right: var(--space-32);
			padding-left: var(--space-32);
		}
	}
</style>
