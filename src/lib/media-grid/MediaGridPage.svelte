<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';

	import {
		ApiRequestError,
		createJellyfinApiClient,
		type ItemFilter,
		type ItemSortBy,
		type JellyfinApiClient,
		type SeriesStatus,
		type VideoType
	} from '#lib/api/index.js';
	import {
		defaultStorage,
		getLastUsedServer,
		getServerAddress,
		readCredentials,
		type StorageLike
	} from '#lib/connection/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import { getFocusableElements, trapTabKey } from '#lib/layout/focus-trap.js';
	import {
		createPlaybackRequest,
		shufflePlaybackRequest,
		type PlaybackRequest
	} from '#lib/music/playback.js';
	import { createPrefsStore, libraryViewPref, type PrefsStore } from '#lib/prefs/index.js';
	import { DEVICE_NAME } from '#lib/session/device.js';
	import { getSessionStore } from '#lib/session/session.svelte.js';

	import MediaGrid from './MediaGrid.svelte';
	import {
		fetchMediaGridFilterOptions,
		getMediaGridFilterAvailability,
		type MediaGridFilterOptions
	} from './filter-options.js';
	import {
		MEDIA_GRID_FILTER_KEYS,
		countActiveFilters,
		isFilterActive,
		type MediaGridFilterKey,
		type MediaGridFilters
	} from './filters.js';
	import {
		MEDIA_GRID_ROUTES,
		buildMediaGridRequest,
		getMediaGridSortOptions,
		sortOptionId,
		type MediaGridRoute,
		type MediaGridRouteId,
		type MediaGridSort
	} from './routes.js';
	import { autoCardShape } from './shape.js';
	import { createMediaGridStore } from './store.svelte.js';
	import { parseMediaGridUrlState, setMediaGridUrlState, type MediaGridUrlChanges } from './url.js';

	let {
		routeId,
		client: clientProp = undefined,
		userId: userIdProp = undefined,
		prefs: prefsProp = undefined,
		storage = undefined,
		url = undefined,
		onPlaybackRequest = undefined
	}: {
		routeId: MediaGridRouteId;
		client?: JellyfinApiClient | null;
		userId?: string | null;
		prefs?: PrefsStore;
		storage?: StorageLike | null;
		/** Point d’écriture du hash ; remplaçable en test. */
		url?: MediaGridUrlAdapter;
		onPlaybackRequest?: (request: PlaybackRequest) => void;
	} = $props();

	interface MediaGridUrlAdapter {
		read(): string;
		write(hash: string, mode: 'push' | 'replace'): void;
	}

	const defaultUrl: MediaGridUrlAdapter = {
		read: () => (typeof window === 'undefined' ? '' : window.location.hash),
		write: (hash, mode) => {
			if (typeof window === 'undefined') return;
			if (mode === 'push') window.history.pushState(window.history.state, '', hash);
			else window.history.replaceState(window.history.state, '', hash);
		}
	};
	const urlAdapter = untrack(() => url ?? defaultUrl);

	const i18n = getI18nStore();
	const session = getSessionStore();
	const route: MediaGridRoute = $derived(MEDIA_GRID_ROUTES[routeId]);
	const sortOptions = $derived(getMediaGridSortOptions(route));

	const initialUrl = (() => {
		const hash = urlAdapter.read();
		// Un composant monté hors de sa route (tests, aperçu) n’hérite pas de l’état
		// d’URL d’un autre écran.
		if (hash.length > 0 && hash.split('?')[0] !== `#/${routeId}`) {
			return parseMediaGridUrlState('');
		}
		return parseMediaGridUrlState(hash);
	})();
	let activeParentId = initialUrl.topParentId;
	let panelOpen = $state(false);
	let filterButton = $state<HTMLButtonElement | null>(null);
	let filterPanel = $state<HTMLElement | null>(null);
	let filterOptions = $state.raw<MediaGridFilterOptions | null>(null);
	let filterOptionsStatus = $state.raw<'idle' | 'loading' | 'ready' | 'error'>('idle');
	let storeRef: ReturnType<typeof createMediaGridStore> | null = null;

	// Comme l'accueil : les injections ne sont lues qu'au montage, une session qui
	// change ne reconstruit pas la grille sous le rendu.
	const { resolvedClient, resolvedUserId, prefsStore, sortPref, store } = untrack(() => {
		const storageLike = storage === undefined ? defaultStorage() : storage;

		function resolveClient(): JellyfinApiClient | null {
			const credentials = readCredentials(storageLike);
			const server =
				(session.serverId
					? credentials.Servers.find((entry) => entry.Id === session.serverId)
					: undefined) ?? getLastUsedServer(credentials);
			const baseUrl = server ? getServerAddress(server) : undefined;

			if (!server?.AccessToken || !baseUrl) return null;

			return createJellyfinApiClient({
				baseUrl,
				accessToken: server.AccessToken,
				deviceInfo: { id: session.deviceId, name: DEVICE_NAME }
			});
		}

		const resolvedUserId = userIdProp ?? session.currentUser?.id ?? null;
		const resolvedClient = clientProp !== undefined ? clientProp : resolveClient();
		const prefsStore =
			prefsProp ?? createPrefsStore({ storage: storageLike, userId: resolvedUserId });
		const sortPref = libraryViewPref(route.viewType, null, route.defaultSortBy);
		const stored = prefsStore.get(sortPref);
		// Une valeur de préférence inconnue (version future, ancien écran) ne doit
		// pas désynchroniser la liste déroulante et la requête.
		const storedSortValid = sortOptionId(stored.SortBy, sortOptions) !== null;
		const urlSortValid = initialUrl.sortBy
			? sortOptionId(initialUrl.sortBy, sortOptions) !== null
			: false;
		const initialSort: MediaGridSort = urlSortValid
			? {
					sortBy: initialUrl.sortBy as ItemSortBy[],
					sortOrder: initialUrl.sortOrder ?? stored.SortOrder
				}
			: {
					sortBy: storedSortValid ? (stored.SortBy as ItemSortBy[]) : route.defaultSortBy,
					sortOrder: initialUrl.sortOrder ?? stored.SortOrder
				};
		const initialFilters = initialUrl.hasFilterParam ? initialUrl.filters : (stored.Filters ?? {});

		const store = createMediaGridStore({
			// Les playlists passent par `getPlaylists` (même `/Items`, types et
			// récursivité forcés) ; les autres routes gardent `getItems`.
			fetchPage: async (startIndex, sort, filters) => {
				if (!resolvedClient || !resolvedUserId) {
					throw new ApiRequestError('unauthorized', '/Items');
				}
				const request = buildMediaGridRequest(
					route,
					resolvedUserId,
					sort,
					startIndex,
					filters,
					activeParentId
				);
				return routeId === 'playlists'
					? resolvedClient.getPlaylists(request)
					: resolvedClient.getItems(request);
			},
			initialSort,
			initialFilters,
			initialStartIndex: initialUrl.startIndex,
			onSortChange: (sort) => {
				const filters = storeRef?.filters ?? initialFilters;
				writePreference(sort, filters);
				writeUrl(
					{
						sortBy: [...sort.sortBy],
						sortOrder: sort.sortOrder,
						filters,
						startIndex: 0
					},
					'push'
				);
			},
			onFiltersChange: (filters) => {
				const currentSort = storeRef?.sort ?? initialSort;
				writePreference(currentSort, filters);
				writeUrl(
					{
						sortBy: [...currentSort.sortBy],
						sortOrder: currentSort.sortOrder,
						filters,
						startIndex: 0
					},
					'push'
				);
			},
			onPageChange: (startIndex) => {
				// La première page d’une grille neuve garde une URL nue ; les pages
				// suivantes sont partageables.
				if (startIndex > 0) writeUrl({ startIndex }, 'replace');
			}
		});

		return { resolvedClient, resolvedUserId, prefsStore, sortPref, store };
	});
	storeRef = store;

	const title = $derived(i18n.t(route.titleKey));
	const selectedSort = $derived(sortOptionId(store.sortBy, sortOptions) ?? 'name');
	const orderLabel = $derived(
		store.sortOrder === 'Descending' ? i18n.t('Descending') : i18n.t('Ascending')
	);
	// `CardShape.Auto` de la référence : la forme suit les items une fois chargés.
	const shape = $derived(route.autoShape ? autoCardShape(store.items, route.shape) : route.shape);
	const canPlay = $derived(route.playable === true && store.items.length > 0);
	let queueMessage = $state('');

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

	function readHash(): string {
		return urlAdapter.read();
	}

	function writeUrl(changes: MediaGridUrlChanges, mode: 'push' | 'replace'): void {
		const current = readHash().startsWith('#/') ? readHash() : `#/${routeId}`;
		const next = setMediaGridUrlState(current, changes);
		if (next === readHash()) return;

		urlAdapter.write(next, mode);
	}

	function writePreference(sort: MediaGridSort, filters: MediaGridFilters): void {
		prefsStore.set(sortPref, {
			SortBy: [...sort.sortBy],
			SortOrder: sort.sortOrder,
			...(isFilterActive(filters) ? { Filters: filters } : {})
		});
	}

	function sameSort(left: MediaGridSort, right: MediaGridSort): boolean {
		return (
			left.sortOrder === right.sortOrder &&
			left.sortBy.length === right.sortBy.length &&
			left.sortBy.every((value, index) => value === right.sortBy[index])
		);
	}

	async function loadFilterOptions(): Promise<void> {
		if (!resolvedClient || !resolvedUserId) {
			filterOptionsStatus = 'error';
			return;
		}

		filterOptionsStatus = 'loading';
		const options = await fetchMediaGridFilterOptions({
			client: resolvedClient,
			userId: resolvedUserId,
			route,
			parentId: activeParentId
		});

		if (options) {
			filterOptions = options;
			filterOptionsStatus = 'ready';
		} else {
			filterOptions = null;
			filterOptionsStatus = 'error';
		}
	}

	function onSortChange(event: Event): void {
		const value = (event.currentTarget as HTMLSelectElement).value;
		const option = sortOptions.find((candidate) => candidate.id === value);
		if (!option) return;

		void store.setSort({ sortBy: option.sortBy, sortOrder: store.sortOrder });
	}

	function toggleOrder(): void {
		void store.setSort({
			sortBy: store.sortBy,
			sortOrder: store.sortOrder === 'Ascending' ? 'Descending' : 'Ascending'
		});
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

	/** Prépare la file de lecture (#22) ; aucun lecteur en M2/M3. */
	function prepareQueue(shuffle: boolean): void {
		const request = createPlaybackRequest(store.items, { source: 'library' });
		if (!request) return;

		const prepared = shuffle ? shufflePlaybackRequest(request) : request;
		onPlaybackRequest?.(prepared);
		queueMessage = i18n.t('App.MusicQueueReady', [String(prepared.itemIds.length)]);
	}

	onMount(() => {
		void store.load();
		void loadFilterOptions();

		// Une préférence non triviale sans état d'URL rend l'entrée d'historique
		// partageable, sans ajouter de paramètres aux grilles neuves.
		if (
			!initialUrl.hasFilterParam &&
			!initialUrl.sortBy &&
			!initialUrl.sortOrder &&
			(isFilterActive(storeRef?.filters) ||
				!sameSort(
					{
						sortBy: (storeRef?.sortBy ?? route.defaultSortBy) as readonly ItemSortBy[],
						sortOrder: storeRef?.sortOrder ?? 'Ascending'
					},
					{ sortBy: route.defaultSortBy, sortOrder: 'Ascending' }
				))
		) {
			writeUrl(
				{
					sortBy: [...(storeRef?.sortBy ?? route.defaultSortBy)],
					sortOrder: storeRef?.sortOrder ?? 'Ascending',
					filters: storeRef?.filters ?? {},
					startIndex: initialUrl.startIndex
				},
				'replace'
			);
		}
	});
</script>

<div class="library-page" data-testid="media-grid-page" data-route-id={routeId}>
	<div class="page-header">
		<h1 class="page-title">{title}</h1>

		<div class="toolbar">
			<div class="sort-group" role="group" aria-label={i18n.t('Sort')}>
				<label class="sort-label" for={`${routeId}-sort`}>{i18n.t('Sort')}</label>
				<select
					id={`${routeId}-sort`}
					class="sort-select"
					value={selectedSort}
					onchange={onSortChange}
				>
					{#each sortOptions as option (option.id)}
						<option value={option.id}>{i18n.t(option.labelKey)}</option>
					{/each}
				</select>
				<button class="order-button" type="button" onclick={toggleOrder}>
					{orderLabel}
				</button>
			</div>

			{#if showFilterBar}
				<div class="filter-bar" data-testid="media-grid-filter-bar">
					<div class="filter-anchor">
						<button
							bind:this={filterButton}
							class="filter-toggle"
							type="button"
							aria-expanded={panelOpen}
							aria-controls={`${routeId}-filter-panel`}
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
								id={`${routeId}-filter-panel`}
								class="filter-panel"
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
									<section
										class="filter-section"
										aria-labelledby={`${routeId}-filter-${section.id}`}
									>
										<h2 id={`${routeId}-filter-${section.id}`} class="filter-section-title">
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

			{#if route.playable}
				<div class="play-group" role="group" aria-label={i18n.t('Play')}>
					<button
						class="play-button primary"
						type="button"
						disabled={!canPlay}
						onclick={() => prepareQueue(false)}
					>
						{i18n.t('HeaderPlayAll')}
					</button>
					<button
						class="play-button"
						type="button"
						disabled={!canPlay}
						onclick={() => prepareQueue(true)}
					>
						{i18n.t('Shuffle')}
					</button>
				</div>
			{/if}
		</div>

		{#if route.playable}
			<p class="queue-status" role="status" aria-live="polite">{queueMessage}</p>
		{/if}
	</div>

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

	<MediaGrid
		grid={store}
		{shape}
		skeletonShape={route.autoShape ? 'backdrop' : shape}
		baseUrl={resolvedClient?.baseUrl ?? ''}
		accessToken={resolvedClient?.accessToken}
	/>
</div>

<style>
	.library-page {
		display: flex;
		flex-direction: column;
		width: 100%;
		max-width: var(--content-max);
		min-width: 0;
		margin: 0 auto;
		padding: var(--space-24) var(--space-16) calc(var(--space-48) + var(--safe-area-bottom));
	}

	.page-header {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-12) var(--space-24);
		margin-bottom: var(--space-24);
	}

	.page-title {
		margin: 0;
		font-size: var(--font-size-32);
		line-height: var(--line-height-tight);
		letter-spacing: -0.02em;
		text-wrap: balance;
	}

	.toolbar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-12) var(--space-24);
	}

	.sort-group,
	.play-group,
	.filter-bar {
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
	.play-button,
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
	}

	.order-button,
	.play-button,
	.filter-toggle,
	.clear-filters {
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

	.order-button:hover,
	.play-button:hover:not(:disabled),
	.filter-toggle:hover,
	.clear-filters:hover {
		border-color: var(--color-accent);
		background: var(--color-surface-raised);
	}

	.play-button.primary:hover:not(:disabled) {
		background: var(--color-accent-soft);
		color: var(--color-text);
	}

	.play-button:disabled {
		border-color: var(--color-border);
		background: var(--color-surface);
		color: var(--color-text-muted);
		cursor: not-allowed;
	}

	.sort-select:focus-visible,
	.order-button:focus-visible,
	.play-button:focus-visible,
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

	.queue-status {
		flex-basis: 100%;
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
	}

	.queue-status:empty {
		display: none;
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
		.library-page {
			padding-right: var(--space-24);
			padding-left: var(--space-24);
		}

		.page-title {
			font-size: var(--font-size-40);
		}

		.filter-panel {
			grid-template-columns: repeat(2, minmax(0, 1fr));
			padding: var(--space-24);
		}
	}

	@media (min-width: 1024px) {
		.library-page {
			padding: var(--space-32) var(--space-32) calc(var(--space-64) + var(--safe-area-bottom));
		}

		.filter-panel {
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}
	}

	@media (min-width: 1920px) {
		.sort-select,
		.order-button,
		.play-button,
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
