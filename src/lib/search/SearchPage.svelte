<script lang="ts">
	import { onMount, untrack } from 'svelte';

	import { createJellyfinApiClient, type JellyfinApiClient } from '#lib/api/index.js';
	import {
		defaultStorage,
		getLastUsedServer,
		getServerAddress,
		readCredentials,
		type StorageLike
	} from '#lib/connection/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import MediaGridList from '#lib/media-grid/MediaGridList.svelte';
	import { DEVICE_NAME } from '#lib/session/device.js';
	import { getSessionStore } from '#lib/session/session.svelte.js';
	import Empty from '#lib/ui/states/Empty.svelte';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';

	import { createSearchStore } from './store.svelte.js';
	import type { SearchTimer } from './timer.js';
	import { setSearchQueryParam } from './url.js';

	let {
		client: clientProp = undefined,
		userId: userIdProp = undefined,
		parentId = null,
		collectionType = null,
		initialQuery = '',
		storage = undefined,
		debounceMs = undefined,
		timer = undefined
	}: {
		client?: JellyfinApiClient | null;
		userId?: string | null;
		parentId?: string | null;
		collectionType?: string | null;
		initialQuery?: string;
		storage?: StorageLike | null;
		debounceMs?: number;
		timer?: SearchTimer;
	} = $props();

	const i18n = getI18nStore();
	const session = getSessionStore();

	// Comme l'accueil et les grilles : les injections ne sont lues qu'au montage.
	const { resolvedClient, store } = untrack(() => {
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
		const store = createSearchStore({
			client: resolvedClient,
			userId: resolvedUserId,
			parentId,
			collectionType,
			initialQuery,
			debounceMs,
			timer
		});

		return { resolvedClient, store };
	});

	let input = $state<HTMLInputElement | null>(null);
	const scoped = $derived(Boolean(collectionType));
	const showClear = $derived(store.query.length > 0);

	function syncUrl(value: string): void {
		if (typeof window === 'undefined') return;
		// En production le routeur a déjà posé `#/search` ; en test unitaire le
		// document peut n'avoir aucun hash. Le repli garde l'URL partageable.
		const current = window.location.hash.startsWith('#/search') ? window.location.hash : '#/search';
		const next = setSearchQueryParam(current, value);
		if (next === window.location.hash) return;
		window.history.replaceState(window.history.state, '', next);
	}

	function onInput(event: Event): void {
		const value = (event.currentTarget as HTMLInputElement).value;
		store.setQuery(value);
		syncUrl(value);
	}

	function clear(): void {
		store.setQuery('');
		syncUrl('');
		input?.focus();
	}

	onMount(() => {
		input?.focus();
		store.load();
		return () => store.destroy();
	});
</script>

<div class="search-page" data-testid="search-page">
	<h1 class="page-title">{i18n.t('Search')}</h1>

	<div class="search-field" role="search">
		<label class="visually-hidden" for="search-input">{i18n.t('Search')}</label>
		<svg class="search-icon" viewBox="0 0 24 24" aria-hidden="true">
			<path
				d="M10.5 4a6.5 6.5 0 1 0 3.98 11.64l4.44 4.44 1.42-1.42-4.44-4.44A6.5 6.5 0 0 0 10.5 4Zm0 2a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9Z"
				fill="currentColor"
			/>
		</svg>
		<input
			bind:this={input}
			id="search-input"
			class="search-input"
			type="search"
			placeholder={i18n.t('Search')}
			autocomplete="off"
			spellcheck="false"
			enterkeyhint="search"
			value={store.query}
			oninput={onInput}
		/>
		{#if showClear}
			<button
				class="search-clear"
				type="button"
				aria-label={i18n.t('App.SearchClear')}
				onclick={clear}
			>
				<svg class="clear-icon" viewBox="0 0 24 24" aria-hidden="true">
					<path
						d="M6.4 5 5 6.4 10.6 12 5 17.6 6.4 19 12 13.4 17.6 19 19 17.6 13.4 12 19 6.4 17.6 5 12 10.6 6.4 5Z"
						fill="currentColor"
					/>
				</svg>
			</button>
		{/if}
	</div>

	{#if store.mode === 'initial'}
		{#if store.suggestionsStatus === 'idle' || store.suggestionsStatus === 'loading'}
			<MediaGridList
				skeletonCount={6}
				shape="portrait"
				testId="search-loading"
				skeletonTestId="search-skeleton"
				ariaHidden
			/>
		{:else if store.suggestionsStatus === 'error'}
			<ErrorState
				error={store.suggestionsError}
				headingLevel={2}
				onRetry={() => store.retrySuggestions()}
			/>
		{:else if store.suggestions.length > 0}
			<section
				class="search-section"
				aria-labelledby="search-suggestions-title"
				data-testid="search-suggestions"
			>
				<h2 id="search-suggestions-title" class="section-title">{i18n.t('Suggestions')}</h2>
				<ul class="suggestion-list">
					{#each store.suggestions as item (item.Id ?? item.Name)}
						<li>
							<a class="suggestion" href={`#/details?id=${encodeURIComponent(item.Id ?? '')}`}>
								{item.Name}
							</a>
						</li>
					{/each}
				</ul>
			</section>
		{:else}
			<Empty
				title={i18n.t('App.SearchInitialTitle')}
				description={i18n.t('App.SearchInitialHelp')}
				headingLevel={2}
			/>
		{/if}
	{:else if store.status === 'idle' || store.status === 'loading'}
		<MediaGridList
			skeletonCount={6}
			shape="portrait"
			testId="search-loading"
			skeletonTestId="search-skeleton"
			ariaHidden
		/>
	{:else if store.status === 'error'}
		<ErrorState error={store.error} headingLevel={2} onRetry={() => store.retry()} />
	{:else if store.status === 'empty'}
		<Empty
			title={i18n.t('SearchResultsEmpty', [store.term])}
			headingLevel={2}
			actionLabel={scoped ? i18n.t('RetryWithGlobalSearch') : undefined}
			actionHref={scoped ? `#/search?query=${encodeURIComponent(store.term)}` : undefined}
		/>
	{:else}
		{#each store.sections as section (section.id)}
			<section
				class="search-section"
				aria-labelledby={`search-section-${section.id}`}
				data-testid="search-section"
				data-section={section.id}
			>
				<h2 id={`search-section-${section.id}`} class="section-title">
					{i18n.t(section.titleKey)}
				</h2>
				<MediaGridList
					items={section.items}
					shape={section.shape}
					baseUrl={resolvedClient?.baseUrl ?? ''}
					accessToken={resolvedClient?.accessToken}
					testId={`search-grid-${section.id}`}
					itemTestId="search-result"
				/>
			</section>
		{/each}
	{/if}
</div>

<style>
	.search-page {
		display: flex;
		flex-direction: column;
		gap: var(--space-24);
		width: 100%;
		max-width: var(--content-max);
		min-width: 0;
		margin: 0 auto;
		padding: var(--space-24) var(--space-16) calc(var(--space-48) + var(--safe-area-bottom));
	}

	.page-title {
		margin: 0;
		font-size: var(--font-size-32);
		line-height: var(--line-height-tight);
		letter-spacing: -0.02em;
		text-wrap: balance;
	}

	.search-field {
		display: flex;
		align-items: center;
		gap: var(--space-8);
		width: 100%;
		padding-left: var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
	}

	.search-field:focus-within {
		border-color: var(--color-accent);
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
	}

	.search-icon {
		flex: none;
		width: var(--space-24);
		height: var(--space-24);
		color: var(--color-text-muted);
	}

	.search-input {
		flex: 1;
		min-width: 0;
		min-height: var(--control-min);
		padding: 0;
		border: 0;
		background: transparent;
		color: var(--color-text);
		font-family: var(--font-sans);
		font-size: var(--font-size-16);
	}

	.search-input::placeholder {
		color: var(--color-text-muted);
	}

	/* Un seul bouton d'effacement : celui du composant, pas celui du navigateur. */
	.search-input::-webkit-search-cancel-button,
	.search-input::-webkit-search-decoration {
		-webkit-appearance: none;
		appearance: none;
	}

	.search-input:focus-visible {
		outline: none;
	}

	.search-clear {
		display: inline-flex;
		flex: none;
		align-items: center;
		justify-content: center;
		width: var(--control-min);
		height: var(--control-min);
		padding: 0;
		border: 0;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--color-text-muted);
		cursor: pointer;
	}

	.clear-icon {
		width: var(--space-24);
		height: var(--space-24);
	}

	.search-clear:hover {
		background: var(--color-surface-raised);
		color: var(--color-text);
	}

	.search-clear:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: -2px;
	}

	.search-section {
		display: flex;
		flex-direction: column;
		gap: var(--space-16);
		min-width: 0;
	}

	.section-title {
		margin: 0;
		font-size: var(--font-size-20);
		line-height: var(--line-height-tight);
	}

	.suggestion-list {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-8);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.suggestion {
		display: inline-flex;
		align-items: center;
		min-height: var(--control-min);
		padding: 0 var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font-size: var(--font-size-16);
		text-decoration: none;
	}

	.suggestion:hover {
		border-color: var(--color-accent);
		background: var(--color-surface-raised);
	}

	.suggestion:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
	}

	@media (min-width: 640px) {
		.search-page {
			padding-right: var(--space-24);
			padding-left: var(--space-24);
		}

		.page-title {
			font-size: var(--font-size-40);
		}

		.section-title {
			font-size: var(--font-size-24);
		}
	}

	@media (min-width: 1024px) {
		.search-page {
			padding: var(--space-32) var(--space-32) calc(var(--space-64) + var(--safe-area-bottom));
		}
	}

	@media (min-width: 1920px) {
		.search-input {
			min-height: var(--control-tv);
			font-size: var(--font-size-20);
		}

		.search-clear,
		.suggestion {
			min-height: var(--control-tv);
		}
	}
</style>
