<script lang="ts">
	/**
	 * Écran de veille global (#42).
	 *
	 * Monté une fois par le layout. Le contrôleur applique le délai de la
	 * référence (`screensaverTime`), le réveil à toute entrée et l'exclusion
	 * pendant une lecture vidéo active ; ce composant ne fait que le rendu :
	 * diaporama de fonds (`backdropscreensaver`) ou logo (`logoscreensaver`).
	 */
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
	import { getIdleTracker } from '#lib/input/idle.js';
	import { createPrefsStore, prefs } from '#lib/prefs/index.js';
	import { getConnectionStore } from '#lib/session/connection.svelte.js';
	import { DEVICE_NAME } from '#lib/session/device.js';
	import { getSessionStore } from '#lib/session/session.svelte.js';

	import BackdropScreensaver from './BackdropScreensaver.svelte';
	import { getPlaybackSession } from './playback-session.svelte.js';
	import { ScreensaverController } from './screensaver.svelte.js';
	import {
		backdropSlides,
		pickScreensaverPlugin,
		screensaverDelayMs,
		type BackdropSlide
	} from './screensaver.js';

	let {
		storage = undefined,
		client: clientProp = undefined
	}: {
		storage?: StorageLike | null;
		/** Client injecté en test ; résolu depuis les credentials sinon. */
		client?: JellyfinApiClient | null;
	} = $props();

	const session = getSessionStore();
	const connection = getConnectionStore();
	const storageLike = untrack(() =>
		storage === undefined ? defaultStorage() : storage
	);
	const connected = $derived(connection.state.status === 'connected');
	const prefsStore = $derived(
		createPrefsStore({ storage: storageLike, userId: session.currentUser?.id ?? null })
	);

	const controller = new ScreensaverController({
		delayMs: () => screensaverDelayMs(prefsStore.get(prefs.screensaverTime)),
		plugin: () => pickScreensaverPlugin(prefsStore.get(prefs.screensaver), connected),
		videoPlaying: () => getPlaybackSession().videoPlaying
	});

	let slides = $state.raw<BackdropSlide[]>([]);
	let backdropStatus = $state<'idle' | 'loading' | 'ready' | 'empty'>('idle');

	const showLogo = $derived(
		controller.variant === 'logo' ||
			(controller.variant === 'backdrop' && backdropStatus === 'empty')
	);
	const intervalMs = $derived(
		Math.max(1, prefsStore.get(prefs.backdropScreensaverInterval)) * 1000
	);

	function resolveClient(): JellyfinApiClient | null {
		if (clientProp !== undefined) return clientProp;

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

	async function loadBackdrops(): Promise<BackdropSlide[]> {
		const api = resolveClient();
		const userId = session.currentUser?.id;
		if (!api || !userId) return [];

		try {
			// Requête identique à `backdropScreensaver/plugin.js:12-28`.
			const result = await api.getItems({
				userId,
				imageTypes: ['Backdrop'],
				enableImageTypes: ['Backdrop'],
				includeItemTypes: ['Movie', 'Series', 'MusicArtist'],
				sortBy: ['Random'],
				recursive: true,
				fields: ['Taglines'],
				imageTypeLimit: 10,
				startIndex: 0,
				limit: 200
			});

			return backdropSlides(result.Items, api.baseUrl, api.accessToken);
		} catch {
			// Un serveur indisponible laisse simplement l'écran noir, sans casser
			// la navigation ni réveiller l'utilisateur par une erreur.
			return [];
		}
	}

	$effect(() => {
		const visible = controller.visible;
		const variant = controller.variant;

		if (!visible || variant !== 'backdrop') {
			slides = [];
			backdropStatus = 'idle';
			return;
		}

		let cancelled = false;
		backdropStatus = 'loading';
		void loadBackdrops().then((loaded) => {
			if (cancelled) return;
			slides = loaded;
			backdropStatus = loaded.length > 0 ? 'ready' : 'empty';
		});

		return () => {
			cancelled = true;
		};
	});

	onMount(() => {
		const tracker = getIdleTracker();
		const stopTracker = tracker.start();
		const unsubscribe = tracker.onActivity(() => controller.noteActivity());
		const stopController = controller.start();

		return () => {
			unsubscribe();
			stopController();
			stopTracker();
		};
	});
</script>

{#if controller.visible}
	<div
		class="screensaver"
		data-testid="screensaver"
		data-variant={showLogo ? 'logo' : 'backdrop'}
		aria-hidden="true"
	>
		{#if showLogo}
			<div class="logo" data-testid="screensaver-logo">
				<img src="favicon.svg" alt="" width="120" height="120" />
			</div>
		{:else}
			<BackdropScreensaver {slides} {intervalMs} />
		{/if}
	</div>
{/if}

<style>
	.screensaver {
		position: fixed;
		inset: 0;
		z-index: 1000;
		overflow: hidden;
		background: var(--color-bg);
		cursor: none;
	}

	.logo {
		position: absolute;
		inset: 0;
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.logo img {
		display: block;
		width: 120px;
		height: 120px;
	}
</style>
