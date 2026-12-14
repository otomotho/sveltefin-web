<script lang="ts">
	import { onMount, tick, untrack, type Snippet } from 'svelte';

	import { normalizeHash } from '#lib/router/normalize.js';
	import { resolveLocation } from '#lib/router/match.js';
	import { getConnectionStore, type ConnectionStore } from '#lib/session/connection.svelte.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import { NetworkStatus } from '#lib/ui/states/network.svelte.js';
	import OfflineBanner from '#lib/ui/states/OfflineBanner.svelte';
	import { ServiceWorkerUpdates } from '#lib/ui/states/service-worker.svelte.js';
	import UpdateBanner from '#lib/ui/states/UpdateBanner.svelte';
	import { getAudioEngine } from '#lib/playback/audio-engine.svelte.js';
	import { isNowPlayingVisible } from '#lib/playback/now-playing.js';
	import NowPlayingBar from '#lib/playback/NowPlayingBar.svelte';
	import { getInputService, type InputActionEvent } from '#lib/input/index.js';

	import AppDrawer from './AppDrawer.svelte';
	import AppHeader from './AppHeader.svelte';
	import { appliesTelevisionStyling, type LayoutMode } from './detect.js';
	import { LayoutObserver } from './layout.svelte.js';
	import { layoutMode } from './mode.svelte.js';
	import { focusFirstInViewport, moveFocusSpatially } from './spatial-nav.js';

	let {
		children,
		layout,
		connection = getConnectionStore(),
		basePath = '/'
	}: {
		children: Snippet;
		layout?: LayoutMode;
		connection?: ConnectionStore;
		/** Base de montage (`$app/paths.base`) pour l'URL absolue du service worker. */
		basePath?: string;
	} = $props();

	const i18n = getI18nStore();
	const observer = new LayoutObserver();
	const mode = $derived(layout ?? observer.mode);
	// Le mode TV pilote la navigation ; l'échelle/anneau TV n'arrivent qu'avec un
	// vrai signal TV (UA, forçage, prop explicite), pas sur un simple 1920 px.
	const televisionStyling = $derived(
		appliesTelevisionStyling(mode, observer.userAgent, observer.override, layout === 'tv')
	);
	const network = new NetworkStatus();
	const updates = new ServiceWorkerUpdates({ baseUrl: untrack(() => basePath) });
	const production = Boolean(
		(import.meta as ImportMeta & { env?: { PROD?: boolean } }).env?.PROD
	);

	let activePath = $state(readPath());
	// Écran autonome de la référence (`standalonePage`) : ni bandeau, ni tiroir.
	// Le drapeau vit dans le registre des écrans (`screens.ts`), pas dans le shell.
	let standalone = $state(readStandalone());
	let drawerOpen = $state(false);
	let trigger = $state<HTMLButtonElement | null>(null);

	const audioEngine = getAudioEngine();
	// La barre #49 est globale ; un écran autonome (lecteur vidéo) la masque, et
	// elle n'apparaît qu'avec une session audio réelle (pas de reprise au reload).
	const nowPlayingVisible = $derived(
		!standalone && isNowPlayingVisible(audioEngine.status, audioEngine.queue.currentItemId)
	);

	function readPath(): string {
		return typeof window === 'undefined' ? '' : normalizeHash(window.location.hash).path;
	}

	function readStandalone(): boolean {
		if (typeof window === 'undefined') return false;
		return resolveLocation(window.location.hash).route?.standalone === true;
	}

	// Un seul mode fait foi : `layout-tv` (détection) et `layout-tv-styled` (échelle
	// réellement appliquée) servent le CSS ; le store sert l'OSD hors du shell.
	$effect(() => {
		if (typeof document === 'undefined') return;

		const current = mode;
		const root = document.documentElement;
		for (const name of ['mobile', 'desktop', 'tv'] as const) {
			root.classList.toggle(`layout-${name}`, name === current);
		}
		root.classList.toggle('layout-tv-styled', televisionStyling);
		layoutMode.set(current, televisionStyling);

		return () => {
			root.classList.remove('layout-mobile', 'layout-desktop', 'layout-tv', 'layout-tv-styled');
		};
	});

	/**
	 * Flèches et Retour en mode TV. Le lecteur a la priorité (portée `player`) ;
	 * ici on ne traite que la page. Hors TV, tout rend la main au natif : aucune
	 * régression desktop/mobile.
	 */
	function onTvInput(event: InputActionEvent): boolean {
		if (!televisionStyling) return false;

		switch (event.action) {
			case 'up':
			case 'down':
			case 'left':
			case 'right':
				return moveFocusSpatially(event.action);
			case 'back': {
				// Un dialogue modal gère Échap lui-même (préventDefault en amont).
				if (document.querySelector('[role="dialog"][aria-modal="true"]')) return false;
				const path = readPath();
				if (!path || path === 'home') return false;
				window.history.back();
				return true;
			}
			default:
				return false;
		}
	}

	/**
	 * En TV, après une navigation, `<main>` reçoit le focus (Router) mais n'a pas
	 * d'anneau : on entre directement dans le contenu pour que le focus soit
	 * visible dès l'arrivée. On ne vole jamais un focus posé par l'écran.
	 */
	function focusTvContent(attempt = 0): void {
		if (!televisionStyling || typeof document === 'undefined') return;

		const active = document.activeElement;
		const onShell =
			!active || active === document.body || active === document.documentElement ||
			active.id === 'main-content';
		if (!onShell) return;

		const main = document.getElementById('main-content');
		if (main && focusFirstInViewport(main)) {
			// `ScrollRestore` peut replacer le scroll de l’écran quelques frames
			// après le focus : on garde la cible visible sans voler le focus.
			keepFocusedVisible(
				document.activeElement instanceof HTMLElement ? document.activeElement : null
			);
			return;
		}
		// Les écrans sont chargés à la demande : on retente tant que le focus est
		// resté sur le shell, sans jamais voler un focus posé par l’utilisateur.
		if (attempt < 20) setTimeout(() => focusTvContent(attempt + 1), 100);
	}

	function keepFocusedVisible(element: HTMLElement | null, attempt = 0): void {
		if (!element || attempt > 15) return;
		if (document.activeElement !== element) return;

		const box = element.getBoundingClientRect();
		if (box.top < 0 || box.bottom > window.innerHeight) {
			element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
		}
		setTimeout(() => keepFocusedVisible(element, attempt + 1), 100);
	}

	onMount(() => {
		const stopObserver = observer.start();
		const stopNetwork = network.start();
		const stopInput = getInputService().register('route', onTvInput);
		if (production) void updates.start();

		const onHashChange = (): void => {
			activePath = readPath();
			standalone = readStandalone();
			if (televisionStyling) requestAnimationFrame(() => focusTvContent());
		};
		window.addEventListener('hashchange', onHashChange);
		// Le retour arrière (popstate) ne passe pas toujours par `hashchange`.
		window.addEventListener('popstate', onHashChange);

		return () => {
			stopObserver();
			stopNetwork();
			stopInput();
			window.removeEventListener('hashchange', onHashChange);
			window.removeEventListener('popstate', onHashChange);
		};
	});

	function openDrawer(): void {
		drawerOpen = true;
	}

	async function closeDrawer(): Promise<void> {
		if (!drawerOpen) return;
		drawerOpen = false;
		await tick();
		trigger?.focus();
	}
</script>

<a
	class="skip-link"
	href="#main-content"
	onclick={(event) => {
		event.preventDefault();
		document.getElementById('main-content')?.focus();
	}}
>
	{i18n.t('App.SkipToContent')}
</a>

<div
	class="shell"
	data-layout={mode}
	data-standalone={standalone}
	data-now-playing={nowPlayingVisible}
>
	<div class="ambient" aria-hidden="true"></div>

	{#if !standalone}
		<AppHeader
			bind:trigger
			{mode}
			{activePath}
			{connection}
			{drawerOpen}
			onOpenDrawer={openDrawer}
		/>
	{/if}

	<OfflineBanner online={network.online} />
	<UpdateBanner
		available={updates.status === 'available'}
		onUpdate={() => updates.apply()}
		onDismiss={() => updates.dismiss()}
	/>

	{#if !standalone && mode === 'mobile'}
		<AppDrawer open={drawerOpen} onClose={closeDrawer} {activePath} {connection} />
	{/if}

	<main id="main-content" class="main" tabindex="-1">
		{@render children()}
	</main>

	{#if nowPlayingVisible}
		<NowPlayingBar {mode} />
	{/if}
</div>

<style>
	.shell {
		position: relative;
		isolation: isolate;
		display: flex;
		flex-direction: column;
		min-height: 100vh;
		min-height: 100dvh;
		/* Consommé par les pages plein écran (lecteur vidéo #37, file #45). */
		--app-header-offset: var(--header-height);
	}

	.ambient {
		position: fixed;
		inset: -10%;
		z-index: -1;
		pointer-events: none;
		background:
			radial-gradient(
				40% 38% at 12% 8%,
				color-mix(in srgb, var(--sf-aurora-coral) 16%, transparent),
				transparent 70%
			),
			radial-gradient(
				42% 40% at 88% 4%,
				color-mix(in srgb, var(--sf-aurora-violet) 18%, transparent),
				transparent 72%
			),
			radial-gradient(
				50% 42% at 50% 100%,
				color-mix(in srgb, var(--sf-aurora-indigo) 12%, transparent),
				transparent 75%
			);
		opacity: 0.75;
		animation: sf-breathe 22s var(--sf-ease-out) infinite alternate;
	}

	@media (prefers-reduced-transparency: reduce) {
		.ambient {
			display: none;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.ambient {
			animation: none;
		}
	}

	.shell[data-standalone='true'] {
		--app-header-offset: 0px;
	}

	/*
	 * La barre #49 est fixée en bas et recouvre volontairement le contenu
	 * (`data-overlay`). Elle publie sa hauteur réelle dans
	 * `--now-playing-bar-height` (ResizeObserver) ; le shell réserve exactement
	 * cette hauteur, y compris quand la barre mobile est dépliée.
	 */
	.shell[data-now-playing='true'] {
		padding-bottom: var(--now-playing-bar-height, 0px);
	}

	.main {
		position: relative;
		z-index: 1;
		display: flex;
		flex: 1;
		flex-direction: column;
		width: 100%;
		min-width: 0;
	}

	.main:focus {
		outline: none;
	}

	.skip-link {
		position: fixed;
		top: var(--space-8);
		left: var(--space-8);
		z-index: 200;
		padding: var(--space-12) var(--space-16);
		border-radius: var(--radius-sm);
		background: var(--color-surface-raised);
		color: var(--color-text);
		font-weight: var(--font-weight-bold);
		transform: translateY(-200%);
		transition: transform var(--transition-fast);
	}

	.skip-link:focus {
		transform: translateY(0);
	}
</style>
