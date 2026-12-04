<script lang="ts">
	/**
	 * Page paroles (#48), route `#/lyrics?id=…`.
	 *
	 * Référence : `jellyfin-web@6d967b1`,
	 * `src/apps/legacy/controllers/lyrics.js` (+ `lyrics.html` et
	 * `styles/lyrics.scss`).
	 *
	 * Comportements repris :
	 * - quand une piste joue, ses paroles remplacent celles de l'ancienne piste
	 *   (`playbackstart` de la référence) ;
	 * - une ligne horodatée (`Start` en ticks) est active tant que la position de
	 *   lecture est passée ; la suivante prend le relais ;
	 * - un clic sur une ligne synchronisée déplace la lecture à son `Start` et
	 *   reprend si la session est en pause ;
	 * - l'autodéfilement s'arrête dès que l'utilisateur fait défiler la liste
	 *   (molette, tactile, flèches), et reprend au prochain clic sur une ligne.
	 *
	 * Adaptations assumées :
	 * - la page ne crée aucun média : elle lit la file du moteur audio global
	 *   (#38), qui survit aux navigations, et ne crée donc pas de second
	 *   `<audio>` ;
	 * - `prefers-reduced-motion` remplace le défilement fluide par un saut ;
	 * - sans lecture en cours, la page reste sur un état explicite (la référence
	 *   renvoie à l'accueil) ; l'identifiant `?id=` permet d'afficher les paroles
	 *   d'une piste sans session audio.
	 */
	import { untrack } from 'svelte';

	import {
		ApiRequestError,
		type JellyfinApiClient,
		type LyricDto
	} from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import { getAudioEngine } from '#lib/playback/audio-engine.svelte.js';
	import Empty from '#lib/ui/states/Empty.svelte';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import { resolveLyricsClient } from './client.js';
	import {
		isSynchronized,
		lineIndexAt,
		normalizeLyrics,
		type LyricLineView
	} from './model.js';

	let {
		itemId = null,
		client: clientProp = undefined
	}: {
		/** `?id=` de la route : piste demandée quand rien ne joue. */
		itemId?: string | null;
		client?: JellyfinApiClient | null;
	} = $props();

	type Status = 'loading' | 'ready' | 'empty' | 'error' | 'no-playback';

	const i18n = getI18nStore();
	const engine = getAudioEngine();
	const resolvedClient = untrack(() => resolveLyricsClient(clientProp));

	let status = $state<Status>('loading');
	let lines = $state.raw<LyricLineView[]>([]);
	let loadError = $state<unknown>(null);
	let scroller = $state<HTMLDivElement | null>(null);
	let autoScroll = $state(true);

	/** Premier positionnement instantané, comme `AutoScroll.Instant` de la référence. */
	let firstScroll = true;
	let requestToken = 0;

	/** Piste réellement jouée si la file en a une, sinon celle de l'URL. */
	const activeItemId = $derived(
		engine.queue.currentItemId ?? (itemId && itemId.length > 0 ? itemId : null)
	);
	const positionTicks = $derived(engine.queue.positionTicks);
	const synchronized = $derived(isSynchronized(lines));
	const activeIndex = $derived(synchronized ? lineIndexAt(positionTicks, lines) : -1);

	function prefersReducedMotion(): boolean {
		return (
			typeof window !== 'undefined' &&
			typeof window.matchMedia === 'function' &&
			window.matchMedia('(prefers-reduced-motion: reduce)').matches
		);
	}

	async function load(target: string): Promise<void> {
		const token = (requestToken += 1);
		status = 'loading';
		loadError = null;

		if (!resolvedClient) {
			loadError = new Error('client');
			status = 'error';
			return;
		}

		try {
			const dto: LyricDto = await resolvedClient.getLyrics(target);
			if (token !== requestToken) return;

			const normalized = normalizeLyrics(dto);
			if (normalized.length === 0) {
				lines = [];
				status = 'empty';
				return;
			}

			lines = normalized;
			firstScroll = true;
			autoScroll = true;
			status = 'ready';
		} catch (caught) {
			if (token !== requestToken) return;

			// La référence transforme toute absence de paroles en message : un
			// 404 est un état vide, une vraie panne reste une erreur réessayable.
			if (caught instanceof ApiRequestError && caught.kind === 'notFound') {
				lines = [];
				status = 'empty';
				return;
			}

			loadError = caught;
			status = 'error';
		}
	}

	// Recharge quand la piste change (playbackstart de la référence).
	$effect(() => {
		const target = activeItemId;

		if (!target) {
			requestToken += 1;
			lines = [];
			status = 'no-playback';
			return;
		}

		void load(target);
	});

	// Suit la ligne active et la recentre dans la liste.
	$effect(() => {
		const index = activeIndex;
		const container = scroller;

		if (!autoScroll || index < 0 || !container) return;

		const target = container.querySelector<HTMLElement>(`[data-line-index="${index}"]`);
		if (!target) return;

		const top =
			target.offsetTop + target.offsetHeight / 2 - container.clientHeight / 2;
		container.scrollTo({
			top: Math.max(0, top),
			behavior: firstScroll || prefersReducedMotion() ? 'auto' : 'smooth'
		});
		firstScroll = false;
	});

	function suspendAutoScroll(): void {
		autoScroll = false;
	}

	function handleKeydown(event: KeyboardEvent): void {
		if (event.key === 'ArrowUp' || event.key === 'ArrowDown') autoScroll = false;
	}

	function seekTo(line: LyricLineView): void {
		if (line.startTicks === null) return;

		// Un clic sur une ligne rend la main à l'autodéfilement, comme la référence.
		autoScroll = true;
		firstScroll = false;
		engine.seek(line.startTicks);
		if (engine.status === 'paused') engine.play();
	}

	function retry(): void {
		const target = activeItemId;
		if (target) void load(target);
	}
</script>

<!-- Comme la référence, l'intention de défilement est détectée au niveau du
     document : molette, tactile et flèches suspendent l'autodéfilement. -->
<svelte:window
	onwheel={suspendAutoScroll}
	ontouchmove={suspendAutoScroll}
	onkeydown={handleKeydown}
/>

<section
	class="lyrics-page"
	data-testid="lyrics-page"
	data-synced={synchronized ? 'true' : 'false'}
	aria-labelledby="lyrics-heading"
>
	<!-- La référence n'affiche ni titre ni pochette sur cette page : le titre
	     reste présent pour le nom accessible de la section, sans être visible. -->
	<h1 class="visually-hidden" id="lyrics-heading">{i18n.t('Lyrics')}</h1>

	{#if status === 'loading'}
		<Loading label={i18n.t('App.Loading')} rows={6} />
	{:else if status === 'no-playback'}
		<Empty
			headingLevel={2}
			title={i18n.t('App.LyricsNoPlayback')}
			description={i18n.t('App.LyricsNoPlaybackHelp')}
			actionLabel={i18n.t('App.Music')}
			actionHref="#/music"
		/>
	{:else if status === 'empty'}
		<Empty headingLevel={2} title={i18n.t('HeaderNoLyrics')} />
	{:else if status === 'error'}
		<ErrorState
			headingLevel={2}
			error={loadError}
			message={i18n.t('App.LyricsLoadError')}
			onRetry={retry}
		/>
	{:else if synchronized}
		<!-- Région défilable : `tabindex` la rend atteignable au clavier (WCAG 2.1.1).
		     Le nom accessible vient de la section qui porte le titre. -->
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div
			class="lyrics-scroll"
			bind:this={scroller}
			tabindex="0"
			dir="auto"
			data-testid="lyrics-scroll"
		>
			<ol class="lyrics-list">
				{#each lines as line, index (index)}
					<li class="lyrics-item">
						<button
							type="button"
							class="lyrics-line"
							class:past={index < activeIndex}
							class:future={index > activeIndex}
							class:current={index === activeIndex}
							aria-current={index === activeIndex ? 'true' : undefined}
							data-line-index={index}
							data-lyrictime={line.startTicks}
							onclick={() => seekTo(line)}
						>
							{line.text.length > 0 ? line.text : '\u00a0'}
						</button>
					</li>
				{/each}
			</ol>
		</div>
	{:else}
		<!-- Même accès clavier que la liste synchronisée, sans ligne interactive. -->
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div
			class="lyrics-scroll lyrics-scroll-plain"
			tabindex="0"
			dir="auto"
			data-testid="lyrics-scroll"
		>
			{#each lines as line, index (index)}
				<p class="lyrics-paragraph">{line.text.length > 0 ? line.text : '\u00a0'}</p>
			{/each}
		</div>
	{/if}
</section>

<style>
	.lyrics-page {
		display: flex;
		flex-direction: column;
		width: 100%;
		max-width: 720px;
		min-width: 0;
		margin: 0 auto;
		/* La référence laisse respirer le haut de page (`padding-top: 4.2em`). */
		padding: var(--space-32) var(--space-16) var(--space-16);
	}

	.lyrics-scroll {
		position: relative;
		max-height: clamp(240px, 60vh, 640px);
		overflow-y: auto;
		overflow-x: hidden;
		padding: var(--space-8) 0;
		border-radius: var(--radius-md);
		scrollbar-gutter: stable;
	}

	.lyrics-scroll:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
	}

	.lyrics-list {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.lyrics-item {
		margin: 0;
	}

	.lyrics-line {
		display: block;
		width: 100%;
		min-height: var(--control-min);
		padding: var(--space-8) 0;
		border: 1px solid transparent;
		border-radius: var(--radius-sm);
		background: none;
		color: var(--color-text);
		font: inherit;
		font-size: var(--font-size-20);
		line-height: var(--line-height-body);
		text-align: left;
		overflow-wrap: anywhere;
		cursor: pointer;
		transition:
			opacity var(--transition-fast),
			color var(--transition-fast);
	}

	/* 0,3 tombait sous AA (axe : color-contrast sérieux sur les lignes à venir).
	   0,6 garde la hiérarchie visuelle et dépasse 4,5:1 sur le fond du lecteur. */
	.lyrics-line.future {
		opacity: 0.6;
	}

	.lyrics-line.past {
		opacity: 0.7;
	}

	.lyrics-line.current {
		opacity: 1;
		color: var(--color-accent-text);
		font-weight: var(--font-weight-bold);
	}

	.lyrics-line:hover {
		background: var(--color-surface);
	}

	.lyrics-line:focus-visible {
		outline: 2px solid var(--color-focus);
		/* Le contour reste dans la largeur de la liste (pas de coupe par overflow). */
		outline-offset: -2px;
	}

	.lyrics-scroll-plain {
		padding: var(--space-8) 0;
	}

	.lyrics-paragraph {
		max-width: 75ch;
		margin: 0 0 var(--space-16);
		font-size: var(--font-size-20);
		line-height: var(--line-height-body);
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}

	.lyrics-paragraph:last-child {
		margin-bottom: 0;
	}

	@media (min-width: 640px) {
		.lyrics-page {
			padding: var(--space-48) var(--space-24) var(--space-24);
		}

		.lyrics-line,
		.lyrics-paragraph {
			font-size: var(--font-size-24);
		}
	}

	@media (min-width: 1920px) {
		.lyrics-page {
			padding: var(--space-64) var(--space-32) var(--space-32);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.lyrics-line {
			transition: none;
		}
	}
</style>
