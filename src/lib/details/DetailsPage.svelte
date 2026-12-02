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
	import { DEVICE_NAME } from '#lib/session/device.js';
	import { getSessionStore } from '#lib/session/session.svelte.js';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import DetailsHero from './DetailsHero.svelte';
	import DetailsSection from './DetailsSection.svelte';
	import { createDetailsStore } from './store.svelte.js';

	let {
		itemId,
		client: clientProp = undefined,
		userId: userIdProp = undefined,
		storage = undefined
	}: {
		itemId: string;
		client?: JellyfinApiClient | null;
		userId?: string | null;
		storage?: StorageLike | null;
	} = $props();

	const i18n = getI18nStore();
	const session = getSessionStore();

	// Les props d'injection ne sont lues qu'au montage : le store est construit
	// une fois pour cet item, comme la page d'accueil.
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
		const store = createDetailsStore({
			client: resolvedClient,
			userId: resolvedUserId,
			itemId
		});

		return { resolvedClient, store };
	});

	const trailerId = $derived(
		store.sections.find((section) => section.spec.id === 'trailers')?.items[0]?.Id
	);

	onMount(() => {
		void store.load();
	});
</script>

<main class="details-page" data-testid="details-page">
	{#if store.status === 'idle' || store.status === 'loading'}
		<div class="state-block">
			<Loading variant="detail" />
		</div>
	{:else if store.status === 'error'}
		<div class="state-block">
			<ErrorState
				error={store.error}
				title={i18n.t('App.DetailsErrorTitle')}
				headingLevel={1}
				onRetry={() => store.retry()}
			/>
		</div>
	{:else if store.item}
		<DetailsHero
			item={store.item}
			client={resolvedClient}
			favorite={store.favorite}
			played={store.played}
			actionPending={store.actionPending}
			{trailerId}
			onToggleFavorite={() => store.toggleFavorite()}
			onTogglePlayed={() => store.togglePlayed()}
		/>

		{#if store.actionError}
			<p class="action-error" role="alert">{i18n.t('App.DetailsActionError')}</p>
		{/if}

		{#each store.sections as section (section.key)}
			<DetailsSection
				{section}
				client={resolvedClient}
				currentItemId={store.item.Id}
				onRetry={(key) => store.retrySection(key)}
			/>
		{/each}
	{/if}
</main>

<style>
	.details-page {
		display: flex;
		flex-direction: column;
		width: 100%;
		min-width: 0;
		padding-bottom: calc(var(--space-48) + var(--safe-area-bottom));
	}

	.state-block {
		width: 100%;
		max-width: var(--content-max);
		margin: 0 auto;
		padding: var(--space-48) var(--space-16) var(--space-32);
	}

	.action-error {
		width: 100%;
		max-width: var(--content-max);
		margin: var(--space-16) auto 0;
		padding: var(--space-12) var(--space-16);
		border: 1px solid var(--color-accent);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font-size: var(--font-size-14);
	}

	@media (min-width: 640px) {
		.state-block,
		.action-error {
			padding-right: var(--space-24);
			padding-left: var(--space-24);
		}
	}

	@media (min-width: 1024px) {
		.state-block,
		.action-error {
			padding-right: var(--space-32);
			padding-left: var(--space-32);
		}
	}
</style>
