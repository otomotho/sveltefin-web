<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';

	import type { JellyfinApiClient } from '#lib/api/index.js';
	import { defaultStorage, type StorageLike } from '#lib/connection/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import { trapTabKey } from '#lib/layout/focus-trap.js';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import { CbzBook, type ComicPage } from './cbz.js';
	import { buildComicPageDocument } from './document.js';
	import { UnsupportedBookFormatError, type BookFormat } from './format.js';
	import { PagedReaderStore } from './paged-reader.svelte.js';
	import {
		PdfBook,
		createPdfWorker,
		pdfAssetsBase
	} from './pdf.js';
	import { initialReaderTheme, readerPalette, type ReaderTheme } from './theme.js';

	let {
		itemId,
		title,
		client,
		format,
		storage = undefined,
		initialPercentage = null,
		onClose
	}: {
		itemId: string;
		title: string;
		client: JellyfinApiClient | null;
		format: BookFormat | null;
		storage?: StorageLike | null;
		initialPercentage?: number | null;
		onClose: () => void;
	} = $props();

	const i18n = getI18nStore();

	let pdfBook: PdfBook | null = null;
	let cbzBook: CbzBook | null = null;
	let comicPage = $state<ComicPage | null>(null);
	let pendingRevoke: string | null = null;
	let renderGeneration = 0;
	let comicGeneration = 0;
	let renderError = $state<unknown>(null);
	let theme = $state<ReaderTheme>(initialReaderTheme());
	let fullscreen = $state(false);
	let overlay = $state<HTMLDivElement | null>(null);
	let stage = $state<HTMLDivElement | null>(null);
	let canvas = $state<HTMLCanvasElement | null>(null);
	let frame = $state<HTMLIFrameElement | null>(null);
	let stageWidth = $state(0);
	let stageHeight = $state(0);
	let closed = false;

	const store = untrack(
		() =>
			new PagedReaderStore({
				itemId,
				storage: storage === undefined ? defaultStorage() : storage,
				initialPercentage,
				load: async () => {
					if (!client) throw new Error('Client Jellyfin indisponible.');
					if (format !== 'pdf' && format !== 'cbz') {
						throw new UnsupportedBookFormatError(format);
					}

					const bytes = await client.getBookFile(itemId);
					if (format === 'pdf') {
						pdfBook = await PdfBook.open(bytes, {
							workerFactory: createPdfWorker,
							assetBaseUrl: pdfAssetsBase()
						});
						return pdfBook.pageCount;
					}

					cbzBook = await CbzBook.open(bytes);
					return cbzBook.pageCount;
				}
			})
	);

	const colors = $derived(readerPalette(theme));
	const hasError = $derived(store.status === 'error' || renderError !== null);
	const loading = $derived(
		store.status !== 'ready' || (format === 'cbz' && comicPage === null)
	);
	const unsupported = $derived(
		(store.error ?? renderError) instanceof UnsupportedBookFormatError
	);
	const comicDocument = $derived.by(() => {
		if (format !== 'cbz' || !comicPage) return '';

		return buildComicPageDocument({
			title,
			direction: store.direction,
			background: colors.background,
			color: colors.color,
			colorScheme: colors.colorScheme,
			imageUrl: comicPage.url,
			imageAlt: i18n.t('App.BookPage', [
				String(store.page + 1),
				String(store.pageCount)
			])
		});
	});

	function handleKey(event: KeyboardEvent): void {
		if (event.key === 'Tab') {
			trapTabKey(overlay, event);
			return;
		}

		if (event.ctrlKey || event.altKey || event.metaKey) return;

		switch (event.key) {
			case 'Escape':
				event.preventDefault();
				close();
				break;
			case 'ArrowRight':
				event.preventDefault();
				if (store.direction === 'rtl') store.previousPage();
				else store.nextPage();
				break;
			case 'ArrowLeft':
				event.preventDefault();
				if (store.direction === 'rtl') store.nextPage();
				else store.previousPage();
				break;
			case 'PageDown':
			case 'KeyL':
				event.preventDefault();
				store.nextPage();
				break;
			case 'PageUp':
			case 'KeyJ':
				event.preventDefault();
				store.previousPage();
				break;
			case '+':
			case '=':
				event.preventDefault();
				store.zoomIn();
				break;
			case '-':
			case '_':
				event.preventDefault();
				store.zoomOut();
				break;
			case '0':
				event.preventDefault();
				store.resetZoom();
				break;
			default:
				break;
		}
	}

	async function toggleFullscreen(): Promise<void> {
		try {
			if (document.fullscreenElement) await document.exitFullscreen();
			else await overlay?.requestFullscreen();
		} catch {
			// Un navigateur peut refuser le plein écran : le lecteur reste utilisable.
		}
	}

	async function renderPdf(page: number, zoom: number): Promise<void> {
		const element = canvas;
		const book = pdfBook;
		if (!element || !book || stageWidth <= 0 || stageHeight <= 0) return;

		const generation = ++renderGeneration;
		try {
			await book.render(page, element, {
				maxWidth: Math.max(1, stageWidth - 32),
				maxHeight: Math.max(1, stageHeight - 32),
				zoom,
				devicePixelRatio: window.devicePixelRatio || 1
			});
		} catch (error) {
			if (generation !== renderGeneration) return;
			renderError = error;
		}
	}

	async function loadComicPage(page: number): Promise<void> {
		const book = cbzBook;
		if (!book) return;

		const generation = ++comicGeneration;
		try {
			const next = await book.readPage(page);
			if (generation !== comicGeneration) {
				URL.revokeObjectURL(next.url);
				return;
			}

			pendingRevoke = comicPage?.url ?? null;
			comicPage = next;
			renderError = null;
		} catch (error) {
			if (generation === comicGeneration) renderError = error;
		}
	}

	/** Ajuste la page au conteneur puis applique le zoom (largeur réelle, pas un transform). */
	function applyComicZoom(): void {
		const doc = frame?.contentDocument;
		const image = doc?.querySelector<HTMLImageElement>('#comic-page');
		const element = stage;
		if (!doc || !image || !element) return;

		const bounds = element.getBoundingClientRect();
		const naturalWidth = image.naturalWidth || comicPage?.width || 600;
		const naturalHeight = image.naturalHeight || comicPage?.height || 900;
		if (naturalWidth <= 0 || naturalHeight <= 0) return;

		const availableWidth = Math.max(1, bounds.width - 32);
		const availableHeight = Math.max(1, bounds.height - 32);
		const fit = Math.min(availableWidth / naturalWidth, availableHeight / naturalHeight);
		const scale = Math.max(0.05, fit * store.zoom);

		image.style.width = `${Math.round(naturalWidth * scale)}px`;
		image.style.height = `${Math.round(naturalHeight * scale)}px`;
		image.style.maxWidth = 'none';
		image.style.maxHeight = 'none';
	}

	function handleComicFrameLoad(): void {
		const doc = frame?.contentDocument;
		if (!doc) return;

		doc.addEventListener('keydown', (event) => handleKey(event as KeyboardEvent));
		applyComicZoom();

		if (pendingRevoke && pendingRevoke !== comicPage?.url) {
			URL.revokeObjectURL(pendingRevoke);
		}
		pendingRevoke = null;
	}

	function close(): void {
		if (closed) return;
		closed = true;

		store.save();
		cbzBook?.revoke();
		void pdfBook?.destroy();
		pdfBook = null;
		cbzBook = null;
		onClose();
	}

	$effect(() => {
		const page = store.page;
		const zoom = store.zoom;
		const ready = store.status === 'ready';

		if (!ready) return;
		if (format === 'pdf') void renderPdf(page, zoom);
	});

	$effect(() => {
		const page = store.page;
		if (store.status !== 'ready' || format !== 'cbz') return;
		void loadComicPage(page);
	});

	$effect(() => {
		const zoom = store.zoom;
		if (format === 'cbz' && zoom) applyComicZoom();
	});

	$effect(() => {
		const width = stageWidth;
		const height = stageHeight;
		if (format === 'cbz' && width > 0 && height > 0) applyComicZoom();
	});

	$effect(() => {
		const width = stageWidth;
		const height = stageHeight;
		if (format === 'pdf' && width > 0 && height > 0) {
			void renderPdf(store.page, store.zoom);
		}
	});

	onMount(() => {
		const previousFocus = document.activeElement as HTMLElement | null;
		const previousOverflow = document.body.style.overflow;
		document.body.style.overflow = 'hidden';

		const onFullscreenChange = (): void => {
			fullscreen = document.fullscreenElement === overlay;
		};

		const Observer = window.ResizeObserver;
		const resizeObserver =
			typeof Observer === 'function' && stage
				? new Observer((entries) => {
						const entry = entries[0];
						if (!entry) return;
						stageWidth = entry.contentRect.width;
						stageHeight = entry.contentRect.height;
					})
				: null;
		if (stage) resizeObserver?.observe(stage);

		window.addEventListener('keydown', handleKey);
		document.addEventListener('fullscreenchange', onFullscreenChange);

		void store.load().then(async () => {
			await tick();
			overlay?.querySelector<HTMLButtonElement>('[data-reader-focus]')?.focus();
		});

		return () => {
			store.save();
			cbzBook?.revoke();
			void pdfBook?.destroy();
			document.body.style.overflow = previousOverflow;
			resizeObserver?.disconnect();
			window.removeEventListener('keydown', handleKey);
			document.removeEventListener('fullscreenchange', onFullscreenChange);
			if (document.fullscreenElement === overlay) void document.exitFullscreen();
			previousFocus?.focus();
		};
	});
</script>

<div
	class="paged-reader"
	data-testid="book-reader"
	data-format={format ?? 'unsupported'}
	data-zoom={store.zoom}
	data-direction={store.direction}
	role="dialog"
	aria-modal="true"
	aria-labelledby="paged-reader-title"
	bind:this={overlay}
	style:--reader-ui-bg={colors.background}
	style:--reader-ui-text={colors.color}
>
	<header class="reader-bar">
		<button
			class="bar-button back"
			type="button"
			data-reader-focus
			onclick={close}
			aria-label={i18n.t('ButtonBack')}
		>
			<span aria-hidden="true">←</span>
			<span class="bar-label">{i18n.t('ButtonBack')}</span>
		</button>

		<h2 id="paged-reader-title" class="reader-title">{title}</h2>

		<div class="bar-tools">
			<button
				class="bar-button"
				type="button"
				aria-label={i18n.t('LabelTheme')}
				onclick={() => (theme = theme === 'dark' ? 'light' : 'dark')}
			>
				<span aria-hidden="true">◐</span>
				<span class="bar-label">{i18n.t('LabelTheme')}</span>
			</button>
			<button
				class="bar-button"
				type="button"
				aria-label={fullscreen ? i18n.t('ExitFullscreen') : i18n.t('Fullscreen')}
				onclick={() => void toggleFullscreen()}
			>
				<span aria-hidden="true">{fullscreen ? '⤡' : '⤢'}</span>
				<span class="bar-label">
					{fullscreen ? i18n.t('ExitFullscreen') : i18n.t('Fullscreen')}
				</span>
			</button>
		</div>
	</header>

	<div class="reader-stage" bind:this={stage}>
		{#if hasError}
			<div class="reader-state" data-testid="book-reader-error">
				<ErrorState
					error={store.error ?? renderError}
					title={i18n.t('App.BookErrorTitle')}
					message={unsupported
						? i18n.t('App.BookUnsupportedFormat')
						: i18n.t('App.BookFileError')}
					headingLevel={2}
				/>
				<button
					class="state-button"
					type="button"
					data-testid="book-reader-error-back"
					onclick={close}
				>
					{i18n.t('ButtonBack')}
				</button>
			</div>
		{:else if loading}
			<div class="reader-state" data-testid="book-reader-loading">
				<Loading label={i18n.t('App.BookLoading')} variant="text" rows={4} />
			</div>
		{:else if format === 'pdf'}
			<div class="page-surface">
				<canvas
					class="pdf-canvas"
					data-testid="book-reader-page"
					bind:this={canvas}
				>
					{i18n.t('App.BookPage', [
						String(store.page + 1),
						String(store.pageCount)
					])}
				</canvas>
			</div>
		{:else if format === 'cbz'}
			<iframe
				class="reader-frame"
				data-testid="book-reader-page"
				title={`${title} — ${i18n.t('App.BookReader')}`}
				sandbox="allow-same-origin"
				srcdoc={comicDocument}
				bind:this={frame}
				onload={handleComicFrameLoad}
			></iframe>
		{/if}
	</div>

	{#if store.status === 'ready' && !hasError}
		<footer class="reader-bar footer">
			<button
				class="bar-button nav-button"
				type="button"
				aria-label={i18n.t('Previous')}
				onclick={() => store.previousPage()}
			>
				<span aria-hidden="true">←</span>
				<span class="bar-label">{i18n.t('Previous')}</span>
			</button>

			<p
				class="progress"
				data-testid="book-reader-progress"
				data-page={store.page}
				data-page-count={store.pageCount}
				aria-live="polite"
			>
				{i18n.t('App.BookPage', [String(store.page + 1), String(store.pageCount)])}
			</p>

			<div class="footer-tools" role="group" aria-label={i18n.t('App.BookZoom')}>
				<button
					class="bar-button"
					type="button"
					aria-label={i18n.t('App.BookZoomOut')}
					disabled={!store.canZoomOut}
					onclick={() => store.zoomOut()}
				>
					<span aria-hidden="true">−</span>
				</button>
				<button
					class="bar-button zoom-value"
					type="button"
					aria-label={i18n.t('App.BookZoomReset')}
					onclick={() => store.resetZoom()}
				>
					{Math.round(store.zoom * 100)} %
				</button>
				<button
					class="bar-button"
					type="button"
					aria-label={i18n.t('App.BookZoomIn')}
					disabled={!store.canZoomIn}
					onclick={() => store.zoomIn()}
				>
					<span aria-hidden="true">+</span>
				</button>
				{#if format === 'cbz'}
					<button
						class="bar-button"
						type="button"
						aria-label={store.direction === 'rtl'
							? i18n.t('App.BookReadingDirectionRtl')
							: i18n.t('App.BookReadingDirection')}
						onclick={() => store.toggleDirection()}
					>
						<span aria-hidden="true">⇄</span>
					</button>
				{/if}
			</div>

			<button
				class="bar-button nav-button"
				type="button"
				aria-label={i18n.t('Next')}
				onclick={() => store.nextPage()}
			>
				<span class="bar-label">{i18n.t('Next')}</span>
				<span aria-hidden="true">→</span>
			</button>
		</footer>
	{/if}
</div>

<style>
	.paged-reader {
		position: fixed;
		inset: 0;
		z-index: 1000;
		display: grid;
		grid-template-rows: auto minmax(0, 1fr) auto;
		width: 100%;
		height: 100%;
		background: var(--reader-ui-bg);
		color: var(--reader-ui-text);
	}

	.reader-bar {
		position: relative;
		z-index: 2;
		display: flex;
		align-items: center;
		gap: var(--space-8);
		min-height: var(--control-min);
		padding: var(--space-8) var(--space-12);
		padding-top: calc(var(--space-8) + var(--safe-area-top));
		padding-left: calc(var(--space-12) + var(--safe-area-left));
		padding-right: calc(var(--space-12) + var(--safe-area-right));
		border-bottom: 1px solid color-mix(in srgb, var(--reader-ui-text) 22%, transparent);
		background: var(--reader-ui-bg);
	}

	.footer {
		flex-wrap: wrap;
		justify-content: space-between;
		border-top: 1px solid color-mix(in srgb, var(--reader-ui-text) 22%, transparent);
		border-bottom: 0;
		padding-bottom: calc(var(--space-8) + var(--safe-area-bottom));
	}

	.reader-title {
		flex: 1;
		min-width: 0;
		margin: 0;
		overflow: hidden;
		font-size: var(--font-size-16);
		font-weight: var(--font-weight-bold);
		line-height: var(--line-height-tight);
		text-align: center;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.bar-tools {
		display: flex;
		align-items: center;
		gap: var(--space-4);
	}

	.bar-button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: var(--space-4);
		min-width: var(--control-min);
		min-height: var(--control-min);
		padding: var(--space-8) var(--space-12);
		border: 1px solid color-mix(in srgb, var(--reader-ui-text) 26%, transparent);
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--reader-ui-text);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-medium);
		cursor: pointer;
	}

	.bar-button:hover:not(:disabled) {
		background: color-mix(in srgb, var(--reader-ui-text) 10%, transparent);
	}

	.bar-button:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}

	.bar-button:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
	}

	.back {
		font-weight: var(--font-weight-bold);
	}

	.reader-stage {
		position: relative;
		display: flex;
		min-height: 0;
		background: var(--reader-ui-bg);
	}

	.page-surface {
		display: flex;
		align-items: center;
		justify-content: center;
		width: max-content;
		min-width: 100%;
		min-height: 100%;
		margin: auto;
		padding: var(--space-16);
		box-sizing: border-box;
	}

	.pdf-canvas {
		display: block;
		flex: none;
		max-width: none;
		background: var(--reader-ui-bg);
		box-shadow: var(--shadow-card);
	}

	.reader-frame {
		display: block;
		width: 100%;
		height: 100%;
		border: 0;
		background: var(--reader-ui-bg);
	}

	.reader-state {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: var(--space-16);
		width: 100%;
		max-width: 70ch;
		margin: 0 auto;
		padding: var(--space-32) var(--space-16);
	}

	.state-button {
		display: inline-flex;
		align-items: center;
		min-height: var(--control-min);
		padding: 0 var(--space-24);
		border: 1px solid color-mix(in srgb, var(--reader-ui-text) 30%, transparent);
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--reader-ui-text);
		font-weight: var(--font-weight-bold);
		cursor: pointer;
	}

	.state-button:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
	}

	.progress {
		display: flex;
		flex: 1;
		align-items: center;
		justify-content: center;
		min-width: 0;
		margin: 0;
		font-size: var(--font-size-12);
		font-variant-numeric: tabular-nums;
		text-align: center;
		white-space: nowrap;
	}

	.footer-tools {
		display: flex;
		align-items: center;
		gap: var(--space-4);
	}

	.zoom-value {
		min-width: 4.5rem;
		font-variant-numeric: tabular-nums;
	}

	@media (max-width: 639px) {
		.bar-label {
			position: absolute;
			width: 1px;
			height: 1px;
			overflow: hidden;
			clip-path: inset(50%);
			white-space: nowrap;
		}

		.bar-tools .bar-button {
			padding: var(--space-8);
			font-size: var(--font-size-12);
		}

		.reader-title {
			font-size: var(--font-size-14);
		}

		.footer {
			gap: var(--space-4);
		}

		.footer-tools {
			order: 3;
			width: 100%;
			justify-content: center;
			flex-wrap: wrap;
		}

		.progress {
			font-size: var(--font-size-12);
		}

		.page-surface {
			padding: var(--space-8);
		}
	}

	@media (min-width: 1920px) {
		.bar-button {
			min-height: var(--control-tv);
			font-size: var(--font-size-16);
		}

		.reader-title {
			font-size: var(--font-size-20);
		}
	}
</style>
