<script lang="ts">
	import { onDestroy, onMount, untrack } from 'svelte';

	import {
		ApiRequestError,
		createJellyfinApiClient,
		type BaseItemDto,
		type JellyfinApiClient,
		type ParentalRating,
		type UserDto
	} from '#lib/api/index.js';
	import {
		defaultStorage,
		getLastUsedServer,
		getServerAddress,
		readCredentials,
		type StorageLike
	} from '#lib/connection/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import { getIdleTracker } from '#lib/input/idle.js';
	import { getUserDataStore } from '#lib/userdata/store.svelte.js';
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
		getVideoQualityOptions,
		resolveNextEpisode,
		selectAudioTrack,
		selectSubtitleTrack,
		adjustSubtitleOffset,
		clampSubtitleOffset,
		nextSubtitleTextSize,
		createSyncPlayTransport,
		SyncPlayMachine,
		TICKS_PER_MILLISECOND,
		type DeclaredCapabilities,
		type PlaybackDecision,
		type PlaybackReportingConfig,
		type SyncPlayPlayer,
		type TrackSelection
	} from '#lib/playback/index.js';
	import { getPlaybackSession } from './playback-session.svelte.js';
	import { readTrackPreference, writeTrackPreference } from './track-preference.js';
	import {
		CAST_TICKS_PER_SECOND,
		CastController,
		DEFAULT_CAST_RECEIVER_ID,
		resolveCastServerAddress,
		type CastSenderContext,
		type CastSnapshot
	} from './cast.js';
	import CastMenu from './CastMenu.svelte';
	import { selectSubtitleIndex } from './subtitles.js';
	import {
		createPrefsStore,
		prefs,
		type PrefsStore,
		type SubtitleAppearance
	} from '#lib/prefs/index.js';
	import type { PlaybackRequest } from '#lib/music/playback.js';
	import { getRemoteReceiver } from '#lib/remote/receiver.js';
	import { pageTitle } from '#lib/router/page-title.svelte.js';
	import { evaluatePlayAccess } from '#lib/session/play-access.js';
	import { DEVICE_NAME } from '#lib/session/device.js';
	import { getSessionStore } from '#lib/session/session.svelte.js';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import DirectPlayer from './DirectPlayer.svelte';
	import HlsPlayer from './HlsPlayer.svelte';
		import JmpPlayer from './JmpPlayer.svelte';
	import { readJmpBridge, type JmpMediaElement } from './jmp.js';
	import PlayAccessDenied from './PlayAccessDenied.svelte';
	import { preloadHlsModule } from './hls-loader.js';
	import PlayerOsd from './PlayerOsd.svelte';
	import SyncPlayMenu from './SyncPlayMenu.svelte';
	import StillWatchingDialog from './StillWatchingDialog.svelte';
	import { StillWatchingSession } from './still-watching.js';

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
		getUserDataStore().configure({
			client: resolvedClient,
			userId: resolvedUserId,
			storage: storageLike
		});

		return {
			resolvedClient,
			resolvedUserId,
			resolvedDeviceId,
			prefsStore: prefsProp ?? createPrefsStore({ storage: storageLike, userId: resolvedUserId })
		};
	});

	/**
	 * Utilisateur courant, relu au moment de l'appel : l'enfant est monté avant
	 * l'onMount du layout, donc `session.currentUser` peut encore être vide sur
	 * un lien direct `#/video?id=` (la restauration est en vol).
	 */
	const currentUserId = (): string | null =>
		userIdProp ?? session.currentUser?.id ?? resolvedUserId;

	type PageStatus = 'idle' | 'loading' | 'ready' | 'stopped' | 'denied' | 'error';

	let status = $state<PageStatus>('idle');
	/** Vrai quand l'audio a interrompu la page : la négociation ne monte plus. */
	let preempted = $state(false);
	let error = $state<unknown>(null);
	let item = $state.raw<BaseItemDto | null>(null);
	const userData = getUserDataStore();
	// L'OSD de la référence porte `emby-ratingbutton` : favori de l'item joué.
	const osdFavorite = $derived(
		item && userData.interactive ? userData.snapshot(item).IsFavorite : null
	);
	const osdFavoritePending = $derived(item?.Id ? userData.isPending(item.Id) : false);
	let decision = $state.raw<PlaybackDecision | null>(null);
	/** Capacités et débit utilisés pour la négociation, réutilisés par HlsPlayer. */
	let activeCapabilities = $state<DeclaredCapabilities | null>(null);
	let effectiveBitrate = $state<number | undefined>(undefined);
	/** Options du menu Qualité : débit source, plafond courant et mode auto. */
	const qualityOptions = $derived.by(() => {
		const streams = decision?.mediaSource?.MediaStreams ?? [];
		const video = streams.find((stream) => stream.Type === 'Video');
		return getVideoQualityOptions({
			currentMaxBitrate: effectiveBitrate ?? 0,
			isAutomaticBitrateEnabled: prefsStore.get(prefs.automaticBitrate('Video', true)),
			videoBitRate: video?.BitRate ?? null,
			videoCodec: video?.Codec ?? null
		});
	});

	/** Pont JMP : profil mpv + lecteur natif, `null` dans un navigateur. */
	const jmpBridge = untrack(() => readJmpBridge());
	/** Élément média exposé par le lecteur monté, piloté par l'OSD (#37). */
	let mediaElement = $state<HTMLMediaElement | JmpMediaElement | null>(null);
	/** Session SyncPlay de la page (#41), `null` sans client API. */
	let syncPlay = $state<SyncPlayMachine | null>(null);
	let syncPlayOpen = $state(false);
	/** Contrôleur Cast (#40), créé au montage ; le SDK n'est chargé qu'à l'ouverture. */
	let castController = $state.raw<CastController | null>(null);
	let castMenuOpen = $state(false);
	/** Vrai quand le receiver possède la lecture : le lecteur local est démonté. */
	let casting = $state(false);
	let castConnected = $state(false);
	let castDeviceName = $state<string | null>(null);
	let castReceiverId = $state(DEFAULT_CAST_RECEIVER_ID);
	/** Identité serveur pour les messages Cast, chargée une fois à la connexion. */
	let castServerInfo = $state.raw<{
		serverId: string | null;
		serverVersion: string | null;
		localAddress: string | null;
	} | null>(null);
	/** Conteneur du lecteur : cible du plein écran et des gestes. */
	let playerShell = $state<HTMLElement | null>(null);
	/** Épisode suivant résolu à l'avance, pour le bouton « suivant » de l'OSD. */
	let nextEpisode = $state.raw<BaseItemDto | null>(null);

	/**
	 * Décalage et taille des sous-titres (#34/#37) : l'OSD les édite, l'overlay
	 * les applique. Source de vérité côté page pour qu'un changement survive au
	 * redémarrage de flux d'un changement de piste.
	 */
	let subtitleOffset = $state(
		untrack(() => clampSubtitleOffset(prefsStore.get(prefs.subtitleOffset)))
	);
	let subtitleAppearance = $state<SubtitleAppearance>(
		untrack(() => prefsStore.get(prefs.subtitleAppearance))
	);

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

	/** « Vous regardez toujours ? » (#42) : une session par montage de page. */
	const stillWatching = new StillWatchingSession();
	let stillWatchingOpen = $state(false);
	let stillWatchingItemId: string | null = null;

	/**
	 * Politique de l'utilisateur et barème de notes, chargés une fois par page.
	 * `undefined` = pas encore demandé ; `null` = serveur sans politique lisible
	 * (on laisse alors le serveur trancher à la négociation).
	 */
	let currentPolicy: UserDto['Policy'] | null | undefined = undefined;
	let parentalRatings: readonly ParentalRating[] | null = null;

	const errorMessage = $derived(
		error instanceof PlaybackNegotiationError ? error.message : undefined
	);

	// Titre de l'onglet : le média en cours (audit P1-6), y compris après
	// l'enchaînement d'un épisode ; l'écran suivant reprend la main au démontage.
	$effect(() => {
		const name = item?.Name;
		if (name) pageTitle.set(name);
		return () => pageTitle.clear();
	});

	/** Pistes réelles de la source négociée, pour les menus de l'OSD (#37). */
	const audioTracks = $derived(
		decision?.mediaSource ? listAudioTracks(decision.mediaSource) : []
	);
	const subtitleTracks = $derived(
		decision?.mediaSource ? listSubtitleTracks(decision.mediaSource) : []
	);
	/** Pas de seek de la référence (`skipBackLength`/`skipForwardLength`, en ms). */
	const skipBackSeconds = $derived(
		Math.max(0, prefsStore.get(prefs.skipBackLength)) / 1000
	);
	const skipForwardSeconds = $derived(
		Math.max(0, prefsStore.get(prefs.skipForwardLength)) / 1000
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
			const next = await resolveNextEpisode(client, current, currentUserId() ?? '');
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

	/**
	 * Épisode suivant demandé depuis l'OSD (#37) : on ne dépend ni de la fin de
	 * lecture ni de `EnableNextEpisodeAutoPlay`, c'est un choix explicite.
	 */
	function startNextEpisode(): void {
		const next = nextEpisode;
		const request = next ? nextEpisodePlaybackRequest(next) : null;
		const nextId = request?.itemIds[0];
		if (!request || !nextId) return;

		onPlaybackRequest?.(request);
		activeItemId = nextId;
		activeStartTicks = 0;
		nextEpisode = null;
		void load();
	}

	/** Fermeture / retour : l'historique d'abord, sinon l'accueil. */
	function closePlayer(): void {
		if (typeof window === 'undefined') return;
		if (window.history.length > 1) window.history.back();
		else window.location.hash = '#/home';
	}

	/** « Continuer » : la session repart de zéro et la lecture reprend. */
	function continueStillWatching(): void {
		const id = stillWatchingItemId;
		stillWatchingOpen = false;
		stillWatchingItemId = null;
		stillWatching.continueAfterPrompt(id, Date.now());
		void load();
	}

	/**
	 * « Arrêter » : aucun épisode suivant n'est négocié, la lecture est close
	 * proprement (`Stopped` idempotent) et la page revient d'où elle vient.
	 */
	function stopStillWatching(): void {
		stillWatchingOpen = false;
		stillWatchingItemId = null;
		stillWatching.stop();

		const reporter = currentReporter;
		const position = reporter?.positionTicks ?? initialPositionTicks;
		status = 'stopped';
		if (reporter) void reporter.stop(position);
		closePlayer();
	}

	async function resolveBitrate(client: JellyfinApiClient): Promise<number> {
		if (maxStreamingBitrate !== undefined) return maxStreamingBitrate;

		const quality = readPlaybackQuality(prefsStore, { mediaType: 'Video', isInNetwork: true });
		if (!quality.enableAutomaticBitrateDetection) return quality.maxStreamingBitrate;

		// En réseau local `detectBitrate` rend directement `LAN_BITRATE` : le test
		// `/Playback/BitrateTest` ne peut pas changer le plancher et retarderait
		// `PlaybackInfo` de 4,5 Mo de mesures inutiles.
		return detectBitrate({
			fetchBytes: (size) => client.getBitrateTestBytes(size),
			isInNetwork: true
		});
	}

	/**
	 * Une décision `transcode` est possible avant `PlaybackInfo` si le serveur a
	 * décrit au moins une source qui n'est pas lisible en direct. On lance alors
	 * hls.js en parallèle de la négociation : sans ça ses ~178 Ko gzip se
	 * téléchargeaient entre la décision et le premier segment.
	 *
	 * Une capacité **inconnue** (source vide, indicateur `undefined`) ne
	 * précharge pas : charger hls.js « au cas où » coûtait 178 Ko sur toute
	 * lecture directe dont l'item n'embarque pas les drapeaux (mesuré :
	 * Lighthouse mobile vidéo 0,68 au lieu de 0,72, LCP 5,5 s sur Slow 4G parce
	 * que hls.js concurrençait le flux vidéo).
	 */
	function mayTranscode(loadedItem: BaseItemDto): boolean {
		if (loadedItem.MediaType === 'Audio') return false;

		const sources = loadedItem.MediaSources ?? [];
		return sources.some(
			(source) => source.SupportsDirectPlay === false || source.SupportsDirectStream === false
		);
	}

	function buildProfile(caps: DeclaredCapabilities): ReturnType<typeof buildDeviceProfile> {
		// JMP décrit mpv (direct play de tout) : c'est lui qui décide des
		// capacités, pas QtWebEngine qui n'annonce aucun codec.
		if (jmpBridge) return jmpBridge.deviceProfile;
		return buildDeviceProfile(caps, {
			settings: {
				enableDts: prefsStore.get(prefs.enableDts),
				enableTrueHd: prefsStore.get(prefs.enableTrueHd),
				enableHi10p: prefsStore.get(prefs.enableHi10p),
				// PGS n'est pas rendu par libass : il passe par libbitsub
				// (import dynamique), le serveur n'incruste donc plus l'image
				// et peut livrer la vidéo sans la réencoder.
				renderPgsSubtitles: prefsStore.get(prefs.subtitleRenderPgs),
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
	 * Piste audio à demander dès la négociation : le choix explicite de la fiche
	 * prime (audit P1-2), sinon `AudioLanguagePreference` sauf si
	 * `PlayDefaultAudioTrack` impose le défaut du fichier (#35/#18).
	 */
	function initialAudioIndex(loadedItem: BaseItemDto): number | null {
		const source = selectedSource(loadedItem);
		if (!source) return null;

		const stored = readTrackPreference(loadedItem.Id ?? activeItemId);
		if (stored?.audio !== undefined) return stored.audio;

		return defaultAudioTrackIndex(source, {
			playDefaultAudioTrack: prefsStore.get(prefs.playDefaultAudioTrack),
			languagePreference: prefsStore.get(prefs.audioLanguagePreference)
		});
	}

	/**
	 * Piste de sous-titre à demander dès la négociation : le choix explicite de
	 * la fiche prime (`-1` = désactivés), sinon les préférences
	 * `SubtitleMode`/`SubtitleLanguagePreference` de l'utilisateur (#18).
	 */
	function initialSubtitleIndex(loadedItem: BaseItemDto): number | null {
		const stored = readTrackPreference(loadedItem.Id ?? activeItemId);
		if (stored?.subtitle !== undefined) return stored.subtitle;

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

	/** Politique de `/Users/Me`, mémorisée pour la durée de la page. */
	async function loadPolicy(client: JellyfinApiClient): Promise<UserDto['Policy'] | null> {
		if (currentPolicy !== undefined) return currentPolicy;

		const user = await client.getCurrentUser();
		// La référence lit `User.Configuration` (sous-titres, enchaînement) sur
		// l'utilisateur ; ces préférences `userConfig` ne vivent pas en localStorage.
		const configuration = (user.Configuration ?? {}) as Readonly<Record<string, unknown>>;
		prefsStore.hydrateUserConfiguration(configuration);
		// Le receiver Jellyfin est choisi par l'utilisateur (`CastReceiverId`) ;
		// le serveur renvoie `F007D354` (Stable) par défaut.
		const receiver = configuration.CastReceiverId;
		castReceiverId =
			typeof receiver === 'string' && receiver.length > 0 ? receiver : DEFAULT_CAST_RECEIVER_ID;
		currentPolicy = user.Policy ?? null;
		return currentPolicy;
	}

	/** Barème `Localization/ParentalRatings`, mémorisé (une requête par page). */
	async function loadParentalRatings(client: JellyfinApiClient): Promise<readonly ParentalRating[]> {
		if (parentalRatings !== null) return parentalRatings;

		parentalRatings = await client.getParentalRatings();
		return parentalRatings;
	}

	/**
	 * Contrôle d'accès (#42) : la politique utilisateur est évaluée avant toute
	 * négociation. Un item interdit rend `false` et la page n'affiche que le
	 * refus de la référence — aucun `<video>` n'est monté.
	 */
	async function isPlaybackAllowed(
		client: JellyfinApiClient,
		loadedItem: BaseItemDto,
		userId: string
	): Promise<boolean> {
		try {
			const policy = await loadPolicy(client);
			if (!policy) return true;

			const itemKey = loadedItem.Id ?? activeItemId;
			const [ancestors, ratings] = await Promise.all([
				policy.EnableAllFolders === false
					? client.getItemAncestors(itemKey, userId).catch(() => null)
					: Promise.resolve(null),
				typeof policy.MaxParentalRating === 'number'
					? loadParentalRatings(client).catch(() => null)
					: Promise.resolve(null)
			]);

			return (
				evaluatePlayAccess({
					user: { Policy: policy },
					item: loadedItem,
					ancestors,
					parentalRatings: ratings
				}) === null
			);
		} catch {
			// Politique illisible : ne pas bloquer sur une panne réseau, le serveur
			// appliquera ses propres règles à la lecture.
			return true;
		}
	}

	async function load(): Promise<void> {
		status = 'loading';
		preempted = false;
		error = null;
		decision = null;
		effectiveBitrate = undefined;
		nextEpisode = null;

		// Lien direct : la session peut être en cours de restauration (le layout
		// la lance dans son onMount, après le montage des enfants).
		await session.restore().catch(() => null);
		const client = resolvedClient;
		const userId = currentUserId();

		if (!activeItemId || !client || !userId || !resolvedDeviceId) {
			status = 'error';
			error = new ApiRequestError('unauthorized', '/Items');
			return;
		}

		try {
			const loadedItem = await client.getItem(activeItemId, { userId });
			item = loadedItem;
			const loadedItemId = loadedItem.Id ?? activeItemId;

			// Refus de la politique utilisateur avant toute négociation (#42).
			if (!(await isPlaybackAllowed(client, loadedItem, userId))) {
				status = 'denied';
				return;
			}

			// Still-watching intercepte avant la lecture de chaque épisode (#42).
			// La décision peut suspendre le chargement : le dialogue rend la main
			// via `continueStillWatching` / `stopStillWatching`.
			const verdict = stillWatching.evaluate({
				itemId: loadedItemId,
				itemType: loadedItem.Type,
				option: prefsStore.get(prefs.stillWatchingPrompt),
				now: Date.now(),
				idleMs: getIdleTracker().idleMs()
			});
			if (verdict === 'prompt') {
				stillWatchingItemId = loadedItemId;
				stillWatchingOpen = true;
				return;
			}

			// L'épisode suivant est résolu en parallèle de la négociation : le
			// bouton de l'OSD n'attend pas la fin de lecture (#36/#37). La
			// référence ne charge la suite que si `EnableNextEpisodeAutoPlay`.
			if (
				loadedItem.Type === 'Episode' &&
				(autoPlayNext ?? prefsStore.get(prefs.nextEpisodeAutoPlay))
			) {
				void resolveNextEpisode(client, loadedItem, userId)
					.then((next) => {
						if (activeItemId === loadedItemId) nextEpisode = next;
					})
					.catch(() => undefined);
			}

			// Reprise : la query prime, sinon la position serveur (lue sur l'item
			// comme `jellyfin-web@6d967b1`, `UserData.PlaybackPositionTicks`).
			initialPositionTicks =
				positiveTicks(activeStartTicks) || positiveTicks(loadedItem.UserData?.PlaybackPositionTicks);

			// Chargement spéculatif du chunk hls.js, en parallèle du débit et de
			// `PlaybackInfo` : même chunk que celui que montera `HlsPlayer`.

			const maxBitrate = await resolveBitrate(client);
			const caps = capabilities ?? detectCapabilities();
			const profile = buildProfile(caps);
			const audioIndex = initialAudioIndex(loadedItem);
			const subtitleIndex = initialSubtitleIndex(loadedItem);

			if (mayTranscode(loadedItem)) preloadHlsModule();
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
		const userId = currentUserId();
		if (!client || !currentItem || !currentDecision || !userId || !resolvedDeviceId) {
			return null;
		}

		const selection = await selectAudioTrack(
			{
				client,
				item: currentItem,
				userId,
				deviceId: resolvedDeviceId,
				profile: buildProfile(activeCapabilities ?? detectCapabilities()),
				maxStreamingBitrate: effectiveBitrate ?? 0,
				decision: currentDecision,
				positionTicks: currentPositionTicks()
			},
			index
		);

		applyTrackSelection(selection);
		// Le choix reste celui de l'item pour la session : la fiche réaffiche la
		// piste réellement utilisée au retour, et le prochain lancement la reprend.
		writeTrackPreference(currentItem.Id ?? activeItemId, { audio: index });
		return selection;
	}

	async function changeSubtitle(index: number): Promise<TrackSelection | null> {
		const client = resolvedClient;
		const currentItem = item;
		const currentDecision = decision;
		const userId = currentUserId();
		if (!client || !currentItem || !currentDecision || !userId || !resolvedDeviceId) {
			return null;
		}

		const selection = await selectSubtitleTrack(
			{
				client,
				item: currentItem,
				userId,
				deviceId: resolvedDeviceId,
				profile: buildProfile(activeCapabilities ?? detectCapabilities()),
				maxStreamingBitrate: effectiveBitrate ?? 0,
				decision: currentDecision,
				positionTicks: currentPositionTicks()
			},
			index
		);

		applyTrackSelection(selection);
		writeTrackPreference(currentItem.Id ?? activeItemId, { subtitle: index });
		return selection;
	}

	/**
	 * Change la qualité de lecture : persiste le choix (comme
	 * `setMaxStreamingBitrate` de la référence) puis renégocie au même endroit
	 * sans démonter la scène — le plein écran survit au changement.
	 */
	async function changeQuality(bitrate: number): Promise<void> {
		const client = resolvedClient;
		const currentItem = item;
		const currentDecision = decision;
		const userId = currentUserId();
		if (!client || !currentItem || !currentDecision || !userId || !resolvedDeviceId) {
			return;
		}

		const automatic = bitrate <= 0;
		prefsStore.set(prefs.automaticBitrate('Video', true), automatic);
		if (!automatic) prefsStore.set(prefs.streamingBitrate('Video', true), bitrate);

		const positionTicks = currentPositionTicks();
		const maxBitrate = automatic ? await resolveBitrate(client) : bitrate;

		try {
			const nextDecision = await negotiatePlayback({
				client,
				item: currentItem,
				userId,
				deviceId: resolvedDeviceId,
				profile: buildProfile(activeCapabilities ?? detectCapabilities()),
				maxStreamingBitrate: maxBitrate,
				startTimeTicks: positionTicks,
				audioStreamIndex: currentDecision.audioIndex,
				subtitleStreamIndex: currentDecision.subtitleIndex,
				mediaSourceId: currentDecision.mediaSourceId ?? null,
				isPlayback: true,
				enableDirectPlay: true,
				enableDirectStream: true,
				allowVideoStreamCopy: true,
				allowAudioStreamCopy: true
			});

			effectiveBitrate = maxBitrate;
			initialPositionTicks = positionTicks;
			currentReporter?.setStream({
				mediaSourceId: nextDecision.mediaSourceId,
				playSessionId: nextDecision.playSessionId ?? null,
				playMethod: playMethodOf(nextDecision)
			});
			currentReporter?.setPosition(positionTicks);
			decision = nextDecision;
		} catch {
			// Négociation refusée : garder le flux courant plutôt que couper.
		}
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

	/** Décalage appliqué par l'OSD (#34) puis persisté dans `subtitleoffset`. */
	function changeSubtitleOffset(delta: number): void {
		subtitleOffset = adjustSubtitleOffset(subtitleOffset, delta);
		prefsStore.set(prefs.subtitleOffset, subtitleOffset);
	}

	/** Taille du texte des sous-titres, persistée dans `subtitlesettings`. */
	function changeSubtitleSize(direction: -1 | 1): void {
		const textSize = nextSubtitleTextSize(subtitleAppearance.textSize, direction);
		subtitleAppearance = { ...subtitleAppearance, textSize };
		prefsStore.set(prefs.subtitleAppearance, subtitleAppearance);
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

	// ---- Cast Chromecast (#40) ----
	/** Contexte exact des messages du sender, lu au moment de l'envoi. */
	function buildCastContext(): CastSenderContext {
		const client = resolvedClient;
		return {
			userId: currentUserId() ?? '',
			deviceId: resolvedDeviceId ?? '',
			accessToken: client?.accessToken ?? null,
			serverAddress: client
				? resolveCastServerAddress(client.baseUrl, castServerInfo?.localAddress ?? null)
				: '',
			serverId: castServerInfo?.serverId ?? null,
			serverVersion: castServerInfo?.serverVersion ?? null,
			maxBitrate: prefsStore.get(prefs.chromecastBitrate) ?? null
		};
	}

	/**
	 * `/System/Info/Public` n'est demandé qu'au premier cast : il fournit l'Id,
	 * la version et `LocalAddress`, que la référence lit sur son client.
	 */
	async function ensureCastServerInfo(): Promise<void> {
		if (castServerInfo) return;
		const client = resolvedClient;
		if (!client) {
			castServerInfo = { serverId: null, serverVersion: null, localAddress: null };
			return;
		}

		try {
			const info = await client.getPublicSystemInfo();
			castServerInfo = {
				serverId: info.Id ?? null,
				serverVersion: info.Version ?? null,
				localAddress: info.LocalAddress ?? null
			};
		} catch {
			castServerInfo = { serverId: null, serverVersion: null, localAddress: null };
		}
	}

	/** Position locale à transmettre au receiver, en ticks. */
	function castStartPosition(): number {
		const fromMedia =
			mediaElement !== null
				? Math.round(mediaElement.currentTime * CAST_TICKS_PER_SECOND)
				: 0;
		return Math.max(0, currentReporter?.positionTicks || fromMedia || initialPositionTicks);
	}

	/**
	 * Connexion réussie : la page envoie `PlayNow` avec le contexte et la
	 * position locale. Le receiver négocie lui-même son URL de flux.
	 */
	async function startCast(): Promise<void> {
		const controller = castController;
		const current = item;
		if (!controller || !current) return;

		await ensureCastServerInfo();
		controller.loadMedia({
			items: [
				{
					Id: current.Id,
					ServerId: current.ServerId ?? castServerInfo?.serverId ?? null,
					Name: current.Name,
					Type: current.Type,
					MediaType: current.MediaType,
					IsFolder: current.IsFolder
				}
			],
			startPositionTicks: castStartPosition(),
			mediaSourceId: decision?.mediaSourceId ?? null,
			audioStreamIndex: decision?.audioIndex ?? null,
			subtitleStreamIndex: decision?.subtitleIndex ?? null,
			startIndex: 0
		});
	}

	/**
	 * Le receiver joue : il possède la lecture. La vidéo locale est démontée et
	 * son reporter reçoit `Stopped` ; aucun contrôle reste actif en double.
	 */
	function enterCastMode(): void {
		if (casting) return;

		const position = castStartPosition();
		casting = true;
		castMenuOpen = true;
		getPlaybackSession().claim('cast');

		const reporter = currentReporter;
		if (reporter) void reporter.stop(position);
		status = 'stopped';
	}

	/** Retour au lecteur local à la position du receiver (arrêt ou session perdue). */
	async function resumeAfterCast(positionTicks: number): Promise<void> {
		const wasCasting = casting;
		casting = false;
		castMenuOpen = false;
		getPlaybackSession().release('cast');

		if (!wasCasting) return;

		initialPositionTicks = Math.max(0, positionTicks);
		activeStartTicks = positionTicks > 0 ? positionTicks : null;
		await load();
	}

	function handleCastSnapshot(snapshot: CastSnapshot): void {
		castDeviceName = snapshot.deviceName;
		castConnected = snapshot.connection === 'connected';
		// Seul un média réellement actif bascule la page en mode cast : un
		// `Stop` sur une session connectée ne doit pas démonter le lecteur local.
		const activeMedia =
			snapshot.media === 'playing' ||
			snapshot.media === 'paused' ||
			snapshot.media === 'buffering';
		if (snapshot.connection === 'connected' && activeMedia) {
			enterCastMode();
		}
	}

	function closeCastMenu(): void {
		castMenuOpen = false;
	}

	// L'arbitre connaît la page tant qu'elle est montée, même avant lecture :
	// une musique lancée pendant la négociation doit pouvoir l'arrêter. Pendant
	// un cast, c'est le receiver qui possède la sortie : ne pas rétrograder.
	$effect(() =>
		getPlaybackSession().register('video', () => {
			if (casting) return;
			stopForAudio();
		})
	);

	// L'écran de veille (#42) a besoin de savoir si une vidéo joue réellement :
	// `isPlayingVideo() && !paused()` dans la référence (screensavermanager.js:129).
	$effect(() => {
		const media = mediaElement;
		const session = getPlaybackSession();
		if (!media) {
			session.setVideoPlaying(false);
			return;
		}

		const sync = (): void => session.setVideoPlaying(!media.paused && !media.ended);
		media.addEventListener('play', sync);
		media.addEventListener('playing', sync);
		media.addEventListener('pause', sync);
		media.addEventListener('ended', sync);
		media.addEventListener('emptied', sync);
		sync();

		return () => {
			media.removeEventListener('play', sync);
			media.removeEventListener('playing', sync);
			media.removeEventListener('pause', sync);
			media.removeEventListener('ended', sync);
			media.removeEventListener('emptied', sync);
			session.setVideoPlaying(false);
		};
	});

	/**
	 * Pont lecteur de SyncPlay (#41) : les commandes du groupe agissent sur le
	 * `<video>` courant, et les actions locales sont remontées au groupe.
	 */
	$effect(() => {
		const machine = syncPlay;
		const media = mediaElement;
		if (!machine || !media) return;

		const onPlay = (): void => machine.notifyLocalCommand('Unpause');
		const onPause = (): void => machine.notifyLocalCommand('Pause');
		const onSeeked = (): void =>
			machine.notifyLocalCommand(
				'Seek',
				Math.round(media.currentTime * TICKS_PER_MILLISECOND)
			);
		const onTimeUpdate = (): void =>
			machine.noteTimeUpdate(Math.round(media.currentTime * TICKS_PER_MILLISECOND));

		media.addEventListener('play', onPlay);
		media.addEventListener('pause', onPause);
		media.addEventListener('seeked', onSeeked);
		media.addEventListener('timeupdate', onTimeUpdate);

		return () => {
			media.removeEventListener('play', onPlay);
			media.removeEventListener('pause', onPause);
			media.removeEventListener('seeked', onSeeked);
			media.removeEventListener('timeupdate', onTimeUpdate);
		};
	});

	onMount(() => {
		void load();

		const cast = new CastController({
			applicationId: () => castReceiverId,
			getContext: buildCastContext,
			isOnline: () => typeof navigator === 'undefined' || navigator.onLine !== false,
			onSnapshot: handleCastSnapshot,
			onDisconnect: (position, reason) => {
				if (reason === 'receiver') void resumeAfterCast(position);
			}
		});
		castController = cast;

		const client = resolvedClient;
		let machine: SyncPlayMachine | null = null;

		if (client) {
			const player: SyncPlayPlayer = {
				pause: () => mediaElement?.pause(),
				unpause: () => {
					void mediaElement?.play().catch(() => undefined);
				},
				seek: (positionTicks) => {
					if (mediaElement) mediaElement.currentTime = positionTicks / TICKS_PER_MILLISECOND;
				},
				next: () => startNextEpisode(),
				stop: () => closePlayer(),
				getPositionTicks: () =>
					Math.round((mediaElement?.currentTime ?? 0) * TICKS_PER_MILLISECOND),
				isPlaying: () => Boolean(mediaElement && !mediaElement.paused && !mediaElement.ended)
			};

			machine = new SyncPlayMachine({
				transport: createSyncPlayTransport(client),
				player
			});
			syncPlay = machine;
		}

		const unregisterRemote = getRemoteReceiver().register({
			kind: 'video',
			pause: () => mediaElement?.pause(),
			unpause: () => {
				void mediaElement?.play().catch(() => undefined);
			},
			stop: () => closePlayer(),
			seek: (positionTicks) => {
				if (mediaElement) mediaElement.currentTime = positionTicks / TICKS_PER_MILLISECOND;
			},
			next: () => startNextEpisode(),
			getPositionTicks: () =>
				Math.round((mediaElement?.currentTime ?? 0) * TICKS_PER_MILLISECOND),
			isPlaying: () => Boolean(mediaElement && !mediaElement.paused && !mediaElement.ended),
			getVolume: () => mediaElement?.volume ?? 1,
			setVolume: (volume) => {
				if (!mediaElement) return;
				mediaElement.volume = volume;
				prefsStore.set(prefs.volume, volume);
			},
			getMuted: () => mediaElement?.muted ?? false,
			setMuted: (muted) => {
				if (mediaElement) mediaElement.muted = muted;
			},
			toggleMute: () => {
				if (mediaElement) mediaElement.muted = !mediaElement.muted;
			}
		});

		return () => {
			unregisterRemote();
			machine?.dispose();
			syncPlay = null;
			cast.dispose();
			castController = null;
		};
	});

	onDestroy(() => {
		getPlaybackSession().setVideoPlaying(false);
		getPlaybackSession().release('video');
		getPlaybackSession().release('cast');

		const reporter = currentReporter;
		if (reporter) void reporter.stop(reporter.positionTicks);
	});

	function retry(): void {
		void load();
	}
</script>

<div class="video-page" data-testid="video-page" data-status={status}>
	{#if (status === 'idle' || status === 'loading') && !stillWatchingOpen}
		<div class="state-block">
			<Loading />
		</div>
	{:else if status === 'denied'}
		<PlayAccessDenied onBack={closePlayer} />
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
		<div class="state-block" data-testid="video-stopped">
			{#if casting && !castMenuOpen}
				<div class="cast-mode" data-testid="cast-mode">
					<p class="cast-mode-text">
						{i18n.t('App.CastActiveBanner', [
							castDeviceName ?? i18n.t('App.CastDeviceGoogleCast')
						])}
					</p>
					<button
						type="button"
						class="cast-mode-button"
						data-testid="cast-reopen"
						onclick={() => (castMenuOpen = true)}
					>
						{i18n.t('App.CastReopen')}
					</button>
				</div>
			{/if}
		</div>
	{:else if decision && item}
		<div
			class="player-shell"
			class:syncplay-open={syncPlayOpen}
			bind:this={playerShell}
			data-testid="player-shell"
		>
			{#if jmpBridge}
				{#key decision.url}
					<JmpPlayer
						{decision}
						{item}
						{autoplay}
						startPositionTicks={initialPositionTicks}
						{subtitleOffset}
						{reporting}
						bridge={jmpBridge}
						onPlaybackStart={claimVideoSession}
						onMediaElement={(element) => (mediaElement = element)}
					/>
				{/key}
			{:else if decision.mode === 'transcode'}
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
					subtitleOffset={subtitleOffset}
					subtitleAppearance={subtitleAppearance}
					showSubtitleControls={false}
					onMediaElement={(element) => (mediaElement = element)}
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
					subtitleOffset={subtitleOffset}
					subtitleAppearance={subtitleAppearance}
					showSubtitleControls={false}
					onMediaElement={(element) => (mediaElement = element)}
				/>
			{/if}

			{#if item.MediaType !== 'Audio'}
				<PlayerOsd
					media={mediaElement as HTMLMediaElement | null}
					container={playerShell}
					{item}
					mediaSourceId={decision.mediaSourceId}
					baseUrl={resolvedClient?.baseUrl ?? ''}
					accessToken={resolvedClient?.accessToken ?? null}
					{audioTracks}
					{subtitleTracks}
					selectedAudioIndex={decision.audioIndex}
					selectedSubtitleIndex={decision.subtitleIndex}
					hasNextEpisode={nextEpisode !== null}
					nextEpisodeLabel={nextEpisode?.Name ?? null}
					{prefsStore}
					seekBackSeconds={skipBackSeconds}
					seekForwardSeconds={skipForwardSeconds}
					{subtitleOffset}
					subtitleAppearance={subtitleAppearance}
					onSubtitleOffsetChange={changeSubtitleOffset}
					onSubtitleSizeChange={changeSubtitleSize}
					onSelectAudio={(index) => void changeAudio(index)}
					onSelectSubtitle={(index) => void changeSubtitle(index)}
					{qualityOptions}
					onSelectQuality={(bitrate) => void changeQuality(bitrate)}
					nativeFullscreen={jmpBridge
						? {
								toggle: () => jmpBridge.toggleFullscreen(),
								isFullscreen: () => jmpBridge.isFullscreen()
							}
						: undefined}
					onNextEpisode={startNextEpisode}
					castActive={casting || castConnected}
					onCast={() => (castMenuOpen = true)}
					favorite={osdFavorite}
					favoritePending={osdFavoritePending}
					onToggleFavorite={item ? () => void userData.toggleFavorite(item!) : undefined}
					onClose={closePlayer}
				/>
			{/if}

			{#if syncPlay}
				<button
					type="button"
					class="syncplay-toggle"
					data-testid="syncplay-toggle"
					aria-expanded={syncPlayOpen}
					onclick={() => (syncPlayOpen = !syncPlayOpen)}
				>
					{i18n.t('App.SyncPlayOpen')}
				</button>
				<SyncPlayMenu
					machine={syncPlay}
					open={syncPlayOpen}
					onClose={() => (syncPlayOpen = false)}
				/>
			{/if}
		</div>
	{/if}

	<CastMenu
		controller={castController}
		open={castMenuOpen}
		title={item?.Name ?? null}
		seekBackSeconds={skipBackSeconds}
		seekForwardSeconds={skipForwardSeconds}
		onClose={closeCastMenu}
		onConnect={startCast}
		onStop={(position) => resumeAfterCast(position)}
	/>

	<StillWatchingDialog
		open={stillWatchingOpen}
		onContinue={continueStillWatching}
		onStop={stopStillWatching}
	/>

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
		max-width: none;
		min-height: calc(100vh - var(--app-header-offset, var(--header-height)));
		margin: 0 auto;
		padding: 0;
		box-sizing: border-box;
	}

	.state-block {
		width: 100%;
		padding: var(--space-32) var(--space-16);
	}

	.cast-mode {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--space-12);
		text-align: center;
	}

	.cast-mode-text {
		margin: 0;
		color: var(--color-text-muted);
	}

	.cast-mode-button {
		min-height: var(--control-min);
		padding: var(--space-8) var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface-raised);
		color: var(--color-text);
		font: inherit;
		cursor: pointer;
	}

	.cast-mode-button:focus-visible {
		outline: 3px solid var(--color-accent);
		outline-offset: 2px;
	}

	/* Cible du plein écran et des gestes de l'OSD ; le média définit sa hauteur.
	   La scène occupe l'espace sous le header comme le lecteur de la référence :
	   l'OSD est plaqué en haut et en bas de l'écran, pas sur les bords du média. */
	.player-shell {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: center;
		width: 100%;
		max-width: 100%;
		min-height: calc(100vh - var(--app-header-offset, var(--header-height)));
		background: var(--color-bg);
	}

	/* Plein écran natif : plus de header ni de réserve de 48 px, le média peut
	   occuper toute la hauteur. Sans ces règles, le `max-height: calc(100vh -
	   header - 48px)` du média gardait une bande noire en haut et en bas : le
	   lecteur ne remplissait jamais l'écran. */
	.player-shell:fullscreen,
	.player-shell:-webkit-full-screen {
		width: 100vw;
		height: 100vh;
		min-height: 0;
		border-radius: 0;
		background: var(--color-bg);
	}

	.player-shell:fullscreen :global(.media),
	.player-shell:-webkit-full-screen :global(.media) {
		max-height: 100vh;
		max-width: 100vw;
		border-radius: 0;
	}

	/* Repli quand l'API Fullscreen est indisponible ou refusée (iOS, permission
	   navigateur) : la scène couvre la fenêtre, au-dessus du header. */
	:global(.player-shell.pseudo-fullscreen) {
		position: fixed;
		inset: 0;
		z-index: 300;
		width: 100vw;
		height: 100vh;
		min-height: 0;
		border-radius: 0;
		background: var(--color-bg);
	}

	:global(.player-shell.pseudo-fullscreen .media) {
		max-height: 100vh;
		max-width: 100vw;
		border-radius: 0;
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

	/*
	 * Le bouton SyncPlay suit l'OSD (classe posée par PlayerOsd sur le shell) :
	 * masqué avec les autres contrôles quand la souris s'immobilise, il
	 * réapparaît au mouvement. Tant que le panneau est ouvert, il reste visible
	 * (sinon le panneau flotterait sans moyen de le refermer).
	 */
	.player-shell:global(.osd-cursor-hidden):not(.syncplay-open) .syncplay-toggle {
		visibility: hidden;
		opacity: 0;
		pointer-events: none;
	}

	.syncplay-toggle {
		position: absolute;
		top: calc(var(--space-16) + var(--safe-area-top));
		right: var(--space-16);
		z-index: 20;
		min-height: var(--control-min);
		padding: var(--space-8) var(--space-12);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface-raised);
		color: var(--color-text);
		font-size: var(--font-size-14);
		cursor: pointer;
	}

	.syncplay-toggle:focus-visible {
		outline: 3px solid var(--color-accent);
		outline-offset: 2px;
	}

	@media (min-width: 640px) {
		.state-block {
			padding-inline: var(--space-24);
		}
	}

	@media (min-width: 1024px) {
		.state-block {
			padding-inline: var(--space-32);
		}
	}
</style>
