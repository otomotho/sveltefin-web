<script lang="ts">
	import { onMount, untrack } from 'svelte';

	import {
		createJellyfinApiClient,
		type JellyfinApiClient
	} from '#lib/api/index.js';
	import {
		defaultStorage,
		getLastUsedServer,
		getServerAddress,
		readCredentials,
		type StorageLike
	} from '#lib/connection/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import type { LayoutMode } from '#lib/layout/detect.js';
	import { createPrefsStore, type PrefsStore } from '#lib/prefs/index.js';
	import { DEVICE_NAME } from '#lib/session/device.js';
	import { getSessionStore } from '#lib/session/session.svelte.js';
	import Empty from '#lib/ui/states/Empty.svelte';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';
	import { getUserDataStore } from '#lib/userdata/store.svelte.js';
	import UserDataAlert from '#lib/userdata/UserDataAlert.svelte';

	import type { CardShape } from '#lib/ui/media-card/image.js';
	import HomeBillboard from './HomeBillboard.svelte';
	import HomeSection from './HomeSection.svelte';
	import MediaCard from '#lib/ui/media-card/MediaCard.svelte';
	import { readHomeSectionTypes } from './sections.js';
	import { createHomeStore } from './store.svelte.js';

	let {
		client: clientProp = undefined,
		userId: userIdProp = undefined,
		prefs: prefsProp = undefined,
		layout = undefined,
		latestItemsExcludes = [],
		now = undefined,
		storage = undefined
	}: {
		client?: JellyfinApiClient | null;
		userId?: string | null;
		prefs?: PrefsStore;
		layout?: LayoutMode;
		latestItemsExcludes?: readonly string[];
		now?: () => Date;
		storage?: StorageLike | null;
	} = $props();

	const i18n = getI18nStore();
	const session = getSessionStore();

	// Les props d'injection ne sont lues qu'au montage : une session ou un client
	// changeant en cours de route ne doit pas reconstruire le store sous le rendu.
	const { resolvedClient, resolvedUserId, prefsStore, store, skeletonBlocks } = untrack(() => {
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
		const userData = getUserDataStore();
		userData.configure({
			client: resolvedClient,
			userId: resolvedUserId,
			storage: storageLike
		});
		const prefsStore =
			prefsProp ?? createPrefsStore({ storage: storageLike, userId: resolvedUserId });
		const store = createHomeStore({
			client: resolvedClient,
			userId: resolvedUserId,
			prefs: prefsStore,
			layout,
			latestItemsExcludes,
			now
		});

		// Le squelette reprend les trois premières sections réelles (forme et
		// hauteur de texte) : l'arrivée des données ne déplace pas le contenu.
		const renderable = readHomeSectionTypes(prefsStore).filter(
			(type) =>
				type !== 'none' && type !== 'livetv' && type !== 'activerecordings'
		);
		const skeletonBlocks = [0, 1, 2].map((index) => {
			const type = renderable[index];
			return {
				index,
				compact: type === 'smalllibrarytiles' || type === 'librarybuttons',
				shape: (type === 'resumebook' ? 'portrait' : 'backdrop') as CardShape
			};
		});

		return { resolvedClient, resolvedUserId, prefsStore, store, skeletonBlocks };
	});

	const skeletonCards = [0, 1, 2, 3, 4, 5];
	const emptyDescription = $derived(
		i18n.t(session.currentUser?.isAdmin ? 'NoCreatedLibraries' : 'AskAdminToCreateLibrary', [
			'',
			''
		])
	);

	// La référence lit les préférences d'affichage du serveur avant de résoudre
	// les sections (`homesection0..9`, `LatestItemsExcludes`, ordre). Sans cette
	// hydratation, un utilisateur qui personnalise son accueil depuis le serveur
	// retombe sur les défauts. En cas d'échec réseau, on garde les défauts et on
	// affiche quand même l'accueil.
	onMount(() => {
		void (async () => {
			if (resolvedClient && resolvedUserId) {
				try {
					const [user, display] = await Promise.all([
						resolvedClient.getUser(resolvedUserId),
						resolvedClient.getDisplayPreferences(resolvedUserId, {
							displayPreferencesId: 'usersettings',
							client: 'emby'
						})
					]);
					prefsStore.hydrateUserConfiguration(user.Configuration ?? {});
					prefsStore.hydrateCustomPrefs(display.CustomPrefs ?? {});
				} catch {
					// Défauts locaux : l'accueil reste utilisable hors ligne.
				}
			}
			void store.load();
		})();
	});
</script>

<div class="home-page" data-testid="home-page" data-layout={layout ?? 'auto'}>
	<h1 class="visually-hidden">{i18n.t('Home')}</h1>

	<UserDataAlert />

	{#if store.status === 'idle' || store.status === 'loading'}
		<div class="visually-hidden">
			<Loading />
		</div>

		<div class="skeleton-page" aria-hidden="true">
			<!-- Le billboard réserve sa hauteur : l'arrivée des données ne saute pas. -->
			<div class="skeleton-billboard"></div>
			<div class="home-rows">
				{#each skeletonBlocks as block (block.index)}
					<div class="skeleton-section">
						<span class="title-placeholder"></span>
						<div class="skeleton-row">
							{#each skeletonCards as card (card)}
								<MediaCard skeleton shape={block.shape} compact={block.compact} />
							{/each}
						</div>
					</div>
				{/each}
			</div>
		</div>
	{:else if store.status === 'error'}
		<div class="home-body">
			<ErrorState error={store.error} headingLevel={1} onRetry={() => store.load()} />
		</div>
	{:else if store.status === 'empty'}
		<div class="home-body">
			<Empty
				title={i18n.t('MessageNothingHere')}
				description={emptyDescription}
				headingLevel={1}
			/>
		</div>
	{:else}
		{#if store.billboard}
			<HomeBillboard item={store.billboard} client={resolvedClient} />
		{/if}

		<div class="home-rows">
			{#each store.sections as section (section.key)}
				<HomeSection {section} client={resolvedClient} onRetry={(key) => store.retry(key)} />
			{/each}
		</div>
	{/if}
</div>

<style>
	.home-page {
		/*
		 * Largeurs de carte de l'accueil, définies ici et non dans le CSS
		 * initial : seules les rangées les lisent (palier → `--home-card-size`).
		 */
		--home-card-width: 152px;
		--home-card-width-md: clamp(160px, 12vw, 200px);
		--home-card-width-wide: clamp(190px, 10.5vw, 260px);
		--home-card-size: var(--home-card-width);
		display: flex;
		flex-direction: column;
		width: 100%;
		min-width: 0;
	}

	/* Les rangées partagent la largeur bornée de la coquille et sa gouttière. */
	.home-rows,
	.home-body {
		display: flex;
		flex-direction: column;
		width: 100%;
		max-width: var(--content-max);
		min-width: 0;
		margin: 0 auto;
		padding: var(--space-32) var(--content-gutter) calc(var(--space-64) + var(--safe-area-bottom));
	}

	.skeleton-billboard {
		width: 100%;
		/* Même hauteur que le billboard réel : aucun saut à l'arrivée des données. */
		height: clamp(400px, 58vh, 680px);
		border-radius: var(--sf-radius-lg);
		background: var(--color-surface);
		animation: pulse 1.2s ease-in-out infinite alternate;
	}

	.skeleton-section + .skeleton-section,
	.home-rows > :global(section + section) {
		margin-top: var(--space-32);
	}

	.title-placeholder {
		display: block;
		width: calc(var(--space-64) * 2);
		height: calc(var(--font-size-20) * 1.2);
		margin-bottom: var(--space-12);
		border-radius: var(--radius-sm);
		background: var(--color-border);
		animation: pulse 1.2s ease-in-out infinite alternate;
	}

	.skeleton-row {
		display: grid;
		grid-auto-flow: column;
		grid-auto-columns: var(--home-card-size);
		gap: var(--space-16);
		overflow: hidden;
	}

	@keyframes pulse {
		from {
			opacity: 0.55;
		}

		to {
			opacity: 1;
		}
	}

	@media (min-width: 640px) {
		.home-page {
			--home-card-size: var(--home-card-width-md);
		}

		.title-placeholder {
			height: calc(var(--font-size-24) * 1.2);
		}
	}

	@media (min-width: 1024px) {
		.home-rows,
		.home-body {
			padding-top: var(--space-32);
		}
	}

	@media (min-width: 1600px) {
		.home-page {
			--home-card-size: var(--home-card-width-wide);
		}
	}

	@media (min-width: 1920px) {
		.title-placeholder {
			height: calc(var(--font-size-32) * 1.2);
		}
	}
</style>
