<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';

	import type { JellyfinApiClient } from '#lib/api/index.js';
	import { defaultStorage, type StorageLike } from '#lib/connection/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import { trapTabKey } from '#lib/layout/focus-trap.js';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import { buildChapterDocument } from './document.js';
	import { EpubBook } from './epub.js';
	import { BookReaderStore, type ReaderTocItem } from './reader.svelte.js';

	let {
		itemId,
		title,
		client,
		storage = undefined,
		initialPercentage = null,
		onClose
	}: {
		itemId: string;
		title: string;
		client: JellyfinApiClient | null;
		storage?: StorageLike | null;
		initialPercentage?: number | null;
		onClose: () => void;
	} = $props();

	const i18n = getI18nStore();
	const FONT_SIZES = [14, 16, 18, 20, 22, 26, 30] as const;
	const DEFAULT_FONT_INDEX = 2;
	const CLOSE_GLYPH = '\u00d7';

	const store = untrack(
		() =>
			new BookReaderStore({
				itemId,
				storage: storage === undefined ? defaultStorage() : storage,
				initialPercentage,
				loadBook: async () => {
					if (!client) throw new Error('Client Jellyfin indisponible.');
					return EpubBook.open(await client.getBookFile(itemId));
				}
			})
	);

	let overlay = $state<HTMLDivElement | null>(null);
	let frame = $state<HTMLIFrameElement | null>(null);
	let tocButton = $state<HTMLButtonElement | null>(null);
	let tocClose = $state<HTMLButtonElement | null>(null);
	let tocOpen = $state(false);
	let theme = $state<'dark' | 'light'>(initialTheme());
	let fontIndex = $state(DEFAULT_FONT_INDEX);
	let fullscreen = $state(false);
	let measureFrame = 0;

	const fontSize = $derived(FONT_SIZES[fontIndex] ?? FONT_SIZES[DEFAULT_FONT_INDEX]);
	const colors = $derived.by(() => readerPalette(theme));
	const documentHtml = $derived.by(() => {
		const html = store.chapterHtml;
		if (html === null) return '';
		const palette = colors;

		return buildChapterDocument({
			title,
			language: store.book?.metadata?.language ?? null,
			direction: store.book?.metadata?.direction ?? 'ltr',
			html,
			css: store.chapterCss,
			background: palette.background,
			color: palette.color,
			colorScheme: palette.colorScheme,
			fontSize
		});
	});

	const tocRows = $derived(flattenToc(store.toc));
	const chapterLabel = $derived(store.currentChapter?.label ?? '');
	const hasError = $derived(store.status === 'error' || store.chapterStatus === 'error');
	const loading = $derived(store.status !== 'ready' || store.chapterStatus === 'loading');

	function initialTheme(): 'dark' | 'light' {
		if (typeof document === 'undefined') return 'dark';
		const id = document.documentElement.dataset.theme ?? '';
		return id === 'light' || id.includes('latte') ? 'light' : 'dark';
	}

	function readerPalette(mode: 'dark' | 'light'): {
		background: string;
		color: string;
		colorScheme: 'light' | 'dark';
	} {
		if (typeof window === 'undefined') {
			return { background: '', color: '', colorScheme: mode };
		}

		const styles = getComputedStyle(document.documentElement);
		if (mode === 'light') {
			return {
				background: styles.getPropertyValue('--reader-light-bg').trim(),
				color: styles.getPropertyValue('--reader-light-text').trim(),
				colorScheme: 'light'
			};
		}

		return {
			background: styles.getPropertyValue('--color-bg').trim(),
			color: styles.getPropertyValue('--color-text').trim(),
			colorScheme: 'dark'
		};
	}

	interface TocRow {
		readonly label: string;
		readonly chapterIndex: number;
		readonly depth: number;
	}

	function flattenToc(
		items: readonly ReaderTocItem[],
		depth = 0,
		rows: TocRow[] = []
	): TocRow[] {
		for (const item of items) {
			rows.push({ label: item.label, chapterIndex: item.chapterIndex, depth });
			flattenToc(item.children, depth + 1, rows);
		}
		return rows;
	}

	function scheduleMeasure(): void {
		if (typeof window === 'undefined') return;
		if (measureFrame) window.cancelAnimationFrame(measureFrame);
		measureFrame = window.requestAnimationFrame(() => {
			measureFrame = 0;
			measure();
		});
	}

	function measure(): void {
		const element = frame;
		const doc = element?.contentDocument;
		if (!element || !doc) return;

		const html = doc.documentElement;
		// Pendant la navigation `srcdoc`, `documentElement` peut être null le temps
		// que le nouveau document soit créé.
		if (!html) return;
		const width = html.clientWidth || element.clientWidth;
		if (width <= 0) return;

		const scrollWidth = Math.max(html.scrollWidth, doc.body?.scrollWidth ?? 0, width);
		const count = Math.max(1, Math.ceil((scrollWidth - 1) / width));
		store.setPageCount(count);
		scrollToPage(store.page);
	}

	function scrollToPage(page: number): void {
		const html = frame?.contentDocument?.documentElement;
		if (!html) return;

		const width = html.clientWidth;
		html.scrollLeft = Math.max(0, page) * width;
	}

	function handleFrameLoad(): void {
		const doc = frame?.contentDocument;
		if (!doc) return;

		doc.addEventListener('keydown', (event) => handleKey(event as KeyboardEvent));
		for (const image of Array.from(doc.images)) {
			image.addEventListener('load', scheduleMeasure, { once: true });
		}
		doc.fonts?.ready.then(scheduleMeasure).catch(() => undefined);

		// Deux frames : la mise en colonnes n'est complète qu'après le premier layout.
		window.requestAnimationFrame(() => window.requestAnimationFrame(measure));
	}

	function handleKey(event: KeyboardEvent): void {
		if (event.key === 'Tab') {
			trapTabKey(overlay, event);
			return;
		}

		if (event.ctrlKey || event.altKey || event.metaKey) return;

		switch (event.key) {
			case 'Escape':
				event.preventDefault();
				if (tocOpen) closeToc();
				else close();
				break;
			case 'ArrowRight':
			case 'PageDown':
			case 'KeyL':
				event.preventDefault();
				void store.nextPage();
				break;
			case 'ArrowLeft':
			case 'PageUp':
			case 'KeyJ':
				event.preventDefault();
				void store.previousPage();
				break;
			default:
				break;
		}
	}

	async function openToc(): Promise<void> {
		tocOpen = true;
		await tick();
		tocClose?.focus();
	}

	function closeToc(): void {
		if (!tocOpen) return;
		tocOpen = false;
		tocButton?.focus();
	}

	async function selectChapter(index: number): Promise<void> {
		if (index < 0) return;
		closeToc();
		await store.goToChapter(index);
	}

	function changeFont(delta: number): void {
		const next = Math.min(FONT_SIZES.length - 1, Math.max(0, fontIndex + delta));
		if (next !== fontIndex) fontIndex = next;
	}

	async function toggleFullscreen(): Promise<void> {
		try {
			if (document.fullscreenElement) await document.exitFullscreen();
			else await overlay?.requestFullscreen();
		} catch {
			// Un navigateur peut refuser le plein écran (iframe, permissions) :
			// le lecteur reste utilisable dans la fenêtre courante.
		}
	}

	function close(): void {
		store.save();
		store.destroy();
		onClose();
	}

	// Le remplacement de `srcdoc` reconstruit le document : on remet la page
	// courante une fois le nouveau frame chargé, et à chaque changement de page.
	$effect(() => {
		const page = store.page;
		const count = store.pageCount;
		if (frame && page >= 0 && count > 0) scrollToPage(page);
	});

	onMount(() => {
		const previousFocus = document.activeElement as HTMLElement | null;
		const previousOverflow = document.body.style.overflow;
		document.body.style.overflow = 'hidden';

		const onFullscreenChange = (): void => {
			fullscreen = document.fullscreenElement === overlay;
		};

		const onResize = (): void => scheduleMeasure();
		const Observer = window.ResizeObserver;
		const resizeObserver =
			typeof Observer === 'function' && overlay ? new Observer(onResize) : null;
		if (overlay) resizeObserver?.observe(overlay);

		window.addEventListener('keydown', handleKey);
		document.addEventListener('fullscreenchange', onFullscreenChange);
		window.addEventListener('resize', onResize);

		void store.load().then(async () => {
			await tick();
			overlay?.querySelector<HTMLButtonElement>('[data-reader-focus]')?.focus();
		});

		return () => {
			store.save();
			store.destroy();
			document.body.style.overflow = previousOverflow;
			resizeObserver?.disconnect();
			window.removeEventListener('keydown', handleKey);
			window.removeEventListener('resize', onResize);
			document.removeEventListener('fullscreenchange', onFullscreenChange);
			if (document.fullscreenElement === overlay) void document.exitFullscreen();
			if (measureFrame) window.cancelAnimationFrame(measureFrame);
			previousFocus?.focus();
		};
	});
</script>

<div
	class="book-reader"
	class:toc-visible={tocOpen}
	class:light={theme === 'light'}
	data-testid="book-reader"
	role="dialog"
	aria-modal="true"
	aria-labelledby="book-reader-title"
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

		<h2 id="book-reader-title" class="reader-title">{title}</h2>

		{#if store.status === 'ready' && store.book && !hasError}
			<button
				class="bar-button"
				type="button"
				bind:this={tocButton}
				aria-expanded={tocOpen}
				aria-controls="book-reader-toc"
				onclick={() => (tocOpen ? closeToc() : void openToc())}
			>
				{i18n.t('TableOfContents')}
			</button>
		{/if}
	</header>

	<div class="reader-stage">
		{#if hasError}
			<div class="reader-state" data-testid="book-reader-error">
				<ErrorState
					error={store.chapterError ?? store.error}
					title={i18n.t('App.BookErrorTitle')}
					message={i18n.t('App.BookErrorHelp')}
					headingLevel={2}
					onRetry={store.book ? () => store.retryChapter() : undefined}
				/>
				<button class="state-button" type="button" data-testid="book-reader-error-back" onclick={close}>
					{i18n.t('ButtonBack')}
				</button>
			</div>
		{:else if loading || documentHtml === ''}
			<div class="reader-state" data-testid="book-reader-loading">
				<Loading label={i18n.t('App.BookLoading')} variant="text" rows={4} />
			</div>
		{:else}
			<iframe
				class="reader-frame"
				data-testid="book-reader-page"
				title={`${title} — ${i18n.t('App.BookReader')}`}
				sandbox="allow-same-origin"
				srcdoc={documentHtml}
				bind:this={frame}
				onload={handleFrameLoad}
			></iframe>
		{/if}

		{#if tocOpen}
			<aside
				id="book-reader-toc"
				class="toc-panel"
				data-testid="book-reader-toc"
				aria-labelledby="book-reader-toc-title"
			>
				<div class="toc-head">
					<h2 id="book-reader-toc-title">{i18n.t('TableOfContents')}</h2>
					<button
						class="bar-button"
						type="button"
						bind:this={tocClose}
						onclick={closeToc}
						aria-label={i18n.t('ButtonClose')}
					>
						<span aria-hidden="true">{CLOSE_GLYPH}</span>
					</button>
				</div>
				<nav class="toc-nav" aria-label={i18n.t('TableOfContents')}>
					<ul class="toc-list">
						{#each tocRows as row, index (index)}
							<li class="toc-item" style:--toc-depth={row.depth}>
								<button
									class="toc-link"
									type="button"
									disabled={row.chapterIndex < 0}
									aria-current={row.chapterIndex === store.chapterIndex ? 'page' : undefined}
									onclick={() => void selectChapter(row.chapterIndex)}
								>
									{row.label}
								</button>
							</li>
						{/each}
					</ul>
				</nav>
			</aside>
		{/if}
	</div>

	{#if store.status === 'ready' && !hasError}
		<footer class="reader-bar footer">
		<button
			class="bar-button nav-button"
			type="button"
			aria-label={i18n.t('Previous')}
			onclick={() => void store.previousPage()}
		>
			<span aria-hidden="true">←</span>
			<span class="bar-label">{i18n.t('Previous')}</span>
		</button>

		<p
			class="progress"
			data-testid="book-reader-progress"
			data-chapter-index={store.chapterIndex}
			data-page={store.page}
			data-page-count={store.pageCount}
			aria-live="polite"
		>
			<span class="progress-chapter">{chapterLabel}</span>
			<span class="progress-page">
				{i18n.t('App.BookPage', [String(store.page + 1), String(store.pageCount)])}
			</span>
		</p>

		<div class="footer-tools" role="group" aria-label={i18n.t('App.BookReader')}>
			<button
				class="bar-button"
				type="button"
				aria-label={i18n.t('Smaller')}
				disabled={fontIndex === 0}
				onclick={() => changeFont(-1)}
			>
				<span aria-hidden="true">−</span>
			</button>
			<button
				class="bar-button"
				type="button"
				aria-label={i18n.t('Larger')}
				disabled={fontIndex === FONT_SIZES.length - 1}
				onclick={() => changeFont(1)}
			>
				<span aria-hidden="true">+</span>
			</button>
			<button
				class="bar-button"
				type="button"
				aria-label={i18n.t('LabelTheme')}
				onclick={() => (theme = theme === 'dark' ? 'light' : 'dark')}
			>
				{i18n.t('LabelTheme')}
			</button>
			<button
				class="bar-button"
				type="button"
				aria-label={fullscreen ? i18n.t('ExitFullscreen') : i18n.t('Fullscreen')}
				onclick={() => void toggleFullscreen()}
			>
				{fullscreen ? i18n.t('ExitFullscreen') : i18n.t('Fullscreen')}
			</button>
		</div>

		<button
			class="bar-button nav-button"
			type="button"
			aria-label={i18n.t('Next')}
			onclick={() => void store.nextPage()}
		>
			<span class="bar-label">{i18n.t('Next')}</span>
			<span aria-hidden="true">→</span>
		</button>
		</footer>
	{/if}
</div>

<style>
	.book-reader {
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
		min-height: 0;
		background: var(--reader-ui-bg);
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
		flex-wrap: wrap;
		align-items: center;
		justify-content: center;
		gap: var(--space-4) var(--space-8);
		min-width: 0;
		margin: 0;
		font-size: var(--font-size-12);
		font-variant-numeric: tabular-nums;
		text-align: center;
	}

	.progress-chapter {
		overflow: hidden;
		max-width: 100%;
		font-weight: var(--font-weight-medium);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.progress-page {
		color: color-mix(in srgb, var(--reader-ui-text) 74%, transparent);
		white-space: nowrap;
	}

	.footer-tools {
		display: flex;
		align-items: center;
		gap: var(--space-4);
	}

	.toc-panel {
		position: absolute;
		inset: 0 auto 0 0;
		z-index: 3;
		display: flex;
		flex-direction: column;
		width: min(360px, 100%);
		height: 100%;
		border-right: 1px solid color-mix(in srgb, var(--reader-ui-text) 22%, transparent);
		background: var(--reader-ui-bg);
		box-shadow: var(--shadow-card);
	}

	.toc-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-8);
		padding: var(--space-12);
		border-bottom: 1px solid color-mix(in srgb, var(--reader-ui-text) 18%, transparent);
	}

	.toc-head h2 {
		margin: 0;
		font-size: var(--font-size-20);
		line-height: var(--line-height-tight);
	}

	.toc-nav {
		flex: 1;
		overflow-y: auto;
		padding: var(--space-8) 0 calc(var(--space-16) + var(--safe-area-bottom));
	}

	.toc-list {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.toc-link {
		display: block;
		width: 100%;
		min-height: var(--control-min);
		padding: var(--space-8) var(--space-12);
		padding-left: calc(var(--space-12) + var(--toc-depth) * var(--space-16));
		border: 0;
		background: transparent;
		color: var(--reader-ui-text);
		font-family: var(--font-sans);
		font-size: var(--font-size-14);
		line-height: var(--line-height-tight);
		text-align: left;
		cursor: pointer;
	}

	.toc-link:hover:not(:disabled) {
		background: color-mix(in srgb, var(--reader-ui-text) 10%, transparent);
	}

	.toc-link[aria-current='page'] {
		font-weight: var(--font-weight-bold);
		background: color-mix(in srgb, var(--reader-ui-text) 14%, transparent);
	}

	.toc-link:disabled {
		opacity: 0.5;
		cursor: default;
	}

	.toc-link:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: -2px;
	}

	@media (max-width: 639px) {
		.toc-panel {
			width: 100%;
			border-right: 0;
		}

		.bar-label {
			position: absolute;
			width: 1px;
			height: 1px;
			overflow: hidden;
			clip-path: inset(50%);
			white-space: nowrap;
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
		}

		.progress {
			justify-content: flex-start;
			text-align: left;
		}

		.progress-chapter {
			width: 100%;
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
