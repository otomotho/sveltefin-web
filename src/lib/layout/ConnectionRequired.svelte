<script lang="ts">
	import type { Snippet } from 'svelte';

	import {
		canAccess,
		getConnectionStore,
		type ConnectionAccess,
		type ConnectionStore
	} from '#lib/session/connection.svelte.js';

	import ConnectionForbidden from './states/ConnectionForbidden.svelte';
	import ConnectionLoading from './states/ConnectionLoading.svelte';
	import ConnectionSignedOut from './states/ConnectionSignedOut.svelte';

	let {
		access,
		store = getConnectionStore(),
		children
	}: {
		access: ConnectionAccess;
		store?: ConnectionStore;
		children: Snippet;
	} = $props();

	const state = $derived(store.state);
	const allowed = $derived(canAccess(access, state));
</script>

{#if allowed}
	{@render children()}
{:else if state.status === 'unknown'}
	<ConnectionLoading />
{:else if state.status === 'disconnected'}
	<ConnectionSignedOut />
{:else}
	<ConnectionForbidden />
{/if}
