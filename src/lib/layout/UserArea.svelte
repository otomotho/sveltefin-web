<script lang="ts">
	import type { ConnectionStore } from '#lib/session/connection.svelte.js';

	let {
		store,
		compact = false
	}: {
		store: ConnectionStore;
		compact?: boolean;
	} = $props();

	const state = $derived(store.state);

	const initials = $derived(
		state.user
			? state.user.name
					.trim()
					.split(/\s+/)
					.slice(0, 2)
					.map((part) => part.charAt(0))
					.join('')
					.toUpperCase()
			: ''
	);
</script>

<div class="user-area" data-status={state.status}>
	{#if state.status === 'connected' && state.user}
		<span class="avatar" aria-hidden="true">{initials}</span>
		{#if !compact}
			<span class="user-name">{state.user.name}</span>
		{/if}
		<span class="visually-hidden">Connecté en tant que {state.user.name}</span>
	{:else if state.status === 'disconnected'}
		<a class="sign-in" href="#/login">Se connecter</a>
	{:else}
		<span class="user-placeholder" aria-hidden="true"></span>
		<span class="visually-hidden">État de connexion inconnu</span>
	{/if}
</div>

<style>
	.user-area {
		display: inline-flex;
		align-items: center;
		gap: var(--space-8);
		min-width: 0;
	}

	.avatar {
		display: grid;
		place-items: center;
		width: var(--space-32);
		height: var(--space-32);
		flex: none;
		border-radius: 50%;
		background: var(--color-accent-soft);
		color: var(--color-accent);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-bold);
		line-height: 1;
	}

	.user-name {
		min-width: 0;
		max-width: 16ch;
		overflow: hidden;
		color: var(--color-text);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-medium);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.sign-in {
		display: inline-flex;
		align-items: center;
		min-height: var(--control-min);
		padding: 0 var(--space-12);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-bold);
		text-decoration: none;
		white-space: nowrap;
		transition:
			background-color var(--transition-fast),
			border-color var(--transition-fast);
	}

	.sign-in:hover {
		border-color: var(--color-accent);
		background: var(--color-surface-raised);
	}

	.user-placeholder {
		display: block;
		width: var(--space-32);
		height: var(--space-32);
		border: 1px dashed var(--color-border);
		border-radius: 50%;
		background: var(--color-surface-raised);
	}

	@media (min-width: 1920px) {
		.sign-in {
			min-height: var(--control-tv);
			padding: 0 var(--space-16);
			font-size: var(--font-size-16);
		}
	}
</style>
