<script lang="ts">
	import '../app.css';
	import { onMount } from 'svelte';

	import AppShell from '#lib/layout/AppShell.svelte';
	import ConnectionRequired from '#lib/layout/ConnectionRequired.svelte';
	import { guardAccessForHash } from '#lib/session/access.js';
	import { setConnectionStore } from '#lib/session/connection.svelte.js';
	import { createSessionStore } from '#lib/session/session.svelte.js';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	// Une seule session pour toute l'application ; le shell (header, drawer,
	// garde) lit son store de connexion, donc les gardes public/user/admin
	// portent sur l'état réel restauré depuis le stockage de credentials.
	const session = createSessionStore();
	setConnectionStore(session.connection);

	let hash = $state(typeof window === 'undefined' ? '' : window.location.hash);
	const access = $derived(guardAccessForHash(hash));

	onMount(() => {
		const onHashChange = (): void => {
			hash = window.location.hash;
		};

		window.addEventListener('hashchange', onHashChange);
		void session.restore();

		return () => window.removeEventListener('hashchange', onHashChange);
	});
</script>

<svelte:head>
	<title>Sveltefin — Squelette</title>
	<meta
		name="description"
		content="Squelette SPA statique de Sveltefin, remplacement drop-in de jellyfin-web."
	/>
	<link rel="icon" href="favicon.svg" />
</svelte:head>

<AppShell connection={session.connection}>
	<ConnectionRequired {access} store={session.connection}>
		{@render children()}
	</ConnectionRequired>
</AppShell>
