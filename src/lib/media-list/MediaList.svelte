<script lang="ts">
	/* eslint-disable svelte/no-navigation-without-resolve -- liens hash de la référence (#30) */
	/**
	 * Tableau de `#/list` : colonnes triables, sélection multiple et navigation
	 * ligne par ligne. Composant de présentation — le store et l'URL vivent dans
	 * `ListPage`.
	 */
	import type { BaseItemDto } from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import { canMarkPlayed, canRate } from '#lib/userdata/model.js';
	import { getUserDataStore } from '#lib/userdata/store.svelte.js';

	import type { MediaGridSort } from '../media-grid/routes.js';
	import {
		MEDIA_LIST_COLUMNS,
		columnForSort,
		type MediaListColumn
	} from './columns.js';
	import { formatAddedDate, formatRuntimeTicks } from './format.js';
	import type { MediaListSelection } from './selection.svelte.js';

	let {
		items = [],
		skeletonCount = 0,
		sort,
		selection,
		hrefFor,
		testId = 'media-list',
		onSort,
		onToggle,
		onToggleAll
	}: {
		items?: readonly BaseItemDto[];
		skeletonCount?: number;
		sort: MediaGridSort;
		selection: MediaListSelection;
		hrefFor: (item: BaseItemDto) => string | undefined;
		testId?: string;
		onSort: (column: MediaListColumn) => void;
		onToggle: (id: string, selected: boolean) => void;
		onToggleAll: (selected: boolean) => void;
	} = $props();

	const i18n = getI18nStore();
	const userData = getUserDataStore();
	const skeletonIndexes = $derived(Array.from({ length: skeletonCount }, (_, index) => index));
	const ids = $derived(
		items.map((item) => item.Id).filter((id): id is string => typeof id === 'string')
	);
	const selectionState = $derived(selection.stateFor(ids));
	const allSelected = $derived(selectionState === 'all');
	const partiallySelected = $derived(selectionState === 'some');

	let table = $state<HTMLTableElement | null>(null);
	let headerCheckbox = $state<HTMLInputElement | null>(null);

	// `indeterminate` n'est pas un attribut HTML : il se pose via la propriété DOM.
	$effect(() => {
		if (headerCheckbox) headerCheckbox.indeterminate = partiallySelected;
	});

	const activeColumn = $derived(columnForSort(sort.sortBy));

	function ariaSort(column: MediaListColumn): 'ascending' | 'descending' | 'none' {
		if (activeColumn?.id !== column.id) return 'none';
		return sort.sortOrder === 'Descending' ? 'descending' : 'ascending';
	}

	function rating(item: BaseItemDto): string {
		if (item.IsFolder) return '';
		if (item.CommunityRating == null) return i18n.t('Unrated');
		return i18n.formatRating(item.CommunityRating);
	}

	function onKeydown(event: KeyboardEvent): void {
		if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;

		const active = event.target as HTMLElement | null;
		const row = active?.closest('tr') ?? null;
		const links = Array.from(
			table?.querySelectorAll<HTMLAnchorElement>('a[data-row-link]') ?? []
		);
		const index = links.findIndex((link) => row?.contains(link));
		if (index < 0) return;

		const next = event.key === 'ArrowDown' ? index + 1 : index - 1;
		if (next < 0 || next >= links.length) return;

		event.preventDefault();
		links[next]?.focus();
	}
</script>

<!-- Le tableau gère les flèches entre les liens de lignes ; il n'est pas cliquable. -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<table
	bind:this={table}
	class="media-list"
	data-testid={testId}
	onkeydown={onKeydown}
	aria-busy={skeletonCount > 0 ? 'true' : undefined}
>
	<thead>
		<tr>
			<th class="select-cell" scope="col">
				<input
					bind:this={headerCheckbox}
					type="checkbox"
					data-testid="media-list-select-all"
					aria-label={i18n.t('SelectAll')}
					checked={allSelected}
					disabled={skeletonCount > 0}
					onchange={(event) => onToggleAll(event.currentTarget.checked)}
				/>
			</th>

			{#each MEDIA_LIST_COLUMNS as column (column.id)}
				<th
					scope="col"
					class={column.className}
					class:align-end={column.align === 'end'}
					aria-sort={ariaSort(column)}
				>
					<button
						class="sort-button"
						class:align-end={column.align === 'end'}
						type="button"
						data-testid={`media-list-sort-${column.id}`}
						disabled={skeletonCount > 0}
						onclick={() => onSort(column)}
					>
						<span>{i18n.t(column.labelKey)}</span>
						{#if activeColumn?.id === column.id}
							<svg
								class="sort-icon"
								class:descending={sort.sortOrder === 'Descending'}
								viewBox="0 0 12 12"
								aria-hidden="true"
							>
								<path d="M6 1.5 10.5 8.5h-9z" fill="currentColor" />
							</svg>
						{/if}
					</button>
				</th>
			{/each}
			<th scope="col" class="col-actions">
				<span class="visually-hidden">{i18n.t('App.UserActions')}</span>
			</th>
		</tr>
	</thead>

	<tbody>
		{#each skeletonIndexes as index (index)}
			<tr data-testid="media-list-skeleton" aria-hidden="true">
				<td class="select-cell"><span class="skeleton-bar short"></span></td>
				<td class="col-name"><span class="skeleton-bar"></span></td>
				<td class="col-year align-end"><span class="skeleton-bar short"></span></td>
				<td class="col-runtime align-end"><span class="skeleton-bar short"></span></td>
				<td class="col-rating align-end"><span class="skeleton-bar short"></span></td>
				<td class="col-date align-end"><span class="skeleton-bar short"></span></td>
				<td class="col-actions"></td>
			</tr>
		{/each}

		{#each items as item, index (item.Id ?? index)}
			{@const id = item.Id ?? ''}
			{@const href = hrefFor(item)}
			<tr data-testid="media-list-item" class:selected={id.length > 0 && selection.isSelected(id)}>
				<td class="select-cell">
					<input
						type="checkbox"
						data-testid="media-list-checkbox"
						aria-label={i18n.t('App.SelectItem', [item.Name ?? ''])}
						checked={id.length > 0 && selection.isSelected(id)}
						disabled={id.length === 0}
						onchange={(event) => onToggle(id, event.currentTarget.checked)}
					/>
				</td>

				<th scope="row" class="col-name">
					<a class="row-link" data-row-link href={href ?? undefined}>
						{#if item.IsFolder}
							<svg class="folder-icon" viewBox="0 0 20 20" aria-hidden="true">
								<path
									d="M2 5.5A1.5 1.5 0 0 1 3.5 4h4l1.5 2h7.5A1.5 1.5 0 0 1 18 7.5v7A1.5 1.5 0 0 1 16.5 16h-13A1.5 1.5 0 0 1 2 14.5z"
									fill="currentColor"
								/>
							</svg>
						{/if}
						<span class="name-text">{item.Name}</span>
					</a>
				</th>

				<td class="col-year align-end numeric">{item.ProductionYear ?? ''}</td>
				<td class="col-runtime align-end numeric">{formatRuntimeTicks(item.RunTimeTicks)}</td>
				<td class="col-rating align-end numeric">{rating(item)}</td>
				<td class="col-date align-end numeric">{formatAddedDate(item.DateCreated)}</td>
				<td class="col-actions">
					{#if userData.interactive}
						{@const state = userData.snapshot(item)}
						<div class="row-actions">
							{#if canRate(item)}
								<button
									class="row-action"
									class:active={state.IsFavorite}
									type="button"
									data-testid="media-list-favorite"
									aria-pressed={state.IsFavorite}
									aria-label={state.IsFavorite
										? i18n.t('App.DetailsFavoriteRemove')
										: i18n.t('App.DetailsFavoriteAdd')}
									title={state.IsFavorite
										? i18n.t('App.DetailsFavoriteRemove')
										: i18n.t('App.DetailsFavoriteAdd')}
									disabled={userData.isPending(id)}
									onclick={() => void userData.toggleFavorite(item)}
								>
									<svg viewBox="0 0 24 24" aria-hidden="true">
										<path
											d="M12 21s-7.5-4.6-9.6-9.2C1 8.6 3 5 6.3 5c2 0 3.3 1.1 4.2 2.4C11.4 6.1 12.7 5 14.7 5 18 5 20 8.6 18.6 11.8 16.5 16.4 12 21 12 21z"
										/>
									</svg>
								</button>
							{/if}
							{#if canMarkPlayed(item)}
								<button
									class="row-action"
									class:active={state.Played}
									type="button"
									data-testid="media-list-played"
									aria-pressed={state.Played}
									aria-label={state.Played
										? i18n.t('App.DetailsMarkUnwatched')
										: i18n.t('App.DetailsMarkWatched')}
									title={state.Played
										? i18n.t('App.DetailsMarkUnwatched')
										: i18n.t('App.DetailsMarkWatched')}
									disabled={userData.isPending(id)}
									onclick={() => void userData.togglePlayed(item)}
								>
									<svg viewBox="0 0 24 24" aria-hidden="true">
										<path d="M5 12.5l4.5 4.5L19 7" />
									</svg>
								</button>
							{/if}
						</div>
					{/if}
				</td>
			</tr>
		{/each}
	</tbody>
</table>

<style>
	.media-list {
		width: 100%;
		max-width: 100%;
		border-collapse: collapse;
		table-layout: fixed;
		font-size: var(--font-size-14);
	}

	th,
	td {
		padding: var(--space-8) var(--space-12);
		overflow: hidden;
		text-align: start;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	thead th {
		border-bottom: 1px solid var(--color-border);
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-bold);
		letter-spacing: 0.02em;
	}

	tbody tr {
		border-bottom: 1px solid var(--color-border);
	}

	tbody tr:hover {
		background: var(--color-surface-raised);
	}

	tbody tr.selected {
		background: var(--color-accent-soft);
	}

	.select-cell {
		width: 56px;
		padding-left: var(--space-16);
		/* La case ne doit jamais déclencher l'ellipsis de la cellule. */
		text-overflow: clip;
	}

	/* Case dessinée avec les tokens : le rendu natif Chromium laisse un
	   artefact hors de la boîte sur les thèmes sombres. */
	.select-cell input[type='checkbox'] {
		position: relative;
		width: 18px;
		height: 18px;
		margin: 0;
		border: 1px solid var(--color-border);
		border-radius: 4px;
		background: var(--color-surface);
		appearance: none;
		cursor: pointer;
	}

	.select-cell input[type='checkbox']:checked,
	.select-cell input[type='checkbox']:indeterminate {
		border-color: var(--color-accent);
		background: var(--color-accent);
	}

	.select-cell input[type='checkbox']:checked::after {
		content: '';
		position: absolute;
		top: 2px;
		left: 5px;
		width: 5px;
		height: 9px;
		border: solid var(--color-on-accent);
		border-width: 0 2px 2px 0;
		transform: rotate(45deg);
	}

	.select-cell input[type='checkbox']:indeterminate::after {
		content: '';
		position: absolute;
		top: 8px;
		left: 4px;
		width: 8px;
		height: 2px;
		background: var(--color-on-accent);
	}

	.select-cell input[type='checkbox']:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
	}

	.select-cell input[type='checkbox']:disabled {
		cursor: default;
		opacity: 0.5;
	}

	.col-year,
	.col-runtime {
		width: 104px;
	}

	.col-rating {
		width: 176px;
	}

	.col-date {
		width: 136px;
	}

	.col-actions {
		width: 96px;
		padding-right: var(--space-16);
		text-align: end;
		/* Les boutons ne doivent pas hériter de l'ellipsis de cellule. */
		text-overflow: clip;
	}

	.row-actions {
		display: inline-flex;
		gap: var(--space-4);
		justify-content: flex-end;
	}

	.row-action {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: var(--space-32);
		height: var(--space-32);
		padding: 0;
		border: 1px solid transparent;
		border-radius: 50%;
		background: transparent;
		color: var(--color-text-muted);
		cursor: pointer;
	}

	.row-action svg {
		width: var(--space-16);
		height: var(--space-16);
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	.row-action.active {
		border-color: var(--color-accent);
		background: var(--color-accent-soft);
		color: var(--color-accent-text);
	}

	.row-action.active[data-testid='media-list-favorite'] svg {
		fill: currentColor;
	}

	.row-action:hover:not(:disabled) {
		background: var(--color-surface);
	}

	.row-action:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
	}

	.row-action:disabled {
		cursor: progress;
		opacity: 0.6;
	}

	.align-end {
		text-align: end;
	}

	.numeric {
		font-variant-numeric: tabular-nums;
	}

	.sort-button {
		display: inline-flex;
		align-items: center;
		justify-content: flex-start;
		gap: var(--space-4);
		width: 100%;
		min-height: 32px;
		padding: 0;
		border: 0;
		background: transparent;
		color: inherit;
		font: inherit;
		font-weight: inherit;
		letter-spacing: inherit;
		cursor: pointer;
	}

	.sort-button.align-end {
		justify-content: flex-end;
	}

	.sort-button:hover {
		color: var(--color-text);
	}

	.sort-button:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
	}

	.sort-icon {
		flex: none;
		width: 12px;
		height: 12px;
		transition: transform 120ms ease;
	}

	.sort-icon.descending {
		transform: rotate(180deg);
	}

	.row-link {
		display: inline-flex;
		align-items: center;
		gap: var(--space-8);
		min-height: 44px;
		max-width: 100%;
		color: var(--color-text);
		text-decoration: none;
	}

	.row-link:hover .name-text {
		text-decoration: underline;
	}

	.row-link:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
		border-radius: var(--radius-sm);
	}

	.folder-icon {
		flex: none;
		width: 18px;
		height: 18px;
		color: var(--color-text-muted);
	}

	.name-text {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.skeleton-bar {
		display: block;
		width: 80%;
		height: 12px;
		border-radius: 999px;
		background: var(--color-surface-raised);
	}

	.skeleton-bar.short {
		width: 40%;
	}

	@media (max-width: 639px) {
		.col-year,
		.col-rating,
		.col-date {
			display: none;
		}

		.col-runtime {
			width: 72px;
		}

		.select-cell {
			width: 44px;
			padding-left: var(--space-8);
		}

		th,
		td {
			padding-right: var(--space-8);
			padding-left: var(--space-8);
		}
	}

	@media (min-width: 1920px) {
		.media-list {
			font-size: var(--font-size-20);
		}

		.row-link {
			min-height: var(--control-tv);
		}

		.col-year,
		.col-runtime {
			width: 128px;
		}

		.col-rating {
			width: 240px;
		}

		.col-date {
			width: 176px;
		}

		.sort-button {
			min-height: 44px;
		}

		.select-cell {
			width: 72px;
		}

		.select-cell input[type='checkbox'] {
			width: 24px;
			height: 24px;
		}

		.select-cell input[type='checkbox']:checked::after {
			top: 3px;
			left: 8px;
			width: 6px;
			height: 12px;
		}

		.select-cell input[type='checkbox']:indeterminate::after {
			top: 11px;
			left: 5px;
			width: 12px;
		}
	}
</style>
