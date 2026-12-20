<script lang="ts">
	import { onMount, tick, untrack, type Snippet } from 'svelte';

	import { normalizeHash } from '#lib/router/normalize.js';
	import { resolveLocation } from '#lib/router/match.js';
	import { getConnectionStore, type ConnectionStore } from '#lib/session/connection.svelte.js';
	import { getSessionStore } from '#lib/session/session.svelte.js';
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
	import NavLinks from './NavLinks.svelte';
	import ThemeToggle from './ThemeToggle.svelte';
	import UserArea from './UserArea.svelte';
	import { appliesTelevisionStyling, type LayoutMode } from './detect.js';
	import { LayoutObserver } from './layout.svelte.js';
	import { layoutMode } from './mode.svelte.js';
	import { NavStore } from './nav-store.svelte.js';
	import { focusFirstInViewport, moveFocusSpatially } from './spatial-nav.js';

	// Marque invariante (jamais traduite), identique à l'en-tête.
	const BRAND_NAME = 'Sveltefin';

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
	const session = getSessionStore();
	const navStore = new NavStore();
	const navItems = $derived(navStore.items);
	const observer = new LayoutObserver();
	const mode = $derived(layout ?? observer.mode);
	// Le mode TV pilote la navigation ; l'échelle/anneau TV n'arrivent qu'avec un
	// vrai signal TV (UA, forçage, prop explicite), pas sur un simple 1920 px.
	const televisionStyling = $derived(
		appliesTelevisionStyling(mode, observer.userAgent, observer.override, layout === 'tv')
	);
	const network = new NetworkStatus();
	const updates = new ServiceWorkerUpdates({ baseUrl: untrack(() => basePath) });
	const production = Boolean((import.meta as ImportMeta & { env?: { PROD?: boolean } }).env?.PROD);

	let activePath = $state(readPath());
	let activeParentId = $state(readParentId());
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

	function readParentId(): string | null {
		if (typeof window === 'undefined') return null;
		const query = normalizeHash(window.location.hash).query;
		return query.get('topParentId') ?? query.get('parentId');
	}

	function readStandalone(): boolean {
		if (typeof window === 'undefined') return false;
		return resolveLocation(window.location.hash).route?.standalone === true;
	}

	// Les bibliothèques de la navigation suivent la session : chargées dès que la
	// connexion est établie, remplacées par le repli générique à la déconnexion.
	$effect(() => {
		const state = connection.state;
		const user = state.status === 'connected' ? state.user : null;
		const client = user ? session.client : null;
		const userId = user?.id ?? null;
		const changed = navStore.configure(client, userId);
		if (changed && client && userId) void navStore.load();
	});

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
			!active ||
			active === document.body ||
			active === document.documentElement ||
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
			activeParentId = readParentId();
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
	class:sidebar-layout={!standalone && mode !== 'mobile'}
	data-layout={mode}
	data-standalone={standalone}
	data-now-playing={nowPlayingVisible}
>
	{#if !standalone && mode !== 'mobile'}
		<!--
			Pas de rôle `complementary` ici : la navigation interne porte déjà le
			landmark `navigation`, et un second `aside` non nommé dupliquait le
			landmark des pages d'administration (échec unique-landmark en e2e).
		-->
		<div class="sidebar">
			<a class="brand sidebar-brand" href="#/home">
				<img class="brand-mark" src="logo.svg" alt="" width="32" height="32" />
				<span class="brand-name">{BRAND_NAME}</span>
				<span class="visually-hidden">{i18n.t('App.HomeLink')}</span>
			</a>
			<div class="sidebar-nav">
				<NavLinks variant="drawer" {activePath} {activeParentId} items={navItems} />
			</div>

			<!-- En desktop/TV, la barre du haut n'existe plus : ses contrôles vivent ici. -->
			<div class="sidebar-foot">
				<ThemeToggle />
				<UserArea store={connection} compact={mode === 'tv'} />
			</div>
		</div>
	{/if}

	<div class="shell-content">
		{#if !standalone && mode === 'mobile'}
			<AppHeader
				bind:trigger
				{mode}
				{activePath}
				{activeParentId}
				{navItems}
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
			<AppDrawer
				open={drawerOpen}
				onClose={closeDrawer}
				{activePath}
				{activeParentId}
				{navItems}
				{connection}
			/>
		{/if}

		<main id="main-content" class="main" tabindex="-1">
			{@render children()}
		</main>

		{#if nowPlayingVisible}
			<NowPlayingBar {mode} />
		{/if}
	</div>
</div>

<style>
	.shell {
		display: flex;
		flex-direction: column;
		min-height: 100vh;
		min-height: 100dvh;
		/* Consommé par les pages plein écran (lecteur vidéo #37, file #45). */
		--app-header-offset: var(--header-height);
	}

	.shell.sidebar-layout {
		display: grid;
		grid-template-columns: 232px minmax(0, 1fr);
	}

	.sidebar {
		position: sticky;
		top: 0;
		display: flex;
		flex-direction: column;
		height: 100vh;
		height: 100dvh;
		padding: var(--space-24) 0;
		/* Le menu du profil doit pouvoir déborder sur la colonne de contenu :
		   c'est la navigation, pas la sidebar, qui porte le scroll interne. */
		overflow: visible;
		border-right: 1px solid var(--sf-glass-border);
		background: var(--color-surface);
		background: color-mix(in srgb, var(--color-surface) 54%, var(--color-bg));
	}

	.sidebar-brand {
		display: inline-flex;
		align-items: center;
		gap: var(--space-12);
		margin: 0 var(--space-16) var(--space-24);
		padding: var(--space-4) var(--space-8);
		color: var(--color-text);
		text-decoration: none;
	}

	.sidebar-brand .brand-mark {
		display: block;
		width: var(--space-32);
		height: var(--space-32);
		flex: none;
		border-radius: var(--radius-sm);
		object-fit: contain;
	}

	.sidebar-brand .brand-name {
		font-size: var(--font-size-20);
		font-weight: var(--font-weight-bold);
		letter-spacing: -0.02em;
		white-space: nowrap;
	}

	.sidebar-nav {
		display: flex;
		flex-direction: column;
		min-height: 0;
		overflow-y: auto;
	}

	/* Pied de sidebar : thème + profil, là où le bandeau les portait avant. */
	.sidebar-foot {
		position: relative;
		display: flex;
		align-items: center;
		gap: var(--space-8);
		margin-top: auto;
		padding: var(--space-16) var(--space-12) 0;
		border-top: 1px solid var(--sf-glass-border);
	}

	.sidebar-foot :global(.user-area) {
		position: static;
		flex: 1 1 auto;
		justify-content: flex-end;
		min-width: 0;
	}

	/*
	 * Menu du profil ancré au pied, ouvert vers le haut et débordant sur la
	 * colonne de contenu : dans la largeur de la sidebar il était rogné et
	 * illisible.
	 */
	.sidebar-foot :global(.user-menu) {
		top: auto;
		right: auto;
		bottom: calc(100% + var(--space-8));
		left: 0;
		width: min(280px, calc(100vw - var(--space-32)));
		min-width: 0;
		z-index: 40;
	}

	.shell-content {
		display: flex;
		flex-direction: column;
		min-width: 0;
		min-height: 100vh;
		min-height: 100dvh;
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
