<script lang="ts">
	import { untrack } from 'svelte';

	import { fetchTextResource, type MediaStream } from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import {
		DEFAULT_SUBTITLE_APPEARANCE,
		prefs,
		type PrefsStore,
		type SubtitleAppearance
	} from '#lib/prefs/index.js';

	import {
		createAssRenderer,
		type AssRendererHandle,
		type AssRendererOptions,
		type AssRendererResult
	} from './ass.js';
	import {
		createPgsRenderer,
		type PgsAspectMode,
		type PgsRendererHandle,
		type PgsRendererOptions,
		type PgsRendererResult
	} from './bitmap-subtitles.js';
	import { createLibassWorkerUrl, releaseLibassWorkerUrl } from './libass-worker.js';
	import type { MediaSourceWithReasons } from './decision.js';
	import {
		SUBTITLE_OFFSET_STEP_SECONDS,
		activeSubtitleCue,
		adjustSubtitleOffset,
		clampSubtitleOffset,
		nextSubtitleTextSize,
		parseAssCues,
		parseSubtitleCues,
		resolveSubtitleRenderKind,
		resolveSubtitleUrl,
		selectSubtitleIndex,
		subtitleAppearanceStyles,
		subtitleFormatForStream,
		subtitleTrackLabel,
		type SubtitleCue
	} from './subtitles.js';

	type LoadAss = (options: AssRendererOptions) => Promise<AssRendererResult>;
	type LoadPgs = (options: PgsRendererOptions) => Promise<PgsRendererResult>;
	type FetchText = (url: string) => Promise<string>;

	const FONT_MIME_TYPES = new Set([
		'application/vnd.ms-opentype',
		'application/x-truetype-font',
		'font/otf',
		'font/ttf',
		'font/woff',
		'font/woff2'
	]);

	const i18n = getI18nStore();

	let {
		media = null,
		mediaSource = null,
		itemId = null,
		baseUrl = '',
		accessToken = null,
		initialIndex = undefined,
		prefsStore = undefined,
		appearance: appearanceProp = undefined,
		offset: offsetProp = undefined,
		fetchText = undefined,
		loadAss = createAssRenderer as LoadAss,
		loadPgs = createPgsRenderer as LoadPgs,
		showControls = true
	}: {
		/** Élément média monté ; le composant écoute ses événements de temps. */
		media?: HTMLMediaElement | null;
		/** Source négociée : pistes, polices, index par défaut. */
		mediaSource?: Pick<
			MediaSourceWithReasons,
			| 'Id'
			| 'MediaStreams'
			| 'MediaAttachments'
			| 'DefaultSubtitleStreamIndex'
			| 'DefaultAudioStreamIndex'
		> | null;
		itemId?: string | null;
		baseUrl?: string;
		accessToken?: string | null;
		/**
		 * Index choisi par `VideoPage` (déjà passé dans la négociation).
		 * `undefined`/`null` = choix automatique selon les préférences.
		 */
		initialIndex?: number | null;
		prefsStore?: Pick<PrefsStore, 'get' | 'set'> | null;
		/** Apparence injectée en test ; sinon lue dans les préférences. */
		appearance?: SubtitleAppearance;
		/** Décalage injecté en test ; sinon relu depuis les préférences. */
		offset?: number;
		fetchText?: FetchText;
		loadAss?: LoadAss;
		loadPgs?: LoadPgs;
		showControls?: boolean;
	} = $props();

	type Status = 'idle' | 'loading' | 'ready' | 'fallback' | 'error' | 'bitmap' | 'burn-in' | 'none';

	const tracks = $derived(
		(mediaSource?.MediaStreams ?? []).filter((stream) => stream.Type === 'Subtitle')
	);

	function audioLanguage(): string | null {
		const streams = mediaSource?.MediaStreams ?? [];
		const index = mediaSource?.DefaultAudioStreamIndex;
		const audio =
			(index != null ? streams.find((stream) => stream.Index === index) : undefined) ??
			streams.find((stream) => stream.Type === 'Audio' && stream.IsDefault) ??
			streams.find((stream) => stream.Type === 'Audio');
		return audio?.Language ?? null;
	}

	function automaticIndex(): number | null {
		const list = (mediaSource?.MediaStreams ?? []).filter(
			(stream) => stream.Type === 'Subtitle'
		);
		if (list.length === 0) return null;

		const selected = selectSubtitleIndex(list, {
			mode: prefsStore?.get(prefs.subtitleMode) ?? '',
			languagePreference: prefsStore?.get(prefs.subtitleLanguagePreference) ?? '',
			audioLanguage: audioLanguage(),
			serverDefaultIndex: mediaSource?.DefaultSubtitleStreamIndex ?? null
		});

		if (selected !== null) return selected;
		return mediaSource?.DefaultSubtitleStreamIndex ?? null;
	}

	function startIndex(): number | null {
		if (initialIndex !== undefined && initialIndex !== null) return initialIndex;
		return automaticIndex();
	}

	let selectedIndex = $state<number | null>(startIndex());
	// La page peut changer la piste sans redémarrer le lecteur (#35) : suivre
	// la prop tant qu'elle change, sans écraser un choix local identique.
	let lastInitialIndex = $state<number | null | undefined>(undefined);
	$effect(() => {
		const value = initialIndex;
		if (value === lastInitialIndex) return;
		lastInitialIndex = value;
		if (value !== undefined && value !== null) selectedIndex = value;
	});
	let open = $state(false);
	let now = $state(0);
	let cues = $state.raw<SubtitleCue[]>([]);
	let status = $state<Status>('idle');
	let localAppearance = $state<SubtitleAppearance | null>(null);
	function initialOffset(): number {
		return clampSubtitleOffset(
			offsetProp ?? (prefsStore ? prefsStore.get(prefs.subtitleOffset) : 0)
		);
	}

	let offset = $state(untrack(initialOffset));

	// Décalage piloté par l'OSD (#37) : suivre la prop sans recharger la piste.
	let lastOffsetProp = $state<number | undefined>(undefined);
	$effect(() => {
		const value = offsetProp;
		if (value === undefined || value === lastOffsetProp) return;
		lastOffsetProp = value;
		offset = clampSubtitleOffset(value);
	});

	/** Handle libass courant : variable simple, pour ne pas relancer le chargement. */
	let currentAss: AssRendererHandle | null = null;
	/** Handle libbitsub courant (PGS) : même règle, un seul rendu bitmap à la fois. */
	let currentPgs: PgsRendererHandle | null = null;
	let loadGeneration = 0;

	const appearance = $derived(
		localAppearance ??
			appearanceProp ??
			prefsStore?.get(prefs.subtitleAppearance) ??
			DEFAULT_SUBTITLE_APPEARANCE
	);
	const styles = $derived(subtitleAppearanceStyles(appearance));
	const containerStyle = $derived(`bottom:${styles.container.bottom};top:${styles.container.top};`);
	const textStyle = $derived(
		Object.entries(styles.text)
			.map(([name, value]) => `${name}:${value}`)
			.join(';')
	);

	const selectedTrack = $derived(
		selectedIndex === null || selectedIndex < 0
			? null
			: (tracks.find((track) => track.Index === selectedIndex) ?? null)
	);
	const activeCue = $derived(
		status === 'ready' || status === 'fallback'
			? activeSubtitleCue(cues, now, offset)
			: null
	);
	const offsetLabel = $derived(`${offset > 0 ? '+' : ''}${offset.toFixed(1)} s`);
	const sizeLabel = $derived(appearance.textSize === '' ? 'M' : appearance.textSize);

	const getText: FetchText = (url) =>
		(fetchText ??
			((target: string) =>
				fetchTextResource(target, {
					baseUrl,
					accessToken
				})))(url);

	function envBase(): string {
		const env = (import.meta as ImportMeta & { env?: { BASE_URL?: string } }).env;
		return env?.BASE_URL ?? '/web/';
	}

	function libassAsset(name: string): string {
		const base = envBase().replace(/\/?$/, '/');
		try {
			return new URL(`${base}libass/${name}`, document.baseURI).toString();
		} catch {
			return `/web/libass/${name}`;
		}
	}

	function fontUrls(): string[] {
		const attachments = mediaSource?.MediaAttachments ?? [];
		return attachments
			.filter((attachment) => FONT_MIME_TYPES.has((attachment.MimeType ?? '').toLowerCase()))
			.map((attachment) =>
				resolveSubtitleUrl({
					deliveryUrl: attachment.DeliveryUrl,
					baseUrl,
					accessToken
				})
			)
			.filter((url): url is string => typeof url === 'string');
	}

	function parseFormat(url: string, track: MediaStream): 'srt' | 'vtt' {
		if (/\.vtt(?:[?#]|$)/i.test(url)) return 'vtt';
		if (/\.srt(?:[?#]|$)/i.test(url)) return 'srt';
		return subtitleFormatForStream(track) === 'vtt' ? 'vtt' : 'srt';
	}

	function requestExtension(track: MediaStream, kind: 'text' | 'ass'): string {
		if (kind === 'ass') return 'ass';
		// Un fichier externe garde son format ; un sous-titre intégré est converti
		// en WebVTT par le serveur (`/Subtitles/{index}/Stream.vtt`).
		if (track.IsExternalUrl || /^https?:\/\//i.test(track.DeliveryUrl ?? '')) {
			return subtitleFormatForStream(track) === 'vtt' ? 'vtt' : 'srt';
		}
		return 'vtt';
	}

	function disposeAss(): void {
		const handle = currentAss;
		currentAss = null;
		if (handle) handle.dispose();
	}

	function disposePgs(): void {
		const handle = currentPgs;
		currentPgs = null;
		if (handle) handle.dispose();
	}

	function pgsAspectMode(value: string | undefined): PgsAspectMode {
		return value === 'stretch' || value === 'cover' ? value : 'contain';
	}

	$effect(() => {
		const element = media;
		if (!element) return;

		const update = () => {
			now = element.currentTime;
		};

		update();
		const events = ['timeupdate', 'seeking', 'seeked', 'play', 'playing', 'pause', 'loadedmetadata'];
		for (const event of events) element.addEventListener(event, update);

		return () => {
			for (const event of events) element.removeEventListener(event, update);
		};
	});

	$effect(() => {
		const track = selectedTrack;
		const element = media;
		const generation = ++loadGeneration;

		disposeAss();
		disposePgs();
		cues = [];

		if (!track || !element) {
			status = track ? 'error' : 'idle';
			return;
		}

		const kind = resolveSubtitleRenderKind(track);
		if (kind === 'burn-in') {
			status = 'burn-in';
			return;
		}
		if (kind === 'bitmap') {
			if (subtitleFormatForStream(track) !== 'pgs') {
				status = 'bitmap';
				return;
			}

			const pgsUrl = resolveSubtitleUrl({
				deliveryUrl: track.DeliveryUrl,
				baseUrl,
				accessToken,
				itemId,
				mediaSourceId: mediaSource?.Id ?? null,
				index: track.Index
			});
			if (!pgsUrl) {
				status = 'error';
				return;
			}

			status = 'loading';
			const pgsOffset = untrack(() => offset);
			const pgsAspect = untrack(() => pgsAspectMode(appearance.aspectMode));
			void (async () => {
				const result = await loadPgs({
					video: element as HTMLVideoElement,
					subUrl: pgsUrl,
					timeOffset: pgsOffset,
					aspectMode: pgsAspect
				});
				if (generation !== loadGeneration) {
					result.handle?.dispose();
					return;
				}
				if (result.handle) {
					currentPgs = result.handle;
					status = 'ready';
				} else {
					status = 'error';
				}
			})();
			return;
		}
		if (kind === 'none') {
			status = 'none';
			return;
		}

		const url = resolveSubtitleUrl({
			deliveryUrl: track.DeliveryUrl,
			baseUrl,
			accessToken,
			itemId,
			mediaSourceId: mediaSource?.Id ?? null,
			index: track.Index,
			extension: requestExtension(track, kind === 'ass' ? 'ass' : 'text')
		});

		if (!url) {
			status = 'error';
			return;
		}

		status = 'loading';
		const initialOffset = untrack(() => offset);
		const fonts = fontUrls();
		const targetFps =
			(mediaSource?.MediaStreams ?? []).find((stream) => stream.Type === 'Video')
				?.ReferenceFrameRate ?? 24;

		void (async () => {
			let content: string;
			try {
				content = await getText(url);
			} catch {
				if (generation === loadGeneration) status = 'error';
				return;
			}

			if (generation !== loadGeneration) return;

			if (kind === 'ass') {
				const workerSourceUrl = libassAsset('subtitles-octopus-worker.js.txt');
				const wasmUrl = libassAsset('subtitles-octopus-worker.wasm.txt');
				const workerBlobUrl = createLibassWorkerUrl(workerSourceUrl, wasmUrl);
				const workerUrl = workerBlobUrl ?? workerSourceUrl;

				const result = await loadAss({
					video: element as HTMLVideoElement,
					content,
					fonts,
					workerUrl,
					legacyWorkerUrl: workerUrl,
					fallbackFont: libassAsset('default.woff2.txt'),
					timeOffset: initialOffset,
					targetFps
				});

				if (generation !== loadGeneration) {
					result.handle?.dispose();
					releaseLibassWorkerUrl(workerBlobUrl);
					return;
				}

				if (result.handle) {
					const handle = result.handle;
					currentAss = {
						setTimeOffset(value: number) {
							handle.setTimeOffset(value);
						},
						dispose() {
							handle.dispose();
							releaseLibassWorkerUrl(workerBlobUrl);
						}
					};
					status = 'ready';
				} else {
					releaseLibassWorkerUrl(workerBlobUrl);
					cues = result.fallbackCues?.length ? [...result.fallbackCues] : parseAssCues(content);
					status = 'fallback';
				}
				return;
			}

			cues = parseSubtitleCues(content, parseFormat(url, track));
			status = 'ready';
		})();
	});

	$effect(() => {
		// Applique le décalage à libass/libbitsub sans recharger la piste.
		currentAss?.setTimeOffset(offset);
		currentPgs?.setTimeOffset(offset);
		currentPgs?.setAspectMode(pgsAspectMode(appearance.aspectMode));
	});

	$effect(() => {
		// Le canvas libass est ajouté au parent de la vidéo : le libérer au démontage.
		return () => {
			disposeAss();
			disposePgs();
		};
	});

	function chooseTrack(index: number | null): void {
		selectedIndex = index ?? -1;
		open = false;
	}

	function changeOffset(delta: number): void {
		offset = adjustSubtitleOffset(offset, delta);
		prefsStore?.set(prefs.subtitleOffset, offset);
	}

	function changeSize(direction: -1 | 1): void {
		const next = nextSubtitleTextSize(appearance.textSize, direction);
		const value = { ...appearance, textSize: next };
		localAppearance = value;
		prefsStore?.set(prefs.subtitleAppearance, value);
	}
</script>

{#if showControls && tracks.length > 0}
	<div class="subtitle-controls">
		<button
			type="button"
			class="toggle"
			data-testid="subtitle-toggle"
			aria-label={i18n.t('App.Subtitles')}
			aria-expanded={open}
			onclick={() => (open = !open)}
		>
			{i18n.t('App.SubtitlesShort')}
		</button>

		{#if open}
			<div
				class="menu"
				data-testid="subtitle-menu"
				role="group"
				aria-label={i18n.t('App.SubtitlesMenuLabel')}
			>
				<button
					type="button"
					class="option"
					class:active={selectedIndex === -1}
					data-testid="subtitle-option-off"
					onclick={() => chooseTrack(-1)}
				>
					{i18n.t('App.SubtitlesOff')}
				</button>
				{#each tracks as track (track.Index)}
					{#if typeof track.Index === 'number'}
						<button
							type="button"
							class="option"
							class:active={selectedIndex === track.Index}
							data-testid={`subtitle-option-${track.Index}`}
							onclick={() => chooseTrack(track.Index ?? -1)}
						>
							{subtitleTrackLabel(track)}
						</button>
					{/if}
				{/each}

				<div class="row">
					<span class="label">{i18n.t('App.SubtitleOffset')}</span>
					<div class="stepper">
						<button
							type="button"
							class="step"
							data-testid="subtitle-offset-decrease"
							aria-label={i18n.t('App.SubtitleOffsetDecrease')}
							onclick={() => changeOffset(-SUBTITLE_OFFSET_STEP_SECONDS)}
						>
							−
						</button>
						<span class="value" data-testid="subtitle-offset-value">{offsetLabel}</span>
						<button
							type="button"
							class="step"
							data-testid="subtitle-offset-increase"
							aria-label={i18n.t('App.SubtitleOffsetIncrease')}
							onclick={() => changeOffset(SUBTITLE_OFFSET_STEP_SECONDS)}
						>
							+
						</button>
					</div>
				</div>

				<div class="row">
					<span class="label">{i18n.t('App.SubtitleSize')}</span>
					<div class="stepper">
						<button
							type="button"
							class="step"
							data-testid="subtitle-size-decrease"
							aria-label={i18n.t('App.SubtitleSizeDecrease')}
							onclick={() => changeSize(-1)}
						>
							{i18n.t('App.SubtitleSizeDecreaseShort')}
						</button>
						<span class="value" data-testid="subtitle-size-value">{sizeLabel}</span>
						<button
							type="button"
							class="step"
							data-testid="subtitle-size-increase"
							aria-label={i18n.t('App.SubtitleSizeIncrease')}
							onclick={() => changeSize(1)}
						>
							{i18n.t('App.SubtitleSizeIncreaseShort')}
						</button>
					</div>
				</div>
			</div>
		{/if}
	</div>
{/if}

{#if status === 'bitmap'}
	<p class="notice" data-testid="subtitle-notice" role="status">
		{i18n.t('App.SubtitleBitmapNotice')}
	</p>
{:else if status === 'burn-in'}
	<p class="notice" data-testid="subtitle-notice" role="status">
		{i18n.t('App.SubtitleBurnedInNotice')}
	</p>
{:else if status === 'error'}
	<p class="notice" data-testid="subtitle-error" role="status">
		{i18n.t('App.SubtitleRenderError')}
	</p>
{:else if activeCue}
	<div
		class="subtitle-overlay"
		data-testid="subtitle-overlay"
		data-offset={offset}
		style={containerStyle}
	>
		<span class="subtitle-text" data-testid="subtitle-text" style={textStyle}>
			{activeCue.text}
		</span>
	</div>
{/if}

{#if status === 'fallback'}
	<p class="notice" data-testid="subtitle-notice" role="status">
		{i18n.t('App.SubtitleFallbackNotice')}
	</p>
{/if}

<style>
	/* libass ajoute ce conteneur après la vidéo comme un item flex : sans
	   position absolue il atterrit à droite du lecteur. On le superpose à la
	   vidéo (le canvas interne est déjà positionné en absolu par libass). */
	:global(.libassjs-canvas-parent) {
		position: absolute !important;
		inset: 0;
		z-index: 2;
		pointer-events: none;
	}

	.subtitle-controls {
		position: absolute;
		top: var(--space-12);
		right: var(--space-12);
		z-index: 4;
		font-size: var(--font-size-14);
	}

	.toggle {
		min-width: 2.4em;
		padding: var(--space-4) var(--space-8);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface-raised);
		color: var(--color-text);
		font: inherit;
		font-weight: 700;
		cursor: pointer;
	}

	.toggle[aria-expanded='true'],
	.toggle:focus-visible {
		outline: 2px solid var(--color-accent);
		outline-offset: 2px;
	}

	.menu {
		position: absolute;
		top: calc(100% + var(--space-4));
		right: 0;
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		width: max-content;
		max-width: min(20rem, calc(100vw - var(--space-24)));
		max-height: 60vh;
		overflow-y: auto;
		padding: var(--space-8);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface-raised);
		color: var(--color-text);
		box-shadow: var(--shadow-card);
	}

	.option {
		padding: var(--space-4) var(--space-8);
		border: 1px solid transparent;
		border-radius: var(--radius-xs);
		background: transparent;
		color: inherit;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}

	.option:hover,
	.option:focus-visible {
		border-color: var(--color-border);
		outline: none;
	}

	.option.active {
		border-color: var(--color-accent);
	}

	.row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-12);
		padding-top: var(--space-4);
		border-top: 1px solid var(--color-border);
	}

	.label {
		color: var(--color-text-muted);
	}

	.stepper {
		display: inline-flex;
		align-items: center;
		gap: var(--space-8);
	}

	.step {
		min-width: 2.2em;
		padding: var(--space-2) var(--space-4);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-xs);
		background: transparent;
		color: inherit;
		font: inherit;
		cursor: pointer;
	}

	.step:focus-visible {
		outline: 2px solid var(--color-accent);
		outline-offset: 2px;
	}

	.value {
		min-width: 3.4em;
		text-align: center;
		font-variant-numeric: tabular-nums;
	}

	.subtitle-overlay {
		position: absolute;
		left: 0;
		right: 0;
		display: flex;
		justify-content: center;
		padding: 0 var(--space-12);
		pointer-events: none;
		/* Base relative : les multiplicateurs de taille de la référence sont en em. */
		font-size: clamp(14px, 1.6vw + 8px, 24px);
		line-height: 1.25;
	}

	.subtitle-text {
		max-width: 92%;
		padding: 0.05em 0.4em;
		white-space: pre-line;
		text-align: center;
		overflow-wrap: anywhere;
	}

	.notice {
		position: absolute;
		left: var(--space-12);
		bottom: var(--space-12);
		z-index: 3;
		margin: 0;
		padding: var(--space-4) var(--space-8);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface-raised);
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
	}
</style>
