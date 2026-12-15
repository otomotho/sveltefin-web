<script lang="ts">
	import '../app.css';
	import { onMount } from 'svelte';
	import { asset } from '$app/paths';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import AppShell from '#lib/layout/AppShell.svelte';
	import ConnectionRequired from '#lib/layout/ConnectionRequired.svelte';
	import { DASHBOARD_REDIRECT, isDashboardResolution } from '#lib/dashboard/guard.js';
	import { getInputService } from '#lib/input/index.js';
	import AudioEngine from '#lib/playback/AudioEngine.svelte';
	import Screensaver from '#lib/playback/Screensaver.svelte';
	import RemoteReceiver from '#lib/remote/RemoteReceiver.svelte';
	import { guardAccessForHash } from '#lib/session/access.js';
	import { setConnectionStore } from '#lib/session/connection.svelte.js';
	import { getSessionStore } from '#lib/session/session.svelte.js';
	import { resolveLocation } from '#lib/router/match.js';
	import { pageTitle, routeTitleKey } from '#lib/router/page-title.svelte.js';
	import { APP_VERSION } from '#lib/version.js';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	// Une seule session pour toute l'application ; le shell (header, drawer,
	// garde) lit son store de connexion, donc les gardes public/user/admin
	// portent sur l'état réel restauré depuis le stockage de credentials.
	const session = getSessionStore();
	setConnectionStore(session.connection);

	// Point de montage unique du service d'entrées : un seul écouteur clavier
	// pour toute l'application. Les écrans et le lecteur s'y abonnent par portée
	// et se désabonnent au démontage.
	const input = getInputService();

	const i18n = getI18nStore();

	// URL absolue (`/web/sw.js`) fournie par SvelteKit : le service worker ne doit
	// jamais être enregistré avec un chemin relatif au document.
	const serviceWorkerBase = asset('sw.js').replace(/\/sw\.js$/, '');

	let hash = $state(typeof window === 'undefined' ? '' : window.location.hash);
	const access = $derived(guardAccessForHash(hash));
	const dashboardRoute = $derived(isDashboardResolution(resolveLocation(hash)));

	/** Nom de l'écran courant (item posé par la fiche/le lecteur, sinon route). */
	const pageLabel = $derived.by(() => {
		const item = pageTitle.item;
		if (item) return item;

		const resolution = resolveLocation(hash);
		if (resolution.kind !== 'route') return null;

		const key = routeTitleKey(resolution.route.id);
		return key ? i18n.t(key) : null;
	});
	const documentTitle = $derived.by(() =>
		pageLabel ? i18n.t('App.TitleWithPage', [pageLabel]) : i18n.t('App.Title')
	);

	onMount(() => {
		// Version livrée : le build l'écrit déjà dans `index.html`
		// (data-app-version, posé par scripts/stamp-version.mjs) ; en dev, c'est ici
		// qu'elle apparaît. Même valeur que `/web/version.json`.
		document.documentElement.dataset.appVersion = APP_VERSION;

		// Canonicalise avant la garde : la route par défaut (`/` → `#/home`) doit
		// être connue même quand le contenu gardé n'est pas rendu. Sinon un visiteur
		// non connecté reste sur `/web/` alors que l'URL devrait déjà être `#/home`.
		const initial = resolveLocation(window.location.hash);
		if (initial.canonicalHash !== window.location.hash) {
			window.history.replaceState(window.history.state, '', initial.canonicalHash);
			hash = initial.canonicalHash;
		}

		const onHashChange = (): void => {
			hash = window.location.hash;
		};

		window.addEventListener('hashchange', onHashChange);
		void session.restore();
		const stopInput = input.start();

		// Diagnostic des plugins client (ADR-0013) : import dynamique après le
		// montage, donc hors bundle initial. Il lit `config.json.plugins` et
		// `window.NativeShell.getPlugins()`, signale ce qui serait ignoré et ne
		// lève jamais — un `config.json` inconnu ne casse pas le boot.
		void import('#lib/client-plugins/index.js')
			.then(({ reportClientPlugins }) => reportClientPlugins())
			.catch(() => {});

		return () => {
			stopInput();
			window.removeEventListener('hashchange', onHashChange);
		};
	});
</script>

<svelte:head>
	<title>{documentTitle}</title>
	<meta name="description" content={i18n.t('App.Description')} />
	<link rel="icon" href="favicon.ico" sizes="any" />
	<link rel="icon" href="favicon.svg" type="image/svg+xml" />
	<link rel="icon" href="favicon-32x32.png" type="image/png" sizes="32x32" />
	<link rel="icon" href="favicon-16x16.png" type="image/png" sizes="16x16" />
	<link rel="apple-touch-icon" href="apple-touch-icon.png" />
</svelte:head>

<AppShell connection={session.connection} basePath={serviceWorkerBase}>
	<ConnectionRequired
		{access}
		store={session.connection}
		redirectTo={dashboardRoute ? DASHBOARD_REDIRECT : undefined}
		onRetry={() => void session.restore()}
	>
		{@render children()}
		<!-- Moteur audio global (#38) : survit aux navigations, sans UI (barre #47). -->
		<AudioEngine />
		<!-- Cible de la télécommande (issue 216) : commandes distantes + messages. -->
		<RemoteReceiver />
	</ConnectionRequired>
</AppShell>

<!-- Écran de veille global (#42) : au-dessus de tout, y compris la garde. -->
<Screensaver />
