<script lang="ts">
	import { getI18nStore } from '#lib/i18n/runtime.js';

	import { musicSortOptionId, type MusicSortOption, type MusicTabId } from './model.js';
	import type { MediaGridSort } from '#lib/media-grid/routes.js';

	let {
		tab,
		sortOptions,
		sort,
		canPlay,
		queueMessage,
		onSortChange,
		onToggleOrder,
		onPlayAll,
		onShuffle
	}: {
		tab: MusicTabId;
		sortOptions: readonly MusicSortOption[];
		sort: MediaGridSort;
		canPlay: boolean;
		queueMessage: string;
		onSortChange: (sort: MediaGridSort) => void;
		onToggleOrder: () => void;
		onPlayAll: () => void;
		onShuffle: () => void;
	} = $props();

	const i18n = getI18nStore();
	const selectId = $derived(`music-sort-${tab}`);
	const selectedSort = $derived(musicSortOptionId(tab, sort.sortBy) ?? sortOptions[0]?.id ?? '');
	const orderLabel = $derived(
		sort.sortOrder === 'Descending' ? i18n.t('Descending') : i18n.t('Ascending')
	);

	function changeSort(event: Event): void {
		const value = (event.currentTarget as HTMLSelectElement).value;
		const option = sortOptions.find((candidate) => candidate.id === value);
		if (!option) return;

		onSortChange({ sortBy: [...option.sortBy], sortOrder: sort.sortOrder });
	}
</script>

<div class="toolbar">
	{#if sortOptions.length > 0}
		<div class="sort-group" role="group" aria-label={i18n.t('Sort')}>
			<label class="sort-label" for={selectId}>{i18n.t('Sort')}</label>
			<select id={selectId} class="sort-select" value={selectedSort} onchange={changeSort}>
				{#each sortOptions as option (option.id)}
					<option value={option.id}>{i18n.t(option.labelKey)}</option>
				{/each}
			</select>
			<button class="order-button" type="button" onclick={onToggleOrder}>{orderLabel}</button>
		</div>
	{/if}

	{#if canPlay}
		<div class="play-group" role="group" aria-label={i18n.t('Play')}>
			<button class="play-button primary" type="button" onclick={onPlayAll}>
				{i18n.t('HeaderPlayAll')}
			</button>
			<button class="play-button" type="button" onclick={onShuffle}>
				{i18n.t('Shuffle')}
			</button>
		</div>
	{/if}

	<p class="queue-status" role="status" aria-live="polite">{queueMessage}</p>
</div>

<style>
	.toolbar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-12) var(--space-24);
		margin-bottom: var(--space-24);
	}

	.sort-group,
	.play-group {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-8);
	}

	.sort-label {
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-medium);
	}

	.sort-select,
	.order-button,
	.play-button {
		min-height: var(--control-min);
		padding: 0 var(--space-12);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font-family: var(--font-sans);
		font-size: var(--font-size-14);
	}

	.order-button,
	.play-button {
		font-weight: var(--font-weight-bold);
		cursor: pointer;
	}

	.play-button {
		padding: 0 var(--space-16);
	}

	.play-button.primary {
		border-color: var(--color-accent);
		background: var(--color-accent);
		color: var(--color-on-accent);
	}

	.order-button:hover,
	.play-button:hover:not(:disabled) {
		border-color: var(--color-accent);
		background: var(--color-surface-raised);
	}

	.play-button.primary:hover {
		background: var(--color-accent-soft);
		color: var(--color-text);
	}

	.sort-select:focus-visible,
	.order-button:focus-visible,
	.play-button:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
	}

	.queue-status {
		flex-basis: 100%;
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
	}

	.queue-status:empty {
		display: none;
	}

	@media (min-width: 1920px) {
		.sort-select,
		.order-button,
		.play-button {
			min-height: var(--control-tv);
			font-size: var(--font-size-20);
		}
	}
</style>
