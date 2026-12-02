<script lang="ts">
	import type { ConnectionStore } from '#lib/session/connection.svelte.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';

	let {
		store,
		compact = false
	}: {
		store: ConnectionStore;
		compact?: boolean;
	} = $props();

	const i18n = getI18nStore();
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
		<span class="visually-hidden">{i18n.t('App.SignedInAs', [state.user.name])}</span>
	{:else if state.status === 'disconnected'}
		<a class="sign-in" href="#/login">{i18n.t('ButtonSignIn')}</a>
	{:else}
		<span class="user-placeholder" role="img" aria-label={i18n.t('App.UnknownConnection')}>
			<svg
				viewBox="0 0 24 24"
				width="20"
				height="20"
				fill="none"
				stroke="currentColor"
				stroke-width="1.8"
				stroke-linecap="round"
				stroke-linejoin="round"
				aria-hidden="true"
				focusable="false"
			>
				<circle cx="12" cy="8" r="4" />
				<path d="M4 21c0-4 3.6-7 8-7s8 3 8 7" />
			</svg>
		</span>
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
		width: var(--control-min);
		height: var(--control-min);
		flex: none;
		border-radius: 50%;
		background: var(--color-accent-soft);
		color: var(--color-text);
		font-size: var(--font-size-14);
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
		display: grid;
		place-items: center;
		width: var(--control-min);
		height: var(--control-min);
		flex: none;
		border: 1px solid var(--color-border);
		border-radius: 50%;
		background: var(--color-surface-raised);
		color: var(--color-text-muted);
	}

	@media (min-width: 1920px) {
		.avatar,
		.user-placeholder {
			width: var(--control-tv);
			height: var(--control-tv);
		}

		.sign-in {
			min-height: var(--control-tv);
			padding: 0 var(--space-16);
			font-size: var(--font-size-16);
		}
	}
</style>
