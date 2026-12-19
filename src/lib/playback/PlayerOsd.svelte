<script lang="ts">
	import { untrack } from 'svelte';

	import type { BaseItemDto, ChapterInfo, TrickplayInfoDto } from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import {
		getInputService,
		type InputActionEvent
	} from '#lib/input/index.js';
	import { prefs, type PrefsStore, type SubtitleAppearance } from '#lib/prefs/index.js';
	import { layoutMode } from '#lib/layout/mode.svelte.js';
	import { focusFirstSpatially } from '#lib/layout/spatial-nav.js';
	import type { NativeFullscreenHandler } from './osd.svelte.js';
	import type { VideoQualityOption } from './quality-options.js';
	import type { AudioTrackInfo, SubtitleTrackInfo } from './tracks.js';
	import { subtitleTrackLabel, SUBTITLE_OFFSET_STEP_SECONDS } from './subtitles.js';
	import {
		CLICK_DELAY_MS,
		OSD_HIDE_DELAY_MS,
		PLAYBACK_RATES,
		POINTER_MOVE_THRESHOLD_PX,
		VOLUME_STEP_PERCENT,
		chapterAt,
		chapterMarkers,
		formatPlaybackTime,
		percentOf,
		pickTrickplayInfo,
		trickplayTile,
		trickplayUrl,
		volumeToSlider,
		type ChapterMarker
	} from './osd.js';
	import {
		PlayerOsdController,
		defaultOsdScheduler,
		type OsdMenu,
		type OsdScheduler
	} from './osd.svelte.js';
	import CastButton from './CastButton.svelte';

	let {
		media = null,
		container = null,
		item = null,
		mediaSourceId = null,
		baseUrl = '',
		accessToken = null,
		audioTracks = [],
		subtitleTracks = [],
		selectedAudioIndex = null,
		selectedSubtitleIndex = null,
		hasNextEpisode = false,
		nextEpisodeLabel = null,
		prefsStore = null,
		nativeFullscreen = undefined,
		scheduler = defaultOsdScheduler,
		hideDelayMs = OSD_HIDE_DELAY_MS,
		seekBackSeconds = 10,
		seekForwardSeconds = 30,
		subtitleOffset = 0,
		subtitleAppearance = undefined,
		onSubtitleOffsetChange = undefined,
		onSubtitleSizeChange = undefined,
		onSelectAudio = undefined,
		onSelectSubtitle = undefined,
		qualityOptions = [],
		onSelectQuality = undefined,
		onNextEpisode = undefined,
		castActive = false,
		onCast = undefined,
		favorite = null,
		favoritePending = false,
		onToggleFavorite = undefined,
		onClose = undefined
	}: {
		/** Élément média piloté (le lecteur direct ou HLS). */
		media?: HTMLMediaElement | null;
		/** Conteneur du lecteur (plein écran, gestes) ; parent du média sinon. */
		container?: HTMLElement | null;
		/** Item joué : titre, durée, chapitres, trickplay. */
		item?: BaseItemDto | null;
		mediaSourceId?: string | null;
		baseUrl?: string;
		accessToken?: string | null;
		/** Pistes disponibles, dans l'ordre de `MediaStreams` (#35). */
		audioTracks?: readonly AudioTrackInfo[];
		subtitleTracks?: readonly SubtitleTrackInfo[];
		selectedAudioIndex?: number | null;
		selectedSubtitleIndex?: number | null;
		hasNextEpisode?: boolean;
		nextEpisodeLabel?: string | null;
		prefsStore?: Pick<PrefsStore, 'get' | 'set'> | null;
		/** Plein écran délégué à l'hôte (JMP) au lieu de l'API du navigateur. */
		nativeFullscreen?: NativeFullscreenHandler;
		/** Ordonnanceur injecté en test (horloge simulée). */
		scheduler?: OsdScheduler;
		hideDelayMs?: number;
		seekBackSeconds?: number;
		seekForwardSeconds?: number;
		/** Décalage des sous-titres (#34), en secondes. */
		subtitleOffset?: number;
		/** Apparence des sous-titres (#34), pour la taille du menu. */
		subtitleAppearance?: SubtitleAppearance;
		/** Pas de décalage appliqué par le menu (+/− 0,5 s par défaut). */
		onSubtitleOffsetChange?: (delta: number) => void;
		onSubtitleSizeChange?: (direction: -1 | 1) => void;
		onSelectAudio?: (index: number) => void;
		onSelectSubtitle?: (index: number) => void;
		/** Options du menu Qualité, dans l'ordre de la référence. */
		qualityOptions?: readonly VideoQualityOption[];
		/** Débit choisi ; `0` réactive la détection automatique. */
		onSelectQuality?: (bitrate: number) => void;
		onNextEpisode?: () => void;
		/** Vrai quand une session Cast pilote la lecture (#40). */
		castActive?: boolean;
		/** Fourni quand l'envoi Cast est disponible : affiche le bouton. */
		onCast?: () => void;
		/** Favori de l'item joué ; `null` masque le bouton (aucun item). */
		favorite?: boolean | null;
		favoritePending?: boolean;
		onToggleFavorite?: () => void;
		onClose?: () => void;
	} = $props();

	const i18n = getI18nStore();

	const osd = untrack(
		() =>
			new PlayerOsdController({
				scheduler,
				hideDelayMs,
				nativeFullscreen,
				onVolumeChange: (volume) => prefsStore?.set(prefs.volume, volume)
			})
	);

	let root = $state<HTMLElement | null>(null);
	let progress = $state<HTMLElement | null>(null);
	let dragging = $state(false);
	let dragWasPlaying = false;
	let hoverPercent = $state<number | null>(null);
	let lastPointer = { x: 0, y: 0, valid: false };
	let lastPointerType = 'mouse';
	let ignoreClick = false;
	let clickTimer: ReturnType<typeof setTimeout> | null = null;
	let appliedVolumeFor: HTMLMediaElement | null = null;
	/**
	 * Dernière interaction : un clic (souris/tactile) laisse le focus sur le
	 * bouton cliqué, mais ne doit pas figer l'OSD comme le fait le clavier.
	 */
	let pointerInteraction = false;

	/**
	 * Mobile : sous 640 px, les options secondaires (vitesse, qualité, Cast,
	 * PiP) passent derrière un seul bouton « Réglages » pour que la rangée de
	 * transport tienne sans défilement. Le rendu est conditionnel plutôt que
	 * masqué en CSS : un contrôle `display:none` garderait une boîte nulle et
	 * sortirait la cible tactile de la mesure.
	 */
	let narrow = $state(false);

	$effect(() => {
		if (typeof window === 'undefined') return;
		const query = window.matchMedia('(max-width: 639px)');
		narrow = query.matches;
		const onChange = (event: MediaQueryListEvent): void => {
			narrow = event.matches;
		};
		query.addEventListener('change', onChange);
		return () => query.removeEventListener('change', onChange);
	});

	const title = $derived(item?.Name ?? '');
	const runtimeTicks = $derived(item?.RunTimeTicks ?? 0);
	const chapters = $derived<readonly ChapterInfo[]>(item?.Chapters ?? []);
	const markers = $derived<ChapterMarker[]>(chapterMarkers(chapters, runtimeTicks));
	const trickplaySources = $derived<Record<string, TrickplayInfoDto> | null>(
		mediaSourceId ? (item?.Trickplay?.[mediaSourceId] ?? null) : null
	);
	const maxTrickplayWidth = $derived(
		(typeof window !== 'undefined' ? (window.screen?.width || 1920) : 1920) *
			(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1) *
			0.2
	);
	const trickplayChoice = $derived(pickTrickplayInfo(trickplaySources, maxTrickplayWidth));

	const positionLabel = $derived(formatPlaybackTime(osd.position));
	const durationLabel = $derived(formatPlaybackTime(osd.duration));
	const positionPercent = $derived(percentOf(osd.position, osd.duration));
	const bufferPercent = $derived(percentOf(osd.buffered, osd.duration));
	const volumePercent = $derived(volumeToSlider(osd.volume));
	const canSeek = $derived(osd.duration > 0);
	const hasSubtitles = $derived(subtitleTracks.length > 0);
	const subtitleOffsetLabel = $derived(
		`${subtitleOffset > 0 ? '+' : ''}${subtitleOffset.toFixed(1)} s`
	);
	const subtitleSizeLabel = $derived(
		!subtitleAppearance?.textSize ? 'M' : subtitleAppearance.textSize
	);
	const playLabel = $derived(osd.paused ? i18n.t('Play') : i18n.t('App.Pause'));
	const fullscreenLabel = $derived(
		osd.fullscreen ? i18n.t('ExitFullscreen') : i18n.t('Fullscreen')
	);
	const muteLabel = $derived(osd.muted ? i18n.t('Unmute') : i18n.t('Mute'));
	const progressText = $derived(`${positionLabel} / ${durationLabel}`);

	function audioLabel(track: AudioTrackInfo): string {
		if (track.displayTitle) return track.displayTitle;
		const parts = [track.language, track.codec, track.channels ? `${track.channels} ch` : null];
		const label = parts.filter(Boolean).join(' · ');
		return label || i18n.t('App.AudioTrack');
	}

	function rateLabel(rate: number): string {
		return `${rate}×`;
	}

	function seekPercentFromEvent(event: PointerEvent): number {
		const element = progress;
		if (!element) return 0;
		const rect = element.getBoundingClientRect();
		if (rect.width <= 0) return 0;
		return Math.min(100, Math.max(0, ((event.clientX - rect.left) / rect.width) * 100));
	}

	function beginSeek(event: PointerEvent): void {
		if (!canSeek) return;
		dragging = true;
		dragWasPlaying = !osd.paused;
		osd.show();
		const element = event.currentTarget as HTMLElement;
		element.setPointerCapture?.(event.pointerId);
		osd.seekPercent(seekPercentFromEvent(event), dragWasPlaying);
		hoverPercent = seekPercentFromEvent(event);
	}

	function moveSeek(event: PointerEvent): void {
		hoverPercent = seekPercentFromEvent(event);
		if (!dragging) return;
		osd.seekPercent(hoverPercent, dragWasPlaying);
	}

	function endSeek(event: PointerEvent): void {
		if (!dragging) return;
		dragging = false;
		const element = event.currentTarget as HTMLElement;
		element.releasePointerCapture?.(event.pointerId);
		if (dragWasPlaying) {
			const playing = media?.play();
			if (playing && typeof playing.catch === 'function') void playing.catch(() => undefined);
		}
	}

	function onProgressKeydown(event: KeyboardEvent): void {
		const step = 5;
		if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
			event.preventDefault();
			event.stopPropagation();
			osd.seekBy(event.key === 'ArrowLeft' ? -step : step);
			osd.show();
			return;
		}
		if (event.key === 'Home' || event.key === 'End') {
			event.preventDefault();
			event.stopPropagation();
			osd.seekTo(event.key === 'Home' ? 0 : osd.duration);
			osd.show();
		}
	}

	function chooseAudio(index: number): void {
		osd.setMenu(null);
		osd.show();
		onSelectAudio?.(index);
	}

	function chooseSubtitle(index: number): void {
		osd.setMenu(null);
		osd.show();
		onSelectSubtitle?.(index);
	}

	function chooseRate(rate: number): void {
		osd.setRate(rate);
		osd.setMenu(null);
		osd.show();
	}

	function chooseQuality(bitrate: number): void {
		osd.setMenu(null);
		osd.show();
		onSelectQuality?.(bitrate);
	}

	function closeMenu(): void {
		osd.setMenu(null);
	}

	function menuOpened(menu: Exclude<OsdMenu, null>): boolean {
		return osd.menu === menu;
	}

	function focusMedia(): void {
		media?.focus?.();
	}

	function onOsdFocusIn(): void {
		// Seul le focus venu du clavier gèle la minuterie : après un clic, le
		// bouton garde le focus et l'OSD resterait affiché pendant tout le film.
		osd.setFocusInside(!pointerInteraction);
	}

	function onOsdFocusOut(event: FocusEvent): void {
		const next = event.relatedTarget;
		if (next instanceof Node && root?.contains(next)) return;
		osd.setFocusInside(false);
	}

	// ---- Gestes sur la surface du lecteur (comportement de référence) ----
	function targetInsideOsd(target: EventTarget | null): boolean {
		return target instanceof Element && target.closest('[data-osd-root]') !== null;
	}

	function onContainerPointerMove(event: PointerEvent): void {
		if (targetInsideOsd(event.target)) {
			// Survoler les contrôles garde l'OSD vivant (la référence montre l'OSD
			// à chaque mouvement, sans seuil quand le pointeur est sur l'OSD).
			if (!dragging) osd.show();
			return;
		}
		const x = event.clientX;
		const y = event.clientY;
		if (!lastPointer.valid) {
			lastPointer = { x, y, valid: true };
			return;
		}
		if (
			Math.abs(x - lastPointer.x) < POINTER_MOVE_THRESHOLD_PX &&
			Math.abs(y - lastPointer.y) < POINTER_MOVE_THRESHOLD_PX
		) {
			return;
		}
		lastPointer = { x, y, valid: true };
		osd.show();
	}

	function onContainerPointerDown(event: PointerEvent): void {
		lastPointerType = event.pointerType || 'mouse';
		if (targetInsideOsd(event.target)) return;
		if (event.pointerType === 'touch') osd.toggle();
	}

	function onContainerClick(event: MouseEvent): void {
		if (targetInsideOsd(event.target)) return;
		// Un contrôle du lecteur (ex. bouton CC de #34) garde son clic natif.
		if (
			event.target instanceof Element &&
			event.target.closest('button, a, input, [role="slider"]')
		) {
			return;
		}
		// Le clic qui vient de fermer un menu ne doit pas aussi basculer la lecture.
		if (ignoreClick) {
			ignoreClick = false;
			return;
		}
		// Sur tactile, le tap a déjà basculé l'OSD (lignes 1823-1841).
		if (lastPointerType === 'touch') return;
		if (clickTimer !== null) {
			clearTimeout(clickTimer);
			clickTimer = null;
			return;
		}
		// Clic simple différé : le double-clic bascule le plein écran (lignes 1843-1856).
		clickTimer = setTimeout(() => {
			clickTimer = null;
			osd.togglePlay();
			osd.show();
		}, CLICK_DELAY_MS);
	}

	function onContainerDoubleClick(event: MouseEvent): void {
		if (targetInsideOsd(event.target)) return;
		if (clickTimer !== null) {
			clearTimeout(clickTimer);
			clickTimer = null;
		}
		void osd.toggleFullscreen(container ?? media?.parentElement ?? null);
	}

	// ---- Clavier / télécommande via le service d'entrées (#17) ----
	function onInput(event: InputActionEvent): boolean {
		const target = event.originalEvent?.target ?? null;
		const insideMenu = target instanceof Element && target.closest('[data-osd-menu]') !== null;
		const insideOsd = target instanceof Element && target.closest('[data-osd-root]') !== null;

		if (event.action === 'back') {
			if (insideMenu) {
				osd.setMenu(null);
				return true;
			}
			if (osd.closeMenu()) return true;
			if (osd.visible) {
				osd.hide();
				focusMedia();
				return true;
			}
			onClose?.();
			return true;
		}

		// Un menu ouvert garde ses interactions natives (aucune interception).
		if (insideMenu) return false;
		// Le focus sur un contrôle de l'OSD laisse agir son comportement natif.
		if (insideOsd && event.source === 'keyboard') return false;

		// TV : une flèche donne d'abord le focus à l'OSD, puis navigue dedans
		// (le handler global de la page déplace le focus dans l'espace). Hors TV
		// les flèches restent seek/volume, comme la référence.
		const isArrow = (event.originalEvent?.code ?? '').startsWith('Arrow');
		if (layoutMode.televisionPresentation && osd.visible && event.source === 'keyboard' && isArrow) {
			focusFirstSpatially(root);
			return true;
		}

		switch (event.action) {
			case 'playpause':
				osd.togglePlay();
				osd.show();
				return true;
			case 'seekbackward':
				osd.seekBy(-seekBackSeconds);
				osd.show();
				return true;
			case 'seekforward':
				osd.seekBy(seekForwardSeconds);
				osd.show();
				return true;
			case 'volumeup':
				osd.stepVolume(VOLUME_STEP_PERCENT);
				osd.show();
				return true;
			case 'volumedown':
				osd.stepVolume(-VOLUME_STEP_PERCENT);
				osd.show();
				return true;
			case 'togglemute':
				osd.toggleMute();
				osd.show();
				return true;
			case 'fullscreen':
				void osd.toggleFullscreen(container ?? media?.parentElement ?? null);
				osd.show();
				return true;
			case 'select':
				osd.show();
				return true;
			case 'play':
				osd.syncFromMedia();
				if (media?.paused) {
					const playing = media.play();
					if (playing && typeof playing.catch === 'function') void playing.catch(() => undefined);
				}
				osd.show();
				return true;
			case 'pause':
				media?.pause();
				osd.show();
				return true;
			case 'nexttrack':
				if (hasNextEpisode) {
					onNextEpisode?.();
					osd.show();
					return true;
				}
				return false;
			default:
				return false;
		}
	}

	// ---- Cycle de vie ----
	$effect(() => {
		return osd.attach(media);
	});

	$effect(() => {
		return () => osd.dispose();
	});

	$effect(() => {
		// `register` lit et écrit la SvelteMap du service : sans `untrack`, l'effet
		// s'abonnerait à sa propre inscription et boucherait à l'infini.
		return untrack(() => getInputService().register('player', onInput));
	});

	// Mémorisation du volume de référence (`appSettings.volume`, htmlMediaHelper.js:8).
	$effect(() => {
		const element = media;
		if (!element || appliedVolumeFor === element) return;
		appliedVolumeFor = element;

		const saved = prefsStore ? prefsStore.get(prefs.volume) : 1;
		if (Number.isFinite(saved) && saved >= 0 && saved <= 1 && saved !== element.volume) {
			element.volume = saved;
		}
		untrack(() => osd.syncFromMedia());
	});

	// Le clic différé ne doit pas survivre au démontage.
	$effect(() => {
		return () => {
			if (clickTimer !== null) {
				clearTimeout(clickTimer);
				clickTimer = null;
			}
		};
	});

	// Gestes sur le conteneur (parent du média par défaut).
	$effect(() => {
		const element = container ?? media?.parentElement ?? null;
		if (!element) return;

		element.addEventListener('pointermove', onContainerPointerMove);
		element.addEventListener('pointerdown', onContainerPointerDown);
		element.addEventListener('click', onContainerClick);
		element.addEventListener('dblclick', onContainerDoubleClick);

		return () => {
			element.removeEventListener('pointermove', onContainerPointerMove);
			element.removeEventListener('pointerdown', onContainerPointerDown);
			element.removeEventListener('click', onContainerClick);
			element.removeEventListener('dblclick', onContainerDoubleClick);
		};
	});

	// Un clic hors du menu le ferme (le clic sur le média ne fait pas play/pause).
	$effect(() => {
		if (osd.menu === null || typeof window === 'undefined') return;

		const onPointerDown = (event: PointerEvent): void => {
			const target = event.target;
			if (!(target instanceof Element)) return;
			if (target.closest('[data-osd-menu]') || target.closest('[data-osd-menu-trigger]')) return;
			ignoreClick = true;
			osd.setMenu(null);
		};

		window.addEventListener('pointerdown', onPointerDown, true);
		return () => window.removeEventListener('pointerdown', onPointerDown, true);
	});

	// Modalité de la dernière interaction, lue au `focusin` de l'OSD : le
	// clavier garde l'OSD, le pointeur le laisse se masquer.
	$effect(() => {
		if (typeof document === 'undefined') return;

		const onPointer = (): void => {
			pointerInteraction = true;
		};
		const onKey = (): void => {
			pointerInteraction = false;
		};
		document.addEventListener('pointerdown', onPointer, true);
		document.addEventListener('keydown', onKey, true);
		return () => {
			document.removeEventListener('pointerdown', onPointer, true);
			document.removeEventListener('keydown', onKey, true);
		};
	});

	// Curseur masqué avec l'OSD (hideOsd → mouseManager.hideCursor, ligne 285).
	$effect(() => {
		const element = container ?? media?.parentElement ?? null;
		if (!element) return;
		element.classList.toggle('osd-cursor-hidden', !osd.visible);
	});

	// Quand l'OSD se masque, le focus sort des contrôles au lieu d'y rester piégé.
	$effect(() => {
		if (osd.visible) return;
		const active = typeof document === 'undefined' ? null : document.activeElement;
		if (active && root?.contains(active)) focusMedia();
	});

	let wasVisible = untrack(() => osd.visible);
	$effect(() => {
		const visible = osd.visible;
		if (visible === wasVisible) return;
		wasVisible = visible;
		if (visible) osd.scheduleHide();
	});

	const hoverTicks = $derived(
		hoverPercent === null ? 0 : (hoverPercent / 100) * osd.duration * 10_000_000
	);
	const hoverChapter = $derived(chapterAt(chapters, hoverTicks));
	const hoverTile = $derived(
		trickplayChoice ? trickplayTile(trickplayChoice.info, (hoverPercent ?? 0) * osd.duration / 100) : null
	);
	const hoverImageUrl = $derived(
		trickplayChoice && hoverTile && item?.Id
			? trickplayUrl(
					baseUrl,
					item.Id,
					mediaSourceId,
					trickplayChoice.width,
					hoverTile.index,
					accessToken
				)
			: null
	);
	const hoverStyle = $derived(
		trickplayChoice && hoverTile && hoverImageUrl
			? [
					`background-image:url('${hoverImageUrl}')`,
					`background-position:${hoverTile.offsetX}px ${hoverTile.offsetY}px`,
					`width:${trickplayChoice.info.Width ?? 0}px`,
					`height:${trickplayChoice.info.Height ?? 0}px`
				].join(';')
			: null
	);
</script>

<div
	bind:this={root}
	class="player-osd"
	class:visible={osd.visible}
	class:hidden={!osd.visible}
	data-testid="player-osd"
	data-osd-root
	data-visible={osd.visible}
	aria-hidden={!osd.visible}
	inert={!osd.visible}
	onfocusin={onOsdFocusIn}
	onfocusout={onOsdFocusOut}
>
	{#if title || osd.visible}
		<div class="top-bar" data-testid="osd-top-bar">
			<button
				type="button"
				class="icon-button close"
				data-testid="osd-close"
				aria-label={i18n.t('App.Close')}
				onclick={() => onClose?.()}
			>
				<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
			</button>
			{#if title}
				<h2 class="title" data-testid="osd-title">{title}</h2>
			{/if}
			{#if item?.Type === 'Episode' && item.IndexNumber != null}
				<span class="episode-number">
					{`S${item.ParentIndexNumber ?? 1}E${item.IndexNumber}`}
				</span>
			{/if}
			{#if favorite !== null && onToggleFavorite}
				<!-- `emby-ratingbutton` de la référence dans l'OSD vidéo. -->
				<button
					type="button"
					class="icon-button osd-favorite"
					class:active={favorite}
					data-testid="osd-favorite"
					aria-pressed={favorite}
					aria-label={favorite
						? i18n.t('App.DetailsFavoriteRemove')
						: i18n.t('App.DetailsFavoriteAdd')}
					title={favorite ? i18n.t('App.DetailsFavoriteRemove') : i18n.t('App.DetailsFavoriteAdd')}
					disabled={favoritePending}
					onclick={onToggleFavorite}
				>
					<svg viewBox="0 0 24 24" aria-hidden="true">
						<path
							d="M12 21s-7.5-4.6-9.6-9.2C1 8.6 3 5 6.3 5c2 0 3.3 1.1 4.2 2.4C11.4 6.1 12.7 5 14.7 5 18 5 20 8.6 18.6 11.8 16.5 16.4 12 21 12 21z"
						/>
					</svg>
				</button>
			{/if}
		</div>
	{/if}

	<div class="bottom-panel">
		<div class="progress-row" dir="ltr">
			<span class="time position" data-testid="osd-position">{positionLabel}</span>

			<div
				bind:this={progress}
				class="progress"
				class:dragging
				data-testid="osd-progress"
				role="slider"
				tabindex="0"
				aria-label={i18n.t('App.PlaybackPosition')}
				aria-valuemin="0"
				aria-valuemax={Math.round(osd.duration)}
				aria-valuenow={Math.round(osd.position)}
				aria-valuetext={progressText}
				onpointerdown={beginSeek}
				onpointermove={moveSeek}
				onpointerup={endSeek}
				onpointercancel={endSeek}
				onpointerleave={() => {
					if (!dragging) hoverPercent = null;
				}}
				onkeydown={onProgressKeydown}
			>
				<div class="track">
					<div class="buffer" style={`width:${bufferPercent}%`} data-testid="osd-buffer"></div>
					<div class="played" style={`width:${positionPercent}%`}></div>
					{#each markers as marker (marker.index)}
						<span
							class="chapter-marker"
							style={`left:${marker.percent}%`}
							title={marker.name}
							data-testid={`osd-chapter-marker-${marker.index}`}
						></span>
					{/each}
					<span class="thumb" style={`left:${positionPercent}%`}></span>
				</div>

				{#if hoverPercent !== null}
					<div
						class="hover-bubble"
						class:with-image={hoverStyle !== null}
						style={`left:${hoverPercent}%`}
						data-testid="osd-hover-bubble"
					>
						{#if hoverStyle}
							<div
								class="trickplay"
								data-testid="osd-trickplay"
								style={hoverStyle}
							></div>
						{/if}
						<div class="bubble-text">
							{#if hoverChapter?.Name}
								<span class="bubble-chapter" data-testid="osd-hover-chapter">{hoverChapter.Name}</span>
							{/if}
							<span class="bubble-time" data-testid="osd-hover-time">
								{formatPlaybackTime((hoverPercent / 100) * osd.duration)}
							</span>
						</div>
					</div>
				{/if}
			</div>

			<span class="time duration" data-testid="osd-duration">{durationLabel}</span>
		</div>

		<div class="controls-row">
			<div class="controls-main">
				<div class="control-group transport">
					<button
						type="button"
						class="icon-button primary-control"
						data-testid="osd-playpause"
						aria-label={playLabel}
						onclick={() => {
							osd.togglePlay();
							osd.show();
						}}
					>
						{#if osd.paused}
							<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>
						{:else}
							<svg viewBox="0 0 24 24" aria-hidden="true"
								><path d="M6 5h4v14H6zM14 5h4v14h-4z" /></svg
							>
						{/if}
					</button>

					<button
						type="button"
						class="icon-button seek-button"
						data-testid="osd-rewind"
						aria-label={`${i18n.t('Rewind')} ${seekBackSeconds}`}
						onclick={() => {
							osd.seekBy(-seekBackSeconds);
							osd.show();
						}}
					>
						<span class="seek-value" aria-hidden="true">−{seekBackSeconds}</span>
					</button>

					<button
						type="button"
						class="icon-button seek-button"
						data-testid="osd-forward"
						aria-label={`${i18n.t('FastForward')} ${seekForwardSeconds}`}
						onclick={() => {
							osd.seekBy(seekForwardSeconds);
							osd.show();
						}}
					>
						<span class="seek-value" aria-hidden="true">+{seekForwardSeconds}</span>
					</button>

					{#if hasNextEpisode}
						<button
							type="button"
							class="icon-button next-episode"
							data-testid="osd-next-episode"
							aria-label={i18n.t('App.NextEpisode')}
							title={nextEpisodeLabel ?? i18n.t('App.NextEpisode')}
							onclick={() => {
								osd.show();
								onNextEpisode?.();
							}}
						>
							<svg viewBox="0 0 24 24" aria-hidden="true"
								><path d="M6 5v14l9-7zM17 5h2v14h-2z" /></svg
							>
						</button>
					{/if}
				</div>

				<div class="control-group">
					<button
						type="button"
						class="icon-button"
						data-testid="osd-mute"
						aria-label={muteLabel}
						aria-pressed={osd.muted}
						onclick={() => {
							osd.toggleMute();
							osd.show();
						}}
					>
						{#if osd.muted || osd.volume === 0}
							<svg viewBox="0 0 24 24" aria-hidden="true"
								><path d="M4 9v6h4l5 4V5L8 9zM16 9l5 6M21 9l-5 6" /></svg
							>
						{:else}
							<svg viewBox="0 0 24 24" aria-hidden="true"
								><path d="M4 9v6h4l5 4V5L8 9zM16 8a5 5 0 010 8" /></svg
							>
						{/if}
					</button>
					<input
						class="volume-slider"
						type="range"
						min="0"
						max="100"
						step="1"
						data-testid="osd-volume"
						aria-label={i18n.t('App.Volume')}
						value={Math.round(volumePercent)}
						oninput={(event) => {
							osd.setVolumePercent(Number((event.currentTarget as HTMLInputElement).value));
							osd.show();
						}}
					/>
				</div>

				<div class="control-group tracks">
					{#if !narrow}
						<button
							type="button"
							class="icon-button text-icon rate-button"
							data-testid="osd-rate"
							data-osd-menu-trigger
							aria-haspopup="true"
							aria-expanded={menuOpened('rate')}
							aria-label={`${i18n.t('PlaybackRate')} ${rateLabel(osd.rate)}`}
							onclick={() => osd.toggleMenu('rate')}
						>
							{rateLabel(osd.rate)}
						</button>
					{/if}

					{#if hasSubtitles}
						<button
							type="button"
							class="icon-button text-icon"
							data-testid="osd-subtitles"
							data-osd-menu-trigger
							aria-haspopup="true"
							aria-expanded={menuOpened('subtitles')}
							aria-label={`${i18n.t('Subtitles')} ${i18n.t('App.SubtitlesShort')}`}
							onclick={() => osd.toggleMenu('subtitles')}
						>
							<span aria-hidden="true">{i18n.t('App.SubtitlesShort')}</span>
						</button>
					{/if}

					<button
						type="button"
						class="icon-button"
						data-testid="osd-audio"
						data-osd-menu-trigger
						aria-haspopup="true"
						aria-expanded={menuOpened('audio')}
						aria-label={i18n.t('Audio')}
						onclick={() => osd.toggleMenu('audio')}
					>
						<svg viewBox="0 0 24 24" aria-hidden="true"
							><circle cx="7" cy="18" r="3" /><circle cx="17" cy="16" r="3" /><path
								d="M10 18V6l10-2v12"
							/></svg
						>
					</button>
				</div>

				{#if narrow}
					<div class="control-group settings">
						<button
							type="button"
							class="icon-button"
							data-testid="osd-settings"
							data-osd-menu-trigger
							aria-haspopup="true"
							aria-expanded={menuOpened('settings')}
							aria-label={i18n.t('Settings')}
							onclick={() => osd.toggleMenu('settings')}
						>
							<svg viewBox="0 0 24 24" aria-hidden="true"
								><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle
									cx="10"
									cy="17"
									r="2"
								/></svg
							>
						</button>
					</div>
				{/if}

				<div class="control-group display">
					{#if !narrow}
						<button
							type="button"
							class="icon-button"
							data-testid="osd-quality"
							data-osd-menu-trigger
							aria-haspopup="true"
							aria-expanded={menuOpened('quality')}
							aria-label={i18n.t('Quality')}
							onclick={() => osd.toggleMenu('quality')}
						>
							<svg viewBox="0 0 24 24" aria-hidden="true"
								><path
									d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.49.49 0 0 0-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.48.48 0 0 0-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96a.49.49 0 0 0-.59.22L2.74 8.87a.49.49 0 0 0 .12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32a.49.49 0 0 0-.12-.61l-2.01-1.58ZM12 15.6A3.6 3.6 0 1 1 12 8.4a3.6 3.6 0 0 1 0 7.2Z"
								/></svg
							>
						</button>

						{#if onCast}
							<CastButton active={castActive} onclick={onCast} />
						{/if}

						{#if osd.pipAvailable}
							<button
								type="button"
								class="icon-button"
								data-testid="osd-pip"
								aria-label={i18n.t('PictureInPicture')}
								aria-pressed={osd.pipActive}
								onclick={() => void osd.togglePip()}
							>
								<svg viewBox="0 0 24 24" aria-hidden="true"
									><path d="M3 5h18v14H3zM13 12h6v5h-6z" /></svg
								>
							</button>
						{/if}
					{/if}

					<button
						type="button"
						class="icon-button"
						data-testid="osd-fullscreen"
						aria-label={fullscreenLabel}
						aria-pressed={osd.fullscreen}
						onclick={() => void osd.toggleFullscreen(container ?? media?.parentElement ?? null)}
					>
						{#if osd.fullscreen}
							<svg viewBox="0 0 24 24" aria-hidden="true"
								><path d="M9 3H3v6M15 3h6v6M3 15v6h6M21 15v6h-6" /></svg
							>
						{:else}
							<svg viewBox="0 0 24 24" aria-hidden="true"
								><path d="M3 9V3h6M21 9V3h-6M3 15v6h6M21 15v6h-6" /></svg
							>
						{/if}
					</button>
				</div>
			</div>

			{#if hasNextEpisode && nextEpisodeLabel}
				<span class="next-label" data-testid="osd-next-label">{nextEpisodeLabel}</span>
			{/if}
		</div>
	</div>

	{#if osd.menu !== null}
		<div
			class="menu-popover"
			data-osd-menu
			data-testid={`osd-${osd.menu}-menu`}
			role="menu"
			aria-label={osd.menu === 'audio'
				? i18n.t('App.AudioMenuLabel')
				: osd.menu === 'subtitles'
					? i18n.t('App.SubtitlesMenuLabel')
					: osd.menu === 'quality'
						? i18n.t('Quality')
						: osd.menu === 'settings'
							? i18n.t('Settings')
							: i18n.t('PlaybackRate')}
		>
			{#if osd.menu === 'audio'}
				{#each audioTracks as track (track.index)}
					<button
						type="button"
						role="menuitemradio"
						aria-checked={selectedAudioIndex === track.index}
						class="menu-option"
						class:active={selectedAudioIndex === track.index}
						data-testid={`osd-audio-option-${track.index}`}
						onclick={() => chooseAudio(track.index)}
					>
						{audioLabel(track)}
					</button>
				{:else}
					<span class="menu-empty">{i18n.t('App.AudioTrack')}</span>
				{/each}
			{:else if osd.menu === 'subtitles'}
				<button
					type="button"
					role="menuitemradio"
					aria-checked={selectedSubtitleIndex === null || selectedSubtitleIndex < 0}
					class="menu-option"
					class:active={selectedSubtitleIndex === null || selectedSubtitleIndex < 0}
					data-testid="osd-subtitle-option-off"
					onclick={() => chooseSubtitle(-1)}
				>
					{i18n.t('Off')}
				</button>
				{#each subtitleTracks as track (track.index)}
					<button
						type="button"
						role="menuitemradio"
						aria-checked={selectedSubtitleIndex === track.index}
						class="menu-option"
						class:active={selectedSubtitleIndex === track.index}
						data-testid={`osd-subtitle-option-${track.index}`}
						onclick={() => chooseSubtitle(track.index)}
					>
						{subtitleTrackLabel(track.stream)}
					</button>
				{/each}

				<!-- Décalage et taille des sous-titres (#34) : la référence les expose
				     dans le menu des sous-titres, pas dans un bouton flottant. -->
				<div class="menu-row">
					<span class="menu-label">{i18n.t('App.SubtitleOffset')}</span>
					<div class="stepper">
						<button
							type="button"
							class="step"
							data-testid="osd-subtitle-offset-decrease"
							aria-label={i18n.t('App.SubtitleOffsetDecrease')}
							onclick={() => onSubtitleOffsetChange?.(-SUBTITLE_OFFSET_STEP_SECONDS)}
						>
							−
						</button>
						<span class="value" data-testid="osd-subtitle-offset-value">
							{subtitleOffsetLabel}
						</span>
						<button
							type="button"
							class="step"
							data-testid="osd-subtitle-offset-increase"
							aria-label={i18n.t('App.SubtitleOffsetIncrease')}
							onclick={() => onSubtitleOffsetChange?.(SUBTITLE_OFFSET_STEP_SECONDS)}
						>
							+
						</button>
					</div>
				</div>

				<div class="menu-row">
					<span class="menu-label">{i18n.t('App.SubtitleSize')}</span>
					<div class="stepper">
						<button
							type="button"
							class="step"
							data-testid="osd-subtitle-size-decrease"
							aria-label={i18n.t('App.SubtitleSizeDecrease')}
							onclick={() => onSubtitleSizeChange?.(-1)}
						>
							{i18n.t('App.SubtitleSizeDecreaseShort')}
						</button>
						<span class="value" data-testid="osd-subtitle-size-value">{subtitleSizeLabel}</span>
						<button
							type="button"
							class="step"
							data-testid="osd-subtitle-size-increase"
							aria-label={i18n.t('App.SubtitleSizeIncrease')}
							onclick={() => onSubtitleSizeChange?.(1)}
						>
							{i18n.t('App.SubtitleSizeIncreaseShort')}
						</button>
					</div>
				</div>
			{:else if osd.menu === 'quality'}
				{#each qualityOptions as option (option.bitrate)}
					<button
						type="button"
						role="menuitemradio"
						aria-checked={option.selected === true}
						class="menu-option"
						class:active={option.selected === true}
						data-testid={`osd-quality-option-${option.bitrate}`}
						onclick={() => chooseQuality(option.bitrate)}
					>
						{option.bitrate === 0 ? i18n.t('Auto') : option.name}
					</button>
				{/each}
			{:else if osd.menu === 'rate'}
				{#each PLAYBACK_RATES as rate (rate)}
					<button
						type="button"
						role="menuitemradio"
						aria-checked={osd.rate === rate}
						class="menu-option"
						class:active={osd.rate === rate}
						data-testid={`osd-rate-option-${rate}`}
						onclick={() => chooseRate(rate)}
					>
						{rateLabel(rate)}
					</button>
				{/each}
			{:else}
				<!--
					Réglages mobiles : les options qui ne tiennent pas dans la rangée
					de transport. Mêmes options et mêmes testids que les menus dédiés,
					regroupées derrière un seul bouton.
				-->
				<div class="menu-section" role="group" aria-label={i18n.t('Quality')}>
					<span class="menu-heading" aria-hidden="true">{i18n.t('Quality')}</span>
					{#each qualityOptions as option (option.bitrate)}
						<button
							type="button"
							role="menuitemradio"
							aria-checked={option.selected === true}
							class="menu-option"
							class:active={option.selected === true}
							data-testid={`osd-settings-quality-${option.bitrate}`}
							onclick={() => chooseQuality(option.bitrate)}
						>
							{option.bitrate === 0 ? i18n.t('Auto') : option.name}
						</button>
					{/each}
				</div>
				<div class="menu-section" role="group" aria-label={i18n.t('PlaybackRate')}>
					<span class="menu-heading" aria-hidden="true">{i18n.t('PlaybackRate')}</span>
					{#each PLAYBACK_RATES as rate (rate)}
						<button
							type="button"
							role="menuitemradio"
							aria-checked={osd.rate === rate}
							class="menu-option"
							class:active={osd.rate === rate}
							data-testid={`osd-settings-rate-${rate}`}
							onclick={() => chooseRate(rate)}
						>
							{rateLabel(rate)}
						</button>
					{/each}
				</div>
				{#if osd.pipAvailable || onCast}
					<div class="menu-actions">
						{#if osd.pipAvailable}
							<button
								type="button"
								role="menuitemcheckbox"
								aria-checked={osd.pipActive}
								class="menu-option"
								data-testid="osd-settings-pip"
								onclick={() => {
									void osd.togglePip();
									osd.show();
								}}
							>
								{i18n.t('PictureInPicture')}
							</button>
						{/if}
						{#if onCast}
							<button
								type="button"
								role="menuitem"
								class="menu-option"
								data-testid="osd-settings-cast"
								onclick={() => {
									osd.setMenu(null);
									onCast?.();
								}}
							>
								{i18n.t('App.CastButton')}
							</button>
						{/if}
					</div>
				{/if}
			{/if}
			<button
				type="button"
				class="menu-close"
				data-testid="osd-menu-close"
				aria-label={i18n.t('App.CloseMenu')}
				onclick={closeMenu}
			>
				<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
			</button>
		</div>
	{/if}
</div>

<style>
	.player-osd {
		position: absolute;
		inset: 0;
		z-index: 5;
		display: flex;
		flex-direction: column;
		justify-content: space-between;
		pointer-events: none;
		opacity: 1;
		transition: opacity var(--transition-fast);
	}

	.player-osd.hidden {
		opacity: 0;
		pointer-events: none;
	}

	.top-bar {
		display: flex;
		align-items: center;
		gap: var(--space-12);
		min-height: var(--space-64);
		padding: var(--space-8) var(--space-16);
		padding-top: calc(var(--space-16) + var(--safe-area-top));
		padding-bottom: var(--space-24);
		background: linear-gradient(180deg, var(--color-osd-scrim) 0%, transparent 100%);
		color: var(--color-osd-text);
		pointer-events: none;
	}

	.top-bar > * {
		pointer-events: auto;
	}

	.title {
		margin: 0;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: var(--font-size-20);
		font-weight: var(--font-weight-medium);
		line-height: var(--line-height-tight);
	}

	.episode-number {
		flex: none;
		font-size: var(--font-size-14);
		color: var(--color-osd-text-muted);
		font-variant-numeric: tabular-nums;
	}

	.bottom-panel {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		padding: var(--space-48) var(--space-16) calc(var(--space-12) + var(--safe-area-bottom));
		background: linear-gradient(0deg, var(--color-osd-scrim) 0%, transparent 100%);
		color: var(--color-osd-text);
		pointer-events: none;
	}

	.bottom-panel > * {
		pointer-events: auto;
	}

	.progress-row {
		display: flex;
		align-items: center;
		gap: var(--space-12);
		width: 100%;
	}

	.time {
		flex: none;
		min-width: 4ch;
		font-size: var(--font-size-14);
		font-variant-numeric: tabular-nums;
		color: var(--color-osd-text);
	}

	.progress {
		position: relative;
		flex: 1;
		display: flex;
		align-items: center;
		height: var(--control-min);
		cursor: pointer;
		touch-action: none;
	}

	.progress:focus {
		outline: 2px solid var(--color-osd-focus);
		outline-offset: 2px;
		border-radius: var(--radius-sm);
	}

	.track {
		position: relative;
		width: 100%;
		height: var(--space-4);
		border-radius: 999px;
		background: var(--color-osd-track);
		overflow: visible;
	}

	.buffer {
		position: absolute;
		inset: 0 auto 0 0;
		border-radius: 999px;
		background: var(--color-osd-buffer);
	}

	.played {
		position: absolute;
		inset: 0 auto 0 0;
		border-radius: 999px;
		background: var(--color-osd-accent);
	}

	.thumb {
		position: absolute;
		top: 50%;
		width: var(--space-12);
		height: var(--space-12);
		margin-left: calc(var(--space-12) / -2);
		border-radius: 50%;
		background: var(--color-osd-accent);
		transform: translateY(-50%);
		box-shadow: 0 0 0 2px var(--color-osd-scrim);
	}

	.progress.dragging .thumb {
		transform: translateY(-50%) scale(1.15);
	}

	.chapter-marker {
		position: absolute;
		top: 50%;
		width: var(--space-4);
		height: var(--space-12);
		margin-left: calc(var(--space-4) / -2);
		border-radius: 999px;
		background: var(--color-osd-text);
		opacity: 0.9;
		transform: translateY(-50%);
		pointer-events: none;
	}

	.hover-bubble {
		position: absolute;
		bottom: calc(100% - var(--space-4));
		z-index: 2;
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		min-width: 8ch;
		padding: var(--space-4) var(--space-8);
		border-radius: var(--radius-sm);
		background: var(--color-osd-bubble);
		color: var(--color-osd-text);
		transform: translateX(-50%);
		pointer-events: none;
		box-shadow: var(--shadow-card);
	}

	.trickplay {
		background-repeat: no-repeat;
		border-radius: var(--radius-sm);
	}

	.bubble-text {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		font-size: var(--font-size-12);
		text-align: center;
		white-space: nowrap;
	}

	.bubble-chapter {
		opacity: 0.9;
	}

	.bubble-time {
		font-variant-numeric: tabular-nums;
		font-weight: var(--font-weight-medium);
	}

	.controls-row {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: var(--space-12);
	}

	/*
	 * Groupes : transport, volume, pistes, affichage. Un filet vertical les
	 * sépare plutôt qu'un espacement uniforme — l'œil distingue le transport
	 * (à gauche) des options (à droite) sans cadre ni verre supplémentaire.
	 */
	.controls-main {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: var(--space-4);
		flex-wrap: wrap;
		width: 100%;
	}

	.control-group {
		display: flex;
		align-items: center;
		gap: var(--space-4);
	}

	.control-group + .control-group {
		margin-left: var(--space-8);
		padding-left: var(--space-8);
		border-left: 1px solid var(--color-osd-border);
	}

	.icon-button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: var(--control-min);
		height: var(--control-min);
		padding: 0;
		border: 0;
		border-radius: 50%;
		background: transparent;
		color: var(--color-osd-text);
		cursor: pointer;
	}

	.icon-button svg {
		width: var(--space-24);
		height: var(--space-24);
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	.icon-button[data-testid='osd-playpause'] svg,
	.icon-button[data-testid='osd-next-episode'] svg {
		fill: currentColor;
		stroke: none;
	}

	/* Lecture/pause : la commande dominante du lecteur. */
	.icon-button.primary-control {
		width: calc(var(--control-min) + var(--space-12));
		height: calc(var(--control-min) + var(--space-12));
		background: var(--color-osd-accent);
		color: var(--color-on-accent);
	}

	.icon-button.primary-control svg {
		width: var(--space-32);
		height: var(--space-32);
	}

	.icon-button.primary-control:hover {
		background: var(--color-osd-accent);
		filter: brightness(1.1);
	}

	.seek-value {
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-bold);
		line-height: 1;
		font-variant-numeric: tabular-nums;
		letter-spacing: -0.02em;
	}

	.icon-button:hover {
		background: var(--color-osd-hover);
	}

	.icon-button:focus-visible {
		outline: 2px solid var(--color-osd-focus);
		outline-offset: 2px;
	}

	.osd-favorite {
		margin-left: auto;
	}

	.osd-favorite.active {
		background: var(--color-accent);
		color: var(--color-on-accent);
	}

	.osd-favorite.active svg {
		fill: currentColor;
	}

	.icon-button.text-icon {
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-bold);
	}

	.rate-button {
		min-width: var(--control-min);
		width: auto;
		padding: 0 var(--space-8);
		border-radius: var(--radius-sm);
		font-variant-numeric: tabular-nums;
	}

	.volume-slider {
		width: 96px;
		accent-color: var(--color-osd-accent);
	}

	.next-label {
		position: absolute;
		right: 0;
		min-width: 0;
		max-width: 30%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: var(--font-size-14);
		color: var(--color-osd-text-muted);
	}

	.menu-popover {
		position: absolute;
		right: var(--space-16);
		bottom: calc(var(--space-64) + var(--space-64) + var(--space-32) + var(--safe-area-bottom));
		z-index: 6;
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		min-width: 14rem;
		max-width: min(22rem, calc(100vw - var(--space-32)));
		max-height: 50vh;
		overflow-y: auto;
		padding: var(--space-8);
		padding-right: calc(var(--control-min) + var(--space-4));
		border: 1px solid var(--color-osd-border);
		border-radius: var(--radius-md);
		background: var(--color-osd-menu);
		color: var(--color-osd-text);
		box-shadow: var(--shadow-card);
		pointer-events: auto;
	}

	.menu-option {
		display: flex;
		align-items: center;
		min-height: var(--control-min);
		padding: var(--space-8) var(--space-12);
		border: 1px solid transparent;
		border-radius: var(--radius-sm);
		background: transparent;
		color: inherit;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}

	.menu-section {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.menu-section + .menu-section {
		margin-top: var(--space-4);
		padding-top: var(--space-8);
		border-top: 1px solid var(--color-osd-border);
	}

	.menu-heading {
		padding: var(--space-4) var(--space-12) 0;
		color: var(--color-osd-text-muted);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-bold);
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}

	.menu-actions {
		display: flex;
		flex-direction: column;
		gap: 2px;
		margin-top: var(--space-4);
		padding-top: var(--space-8);
		border-top: 1px solid var(--color-osd-border);
	}

	.menu-option:hover {
		background: var(--color-osd-hover);
	}

	.menu-option.active {
		border-color: var(--color-osd-accent);
	}

	.menu-option:focus-visible {
		outline: 2px solid var(--color-osd-focus);
		outline-offset: 2px;
	}

	.menu-empty {
		padding: var(--space-8) var(--space-12);
		color: var(--color-osd-text-muted);
	}

	.menu-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-12);
		margin-top: var(--space-4);
		padding-top: var(--space-8);
		border-top: 1px solid var(--color-osd-border);
	}

	.menu-label {
		font-size: var(--font-size-14);
		color: var(--color-osd-text-muted);
	}

	.stepper {
		display: inline-flex;
		align-items: center;
		gap: var(--space-4);
	}

	.step {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: var(--control-min);
		min-height: var(--control-min);
		padding: 0 var(--space-4);
		border: 1px solid transparent;
		border-radius: var(--radius-sm);
		background: transparent;
		color: inherit;
		font: inherit;
		cursor: pointer;
	}

	.step:hover {
		background: var(--color-osd-hover);
	}

	.step:focus-visible {
		outline: 2px solid var(--color-osd-focus);
		outline-offset: 2px;
	}

	.value {
		min-width: 4ch;
		text-align: center;
		font-variant-numeric: tabular-nums;
	}

	.menu-close {
		position: absolute;
		top: var(--space-4);
		right: var(--space-4);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: var(--control-min);
		height: var(--control-min);
		border: 0;
		background: transparent;
		color: var(--color-osd-text);
		cursor: pointer;
	}

	.menu-close svg {
		width: var(--space-24);
		height: var(--space-24);
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
	}

	.menu-close:focus-visible {
		outline: 2px solid var(--color-osd-focus);
		outline-offset: 2px;
	}

	:global(.osd-cursor-hidden) {
		cursor: none;
	}

	:global(.osd-cursor-hidden) * {
		cursor: none;
	}

	@media (max-width: 639px) {
		.top-bar {
			min-height: var(--space-48);
			padding-inline: var(--space-8);
		}

		.title {
			font-size: var(--font-size-16);
		}

		.bottom-panel {
			padding-inline: var(--space-8);
		}

		.volume-slider {
			display: none;
		}

		/* Un seul rang compact : 8 cibles de 44 px tiennent dans 390 px sans
		   filet ni gouttière. Les options secondaires sont derrière « Réglages ». */
		.controls-main {
			gap: 0;
			flex-wrap: wrap;
			row-gap: var(--space-4);
		}

		.control-group {
			gap: 0;
		}

		.control-group + .control-group {
			margin-left: 0;
			padding-left: 0;
			border-left: 0;
		}

		.icon-button.primary-control {
			width: calc(var(--control-min) + var(--space-8));
			height: calc(var(--control-min) + var(--space-8));
		}

		.next-label {
			display: none;
		}
	}

	@media (min-width: 1500px) {
		/* Cible TV : 56 px. `--tv-control-min-size` n'existe que sous
		   `layout-tv-styled` (signal TV) ; un 1920 desktop garde `--control-tv`. */
		.icon-button {
			width: var(--tv-control-min-size, var(--control-tv));
			height: var(--tv-control-min-size, var(--control-tv));
		}

		.icon-button svg {
			width: var(--space-32);
			height: var(--space-32);
		}

		.icon-button.primary-control {
			width: calc(var(--tv-control-min-size, var(--control-tv)) + var(--space-8));
			height: calc(var(--tv-control-min-size, var(--control-tv)) + var(--space-8));
		}

		.icon-button.primary-control svg {
			width: calc(var(--space-32) + var(--space-8));
			height: calc(var(--space-32) + var(--space-8));
		}

		.control-group + .control-group {
			margin-left: var(--space-12);
			padding-left: var(--space-12);
		}

		.title {
			font-size: var(--font-size-24);
		}

		.time,
		.next-label {
			font-size: var(--font-size-16);
		}

		.menu-option,
		.menu-empty {
			font-size: var(--font-size-16);
		}

		.seek-value {
			font-size: var(--font-size-16);
		}

		.track {
			height: var(--space-8);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.player-osd {
			transition: none;
		}

		/* Le grossissement du curseur au glissement est décoratif. */
		.progress.dragging .thumb {
			transform: translateY(-50%);
		}
	}
</style>
