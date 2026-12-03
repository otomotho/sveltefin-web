<script lang="ts">
	import { onMount, untrack } from 'svelte';

	import {
		ApiRequestError,
		createJellyfinApiClient,
		type BaseItemDto,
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
		PlaybackNegotiationError,
		buildDeviceProfile,
		detectBitrate,
		detectCapabilities,
		negotiatePlayback,
		nextEpisodePlaybackRequest,
		readPlaybackQuality,
		resolveNextEpisode,
		type DeclaredCapabilities,
		type PlaybackDecision,
		type PlaybackReportingConfig
	} from '#lib/playback/index.js';
	import { selectSubtitleIndex } from './subtitles.js';
	import { createPrefsStore, prefs, type PrefsStore } from '#lib/prefs/index.js';
	import type { PlaybackRequest } from '#lib/music/playback.js';
	import { DEVICE_NAME } from '#lib/session/device.js';
	import { getSessionStore } from '#lib/session/session.svelte.js';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import DirectPlayer from './DirectPlayer.svelte';
	import HlsPlayer from './HlsPlayer.svelte';

	let {
		itemId,
		mediaSourceId = undefined,
		startPositionTicks = undefined,
		client: clientProp = undefined,
		userId: userIdProp = undefined,
		deviceId: deviceIdProp = undefined,
		prefs: prefsProp = undefined,
		storage = undefined,
		capabilities = undefined,
		maxStreamingBitrate = undefined,
		autoplay = true,
		autoPlayNext = undefined,
		onPlaybackRequest = undefined
	}: {
		itemId: string;
		mediaSourceId?: string | null;
		startPositionTicks?: number | null;
		client?: JellyfinApiClient | null;
		userId?: string | null;
		deviceId?: string | null;
		prefs?: PrefsStore;
		storage?: StorageLike | null;
		/** Capacités injectées en test ; détectées depuis le navigateur sinon. */
		capabilities?: DeclaredCapabilities;
		/** Débit imposé en test ; lu depuis les préférences sinon. */
		maxStreamingBitrate?: number;
		autoplay?: boolean;
		/**
		 * Force l'enchaînement, sinon la préférence `EnableNextEpisodeAutoPlay`
		 * (celle que la référence consulte) décide.
		 */
		autoPlayNext?: boolean;
		/** Reçoit la `PlaybackRequest` de l'épisode suivant (#36). */
		onPlaybackRequest?: (request: PlaybackRequest) => void;
	} = $props();

	const i18n = getI18nStore();
	const session = getSessionStore();

	const { resolvedClient, resolvedUserId, resolvedDeviceId, prefsStore } = untrack(() => {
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
		const resolvedDeviceId = deviceIdProp === undefined ? session.deviceId : deviceIdProp;

		return {
			resolvedClient,
			resolvedUserId,
			resolvedDeviceId,
			prefsStore: prefsProp ?? createPrefsStore({ storage: storageLike, userId: resolvedUserId })
		};
	});

	type PageStatus = 'idle' | 'loading' | 'ready' | 'error';

	let status = $state<PageStatus>('idle');
	let error = $state<unknown>(null);
	let item = $state.raw<BaseItemDto | null>(null);
	let decision = $state.raw<PlaybackDecision | null>(null);
	/** Capacités et débit utilisés pour la négociation, réutilisés par HlsPlayer. */
	let activeCapabilities = $state<DeclaredCapabilities | null>(null);
	let effectiveBitrate = $state<number | undefined>(undefined);

	/** Épisode actif : change lors de l'enchaînement, sans toucher aux props. */
	let activeItemId = $state(untrack(() => itemId));
	/** Position demandée par la query ; remise à 0 pour l'épisode suivant. */
	let activeStartTicks = $state<number | null>(untrack(() => startPositionTicks ?? null));
	/** Position réellement appliquée : query, sinon `UserData.PlaybackPositionTicks`. */
	let initialPositionTicks = $state(0);

	const errorMessage = $derived(
		error instanceof PlaybackNegotiationError ? error.message : undefined
	);

	function positiveTicks(ticks: number | null | undefined): number {
		return typeof ticks === 'number' && Number.isFinite(ticks) && ticks > 0 ? ticks : 0;
	}

	/**
	 * Contexte de reporting transmis au lecteur : mêmes champs que la
	 * référence (`ItemId`, `MediaSourceId`, `PlaySessionId`, `PlayMethod`).
	 */
	const reporting = $derived(
		item && resolvedClient
			? ({
					client: resolvedClient,
					itemId: item.Id ?? activeItemId,
					mediaSourceId: decision?.mediaSourceId ?? mediaSourceId ?? null,
					playSessionId: decision?.playSessionId ?? null,
					playMethod:
						decision?.mode === 'transcode'
							? 'Transcode'
							: decision?.mode === 'remux'
								? 'DirectStream'
								: 'DirectPlay',
					runTimeTicks: item.RunTimeTicks ?? null,
					onEnded: handleEnded
				} satisfies PlaybackReportingConfig)
			: null
	);

	/** Enchaînement de l'épisode suivant, si la référence le ferait. */
	async function handleEnded(): Promise<void> {
		const client = resolvedClient;
		const current = item;
		if (!client || !current || current.Type !== 'Episode') return;

		const enabled = autoPlayNext ?? prefsStore.get(prefs.nextEpisodeAutoPlay);
		if (!enabled) return;

		try {
			const next = await resolveNextEpisode(client, current, resolvedUserId);
			const request = next ? nextEpisodePlaybackRequest(next) : null;
			const nextId = request?.itemIds[0];
			if (!request || !nextId) return;

			onPlaybackRequest?.(request);
			activeItemId = nextId;
			activeStartTicks = 0;
			await load();
		} catch {
			// Un enchaînement raté laisse simplement la page sur l'épisode fini.
		}
	}

	async function resolveBitrate(client: JellyfinApiClient): Promise<number> {
		if (maxStreamingBitrate !== undefined) return maxStreamingBitrate;

		const quality = readPlaybackQuality(prefsStore, { mediaType: 'Video', isInNetwork: true });
		if (!quality.enableAutomaticBitrateDetection) return quality.maxStreamingBitrate;

		return detectBitrate({
			fetchBytes: (size) => client.getBitrateTestBytes(size),
			isInNetwork: true
		});
	}

	function buildProfile(caps: DeclaredCapabilities): ReturnType<typeof buildDeviceProfile> {
		return buildDeviceProfile(caps, {
			settings: {
				enableDts: prefsStore.get(prefs.enableDts),
				enableTrueHd: prefsStore.get(prefs.enableTrueHd),
				enableHi10p: prefsStore.get(prefs.enableHi10p),
				// PGS/DVDSUB ne sont jamais rendus en JavaScript (issue #34) :
				// on n'annonce pas de rendu externe, le serveur incruste l'image
				// comme avec `subtitlerenderpgs=false` de la référence.
				renderPgsSubtitles: false,
				subtitleBurnIn: prefsStore.get(prefs.subtitleBurnIn) || undefined
			}
		});
	}

	/**
	 * Piste de sous-titre à demander dès la négociation, selon les préférences
	 * `SubtitleMode`/`SubtitleLanguagePreference` de l'utilisateur (#18).
	 */
	function initialSubtitleIndex(loadedItem: BaseItemDto): number | null {
		const sources = loadedItem.MediaSources ?? [];
		const source =
			(mediaSourceId ? sources.find((entry) => entry.Id === mediaSourceId) : undefined) ??
			sources[0];
		const streams = source?.MediaStreams ?? [];

		return selectSubtitleIndex(streams, {
			mode: prefsStore.get(prefs.subtitleMode),
			languagePreference: prefsStore.get(prefs.subtitleLanguagePreference),
			audioLanguage:
				streams.find(
					(stream) =>
						stream.Type === 'Audio' && stream.Index === (source?.DefaultAudioStreamIndex ?? null)
				)?.Language ??
				streams.find((stream) => stream.Type === 'Audio' && stream.IsDefault)?.Language ??
				null,
			serverDefaultIndex: source?.DefaultSubtitleStreamIndex ?? null
		});
	}

	async function load(): Promise<void> {
		status = 'loading';
		error = null;
		decision = null;
		effectiveBitrate = undefined;

		const client = resolvedClient;
		const userId = resolvedUserId;

		if (!activeItemId || !client || !userId || !resolvedDeviceId) {
			status = 'error';
			error = new ApiRequestError('unauthorized', '/Items');
			return;
		}

		try {
			const loadedItem = await client.getItem(activeItemId, { userId });
			item = loadedItem;

			// Reprise : la query prime, sinon la position serveur (lue sur l'item
			// comme `jellyfin-web@6d967b1`, `UserData.PlaybackPositionTicks`).
			initialPositionTicks =
				positiveTicks(activeStartTicks) || positiveTicks(loadedItem.UserData?.PlaybackPositionTicks);

			const maxBitrate = await resolveBitrate(client);
			const caps = capabilities ?? detectCapabilities();
			const profile = buildProfile(caps);
			const subtitleIndex = initialSubtitleIndex(loadedItem);

			activeCapabilities = caps;
			effectiveBitrate = maxBitrate;

			decision = await negotiatePlayback({
				client,
				item: loadedItem,
				userId,
				deviceId: resolvedDeviceId,
				profile,
				maxStreamingBitrate: maxBitrate,
				startTimeTicks: initialPositionTicks,
				subtitleStreamIndex: subtitleIndex,
				mediaSourceId: mediaSourceId || null,
				isPlayback: true,
				enableDirectPlay: true,
				enableDirectStream: true,
				allowVideoStreamCopy: true,
				allowAudioStreamCopy: true
			});

			status = 'ready';
		} catch (caught) {
			status = 'error';
			error = caught;
		}
	}

	onMount(() => {
		void load();
	});

	function retry(): void {
		void load();
	}
</script>

<div class="video-page" data-testid="video-page" data-status={status}>
	{#if status === 'idle' || status === 'loading'}
		<div class="state-block">
			<Loading />
		</div>
	{:else if status === 'error'}
		<div class="state-block">
			<ErrorState
				error={error}
				message={errorMessage}
				title={i18n.t('App.PlaybackErrorTitle')}
				headingLevel={1}
				onRetry={retry}
			/>
		</div>
	{:else if decision && item}
		{#if decision.mode === 'transcode'}
			<HlsPlayer
				{decision}
				kind={item.MediaType === 'Audio' ? 'audio' : 'video'}
				{autoplay}
				startPositionTicks={initialPositionTicks}
				{reporting}
				maxStreamingBitrate={effectiveBitrate}
				capabilities={activeCapabilities ?? undefined}
				itemId={item.Id ?? null}
				baseUrl={resolvedClient?.baseUrl ?? ''}
				accessToken={resolvedClient?.accessToken ?? null}
				{prefsStore}
			/>
		{:else}
			<DirectPlayer
				{decision}
				kind={item.MediaType === 'Audio' ? 'audio' : 'video'}
				{autoplay}
				startPositionTicks={initialPositionTicks}
				{reporting}
				itemId={item.Id ?? null}
				baseUrl={resolvedClient?.baseUrl ?? ''}
				accessToken={resolvedClient?.accessToken ?? null}
				{prefsStore}
			/>
		{/if}
	{/if}
</div>

<style>
	.video-page {
		display: flex;
		flex-direction: column;
		align-items: center;
		width: 100%;
		max-width: var(--content-max);
		min-height: calc(100vh - var(--header-height));
		margin: 0 auto;
		padding: var(--space-16);
		box-sizing: border-box;
	}

	.state-block {
		width: 100%;
		padding: var(--space-32) 0;
	}

	@media (min-width: 640px) {
		.video-page {
			padding: var(--space-24);
		}
	}

	@media (min-width: 1024px) {
		.video-page {
			padding: var(--space-32);
		}
	}
</style>
