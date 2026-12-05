<script lang="ts">
	import { onDestroy, onMount, tick, untrack } from 'svelte';

	import { createJellyfinApiClient, type BaseItemDto, type JellyfinApiClient } from '#lib/api/index.js';
	import {
		defaultStorage,
		getLastUsedServer,
		getServerAddress,
		readCredentials,
		type StorageLike
	} from '#lib/connection/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import { DEVICE_NAME } from '#lib/session/device.js';
	import { getSessionStore } from '#lib/session/session.svelte.js';
	import Empty from '#lib/ui/states/Empty.svelte';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import ChannelList from './ChannelList.svelte';
	import GuideGrid from './GuideGrid.svelte';
	import ProgramPanel from './ProgramPanel.svelte';
	import { suggestionLimit } from './suggestions.js';
	import SuggestedSections from './SuggestedSections.svelte';
	import { createLiveTvStore } from './store.svelte.js';

	type Tab = 'programs' | 'channels' | 'guide';

	let {
		client: clientProp = undefined,
		userId: userIdProp = undefined,
		storage = undefined,
		initialTab = 'programs',
		now = undefined
	}: {
		client?: JellyfinApiClient | null;
		userId?: string | null;
		storage?: StorageLike | null;
		initialTab?: Tab;
		/** Horloge injectable en test ; `Date.now` sinon. */
		now?: () => number;
	} = $props();

	const i18n = getI18nStore();
	const session = getSessionStore();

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

		const resolvedClient = clientProp !== undefined ? clientProp : resolveClient();
		const resolvedUserId = userIdProp ?? session.currentUser?.id ?? null;
		// `getLimit()` de la référence : 9 en desktop, 24 en grille défilante.
		const desktop =
			typeof window === 'undefined' || typeof window.matchMedia !== 'function'
				? true
				: window.matchMedia('(min-width: 768px)').matches;

		return {
			resolvedClient,
			store: createLiveTvStore({
				client: resolvedClient,
				userId: resolvedUserId,
				now,
				suggestionsLimit: suggestionLimit(desktop)
			})
		};
	});

	let tab = $state<Tab>(untrack(() => initialTab));
	let selectedProgram = $state.raw<BaseItemDto | null>(null);
	let panelAction = $state<HTMLAnchorElement | null>(null);
	let lastTrigger: HTMLElement | null = null;

	const selectedChannel = $derived(
		selectedProgram
			? (store.channels.find((channel) => channel.Id === selectedProgram?.ChannelId) ?? null)
			: null
	);
	const playHref = $derived(
		selectedProgram?.ChannelId
			? `#/video?${new URLSearchParams({ id: selectedProgram.ChannelId }).toString()}`
			: '#/livetv'
	);

	async function openProgram(program: BaseItemDto, trigger: HTMLElement): Promise<void> {
		lastTrigger = trigger;
		selectedProgram = program;
		await tick();
		panelAction?.focus();
	}

	async function closeProgram(): Promise<void> {
		selectedProgram = null;
		await tick();
		lastTrigger?.focus();
		lastTrigger = null;
	}

	onMount(() => {
		void store.load();
	});

	onDestroy(() => store.destroy());
</script>

<div class="livetv-page" data-testid="livetv-page">
	<header class="page-header">
		<div class="title-row">
			<h1>{i18n.t('LiveTV')}</h1>
			{#if store.status === 'ready'}
				<button type="button" class="refresh" onclick={() => store.refresh()}>
					{i18n.t('Refresh')}
				</button>
			{/if}
		</div>

		{#if store.status === 'ready'}
			<div class="tabs" role="tablist" aria-label={i18n.t('LiveTV')}>
				<button
					type="button"
					role="tab"
					class="tab"
					class:active={tab === 'programs'}
					aria-selected={tab === 'programs'}
					onclick={() => (tab = 'programs')}
				>
					{i18n.t('Programs')}
				</button>
				<button
					type="button"
					role="tab"
					class="tab"
					class:active={tab === 'guide'}
					aria-selected={tab === 'guide'}
					onclick={() => (tab = 'guide')}
				>
					{i18n.t('Guide')}
				</button>
				<button
					type="button"
					role="tab"
					class="tab"
					class:active={tab === 'channels'}
					aria-selected={tab === 'channels'}
					onclick={() => (tab = 'channels')}
				>
					{i18n.t('Channels')}
				</button>
			</div>
		{/if}
	</header>

	{#if selectedProgram}
		<ProgramPanel
			program={selectedProgram}
			channelName={selectedChannel?.Name ?? ''}
			{playHref}
			now={store.nowMs()}
			onClose={closeProgram}
		/>
	{/if}

	{#if store.status === 'idle' || store.status === 'loading'}
		<div class="state-block">
			<Loading variant="cards" />
		</div>
	{:else if store.status === 'error'}
		<div class="state-block">
			<ErrorState
				error={store.error}
				title={i18n.t('App.LiveTvErrorTitle')}
				message={i18n.t('App.LiveTvErrorHelp')}
				headingLevel={1}
				onRetry={() => store.retry()}
			/>
		</div>
	{:else if store.status === 'empty'}
		<div class="state-block" data-testid="livetv-empty">
			<Empty
				title={i18n.t('App.LiveTvEmptyTitle')}
				description={i18n.t('App.LiveTvEmptyHelp')}
				headingLevel={2}
			/>
		</div>
	{:else if tab === 'programs'}
		<SuggestedSections
			sections={store.suggestions}
			baseUrl={resolvedClient?.baseUrl ?? ''}
			accessToken={resolvedClient?.accessToken}
		/>
	{:else if tab === 'channels'}
		<ChannelList
			entries={store.entries}
			baseUrl={resolvedClient?.baseUrl ?? ''}
			accessToken={resolvedClient?.accessToken}
		/>
	{:else if store.programsStatus === 'error'}
		<div class="state-block">
			<ErrorState
				error={store.programsError}
				title={i18n.t('App.LiveTvErrorTitle')}
				message={i18n.t('App.LiveTvErrorHelp')}
				headingLevel={2}
				onRetry={() => store.selectDate(store.selectedDate)}
			/>
		</div>
	{:else}
		<GuideGrid {store} onSelectProgram={openProgram} />
	{/if}

	{#if store.programsStatus === 'error' && tab === 'channels'}
		<p class="programs-error" role="status">{i18n.t('App.LiveTvErrorHelp')}</p>
	{/if}
</div>

<style>
	.livetv-page {
		display: flex;
		flex-direction: column;
		gap: var(--space-16);
		width: 100%;
		max-width: var(--content-max);
		min-width: 0;
		margin: 0 auto;
		padding: var(--space-24) var(--space-16) calc(var(--space-48) + var(--safe-area-bottom));
	}

	.page-header {
		display: flex;
		flex-direction: column;
		gap: var(--space-12);
	}

	.title-row {
		display: flex;
		gap: var(--space-16);
		align-items: center;
		justify-content: space-between;
	}

	h1 {
		margin: 0;
		font-size: var(--font-size-32);
		line-height: var(--line-height-tight);
		letter-spacing: -0.02em;
	}

	.refresh {
		min-height: var(--control-min);
		padding: 0 var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font: inherit;
		font-size: var(--font-size-14);
		cursor: pointer;
	}

	.refresh:hover {
		border-color: var(--color-accent);
	}

	.refresh:focus-visible,
	.tab:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
	}

	.tabs {
		display: flex;
		gap: var(--space-8);
	}

	.tab {
		min-height: var(--control-min);
		padding: 0 var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--color-text);
		font: inherit;
		font-size: var(--font-size-16);
		cursor: pointer;
	}

	.tab:hover {
		border-color: var(--color-accent);
	}

	.tab.active {
		border-color: var(--color-accent);
		background: var(--color-accent-soft);
		color: var(--color-accent-text);
		font-weight: var(--font-weight-bold);
	}

	.state-block {
		width: 100%;
	}

	.programs-error {
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
	}

	@media (min-width: 768px) {
		.livetv-page {
			gap: var(--space-24);
			padding-right: var(--space-24);
			padding-left: var(--space-24);
		}
	}

	@media (min-width: 1280px) {
		.livetv-page {
			padding-right: var(--space-32);
			padding-left: var(--space-32);
		}
	}

	@media (min-width: 1920px) {
		h1 {
			font-size: var(--font-size-40);
		}

		.refresh,
		.tab {
			min-height: var(--control-tv);
			font-size: var(--font-size-20);
		}
	}
</style>
