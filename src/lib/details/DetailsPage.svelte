<script lang="ts">
	import { onMount, untrack } from 'svelte';

	import { createJellyfinApiClient, type JellyfinApiClient } from '#lib/api/index.js';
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
	import { loadConfiguredPlugins } from '#lib/plugins/runtime.svelte.js';
	import { pageTitle } from '#lib/router/page-title.svelte.js';
	import { supportsAddingToPlaylist } from '#lib/playlists/model.js';
	import AddToPlaylistDialog from '#lib/playlists/AddToPlaylistDialog.svelte';
	import ConfirmDialog from '#lib/playlists/ConfirmDialog.svelte';
	import PlaylistDialog from '#lib/playlists/PlaylistDialog.svelte';
	import { DEVICE_NAME } from '#lib/session/device.js';
	import { getSessionStore } from '#lib/session/session.svelte.js';
	import Empty from '#lib/ui/states/Empty.svelte';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';
	import { getUserDataStore } from '#lib/userdata/store.svelte.js';
	import UserDataAlert from '#lib/userdata/UserDataAlert.svelte';

	import { getAudioEngine } from '#lib/playback/audio-engine.svelte.js';
	import {
		readTrackPreference,
		writeTrackPreference,
		type TrackPreference
	} from '#lib/playback/track-preference.js';
	import {
		albumPlaybackRequest,
		createPlaybackRequest,
		type PlaybackRequest
	} from '../music/playback.js';
	import DetailsHero from './DetailsHero.svelte';
	import DetailsSection from './DetailsSection.svelte';
	import { audioStreams, detailsKind, primaryMediaSource, subtitleStreams } from './model.js';
	import { createDetailsStore } from './store.svelte.js';
	import { readDetailsViewState, writeDetailsViewState } from './view-state.js';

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
	const { resolvedClient, resolvedUserId, store, userData } = untrack(() => {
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

		return { resolvedClient, resolvedUserId, store, userData };
	});

	const trailerId = $derived(
		store.sections.find((section) => section.spec.id === 'trailers')?.items[0]?.Id
	);
	const kind = $derived(store.item ? detailsKind(store.item) : null);
	const canAddToCollection = $derived(kind === 'movie' || kind === 'series');
	const collections = $derived(store.collectionsStatus === 'ready' ? store.collections : []);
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
	let instantMixMessage = $state<{ kind: 'success' | 'error'; text: string } | null>(null);
	let readerOpen = $state(false);

	let playlistEditorOpen = $state(false);
	let playlistEditorMode = $state<'edit' | 'create'>('edit');
	let playlistCreateOpen = $state(false);
	let playlistDeleteOpen = $state(false);
	let addToPlaylistItems = $state<string[] | null>(null);
	let createPlaylistItems = $state<readonly string[]>([]);

	/**
	 * Choix de piste de la fiche (audit P1-2). La valeur affichée est le choix
	 * mémorisé pour cet item, sinon le défaut du fichier : c'est exactement
	 * l'index que `VideoPage` demandera à `PlaybackInfo`.
	 */
	const primarySource = $derived(store.item ? primaryMediaSource(store.item) : null);
	const detailAudio = $derived(store.item ? audioStreams(store.item) : []);
	let trackPreference = $state<TrackPreference | null>(
		untrack(() => readTrackPreference(itemId))
	);
	const audioIndex = $derived.by(() => {
		if (trackPreference?.audio !== undefined) return trackPreference.audio;
		const serverDefault = primarySource?.DefaultAudioStreamIndex;
		if (typeof serverDefault === 'number') return serverDefault;
		const first = detailAudio.find((stream) => typeof stream.Index === 'number')?.Index;
		return typeof first === 'number' ? first : null;
	});
	const subtitleIndex = $derived.by(() => {
		if (trackPreference?.subtitle !== undefined) return trackPreference.subtitle;

		const serverDefault = primarySource?.DefaultSubtitleStreamIndex;
		if (typeof serverDefault === 'number') return serverDefault;

		// Sans défaut serveur, le sélecteur montre la piste marquée par défaut,
		// sinon « Off » : un `<select>` vide laissait croire à un bug.
		const flagged = store.item
			? subtitleStreams(store.item).find((stream) => stream.IsDefault)
			: undefined;
		return typeof flagged?.Index === 'number' ? flagged.Index : -1;
	});

	/** État de la fiche mémorisé par item : le synopsis déplié survit au retour. */
	let overviewExpanded = $state<boolean>(
		untrack(() => readDetailsViewState(itemId)?.overviewExpanded === true)
	);

	function selectAudioTrack(index: number | null): void {
		if (index === null) return;
		trackPreference = writeTrackPreference(itemId, { audio: index });
	}

	function selectSubtitleTrack(index: number | null): void {
		if (index === null) return;
		trackPreference = writeTrackPreference(itemId, { subtitle: index });
	}

	function toggleOverview(): void {
		overviewExpanded = !overviewExpanded;
		writeDetailsViewState(itemId, { overviewExpanded });
	}

	// Titre de l'onglet : nom du média une fois chargé (audit P1-6). Le nettoyage
	// rend la main au titre de route quand un autre écran prend le relais.
	$effect(() => {
		const name = store.item?.Name;
		if (name) pageTitle.set(name);
		return () => pageTitle.clear();
	});

	const canAddToPlaylist = $derived(store.item ? supportsAddingToPlaylist(store.item) : false);
	const canEditPlaylist = $derived(kind === 'playlist' && store.playlistCanEdit);
	/** Types où la référence affiche `btnInstantMix` (`itemDetails/index.js:346`). */
	const canInstantMix = $derived(
		store.item
			? ['Audio', 'MusicAlbum', 'MusicGenre', 'MusicArtist'].includes(store.item.Type ?? '')
			: false
	);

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

		// Les DTO permettent à la barre now-playing (#49) d'afficher album et pochette.
		getAudioEngine().playRequest(request, tracksSection?.items ?? []);
	}

	/**
	 * Mix instantané (#38) : la référence appelle `playbackManager.instantMix`
	 * sur l'id de l'item affiché. Le moteur remplace la file par le mix et
	 * démarre la lecture ; on ne duplique pas la requête ici.
	 */
	async function startInstantMix(): Promise<void> {
		const itemId = store.item?.Id;
		if (!itemId) return;

		instantMixMessage = null;
		try {
			const started = await getAudioEngine().instantMix(itemId);
			instantMixMessage = {
				kind: started ? 'success' : 'error',
				text: i18n.t(started ? 'App.InstantMixStarted' : 'App.InstantMixEmpty')
			};
		} catch {
			instantMixMessage = { kind: 'error', text: i18n.t('App.InstantMixEmpty') };
		}
	}

	async function openPlaylistEditor(): Promise<void> {
		await store.loadPlaylistDetails();
		playlistEditorMode = 'edit';
		playlistEditorOpen = true;
	}

	function openAddToPlaylist(): void {
		const id = store.item?.Id;
		if (!id) return;
		addToPlaylistItems = [id];
	}

	function createFromAddDialog(): void {
		createPlaylistItems = addToPlaylistItems ?? [];
		addToPlaylistItems = null;
		playlistEditorMode = 'create';
		playlistCreateOpen = true;
	}

	function onPlaylistSaved(
		playlistId?: string,
		values?: { name: string; isPublic: boolean }
	): void {
		playlistEditorOpen = false;
		playlistCreateOpen = false;
		if (playlistId && playlistEditorMode === 'create') {
			// Création depuis la sélection d'items : la page courante ne change pas.
			playlistEditorMode = 'edit';
			return;
		}
		// Le dialogue a écrit directement côté serveur : le nom local suit sans
		// recharger toute la page.
		store.applyPlaylistDetails(values?.name, values?.isPublic);
	}

	async function confirmPlaylistDelete(): Promise<void> {
		const deleted = await store.deletePlaylist();
		playlistDeleteOpen = false;
		if (deleted && typeof window !== 'undefined') window.location.hash = '#/playlists';
	}

	onMount(() => {
		// Plugins internes (ADR-0016) : lus à l'ouverture de la page détails, donc
		// hors bundle initial. Absence de config = aucun plugin = cœur 1:1.
		void loadConfiguredPlugins().catch(() => {});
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
			userId={resolvedUserId}
			favorite={store.favorite}
			played={store.played}
			actionPending={store.actionPending}
			{trailerId}
			collections={canAddToCollection ? collections : []}
			addedCollectionIds={store.addedCollectionIds}
			addPending={store.addPending}
			onToggleFavorite={() => store.toggleFavorite()}
			onTogglePlayed={() => store.togglePlayed()}
			onAddToCollection={canAddToCollection
				? (collectionId) => store.addToCollection(collectionId)
				: undefined}
			onAddToPlaylist={canAddToPlaylist ? openAddToPlaylist : undefined}
			onEditPlaylist={canEditPlaylist ? () => void openPlaylistEditor() : undefined}
			onDeletePlaylist={canEditPlaylist && store.item.CanDelete
				? () => (playlistDeleteOpen = true)
				: undefined}
			onPlay={() => playPlaylist(0)}
			onRead={isBook ? () => (readerOpen = true) : undefined}
			onInstantMix={canInstantMix ? () => void startInstantMix() : undefined}
			{audioIndex}
			{subtitleIndex}
			{overviewExpanded}
			onSelectAudio={selectAudioTrack}
			onSelectSubtitle={selectSubtitleTrack}
			onToggleOverview={toggleOverview}
		/>

		{#if store.actionError && !userData.error && !store.playlistOrderError}
			<p class="action-error" role="alert">{i18n.t('App.DetailsActionError')}</p>
		{/if}

		{#if instantMixMessage}
			<p
				class="queue-message"
				role={instantMixMessage.kind === 'error' ? 'alert' : 'status'}
				data-testid="details-instant-mix-message"
				data-kind={instantMixMessage.kind}
			>
				{instantMixMessage.text}
			</p>
		{/if}

		{#if store.playlistOrderError}
			<p class="action-error" role="alert" data-testid="playlist-order-error">
				{i18n.t('App.PlaylistReorderFailed')}
			</p>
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
				{canEditPlaylist}
				playlistPending={store.playlistPending}
				onMovePlaylistItem={(playlistItemId, newIndex) =>
					void store.movePlaylistItem(playlistItemId, newIndex)}
				onRemovePlaylistItem={(playlistItemId) => void store.removePlaylistItem(playlistItemId)}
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
		<!--
			Lecteur de livres chargé à la demande : EPUB/CBZ/PDF ne concernent pas
			les films et séries, et ce bloc pesait dans le chunk de la fiche
			(rendu du hero retardé sur mobile).
		-->
		{#await import('#lib/books/BookReader.svelte') then { default: BookReader }}
			<BookReader
				itemId={store.item.Id ?? ''}
				title={store.item.Name ?? ''}
				client={resolvedClient}
				format={bookFormat}
				{storage}
				initialPercentage={bookPercentage}
				onClose={() => (readerOpen = false)}
			/>
		{/await}
	{/if}

	{#if playlistEditorOpen && store.item}
		<PlaylistDialog
			open={playlistEditorOpen}
			mode="edit"
			playlistId={store.item.Id}
			initialName={store.item.Name ?? ''}
			initialPublic={store.playlistOpenAccess}
			client={resolvedClient}
			userId={store.item ? (userIdProp ?? session.currentUser?.id ?? null) : null}
			onClose={() => (playlistEditorOpen = false)}
			onSaved={onPlaylistSaved}
		/>
	{/if}

	{#if playlistCreateOpen}
		<PlaylistDialog
			open={playlistCreateOpen}
			mode="create"
			itemIds={createPlaylistItems}
			client={resolvedClient}
			userId={userIdProp ?? session.currentUser?.id ?? null}
			onClose={() => (playlistCreateOpen = false)}
			onSaved={onPlaylistSaved}
		/>
	{/if}

	{#if addToPlaylistItems}
		<AddToPlaylistDialog
			open={addToPlaylistItems !== null}
			itemIds={addToPlaylistItems}
			client={resolvedClient}
			userId={userIdProp ?? session.currentUser?.id ?? null}
			onClose={() => (addToPlaylistItems = null)}
			onAdded={() => {
				addToPlaylistItems = null;
			}}
			onCreateNew={createFromAddDialog}
		/>
	{/if}

	{#if playlistDeleteOpen}
		<ConfirmDialog
			open={playlistDeleteOpen}
			title={i18n.t('HeaderDeletePlaylist')}
			message={i18n.t('ConfirmDeletePlaylist')}
			confirmLabel={i18n.t('Delete')}
			busy={store.playlistPending}
			onClose={() => (playlistDeleteOpen = false)}
			onConfirm={() => void confirmPlaylistDelete()}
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
