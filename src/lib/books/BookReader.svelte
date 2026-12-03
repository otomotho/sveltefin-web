<script lang="ts">
	/**
	 * Aiguillage du bouton « Lire » vers le lecteur du format (issue 118).
	 * L'EPUB garde son lecteur dédié ; PDF et CBZ partagent le lecteur paginé.
	 * Un format inconnu n'affiche pas d'écran blanc : `PagedReader` ouvre une
	 * erreur propre avant même de télécharger le fichier.
	 */
	import type { JellyfinApiClient } from '#lib/api/index.js';
	import type { StorageLike } from '#lib/connection/index.js';

	import EpubReader from './EpubReader.svelte';
	import PagedReader from './PagedReader.svelte';
	import type { BookFormat } from './format.js';

	let {
		itemId,
		title,
		client,
		format,
		storage = undefined,
		initialPercentage = null,
		onClose
	}: {
		itemId: string;
		title: string;
		client: JellyfinApiClient | null;
		format: BookFormat | null;
		storage?: StorageLike | null;
		initialPercentage?: number | null;
		onClose: () => void;
	} = $props();
</script>

{#if format === 'epub'}
	<EpubReader
		{itemId}
		{title}
		{client}
		{storage}
		{initialPercentage}
		{onClose}
	/>
{:else}
	<PagedReader
		{itemId}
		{title}
		{client}
		{format}
		{storage}
		{initialPercentage}
		{onClose}
	/>
{/if}
