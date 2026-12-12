<script lang="ts">
	import type { ErrorData, HlsConfig } from 'hls.js';

	import type { DeclaredCapabilities } from './capabilities.js';
	import type { PlaybackDecision } from './decision.js';
	import {
		HlsRecoveryController,
		resolveHlsPlayback,
		type HlsErrorAction
	} from './hls.js';
	import { loadHlsModule } from './hls-loader.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import type { PrefsStore, SubtitleAppearance } from '#lib/prefs/index.js';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import {
		attachPlaybackReporting,
		PlaybackReporter,
		type PlaybackReportingConfig
	} from './reporting.js';
	import SubtitleOverlay from './SubtitleOverlay.svelte';

	type MediaKind = 'video' | 'audio';

	let {
		decision,
		kind = 'video',
		autoplay = true,
		startPositionTicks = undefined,
		maxStreamingBitrate = undefined,
		capabilities = undefined,
		supportsMediaSource = undefined,
		withCredentials = false,
		loadHls = loadHlsModule,
		reporting = null,
		onPlaybackStart = undefined,
		itemId = null,
		baseUrl = '',
		accessToken = null,
		prefsStore = null,
		subtitleOffset = undefined,
		subtitleAppearance = undefined,
		showSubtitleControls = true,
		onMediaElement = undefined
	}: {
		decision: PlaybackDecision;
		/** Balise média à monter ; `video` pour le HLS vidéo. */
		kind?: MediaKind;
		autoplay?: boolean;
		startPositionTicks?: number | null;
		/** Débit maximal résolu par la négociation, pour la règle de buffer. */
		maxStreamingBitrate?: number;
		capabilities?: DeclaredCapabilities;
		/** `window.MediaSource != null` ; injectable en test. */
		supportsMediaSource?: boolean;
		withCredentials?: boolean;
		/** Chargement injectable du module hls.js (tests). */
		loadHls?: () => Promise<typeof import('hls.js')>;
		/** Reporting `Sessions/Playing*` (#36) ; absent en test unitaire. */
		reporting?: PlaybackReportingConfig | null;
		/** Prévenu au premier `playing` : l'arbitre média prend la main. */
		onPlaybackStart?: () => void;
		itemId?: string | null;
		baseUrl?: string;
		accessToken?: string | null;
		prefsStore?: Pick<PrefsStore, 'get' | 'set'> | null;
		/** Décalage des sous-titres piloté par l'OSD (#37). */
		subtitleOffset?: number;
		/** Apparence des sous-titres pilotée par l'OSD (#37). */
		subtitleAppearance?: SubtitleAppearance;
		/** Faux quand l'OSD fournit le menu de sous-titres (#37). */
		showSubtitleControls?: boolean;
		/** Expose l'élément média monté (OSD #37) ; `null` au démontage. */
		onMediaElement?: (element: HTMLMediaElement | null) => void;
	} = $props();

	const i18n = getI18nStore();

	const plan = $derived(
		resolveHlsPlayback(decision, {
			startPositionTicks,
			maxStreamingBitrate,
			capabilities,
			supportsMediaSource,
			withCredentials
		})
	);

	const label = $derived(
		kind === 'audio' ? i18n.t('App.PlaybackAudioLabel') : i18n.t('App.PlaybackVideoLabel')
	);
	const unavailableMessage = $derived(
		plan.status === 'unavailable' && plan.reasons.length > 0
			? i18n.t('App.PlaybackTranscodeReasons', [plan.reasons.join(', ')])
			: i18n.t('App.PlaybackNoSource')
	);

	type Status = 'loading' | 'playing' | 'buffering' | 'error';

	let status = $state<Status>('loading');
	let attempt = $state(0);
	let mediaElement = $state<HTMLMediaElement | null>(null);
	/**
	 * Le média n'expose pas encore ses dimensions : la réservation 16:9 (même
	 * défaut que la lecture directe) tient la place du cadre pour éviter le saut
	 * de 150 px à son ratio réel. Libérée seulement quand `videoWidth` est
	 * connu, jamais à `MANIFEST_PARSED` (aucune dimension à ce moment) ni au
	 * seul `loadedmetadata` (certains moteurs l'émettent avant).
	 */
	let ratioPending = $state(true);
	const recovery = new HlsRecoveryController();

	// L'OSD (#37) pilote cet élément : il le reçoit dès le montage.
	$effect(() => {
		onMediaElement?.(mediaElement);
		return () => onMediaElement?.(null);
	});

	// Reporting natif branché sur les événements du média (le HLS natif et
	// hls.js alimentent le même `<video>`). Le reporter de la page est réutilisé
	// tel quel lors d'un changement de piste (#35).
	$effect(() => {
		const element = mediaElement;
		const config = reporting;
		if (!element || !config) return;

		const shared = config.reporter;
		const reporter = shared ?? new PlaybackReporter(config);

		return attachPlaybackReporting(element, reporter, {
			onEnded: config.onEnded,
			stopOnDetach: shared ? false : true
		});
	});

	function fail(): void {
		status = 'error';
	}

	function onLoadedMetadata(event: Event): void {
		if (plan.status !== 'ready') return;
		const media = event.currentTarget as HTMLMediaElement;

		// Le HLS natif n'applique pas `startPosition` : on seeke explicitement.
		// hls.js le fait via la config (`plugin.js:568`).
		if (plan.source.strategy === 'native' && plan.source.resumedAt > 0) {
			media.currentTime = plan.source.resumedAt;
		}

		releaseReservation(media);

		if (autoplay) {
			void media.play().catch(() => undefined);
		}
	}

	/**
	 * Rend la main au ratio intrinsèque dès que les dimensions sont réelles.
	 * Appelé depuis chaque événement de disponibilité du média : les moteurs ne
	 * les annoncent pas au même moment (`loadedmetadata` peut précéder les
	 * dimensions en MSE).
	 */
	function releaseReservation(media: HTMLMediaElement): void {
		if ((media as HTMLVideoElement).videoWidth > 0) ratioPending = false;
	}

	function onWaiting(event: Event): void {
		releaseReservation(event.currentTarget as HTMLMediaElement);
		if (status !== 'error') status = 'buffering';
	}

	function onCanPlay(event: Event): void {
		releaseReservation(event.currentTarget as HTMLMediaElement);
		if (status !== 'error') status = 'playing';
	}

	function onPlaying(event: Event): void {
		releaseReservation(event.currentTarget as HTMLMediaElement);
		status = 'playing';
		onPlaybackStart?.();
	}

	function onMediaError(): void {
		fail();
	}

	function retry(): void {
		recovery.reset();
		status = 'loading';
		ratioPending = true;
		attempt += 1;
	}

	function applyErrorAction(hls: import('hls.js').default, action: HlsErrorAction): void {
		switch (action) {
			case 'ignore':
				return;
			case 'start-load':
				status = 'buffering';
				hls.startLoad();
				return;
			case 'recover-media':
				status = 'buffering';
				hls.recoverMediaError();
				return;
			case 'swap-codec-recover':
				status = 'buffering';
				hls.swapAudioCodec();
				hls.recoverMediaError();
				return;
			case 'fail-server':
			case 'fail-network':
			case 'fail':
				fail();
				return;
		}
	}

	// Un seul effet pilote la durée de vie du lecteur : il se relance quand la
	// décision, l'élément ou la tentative change, et détruit hls.js en retour.
	$effect(() => {
		const current = plan;
		const element = mediaElement;
		void attempt;

		if (!element || current.status !== 'ready') return;

		status = 'loading';
		ratioPending = true;
		recovery.reset();

		if (current.source.strategy === 'native') {
			element.src = current.source.src;
			return () => {
				element.removeAttribute('src');
				element.load?.();
			};
		}

		let disposed = false;
		let hls: import('hls.js').default | null = null;

		void (async () => {
			try {
				const module = await loadHls();
				if (disposed) return;

				const instance = new module.default(
					current.config as unknown as Partial<HlsConfig>
				);
				hls = instance;

				instance.on(module.Events.MANIFEST_PARSED, () => {
					if (disposed) return;
					// Tant que le premier fragment n'est pas décodé, l'utilisateur
					// voit le buffering plutôt qu'un écran noir muet.
					status = element.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA
						? 'playing'
						: 'buffering';
					if (autoplay) void element.play().catch(() => undefined);
				});

				instance.on(module.Events.ERROR, (_event, data: ErrorData) => {
					if (disposed) return;
					applyErrorAction(
						instance,
						recovery.next({
							type: data.type,
							details: data.details,
							fatal: data.fatal,
							responseCode: data.response?.code ?? null
						})
					);
				});

				instance.loadSource(current.source.src);
				instance.attachMedia(element);
			} catch {
				if (!disposed) fail();
			}
		})();

		return () => {
			disposed = true;
			if (hls) {
				hls.destroy();
				hls = null;
			}
			if (element) {
				element.removeAttribute('src');
				element.load?.();
			}
		};
	});
</script>

{#if plan.status === 'unavailable'}
	<ErrorState
		title={i18n.t('App.PlaybackErrorTitle')}
		message={unavailableMessage}
		headingLevel={1}
	/>
{:else if status === 'error'}
	<ErrorState
		title={i18n.t('App.PlaybackErrorTitle')}
		message={i18n.t('App.PlaybackHlsError')}
		headingLevel={1}
		onRetry={retry}
	/>
{:else if plan.status === 'ready'}
	<div class="hls-player" data-testid="hls-player">
		{#if status === 'buffering'}
			<p class="buffering" data-testid="hls-buffering" role="status">
				{i18n.t('App.PlaybackBuffering')}
			</p>
		{/if}

		<svelte:element
			this={kind}
			bind:this={mediaElement}
			data-testid="hls-media"
			class="media"
			class:ratio-pending={kind === 'video' && ratioPending}
			preload={autoplay ? 'auto' : 'metadata'}
			tabindex="0"
			aria-label={label}
			onloadedmetadata={onLoadedMetadata}
			onwaiting={onWaiting}
			oncanplay={onCanPlay}
			onplaying={onPlaying}
			onstalled={onWaiting}
			onerror={onMediaError}
		></svelte:element>

		{#if kind === 'video'}
			<SubtitleOverlay
				media={mediaElement}
				mediaSource={decision.mediaSource}
				{itemId}
				{baseUrl}
				{accessToken}
				{prefsStore}
				initialIndex={decision.subtitleIndex}
				offset={subtitleOffset}
				appearance={subtitleAppearance}
				showControls={showSubtitleControls}
			/>
		{/if}
	</div>
{/if}

<style>
	.hls-player {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: center;
		width: 100%;
		max-width: 100%;
		/* Le menu de sous-titres dépasse sous la vidéo : il ne doit pas être
		   rogné par le conteneur (le média garde ses coins arrondis). */
		overflow: visible;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-bg);
		box-shadow: var(--shadow-card);
	}

	.media.ratio-pending {
		/* Même réservation que la lecture directe : avant ses dimensions, un
		   <video> occupe 150 px puis saute à son ratio réel (CLS 0,2280 mesuré sur
		   le chemin HLS). La classe est portée par le média et non par le
		   conteneur : le média est borné par `max-height`, pas le conteneur, et
		   réserver sur ce dernier décalait la page en 1920×1080 (1918×1032 réel
		   contre 1080 réservés). Libération dès que `videoWidth` est connu. */
		aspect-ratio: 16 / 9;
	}

	.media {
		display: block;
		width: 100%;
		max-width: 100%;
		max-height: calc(100vh - var(--app-header-offset, var(--header-height)) - var(--space-48));
		border-radius: var(--radius-md);
		background: var(--color-bg);
	}

	.media:focus-visible {
		outline: 3px solid var(--color-accent);
		outline-offset: 4px;
	}

	.buffering {
		position: absolute;
		top: var(--space-12);
		left: var(--space-12);
		z-index: 1;
		margin: 0;
		padding: var(--space-8) var(--space-12);
		border-radius: var(--radius-sm);
		background: var(--color-surface-raised);
		color: var(--color-text);
		font-size: var(--font-size-14);
	}
</style>
