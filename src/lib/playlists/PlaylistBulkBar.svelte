<script lang="ts">
	/**
	 * Barre de sélection des grilles / listes : compte, ajout en lot à une
	 * playlist et effacement.
	 *
	 * L'ajout part en **un seul** `POST /Playlists/{id}/Items` avec tous les ids
	 * sélectionnés ; la création d'une playlist depuis la sélection joint le même
	 * lot à la création.
	 */
	import type { JellyfinApiClient } from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import type { MediaListSelection } from '#lib/media-list/selection.svelte.js';

	import AddToPlaylistDialog from './AddToPlaylistDialog.svelte';
	import PlaylistDialog from './PlaylistDialog.svelte';

	let {
		selection,
		client,
		userId,
		onDone = undefined
	}: {
		selection: MediaListSelection;
		client: JellyfinApiClient | null;
		userId: string | null;
		onDone?: () => void;
	} = $props();

	const i18n = getI18nStore();

	let addItems = $state<readonly string[] | null>(null);
	let createItems = $state<readonly string[]>([]);
	let createOpen = $state(false);

	function openAdd(): void {
		addItems = [...selection.ids];
	}

	function createFromAdd(): void {
		createItems = addItems ?? [];
		addItems = null;
		createOpen = true;
	}

	function finish(): void {
		addItems = null;
		createOpen = false;
		selection.clear();
		onDone?.();
	}
</script>

<div class="selection-bar" data-testid="media-list-selection-count" aria-live="polite">
	<span>{i18n.t('App.SelectionCount', [String(selection.count)])}</span>
	<button class="bulk-action" type="button" data-testid="bulk-add-to-playlist" onclick={openAdd}>
		{i18n.t('AddToPlaylist')}
	</button>
	<button class="clear-selection" type="button" onclick={() => selection.clear()}>
		{i18n.t('App.ClearSelection')}
	</button>
</div>

{#if addItems}
	<AddToPlaylistDialog
		open={addItems !== null}
		itemIds={addItems}
		{client}
		{userId}
		onClose={() => (addItems = null)}
		onAdded={() => finish()}
		onCreateNew={createFromAdd}
	/>
{/if}

{#if createOpen}
	<PlaylistDialog
		open={createOpen}
		mode="create"
		itemIds={createItems}
		{client}
		{userId}
		onClose={() => (createOpen = false)}
		onSaved={() => finish()}
	/>
{/if}

<style>
	.selection-bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-8) var(--space-16);
		margin-bottom: var(--space-16);
		padding: var(--space-8) var(--space-12);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface-raised);
		font-size: var(--font-size-14);
	}

	.bulk-action,
	.clear-selection {
		min-height: var(--control-min);
		padding: 0 var(--space-12);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font-family: var(--font-sans);
		font-size: var(--font-size-14);
		cursor: pointer;
	}

	.bulk-action {
		border-color: var(--color-accent);
		font-weight: var(--font-weight-bold);
	}

	.bulk-action:hover,
	.clear-selection:hover {
		border-color: var(--color-accent);
		background: var(--color-surface);
	}

	.bulk-action:focus-visible,
	.clear-selection:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
	}
</style>
