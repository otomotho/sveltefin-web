<script lang="ts">
	import { onMount, tick, untrack, type Snippet } from 'svelte';

	import { normalizeHash } from '#lib/router/normalize.js';
	import { getConnectionStore, type ConnectionStore } from '#lib/session/connection.svelte.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import { NetworkStatus } from '#lib/ui/states/network.svelte.js';
	import OfflineBanner from '#lib/ui/states/OfflineBanner.svelte';
	import { ServiceWorkerUpdates } from '#lib/ui/states/service-worker.svelte.js';
	import UpdateBanner from '#lib/ui/states/UpdateBanner.svelte';

	import AppDrawer from './AppDrawer.svelte';
	import AppHeader from './AppHeader.svelte';
	import type { LayoutMode } from './detect.js';
	import { LayoutObserver } from './layout.svelte.js';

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
	const network = new NetworkStatus();
	const updates = new ServiceWorkerUpdates({ baseUrl: untrack(() => basePath) });
	const production = Boolean(
		(import.meta as ImportMeta & { env?: { PROD?: boolean } }).env?.PROD
	);

	let activePath = $state(readPath());
	// La connexion est un écran autonome dans la référence : ni bandeau ni drawer,
	// le formulaire occupe tout l'écran.
	// La connexion et l'assistant de premier lancement sont des écrans autonomes
	// de la référence (`standalonePage`) : ni bandeau, ni tiroir de navigation.
	const standalone = $derived(activePath === 'login' || activePath.startsWith('wizard'));
	let drawerOpen = $state(false);
	let trigger = $state<HTMLButtonElement | null>(null);

	function readPath(): string {
		return typeof window === 'undefined' ? '' : normalizeHash(window.location.hash).path;
	}

	onMount(() => {
		const stopObserver = observer.start();
		const stopNetwork = network.start();
		if (production) void updates.start();

		const onHashChange = (): void => {
			activePath = readPath();
		};
		window.addEventListener('hashchange', onHashChange);

		return () => {
			stopObserver();
			stopNetwork();
			window.removeEventListener('hashchange', onHashChange);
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

<div class="shell" data-layout={mode} data-standalone={standalone}>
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
</div>

<style>
	.shell {
		display: flex;
		flex-direction: column;
		min-height: 100vh;
		min-height: 100dvh;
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
