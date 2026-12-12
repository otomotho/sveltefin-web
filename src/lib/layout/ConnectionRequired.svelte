<script lang="ts">
	import type { Snippet } from 'svelte';

	import { getI18nStore } from '#lib/i18n/runtime.js';
	import {
		canAccess,
		getConnectionStore,
		type ConnectionAccess,
		type ConnectionStore
	} from '#lib/session/connection.svelte.js';

	import ConnectionForbidden from './states/ConnectionForbidden.svelte';
	import ConnectionLoading from './states/ConnectionLoading.svelte';
	import ConnectionSignedOut from './states/ConnectionSignedOut.svelte';
	import ConnectionUnavailable from './states/ConnectionUnavailable.svelte';

	let {
		access,
		store = getConnectionStore(),
		redirectTo,
		onRetry,
		children
	}: {
		access: ConnectionAccess;
		store?: ConnectionStore;
		/**
		 * Cible imposée quand un utilisateur connecté n'a pas le niveau requis
		 * (dashboard admin : la référence renvoie vers l'accueil). Sans cible,
		 * le shell conserve l'écran « accès réservé ».
		 */
		redirectTo?: string;
		/** Relance la session quand le serveur mémorisé est injoignable. */
		onRetry?: () => void | Promise<void>;
		children: Snippet;
	} = $props();

	const i18n = getI18nStore();
	const state = $derived(store.state);
	const allowed = $derived(canAccess(access, state));
	// Un non-admin connecté sur une route à redirection ne doit jamais rendre le
	// contenu gardé : la redirection est décidée avant le rendu des enfants.
	const redirect = $derived(
		!allowed && redirectTo && state.status === 'connected' && state.user?.isAdmin === false
			? redirectTo
			: null
	);

	$effect(() => {
		if (!redirect) return;
		if (typeof window === 'undefined') return;
		if (window.location.hash === redirect) return;
		window.location.hash = redirect;
	});
</script>

{#if allowed}
	{@render children()}
{:else if redirect}
	<div class="redirect-state" role="status" aria-label={i18n.t('App.AdminRedirecting')}>
		{i18n.t('App.AdminRedirecting')}
	</div>
{:else if state.status === 'unknown'}
	<ConnectionLoading />
{:else if state.status === 'error'}
	<ConnectionUnavailable {onRetry} />
{:else if state.status === 'disconnected'}
	<ConnectionSignedOut />
{:else}
	<ConnectionForbidden />
{/if}

<style>
	.redirect-state {
		width: 100%;
		max-width: var(--content-max);
		margin: 0 auto;
		padding: var(--space-48) var(--space-16);
		color: var(--color-text-muted);
	}
</style>
