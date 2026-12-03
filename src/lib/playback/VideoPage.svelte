<script lang="ts">
	import { onDestroy, onMount, untrack } from 'svelte';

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
		PlaybackReporter,
		buildDeviceProfile,
		defaultAudioTrackIndex,
		detectBitrate,
		detectCapabilities,
		listAudioTracks,
		listSubtitleTracks,
		negotiatePlayback,
		nextAudioIndex,
		nextEpisodePlaybackRequest,
		nextSubtitleIndex,
		readPlaybackQuality,
		resolveNextEpisode,
		selectAudioTrack,
		selectSubtitleTrack,
		type DeclaredCapabilities,
		type PlaybackDecision,
		type PlaybackReportingConfig,
		type TrackSelection
	} from '#lib/playback/index.js';
	import { getPlaybackSession } from './playback-session.svelte.js';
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
		onPlaybackRequest = undefined,
		trackControls = false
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
		/**
		 * Déclencheur minimal de #35 : deux boutons de test qui cyclent audio et
		 * sous-titres. La route `#/video` ne l'active qu'en DEV avec `?tracks=1`
		 * (l'OSD arrive avec #37) ; aucun contrôle n'est livré en production.
		 */
		trackControls?: boolean;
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

	type PageStatus = 'idle' | 'loading' | 'ready' | 'stopped' | 'error';

	let status = $state<PageStatus>('idle');
	/** Vrai quand l'audio a interrompu la page : la négociation ne monte plus. */
	let preempted = $state(false);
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

	/**
	 * Reporter possédé par la page (#35) : un changement de piste ré-ouvre le
	 * flux mais reste la même lecture, sans `Stopped` ni second `Playing`.
	 */
	let currentReporter = $state.raw<PlaybackReporter | null>(null);
	let reporterItemId: string | null = null;

	const errorMessage = $derived(
		error instanceof PlaybackNegotiationError ? error.message : undefined
	);

	function playMethodOf(target: PlaybackDecision | null): 'DirectPlay' | 'DirectStream' | 'Transcode' {
		return target?.mode === 'transcode'
			? 'Transcode'
			: target?.mode === 'remux'
				? 'DirectStream'
				: 'DirectPlay';
	}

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
					playMethod: playMethodOf(decision),
					runTimeTicks: item.RunTimeTicks ?? null,
					onEnded: handleEnded,
					reporter: currentReporter ?? undefined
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

	function selectedSource(loadedItem: BaseItemDto) {
		const sources = loadedItem.MediaSources ?? [];
		return (
			(mediaSourceId ? sources.find((entry) => entry.Id === mediaSourceId) : undefined) ??
			sources[0]
		);
	}

	/**
	 * Piste audio à demander dès la négociation : `AudioLanguagePreference`
	 * sauf si `PlayDefaultAudioTrack` impose le défaut du fichier (#35/#18).
	 */
	function initialAudioIndex(loadedItem: BaseItemDto): number | null {
		const source = selectedSource(loadedItem);
		if (!source) return null;

		return defaultAudioTrackIndex(source, {
			playDefaultAudioTrack: prefsStore.get(prefs.playDefaultAudioTrack),
			languagePreference: prefsStore.get(prefs.audioLanguagePreference)
		});
	}

	/**
	 * Piste de sous-titre à demander dès la négociation, selon les préférences
	 * `SubtitleMode`/`SubtitleLanguagePreference` de l'utilisateur (#18).
	 */
	function initialSubtitleIndex(loadedItem: BaseItemDto): number | null {
		const source = selectedSource(loadedItem);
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
		preempted = false;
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
			const audioIndex = initialAudioIndex(loadedItem);
			const subtitleIndex = initialSubtitleIndex(loadedItem);

			activeCapabilities = caps;
			effectiveBitrate = maxBitrate;

			const nextDecision = await negotiatePlayback({
				client,
				item: loadedItem,
				userId,
				deviceId: resolvedDeviceId,
				profile,
				maxStreamingBitrate: maxBitrate,
				startTimeTicks: initialPositionTicks,
				audioStreamIndex: audioIndex,
				subtitleStreamIndex: subtitleIndex,
				mediaSourceId: mediaSourceId || null,
				isPlayback: true,
				enableDirectPlay: true,
				enableDirectStream: true,
				allowVideoStreamCopy: true,
				allowAudioStreamCopy: true
			});

			// L'audio a pris la main pendant la négociation : ne pas monter le
			// lecteur après coup, la page reste arrêtée.
			if (preempted) return;

			decision = nextDecision;
			ensureReporter(loadedItem, nextDecision);
			status = 'ready';
		} catch (caught) {
			status = 'error';
			error = caught;
		}
	}

	/**
	 * Un seul reporter pour toute la lecture de l'item : un changement de piste
	 * (#35) le réutilise pour ne pas renvoyer `Stopped` puis `Playing`.
	 */
	function ensureReporter(
		loadedItem: BaseItemDto,
		activeDecision: PlaybackDecision
	): void {
		const client = resolvedClient;
		if (!client) return;

		const itemKey = loadedItem.Id ?? activeItemId;
		const reusable = currentReporter !== null && reporterItemId === itemKey && currentReporter.active;

		if (currentReporter && !reusable) {
			void currentReporter.stop(currentReporter.positionTicks);
			currentReporter = null;
		}

		if (!currentReporter) {
			currentReporter = new PlaybackReporter({
				client,
				itemId: itemKey,
				mediaSourceId: activeDecision.mediaSourceId,
				playSessionId: activeDecision.playSessionId ?? null,
				playMethod: playMethodOf(activeDecision),
				runTimeTicks: loadedItem.RunTimeTicks ?? null
			});
			reporterItemId = itemKey;
			return;
		}

		currentReporter.setStream({
			mediaSourceId: activeDecision.mediaSourceId,
			playSessionId: activeDecision.playSessionId ?? null,
			playMethod: playMethodOf(activeDecision)
		});
	}

	/** Position courante alimentée par `timeupdate` du lecteur (#36). */
	function currentPositionTicks(): number {
		return currentReporter?.positionTicks ?? initialPositionTicks;
	}

	function applyTrackSelection(selection: TrackSelection): void {
		if (selection.restart) {
			// Le flux va être ré-ouvert : le reporter garde la session et la
			// position, le nouveau lecteur seekera à `positionTicks`.
			currentReporter?.setStream({
				mediaSourceId: selection.decision.mediaSourceId,
				playSessionId: selection.decision.playSessionId ?? null,
				playMethod: playMethodOf(selection.decision)
			});
			currentReporter?.setPosition(selection.positionTicks);
			initialPositionTicks = selection.positionTicks;
		}

		decision = selection.decision;
	}

	async function changeAudio(index: number): Promise<TrackSelection | null> {
		const client = resolvedClient;
		const currentItem = item;
		const currentDecision = decision;
		if (!client || !currentItem || !currentDecision || !resolvedUserId || !resolvedDeviceId) {
			return null;
		}

		const selection = await selectAudioTrack(
			{
				client,
				item: currentItem,
				userId: resolvedUserId,
				deviceId: resolvedDeviceId,
				profile: buildProfile(activeCapabilities ?? detectCapabilities()),
				maxStreamingBitrate: effectiveBitrate ?? 0,
				decision: currentDecision,
				positionTicks: currentPositionTicks()
			},
			index
		);

		applyTrackSelection(selection);
		return selection;
	}

	async function changeSubtitle(index: number): Promise<TrackSelection | null> {
		const client = resolvedClient;
		const currentItem = item;
		const currentDecision = decision;
		if (!client || !currentItem || !currentDecision || !resolvedUserId || !resolvedDeviceId) {
			return null;
		}

		const selection = await selectSubtitleTrack(
			{
				client,
				item: currentItem,
				userId: resolvedUserId,
				deviceId: resolvedDeviceId,
				profile: buildProfile(activeCapabilities ?? detectCapabilities()),
				maxStreamingBitrate: effectiveBitrate ?? 0,
				decision: currentDecision,
				positionTicks: currentPositionTicks()
			},
			index
		);

		applyTrackSelection(selection);
		return selection;
	}

	/**
	 * API exposée de la page (#35) : l'OSD #37 branchera ses menus dessus.
	 * Ne fait rien sans décision (avant la première négociation).
	 */
	export async function selectAudio(index: number): Promise<TrackSelection | null> {
		return changeAudio(index);
	}

	export async function selectSubtitle(index: number): Promise<TrackSelection | null> {
		return changeSubtitle(index);
	}

	function cycleAudio(): void {
		if (!decision) return;
		const tracks = listAudioTracks(decision.mediaSource);
		const next = nextAudioIndex(tracks, decision.audioIndex);
		if (next != null) void changeAudio(next);
	}

	function cycleSubtitle(): void {
		if (!decision) return;
		const tracks = listSubtitleTracks(decision.mediaSource);
		const next = nextSubtitleIndex(tracks, decision.subtitleIndex);
		if (next != null) void changeSubtitle(next);
	}

	/**
	 * L'audio a pris la main : la vidéo s'arrête et rapporte `Stopped` une seule
	 * fois (#36). Le reporter reste attaché au composant pour que sa config ne
	 * change pas pendant le démontage ; `PlaybackReporter.stop` est idempotent.
	 */
	function stopForAudio(): void {
		if (status === 'stopped') return;

		const reporter = currentReporter;
		const position = reporter?.positionTicks ?? initialPositionTicks;
		preempted = true;
		status = 'stopped';
		if (reporter) void reporter.stop(position);
	}

	/** La vidéo démarre (ou reprend) : l'audio se met en pause. */
	function claimVideoSession(): void {
		getPlaybackSession().claim('video');
	}

	// L'arbitre connaît la page tant qu'elle est montée, même avant lecture :
	// une musique lancée pendant la négociation doit pouvoir l'arrêter.
	$effect(() => getPlaybackSession().register('video', () => stopForAudio()));

	onMount(() => {
		void load();
	});

	onDestroy(() => {
		getPlaybackSession().release('video');

		const reporter = currentReporter;
		if (reporter) void reporter.stop(reporter.positionTicks);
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
	{:else if status === 'stopped'}
		<div class="state-block" data-testid="video-stopped"></div>
	{:else if decision && item}
		{#if decision.mode === 'transcode'}
			<HlsPlayer
				{decision}
				kind={item.MediaType === 'Audio' ? 'audio' : 'video'}
				{autoplay}
				startPositionTicks={initialPositionTicks}
				{reporting}
				onPlaybackStart={claimVideoSession}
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
				onPlaybackStart={claimVideoSession}
				itemId={item.Id ?? null}
				baseUrl={resolvedClient?.baseUrl ?? ''}
				accessToken={resolvedClient?.accessToken ?? null}
				{prefsStore}
			/>
		{/if}
	{/if}

	{#if trackControls && decision && item}
		<!-- Déclencheur minimal de #35, uniquement activé par la route en DEV
		     (l'OSD #37 le remplacera) : rien n'est livré en production. -->
		<div class="track-test-controls" data-testid="track-test-controls">
			<button
				type="button"
				class="track-test-button"
				data-testid="track-audio-next"
				aria-label={i18n.t('App.AudioTrack')}
				onclick={cycleAudio}
			>
				{i18n.t('App.AudioTrack')}
				<span data-testid="track-audio-index">{decision.audioIndex ?? '—'}</span>
			</button>
			<button
				type="button"
				class="track-test-button"
				data-testid="track-subtitle-next"
				aria-label={i18n.t('App.Subtitles')}
				onclick={cycleSubtitle}
			>
				{i18n.t('App.Subtitles')}
				<span data-testid="track-subtitle-index">{decision.subtitleIndex ?? '—'}</span>
			</button>
		</div>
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

	.track-test-controls {
		display: flex;
		gap: var(--space-8);
		margin-top: var(--space-12);
	}

	.track-test-button {
		display: inline-flex;
		align-items: center;
		gap: var(--space-8);
		padding: var(--space-8) var(--space-12);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface-raised);
		color: var(--color-text);
		font-size: var(--font-size-14);
		cursor: pointer;
	}

	.track-test-button:focus-visible {
		outline: 3px solid var(--color-accent);
		outline-offset: 2px;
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
