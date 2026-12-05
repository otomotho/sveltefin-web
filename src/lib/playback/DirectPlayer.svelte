<script lang="ts">
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import type { PrefsStore, SubtitleAppearance } from '#lib/prefs/index.js';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';

	import { resolveDirectPlayback } from './direct.js';
	import type { PlaybackDecision } from './decision.js';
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
		/** Balise native à monter ; `video` par défaut. */
		kind?: MediaKind;
		/** Lance la lecture dès que les métadonnées sont prêtes. */
		autoplay?: boolean;
		/** Position de reprise en ticks Jellyfin (100 ns). */
		startPositionTicks?: number | null;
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
	const resolution = $derived(resolveDirectPlayback(decision, { startPositionTicks }));
	const source = $derived(resolution.status === 'ready' ? resolution.source : null);

	type Status = 'loading' | 'ready' | 'stalled' | 'error';

	let status = $state<Status>('loading');
	let attempt = $state(0);
	let mediaElement = $state<HTMLMediaElement | null>(null);
	/** Dernière source montée : une nouvelle décision repart d'un état propre. */
	let loadedSrc: string | null = null;

	// Un reporter par élément : le démontage/remplacement envoie `Stopped` avec
	// la position courante et coupe le timer (#36). Quand la page possède le
	// reporter (changement de piste #35), on s'y rattache sans l'arrêter.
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

	const label = $derived(
		kind === 'audio' ? i18n.t('App.PlaybackAudioLabel') : i18n.t('App.PlaybackVideoLabel')
	);
	const reasons = $derived(
		resolution.status === 'unavailable' ? resolution.reasons.join(', ') : ''
	);

	// L'OSD (#37) pilote cet élément : il doit le connaître avant l'utilisateur
	// et le perdre quand la source change (nouvelle clé `{#key}`).
	$effect(() => {
		onMediaElement?.(mediaElement);
		return () => onMediaElement?.(null);
	});

	// Changer de décision remet le lecteur dans son état initial ; l'ancien
	// élément est démonté par la clé `decision.url` du bloc média.
	$effect(() => {
		const nextSrc = source?.src ?? null;
		if (nextSrc !== loadedSrc) {
			loadedSrc = nextSrc;
			status = 'loading';
		}
	});

	function onLoadedMetadata(event: Event): void {
		const media = event.currentTarget as HTMLMediaElement;
		const source = resolution.status === 'ready' ? resolution.source : null;
		status = 'ready';

		if (source && source.resumedAt > 0) {
			// Le navigateur borne la valeur à la durée réelle du média.
			media.currentTime = source.resumedAt;
		}

		if (autoplay) {
			// Une politique d'autoplay peut refuser la lecture : ce n'est pas une
			// erreur de chargement, les contrôles arrivent avec #37.
			void media.play().catch(() => undefined);
		}
	}

	function onError(): void {
		status = 'error';
	}

	function onStalled(): void {
		if (status === 'loading') status = 'stalled';
	}

	function onPlaying(): void {
		status = 'ready';
		onPlaybackStart?.();
	}

	function retry(): void {
		status = 'loading';
		attempt += 1;
	}
</script>

{#if resolution.status === 'unavailable' && resolution.reason === 'transcode'}
	<ErrorState
		title={i18n.t('App.PlaybackTranscodeUnavailable')}
		message={reasons
			? i18n.t('App.PlaybackTranscodeReasons', [reasons])
			: i18n.t('App.PlaybackTranscodeUnavailableHelp')}
	/>
{:else if resolution.status === 'unavailable'}
	<ErrorState
		title={i18n.t('App.PlaybackErrorTitle')}
		message={i18n.t('App.PlaybackNoSource')}
	/>
{:else if status === 'error'}
	<ErrorState
		title={i18n.t('App.PlaybackErrorTitle')}
		message={i18n.t('App.PlaybackLoadError')}
		onRetry={retry}
	/>
{:else if source}
	<div class="direct-player" data-testid="direct-player">
		{#if status === 'stalled'}
			<p class="stalled" role="status">{i18n.t('App.PlaybackStalled')}</p>
		{/if}

		{#key `${source.src}#${attempt}`}
			<svelte:element
				this={kind}
				bind:this={mediaElement}
				data-testid="direct-media"
				class="media"
				class:ratio-pending={kind === 'video' && status === 'loading'}
				src={source.src}
				preload={autoplay ? 'auto' : 'metadata'}
				tabindex="0"
				aria-label={label}
				onloadedmetadata={onLoadedMetadata}
				onerror={onError}
				onstalled={onStalled}
				onplaying={onPlaying}
			></svelte:element>
		{/key}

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
{:else}
	<ErrorState
		title={i18n.t('App.PlaybackErrorTitle')}
		message={i18n.t('App.PlaybackNoSource')}
	/>
{/if}

<style>
	.direct-player {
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

	.media {
		display: block;
		width: 100%;
		max-width: 100%;
		max-height: calc(100vh - var(--app-header-offset, var(--header-height)) - var(--space-48));
		border-radius: var(--radius-md);
		background: var(--color-bg);
	}

	/* Avant les métadonnées, un <video> n'a pas de taille intrinsèque : il occupe
	   150 px puis saute à son ratio réel, ce qui produisait le CLS de 0,211 mesuré
	   sur la page de lecture (docs/perf.md). On réserve le 16:9 pendant le
	   chargement, puis on rend la main au ratio intrinsèque : les films en 2.35:1
	   ne sont pas letterboxés une fois la vidéo connue. */
	.media.ratio-pending {
		aspect-ratio: 16 / 9;
	}

	.media:focus-visible {
		outline: 3px solid var(--color-accent);
		outline-offset: 4px;
	}

	.stalled {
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
