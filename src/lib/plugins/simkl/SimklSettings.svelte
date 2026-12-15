<script lang="ts">
	/**
	 * Bloc « Connexions » des préférences : le device flow Simkl est le login.
	 *
	 * Le `client_id` vient de l'instance (`config.json`) ; la session obtenue
	 * (jeton d'accès + rafraîchissement) est **propre à l'utilisateur Jellyfin**
	 * et reste dans son `localStorage`.
	 * Sans clientId ou sans utilisateur : aucun rendu, aucune requête.
	 */
	import { onMount } from 'svelte';

	import { defaultStorage } from '../../connection/index.js';
	import { getI18nStore } from '../../i18n/runtime.js';
	import { getPluginConfig } from '../runtime.svelte.js';
	import type { PluginSlotProps } from '../types.js';
	import { isSafeSimklVerificationUrl, readSimklSettings } from './model.js';
	import { createSimklSync, type SimklSync } from './sync.svelte.js';

	let { userId }: PluginSlotProps = $props();

	const i18n = getI18nStore();
	const settings = $derived(readSimklSettings(getPluginConfig()));
	let sync = $state<SimklSync | null>(null);
	let now = $state(Date.now());

	onMount(() => {
		const current = settings;
		if (!current || !userId) return;

		const instance = createSimklSync({
			settings: current,
			userId,
			storage: defaultStorage()
		});
		sync = instance;
		const ticker = setInterval(() => {
			now = Date.now();
		}, 1_000);

		return () => {
			clearInterval(ticker);
			instance.stop();
			sync = null;
		};
	});

	const connected = $derived(sync?.connected ?? false);
	const auth = $derived(sync?.auth ?? null);
	const verificationUrl = $derived(
		auth && isSafeSimklVerificationUrl(auth.verificationUriComplete)
			? auth.verificationUriComplete
			: null
	);
	const remaining = $derived(auth ? Math.max(0, Math.ceil((auth.expiresAt - now) / 1_000)) : 0);

	async function connect(): Promise<void> {
		await sync?.beginDeviceAuth();
	}

	function cancel(): void {
		sync?.cancelDeviceAuth();
	}

	function disconnect(): void {
		sync?.disconnect();
	}
</script>

{#if settings && userId && sync}
	<section class="simkl-settings" aria-labelledby="simkl-connections-title" data-testid="simkl-settings">
		<h2 id="simkl-connections-title" class="simkl-title">{i18n.t('App.Connections')}</h2>
		<div class="simkl-card">
			<p class="simkl-name">{i18n.t('App.SimklName')}</p>
			{#if connected}
				<p class="simkl-state" data-testid="simkl-connected">{i18n.t('App.SimklConnected')}</p>
				<button class="simkl-action" type="button" onclick={disconnect}>
					{i18n.t('App.SimklDisconnect')}
				</button>
			{:else if auth}
				<p class="simkl-state" data-testid="simkl-code">
					{i18n.t('App.SimklEnterCode', [auth.userCode])}
					{#if verificationUrl}
						<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- URL externe fournie par l'API Simkl -->
						<a href={verificationUrl} target="_blank" rel="noopener noreferrer">
							{verificationUrl}
						</a>
					{:else}
						{auth.verificationUriComplete}
					{/if}
				</p>
				<p class="simkl-expires" data-testid="simkl-expires">
					{i18n.t('App.SimklExpires', [String(remaining)])}
				</p>
				<button class="simkl-action" type="button" onclick={cancel}>
					{i18n.t('App.SimklCancel')}
				</button>
			{:else}
				<button class="simkl-action" type="button" data-testid="simkl-connect" onclick={connect}>
					{i18n.t('App.SimklConnect')}
				</button>
			{/if}
		</div>
	</section>
{/if}

<style>
	.simkl-settings {
		margin-top: var(--space-32);
	}

	.simkl-title {
		margin: 0 0 var(--space-8);
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-bold);
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}

	.simkl-card {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-8);
		align-items: center;
		padding: var(--space-12);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
	}

	.simkl-name {
		margin: 0;
		font-weight: var(--font-weight-bold);
	}

	.simkl-state,
	.simkl-expires {
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
	}

	.simkl-state a {
		color: var(--color-accent-text);
	}

	.simkl-action {
		min-height: var(--control-min);
		padding: 0 var(--space-12);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface-raised);
		color: var(--color-text);
		font: inherit;
		font-size: var(--font-size-14);
		cursor: pointer;
	}

	.simkl-action:hover {
		border-color: var(--color-accent);
	}
</style>
