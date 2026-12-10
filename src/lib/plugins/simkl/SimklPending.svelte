<script lang="ts">
	/**
	 * Indicateur discret du plugin Simkl sur la page détails.
	 *
	 * Rien sans session utilisateur (la note reste locale, aucune UI), rien une
	 * fois la file vidée ; « Simkl : en attente » seulement pour un utilisateur
	 * connecté dont une note n'est pas encore passée.
	 */
	import { onMount } from 'svelte';

	import { defaultStorage } from '../../connection/index.js';
	import { getI18nStore } from '../../i18n/runtime.js';
	import { onRatingWritten } from '../events.js';
	import { getPluginConfig } from '../runtime.svelte.js';
	import type { PluginSlotProps } from '../types.js';
	import { readSession, readSimklSettings } from './model.js';
	import { createSimklSync, type SimklSync } from './sync.svelte.js';

	let { userId }: PluginSlotProps = $props();

	const i18n = getI18nStore();
	const settings = $derived(readSimklSettings(getPluginConfig()));
	let sync = $state<SimklSync | null>(null);

	onMount(() => {
		const current = settings;
		if (!current || !userId) return;

		const storage = defaultStorage();
		if (!readSession(storage, userId)) return;

		const instance = createSimklSync({ settings: current, userId, storage });
		const unsubscribe = onRatingWritten((event) => instance.handleRating(event));
		sync = instance;
		void instance.start();

		return () => {
			unsubscribe();
			instance.stop();
			sync = null;
		};
	});
</script>

{#if sync?.pending}
	<span class="simkl-status" data-testid="simkl-pending">
		{i18n.t('App.SimklPending')}
	</span>
{/if}

<style>
	.simkl-status {
		display: inline-flex;
		align-items: center;
		min-height: var(--control-min);
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
	}
</style>
