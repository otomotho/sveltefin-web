<script lang="ts">
	/**
	 * Bouton « Filtrer », panneau flottant et puces actives.
	 *
	 * Extrait de `MediaGridPage` (#29) pour être partagé sans duplication avec
	 * la vue liste (#30) : mêmes sections, même piégeage du focus, mêmes
	 * testids. Le store fourni porte les filtres et leur persistance d'URL.
	 */
	import { onMount, tick } from 'svelte';

	import type { ItemFilter, SeriesStatus, VideoType } from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import { getFocusableElements, trapTabKey } from '#lib/layout/focus-trap.js';

	import {
		fetchMediaGridFilterOptions,
		getMediaGridFilterAvailability,
		type MediaGridFilterOptions
	} from './filter-options.js';
	import {
		MEDIA_GRID_FILTER_KEYS,
		countActiveFilters,
		type MediaGridFilterKey,
		type MediaGridFilters
	} from './filters.js';
	import type { MediaGridRoute } from './routes.js';
	import type { MediaGridStore } from './store.svelte.js';

	let {
		store,
		route,
		client,
		userId,
		parentId = null,
		idPrefix = 'media-grid',
		panelAlign = 'end'
	}: {
		store: Pick<MediaGridStore, 'filters' | 'setFilters'>;
		route: Pick<MediaGridRoute, 'viewType' | 'includeItemTypes'>;
		client: Parameters<typeof fetchMediaGridFilterOptions>[0]['client'] | null;
		userId: string | null;
		parentId?: string | null;
		idPrefix?: string;
		/** Côté d'ancrage du panneau : `end` pour une barre à droite, `start` à gauche. */
		panelAlign?: 'start' | 'end';
	} = $props();

	const i18n = getI18nStore();
	let panelOpen = $state(false);
	let filterButton = $state<HTMLButtonElement | null>(null);
	let filterPanel = $state<HTMLElement | null>(null);
	let filterOptions = $state.raw<MediaGridFilterOptions | null>(null);
	let filterOptionsStatus = $state.raw<'idle' | 'loading' | 'ready' | 'error'>('idle');

	interface FilterOptionItem {
		readonly value: string;
		readonly label: string;
	}

	interface FilterGroup {
		readonly filterKey: MediaGridFilterKey;
		readonly options: readonly FilterOptionItem[];
	}

	interface FilterSection {
		readonly id: string;
		readonly titleKey: string;
		readonly groups: readonly FilterGroup[];
	}

	const statusOptions: readonly FilterOptionItem[] = [
		{ value: 'IsPlayed' satisfies ItemFilter, label: i18n.t('Played') },
		{ value: 'IsUnplayed' satisfies ItemFilter, label: i18n.t('Unplayed') },
		{ value: 'IsFavorite' satisfies ItemFilter, label: i18n.t('Favorite') },
		{ value: 'IsResumable' satisfies ItemFilter, label: i18n.t('ContinueWatching') }
	];

	const videoBasicOptions: readonly FilterOptionItem[] = [
		{ value: 'IsSD', label: 'SD' },
		{ value: 'IsHD', label: 'HD' },
		{ value: 'Is4K', label: '4K' },
		{ value: 'Is3D', label: '3D' }
	];

	const videoTypesOptions: readonly FilterOptionItem[] = [
		{ value: 'Dvd' satisfies VideoType, label: 'DVD' },
		{ value: 'BluRay' satisfies VideoType, label: 'Blu-ray' },
		{ value: 'Iso' satisfies VideoType, label: 'ISO' }
	];

	const seriesStatusOptions: readonly FilterOptionItem[] = [
		{ value: 'Continuing' satisfies SeriesStatus, label: i18n.t('Continuing') },
		{ value: 'Ended' satisfies SeriesStatus, label: i18n.t('Ended') },
		{ value: 'Unreleased' satisfies SeriesStatus, label: i18n.t('Unreleased') }
	];

	const sections = $derived.by((): FilterSection[] => {
		const options = filterOptions;
		if (!options) return [];

		const availability = getMediaGridFilterAvailability(route.viewType);
		const list: FilterSection[] = [];
		const push = (id: string, titleKey: string, groups: FilterGroup[]): void => {
			const filled = groups.filter((group) => group.options.length > 0);
			if (filled.length > 0) list.push({ id, titleKey, groups: filled });
		};

		push('genres', 'Genres', [
			{ filterKey: 'Genres', options: options.genres.map((value) => ({ value, label: value })) }
		]);
		push('years', 'HeaderYears', [
			{
				filterKey: 'Years',
				options: options.years.map((value) => ({ value: String(value), label: String(value) }))
			}
		]);
		push('officialRatings', 'HeaderParentalRatings', [
			{
				filterKey: 'OfficialRatings',
				options: options.officialRatings.map((value) => ({ value, label: value }))
			}
		]);
		push('tags', 'Tags', [
			{ filterKey: 'Tags', options: options.tags.map((value) => ({ value, label: value })) }
		]);
		push('status', 'Filters', [{ filterKey: 'Status', options: statusOptions }]);
		if (availability.videoTypes) {
			push('videoTypes', 'HeaderVideoType', [
				{ filterKey: 'VideoBasicFilter', options: videoBasicOptions },
				{ filterKey: 'VideoTypes', options: videoTypesOptions }
			]);
		}
		if (availability.seriesStatus) {
			push('seriesStatus', 'HeaderSeriesStatus', [
				{ filterKey: 'SeriesStatus', options: seriesStatusOptions }
			]);
		}
		if (availability.studios) {
			push('studios', 'Studios', [
				{
					filterKey: 'StudioIds',
					options: options.studios
						.filter((studio) => studio.Id && studio.Name)
						.map((studio) => ({ value: studio.Id as string, label: studio.Name as string }))
				}
			]);
		}
		if (availability.people) {
			push('people', 'People', [
				{
					filterKey: 'PersonIds',
					options: options.people
						.filter((person) => person.Id && person.Name)
						.map((person) => ({ value: person.Id as string, label: person.Name as string }))
				}
			]);
		}
		if (availability.languages) {
			push('audioLanguages', 'AudioLanguages', [
				{
					filterKey: 'AudioLanguages',
					options: options.audioLanguages
						.filter((language) => language.Name)
						.map((language) => ({
							value: language.Name as string,
							label: language.Value ?? (language.Name as string)
						}))
				}
			]);
			push('subtitleLanguages', 'SubtitleLanguages', [
				{
					filterKey: 'SubtitleLanguages',
					options: options.subtitleLanguages
						.filter((language) => language.Name)
						.map((language) => ({
							value: language.Name as string,
							label: language.Value ?? (language.Name as string)
						}))
				}
			]);
		}

		return list;
	});

	interface FilterChip {
		readonly id: string;
		readonly filterKey: MediaGridFilterKey;
		readonly value: string | number;
		readonly label: string;
		readonly sectionLabel: string;
	}

	const chips = $derived.by((): FilterChip[] => {
		const list: FilterChip[] = [];

		for (const filterKey of MEDIA_GRID_FILTER_KEYS) {
			const values = store.filters[filterKey] as readonly (string | number)[] | undefined;
			if (!values) continue;

			const section = sections.find((candidate) =>
				candidate.groups.some((group) => group.filterKey === filterKey)
			);
			const group = section?.groups.find((candidate) => candidate.filterKey === filterKey);
			const sectionLabel = section ? i18n.t(section.titleKey) : i18n.t('Filters');

			for (const value of values) {
				const option = group?.options.find((candidate) => candidate.value === String(value));
				list.push({
					id: `${filterKey}:${String(value)}`,
					filterKey,
					value,
					label: option?.label ?? String(value),
					sectionLabel
				});
			}
		}

		return list;
	});

	const activeFilterCount = $derived(countActiveFilters(store.filters));
	const showFilterBar = $derived(filterOptionsStatus === 'ready' && sections.length > 0);

	async function loadFilterOptions(): Promise<void> {
		if (!client || !userId) {
			filterOptionsStatus = 'error';
			return;
		}

		filterOptionsStatus = 'loading';
		const options = await fetchMediaGridFilterOptions({
			client,
			userId,
			route,
			parentId
		});

		if (options) {
			filterOptions = options;
			filterOptionsStatus = 'ready';
		} else {
			filterOptions = null;
			filterOptionsStatus = 'error';
		}
	}

	function isChecked(filterKey: MediaGridFilterKey, value: string): boolean {
		const values = store.filters[filterKey] as readonly (string | number)[] | undefined;
		return values?.some((entry) => String(entry) === value) ?? false;
	}

	function filtersWithValue(
		filterKey: MediaGridFilterKey,
		value: string,
		remove: boolean
	): MediaGridFilters {
		const typed: string | number = filterKey === 'Years' ? Number(value) : value;
		const current = (store.filters[filterKey] ?? []) as (string | number)[];
		const next = remove
			? current.filter((entry) => entry !== typed)
			: current.includes(typed)
				? current.filter((entry) => entry !== typed)
				: [...current, typed];
		const filters: MediaGridFilters = { ...store.filters };

		if (next.length > 0) {
			(filters as Record<string, unknown>)[filterKey] = next;
		} else {
			delete (filters as Record<string, unknown>)[filterKey];
		}

		return filters;
	}

	function toggleFilter(filterKey: MediaGridFilterKey, value: string): void {
		void store.setFilters(filtersWithValue(filterKey, value, false));
	}

	function removeFilter(filterKey: MediaGridFilterKey, value: string | number): void {
		void store.setFilters(filtersWithValue(filterKey, String(value), true));
	}

	function clearFilters(): void {
		void store.setFilters({});
	}

	async function openFilterPanel(): Promise<void> {
		panelOpen = true;
		await tick();
		(getFocusableElements(filterPanel)[0] ?? filterPanel)?.focus();
	}

	function closeFilterPanel(restoreFocus = true): void {
		if (!panelOpen) return;
		panelOpen = false;
		if (restoreFocus) filterButton?.focus();
	}

	function toggleFilterPanel(): void {
		if (panelOpen) closeFilterPanel();
		else void openFilterPanel();
	}

	// Panneau flottant : Échap et clic extérieur ferment, Tab reste dans le
	// dialogue, et le focus revient au bouton « Filtrer ».
	$effect(() => {
		if (!panelOpen) return;

		function onKeydown(event: KeyboardEvent): void {
			if (event.key === 'Escape') {
				event.preventDefault();
				closeFilterPanel();
				return;
			}
			trapTabKey(filterPanel, event);
		}

		function onPointerDown(event: PointerEvent): void {
			const target = event.target;
			if (!(target instanceof Node)) return;
			if (filterPanel?.contains(target) || filterButton?.contains(target)) return;
			closeFilterPanel();
		}

		document.addEventListener('keydown', onKeydown);
		document.addEventListener('pointerdown', onPointerDown, true);
		return () => {
			document.removeEventListener('keydown', onKeydown);
			document.removeEventListener('pointerdown', onPointerDown, true);
		};
	});

	onMount(() => {
		void loadFilterOptions();
	});
</script>

{#if showFilterBar}
	<div class="filter-bar" data-testid="media-grid-filter-bar">
		<div class="filter-anchor">
			<button
				bind:this={filterButton}
				class="filter-toggle"
				type="button"
				aria-expanded={panelOpen}
				aria-controls={`${idPrefix}-filter-panel`}
				onclick={toggleFilterPanel}
			>
				{i18n.t('Filter')}
				{#if activeFilterCount > 0}
					<span class="filter-count" aria-hidden="true">{activeFilterCount}</span>
				{/if}
			</button>

			{#if panelOpen}
				<div
					bind:this={filterPanel}
					id={`${idPrefix}-filter-panel`}
					class="filter-panel"
					class:align-start={panelAlign === 'start'}
					data-testid="media-grid-filter-panel"
					role="dialog"
					aria-modal="true"
					aria-label={i18n.t('Filters')}
					tabindex="-1"
				>
					<button
						class="filter-close"
						type="button"
						aria-label={i18n.t('ButtonClose')}
						onclick={() => closeFilterPanel()}
					>
						<svg viewBox="0 0 16 16" aria-hidden="true">
							<path
								d="M4 4l8 8M12 4l-8 8"
								fill="none"
								stroke="currentColor"
								stroke-width="1.5"
								stroke-linecap="round"
							/>
						</svg>
					</button>

					{#each sections as section (section.id)}
						<section class="filter-section" aria-labelledby={`${idPrefix}-filter-${section.id}`}>
							<h2 id={`${idPrefix}-filter-${section.id}`} class="filter-section-title">
								{i18n.t(section.titleKey)}
							</h2>
							{#each section.groups as group (group.filterKey)}
								<ul class="filter-options">
									{#each group.options as option (option.value)}
										<li>
											<label class="filter-option">
												<input
													type="checkbox"
													checked={isChecked(group.filterKey, option.value)}
													onchange={() => toggleFilter(group.filterKey, option.value)}
												/>
												<span>{option.label}</span>
											</label>
										</li>
									{/each}
								</ul>
							{/each}
						</section>
					{/each}
				</div>
			{/if}
		</div>

		{#if activeFilterCount > 0}
			<button class="clear-filters" type="button" onclick={clearFilters}>
				{i18n.t('ResetFilters')}
			</button>
		{/if}
	</div>
{/if}

{#if activeFilterCount > 0}
	<ul class="filter-chips" data-testid="media-grid-filter-chips" aria-label={i18n.t('Filters')}>
		{#each chips as chip (chip.id)}
			<li>
				<button
					class="filter-chip"
					type="button"
					aria-label={i18n.t('App.RemoveFilter', [`${chip.sectionLabel} : ${chip.label}`])}
					onclick={() => removeFilter(chip.filterKey, chip.value)}
				>
					<span>{chip.sectionLabel} : {chip.label}</span>
					<svg class="filter-chip-remove" viewBox="0 0 16 16" aria-hidden="true">
						<path
							d="M4 4l8 8M12 4l-8 8"
							fill="none"
							stroke="currentColor"
							stroke-width="1.5"
							stroke-linecap="round"
						/>
					</svg>
				</button>
			</li>
		{/each}
	</ul>
{/if}

<style>
	.filter-bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-8);
	}

	.filter-toggle,
	.clear-filters {
		min-height: var(--control-min);
		padding: 0 var(--space-12);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font-family: var(--font-sans);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-bold);
		cursor: pointer;
	}

	.filter-toggle {
		display: inline-flex;
		align-items: center;
		gap: var(--space-8);
	}

	.filter-count {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 20px;
		height: 20px;
		padding: 0 var(--space-4);
		border-radius: 999px;
		background: var(--color-accent);
		color: var(--color-on-accent);
		font-size: var(--font-size-12);
		font-variant-numeric: tabular-nums;
	}

	.clear-filters {
		border-color: transparent;
		background: transparent;
		color: var(--color-accent-text);
	}

	.filter-toggle:hover,
	.clear-filters:hover {
		border-color: var(--color-accent);
		background: var(--color-surface-raised);
	}

	.filter-toggle:focus-visible,
	.clear-filters:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
	}

	.filter-anchor {
		position: relative;
		display: inline-flex;
	}

	.filter-panel {
		position: absolute;
		top: calc(100% + var(--space-8));
		right: 0;
		z-index: 30;
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		width: min(720px, calc(100vw - var(--space-48)));
		max-height: min(70vh, 640px);
		overflow-y: auto;
		overscroll-behavior: contain;
		gap: var(--space-16);
		padding: var(--space-24);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface-raised);
		box-shadow: var(--shadow-card);
	}

	.filter-panel.align-start {
		right: auto;
		left: 0;
	}

	.filter-close {
		position: absolute;
		top: var(--space-8);
		right: var(--space-8);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 32px;
		height: 32px;
		padding: 0;
		border: 0;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--color-text-muted);
		cursor: pointer;
	}

	.filter-close svg {
		width: 16px;
		height: 16px;
	}

	.filter-close:hover {
		background: var(--color-surface);
		color: var(--color-text);
	}

	.filter-close:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
	}

	.filter-section {
		min-width: 0;
	}

	.filter-section-title {
		margin: 0 0 var(--space-8);
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-bold);
	}

	.filter-options {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
		gap: var(--space-4) var(--space-12);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.filter-option {
		display: flex;
		align-items: center;
		gap: var(--space-8);
		min-height: var(--control-min);
		font-size: var(--font-size-14);
		cursor: pointer;
	}

	.filter-option input {
		width: 16px;
		height: 16px;
		accent-color: var(--color-accent);
	}

	.filter-option input:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
	}

	.filter-chips {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-8);
		margin: 0 0 var(--space-16);
		padding: 0;
		list-style: none;
	}

	.filter-chip {
		display: inline-flex;
		align-items: center;
		gap: var(--space-8);
		min-height: 32px;
		padding: 0 var(--space-12);
		border: 1px solid var(--color-border);
		border-radius: 999px;
		background: var(--color-surface-raised);
		color: var(--color-text);
		font-family: var(--font-sans);
		font-size: var(--font-size-14);
		cursor: pointer;
	}

	.filter-chip:hover {
		border-color: var(--color-accent);
	}

	.filter-chip:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
	}

	.filter-chip-remove {
		width: 12px;
		height: 12px;
		color: var(--color-text-muted);
		flex: none;
	}

	@media (max-width: 639px) {
		.filter-panel {
			position: fixed;
			top: calc(var(--header-height) + var(--space-8));
			right: var(--space-8);
			bottom: var(--space-8);
			left: var(--space-8);
			width: auto;
			max-height: none;
		}
	}

	@media (min-width: 640px) {
		.filter-panel {
			grid-template-columns: repeat(2, minmax(0, 1fr));
			padding: var(--space-24);
		}
	}

	@media (min-width: 1024px) {
		.filter-panel {
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}
	}

	@media (min-width: 1920px) {
		.filter-toggle,
		.clear-filters {
			min-height: var(--control-tv);
			font-size: var(--font-size-20);
		}

		.filter-panel {
			grid-template-columns: repeat(4, minmax(0, 1fr));
		}
	}
</style>
