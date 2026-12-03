<script lang="ts">
	/* eslint-disable svelte/no-navigation-without-resolve -- liens hash du routeur de la référence (#60) */
	import { onMount, untrack } from 'svelte';
	import { SvelteURLSearchParams } from 'svelte/reactivity';

	import type { JellyfinApiClient } from '#lib/api/index.js';
	import DashboardShell from '#lib/dashboard/DashboardShell.svelte';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import type { MatchedResolution } from '#lib/router/match.js';
	import { getSessionStore } from '#lib/session/session.svelte.js';
	import type { StorageLike } from '#lib/connection/index.js';
	import Empty from '#lib/ui/states/Empty.svelte';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import { resolvePluginsClient } from './client.js';
	import {
		filterPluginEntries,
		pluginCategoryLabelKey,
		pluginImageUrl,
		pluginStatusKey,
		type PluginStatusOption
	} from './model.js';
	import { PluginsStore } from './store.svelte.js';

	let {
		resolution,
		client: clientProp = undefined,
		store: storeProp = undefined,
		storage = undefined
	}: {
		resolution: MatchedResolution;
		client?: JellyfinApiClient | null;
		store?: PluginsStore;
		storage?: StorageLike | null;
	} = $props();

	const i18n = getI18nStore();
	const session = getSessionStore();

	const CATEGORIES = [
		'administration',
		'general',
		'anime',
		'books',
		'livetv',
		'moviesandshows',
		'music',
		'subtitles',
		'other'
	] as const;

	const STATUS_OPTIONS: ReadonlyArray<{ value: PluginStatusOption; labelKey: string }> = [
		{ value: 'all', labelKey: 'All' },
		{ value: 'available', labelKey: 'LabelAvailable' },
		{ value: 'installed', labelKey: 'LabelInstalled' }
	];

	function readStatus(value: string | null): PluginStatusOption {
		return value === 'all' || value === 'available' ? value : 'installed';
	}

	const initial = untrack(() => ({
		status: readStatus(resolution.rawQuery.get('status')),
		category: resolution.rawQuery.get('category') ?? '',
		query: resolution.rawQuery.get('query') ?? ''
	}));

	let status = $state<PluginStatusOption>(initial.status);
	let category = $state(initial.category);
	let query = $state(initial.query);

	const { store, client } = untrack(() => {
		const resolvedClient =
			clientProp !== undefined ? clientProp : resolvePluginsClient(session, storage);
		return {
			store: storeProp ?? new PluginsStore({ client: resolvedClient }),
			client: resolvedClient
		};
	});

	/* Logos dont le chargement a échoué, par URL : le repli puzzle est statique. */
	let failedLogos = $state<Record<string, boolean>>({});

	const baseUrl = $derived(client?.baseUrl);

	const entries = $derived(store.entries);
	const filtered = $derived(filterPluginEntries(entries, { status, category, query }));
	const filteredByQuery = $derived(filterPluginEntries(entries, { status, category, query: '' }));
	const isFiltered = $derived(status !== 'installed' || category !== '' || query.trim() !== '');

	onMount(() => {
		void store.loadPlugins();
	});

	function writeFilters(): void {
		if (typeof window === 'undefined') return;

		const params = new SvelteURLSearchParams();
		if (status !== 'installed') params.set('status', status);
		if (category) params.set('category', category);
		if (query.trim()) params.set('query', query.trim());
		const search = params.toString();
		const hash = `#/dashboard/plugins${search ? `?${search}` : ''}`;
		if (window.location.hash !== hash) {
			window.history.replaceState(window.history.state, '', hash);
		}
	}

	function selectStatus(value: PluginStatusOption): void {
		status = value;
		writeFilters();
	}

	function selectCategory(value: string): void {
		category = value;
		writeFilters();
	}

	function onSearch(event: Event): void {
		query = (event.currentTarget as HTMLInputElement).value;
		writeFilters();
	}

	function viewAll(): void {
		status = 'all';
		category = '';
		query = '';
		writeFilters();
	}

	function pluginHref(id: string, name: string): string {
		return `#/dashboard/plugins/${id}?name=${encodeURIComponent(name)}`;
	}
</script>

<DashboardShell {resolution}>
	{#if store.restartRequired}
		<div class="state-banner" role="status">
			{i18n.t('App.PluginRestartRequired')}
		</div>
	{/if}

	{#if store.catalogStatus === 'error'}
		<div class="alert" role="alert">
			{i18n.t('App.PluginCatalogUnavailable')}
		</div>
	{/if}

	<div class="toolbar">
		<a class="button" href="#/dashboard/plugins/repositories">
			{i18n.t('ManageRepositories')}
		</a>

		<div class="search">
			<label for="plugins-search">{i18n.t('App.PluginSearch')}</label>
			<input
				id="plugins-search"
				type="search"
				value={query}
				autocomplete="off"
				oninput={onSearch}
			/>
		</div>
	</div>

	<div class="filters">
		<div class="filter-row" role="group" aria-label={i18n.t('App.PluginFilterStatus')}>
			{#each STATUS_OPTIONS as option (option.value)}
				<button
					type="button"
					class="chip"
					class:active={status === option.value}
					aria-pressed={status === option.value}
					onclick={() => selectStatus(option.value)}
				>
					{i18n.t(option.labelKey)}
				</button>
			{/each}
		</div>

		<div class="filter-row" role="group" aria-label={i18n.t('App.PluginFilterCategory')}>
			<button
				type="button"
				class="chip"
				class:active={category === ''}
				aria-pressed={category === ''}
				onclick={() => selectCategory('')}
			>
				{i18n.t('All')}
			</button>
			{#each CATEGORIES as value (value)}
				<button
					type="button"
					class="chip"
					class:active={category === value}
					aria-pressed={category === value}
					onclick={() => selectCategory(value)}
				>
					{i18n.t(pluginCategoryLabelKey(value))}
				</button>
			{/each}
		</div>
	</div>

	{#if store.pluginsStatus === 'loading' || store.pluginsStatus === 'idle'}
		<Loading label={i18n.t('TabPlugins')} variant="cards" />
	{:else if store.pluginsStatus === 'error'}
		<ErrorState
			error={store.pluginsError}
			title={i18n.t('PluginsLoadError')}
			onRetry={() => store.loadPlugins()}
		/>
	{:else if filtered.length === 0}
		<Empty
			title={i18n.t('App.PluginNoResults')}
			description={query.trim()
				? i18n.t('SearchResultsEmpty', [query.trim()])
				: i18n.t('NoSubtitleSearchResultsFound')}
			actionLabel={isFiltered && filteredByQuery.length > 0 ? i18n.t('ViewAllPlugins') : undefined}
			onAction={viewAll}
		/>
	{:else}
		<ul class="grid" data-testid="plugins-list">
			{#each filtered as entry (entry.id)}
				{@const logo = pluginImageUrl(entry, baseUrl)}
				<li class="card">
					<a class="card-link" href={pluginHref(entry.id, entry.name)}>
						<span class="logo" aria-hidden="true">
							{#if logo && !failedLogos[logo]}
								<img
									class="logo-image"
									data-testid="plugin-logo"
									src={logo}
									alt=""
									width="40"
									height="40"
									loading="lazy"
									decoding="async"
									onerror={() => {
										failedLogos[logo] = true;
									}}
								/>
							{:else}
								<svg
									data-testid="plugin-logo-fallback"
									viewBox="0 0 24 24"
									width="24"
									height="24"
									fill="none"
									stroke="currentColor"
									stroke-width="1.6"
									stroke-linecap="round"
									stroke-linejoin="round"
									focusable="false"
								>
									<path
										d="M20.5 11H19V7a2 2 0 0 0-2-2h-4V3.5a2.5 2.5 0 0 0-5 0V5H4a2 2 0 0 0-2 2v4h1.5a2.5 2.5 0 0 1 0 5H2v4a2 2 0 0 0 2 2h4v-1.5a2.5 2.5 0 0 1 5 0V21h4a2 2 0 0 0 2-2v-4h1.5a2.5 2.5 0 0 0 0-5z"
									/>
								</svg>
							{/if}
						</span>
						<span class="content">
							<span class="card-title">{entry.name}</span>
							<span class="meta">
								{#if entry.version?.version}
									<span>{i18n.t('App.PluginVersionLabel', [entry.version.version])}</span>
								{/if}
								<span class="status">{i18n.t(pluginStatusKey(entry.status))}</span>
							</span>
							{#if entry.description}
								<span class="description">{entry.description}</span>
							{/if}
							{#if entry.updateAvailable && entry.latestVersion?.version}
								<span class="badge">
									{i18n.t('App.PluginUpdateAvailable', [entry.latestVersion.version])}
								</span>
							{/if}
						</span>
					</a>
				</li>
			{/each}
		</ul>
	{/if}
</DashboardShell>

<style>
	.state-banner,
	.alert {
		margin: 0 0 var(--space-16);
		padding: var(--space-12) var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		font-size: var(--font-size-14);
		line-height: var(--line-height-body);
	}

	.state-banner {
		border-color: var(--color-accent);
		background: var(--color-accent-soft);
		color: var(--color-text);
	}

	.alert {
		border-color: var(--color-danger);
		background: var(--color-danger-soft);
		color: var(--color-text);
	}

	.toolbar {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		gap: var(--space-12);
		justify-content: space-between;
		margin-bottom: var(--space-16);
	}

	.button {
		display: inline-flex;
		align-items: center;
		min-height: var(--control-min);
		padding: 0 var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-bold);
		text-decoration: none;
	}

	.button:hover {
		border-color: var(--color-accent);
		background: var(--color-surface-raised);
	}

	.search {
		display: flex;
		flex: 1 1 220px;
		flex-direction: column;
		gap: var(--space-4);
		max-width: 320px;
	}

	.search label {
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-medium);
	}

	.search input {
		width: 100%;
		min-height: var(--control-min);
		padding: 0 var(--space-12);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-bg);
		color: var(--color-text);
		font: inherit;
	}

	.filters {
		display: flex;
		flex-direction: column;
		gap: var(--space-8);
		margin-bottom: var(--space-24);
	}

	.filter-row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-8);
	}

	.chip {
		flex: none;
		min-height: var(--control-min);
		padding: 0 var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: 999px;
		background: var(--color-surface);
		color: var(--color-text-muted);
		font: inherit;
		font-size: var(--font-size-14);
		cursor: pointer;
	}

	.chip:hover {
		border-color: var(--color-accent);
		color: var(--color-text);
	}

	.chip.active {
		border-color: var(--color-accent);
		background: var(--color-accent-soft);
		color: var(--color-text);
		font-weight: var(--font-weight-bold);
	}

	.grid {
		display: grid;
		grid-template-columns: 1fr;
		gap: var(--space-16);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.card {
		min-width: 0;
	}

	.card-link {
		display: flex;
		gap: var(--space-16);
		height: 100%;
		padding: var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
		color: var(--color-text);
		text-decoration: none;
	}

	.card-link:hover {
		border-color: var(--color-accent);
		background: var(--color-surface-raised);
	}

	.logo {
		display: grid;
		flex: none;
		place-items: center;
		width: calc(var(--space-32) + var(--space-8));
		height: calc(var(--space-32) + var(--space-8));
		overflow: hidden;
		border-radius: var(--radius-sm);
		background: var(--color-accent-soft);
		color: var(--color-accent-text);
	}

	.logo-image {
		display: block;
		width: calc(var(--space-32) + var(--space-8));
		height: calc(var(--space-32) + var(--space-8));
		object-fit: cover;
	}

	.content {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		min-width: 0;
	}

	.card-title {
		font-size: var(--font-size-16);
		font-weight: var(--font-weight-bold);
		line-height: var(--line-height-tight);
		overflow-wrap: anywhere;
	}

	.meta {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-8);
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
	}

	.status {
		font-weight: var(--font-weight-medium);
	}

	.description {
		display: -webkit-box;
		overflow: hidden;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
		line-height: var(--line-height-body);
		line-clamp: 3;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 3;
	}

	.badge {
		align-self: flex-start;
		padding: var(--space-4) var(--space-8);
		border-radius: var(--radius-sm);
		background: var(--color-accent-soft);
		color: var(--color-accent-text);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-bold);
	}

	@media (min-width: 640px) {
		.grid {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}

	@media (min-width: 960px) {
		.grid {
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}
	}

	@media (min-width: 1920px) {
		.button,
		.search input,
		.chip {
			min-height: var(--control-tv);
			font-size: var(--font-size-20);
		}

		.grid {
			grid-template-columns: repeat(4, minmax(0, 1fr));
		}
	}
</style>
