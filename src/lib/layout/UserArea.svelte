<script lang="ts">
	import { tick } from 'svelte';

	import { getI18nStore } from '#lib/i18n/runtime.js';
	import type { CastController } from '#lib/playback/cast.js';
	import type { SyncPlayMachine } from '#lib/playback/syncplay.js';
	import type { ConnectionStore } from '#lib/session/connection.svelte.js';
	import { getSessionStore } from '#lib/session/session.svelte.js';

	import { getFocusableElements, trapTabKey } from './focus-trap.js';

	let {
		store,
		compact = false,
		menu = true
	}: {
		store: ConnectionStore;
		compact?: boolean;
		/** false : zone informative seule (drawer), sans bouton ni menu. */
		menu?: boolean;
	} = $props();

	const i18n = getI18nStore();
	// `state` est reserve par le rune $state : l'etat du store s'appelle `connection`.
	const connection = $derived(store.state);

	const initials = $derived(
		connection.user
			? connection.user.name
					.trim()
					.split(/\s+/)
					.slice(0, 2)
					.map((part) => part.charAt(0))
					.join('')
					.toUpperCase()
			: ''
	);

	// Le nom et les initiales restent visibles : ils doivent donc faire partie du
	// nom accessible du bouton (règle axe `label-content-name-mismatch`, qui
	// compte aussi le texte de l'avatar malgré son `aria-hidden`).
	const triggerLabel = $derived(
		!connection.user
			? i18n.t('UserMenu')
			: [i18n.t('UserMenu'), initials, compact ? '' : connection.user.name]
					.filter((part) => part.length > 0)
					.join(' ')
	);

	let open = $state(false);
	let quickConnect = $state(false);
	let signingOut = $state(false);
	let root = $state<HTMLDivElement | null>(null);
	let trigger = $state<HTMLButtonElement | null>(null);
	let menuEl = $state<HTMLUListElement | null>(null);
	let quickConnectChecked = false;

	/*
	 * Cast et SyncPlay ne vivent normalement que dans l'OSD vidéo. Le menu
	 * utilisateur les ouvre aussi sur les autres écrans : le Cast diffuse la
	 * piste audio globale (le lecteur vidéo est autonome, sans bandeau), et
	 * SyncPlay pilote la même sortie audio. Les composants restent chargés à la
	 * demande pour ne pas alourdir le bundle du bandeau.
	 */
	let castOpen = $state(false);
	let syncOpen = $state(false);
	let castController = $state.raw<CastController | null>(null);
	let syncMachine = $state.raw<SyncPlayMachine | null>(null);
	let castLayer = $state<HTMLDivElement | null>(null);
	let syncLayer = $state<HTMLDivElement | null>(null);
	let castTitle = $state<string | null>(null);
	let castWasPlaying = false;

	function focusFirst(layer: HTMLElement | null): void {
		const focusable = getFocusableElements(layer);
		(focusable[0] ?? layer)?.focus();
	}

	/** Ferme un dialogue et rend le focus au bouton qui l'a ouvert. */
	function closeCast(): void {
		castOpen = false;
		trigger?.focus();
	}

	function closeSync(): void {
		syncOpen = false;
		trigger?.focus();
	}

	function resumeAfterCast(): void {
		if (!castWasPlaying) return;
		castWasPlaying = false;
		void import('#lib/playback/audio-engine.svelte.js').then(({ getAudioEngine }) => {
			getAudioEngine().play();
		});
	}

	/** Connexion Cast réussie : envoie la piste audio en cours au receiver. */
	async function castCurrentAudio(): Promise<void> {
		const controller = castController;
		if (!controller) return;

		const { getAudioEngine } = await import('#lib/playback/audio-engine.svelte.js');
		const engine = getAudioEngine();
		const item = engine.currentItem;
		if (!item?.Id) return;

		castWasPlaying = engine.status === 'playing';
		engine.pause();
		controller.loadMedia({
			items: [
				{
					Id: item.Id,
					ServerId: item.ServerId ?? null,
					Name: item.Name,
					Type: item.Type,
					MediaType: item.MediaType,
					IsFolder: item.IsFolder
				}
			],
			startPositionTicks: engine.positionTicks,
			startIndex: 0
		});
	}

	async function openCast(): Promise<void> {
		open = false;
		if (castOpen) return;

		const session = getSessionStore();
		const client = session.client;

		if (!castController && client) {
			const {
				CastController: CastControllerClass,
				DEFAULT_CAST_RECEIVER_ID,
				resolveCastServerAddress
			} = await import('#lib/playback/cast.js');
			const { getAudioEngine } = await import('#lib/playback/audio-engine.svelte.js');

			castTitle = getAudioEngine().currentItem?.Name ?? null;
			castController = new CastControllerClass({
				applicationId: DEFAULT_CAST_RECEIVER_ID,
				getContext: () => ({
					userId: session.currentUser?.id ?? '',
					deviceId: session.deviceId,
					accessToken: client.accessToken ?? null,
					serverAddress: resolveCastServerAddress(client.baseUrl, null),
					serverId: null,
					serverVersion: null
				}),
				isOnline: () => typeof navigator === 'undefined' || navigator.onLine !== false,
				onDisconnect: (position, reason) => {
					if (reason === 'receiver') resumeAfterCast();
				}
			});
		} else if (!castController) {
			castTitle = null;
		}

		castOpen = true;
		await tick();
		focusFirst(castLayer);
	}

	async function openSyncPlay(): Promise<void> {
		open = false;
		if (syncOpen) return;

		const client = getSessionStore().client;

		if (!syncMachine && client) {
			const [
				{ SyncPlayMachine: SyncPlayMachineClass },
				{ createSyncPlayTransport },
				{ getAudioEngine }
			] = await Promise.all([
				import('#lib/playback/syncplay.js'),
				import('#lib/playback/syncplay-transport.js'),
				import('#lib/playback/audio-engine.svelte.js')
			]);
			const engine = getAudioEngine();
			syncMachine = new SyncPlayMachineClass({
				transport: createSyncPlayTransport(client),
				player: {
					pause: () => engine.pause(),
					unpause: () => engine.play(),
					seek: (positionTicks) => engine.seek(positionTicks),
					next: () => engine.next(),
					stop: () => engine.stop(),
					getPositionTicks: () => engine.positionTicks,
					isPlaying: () => engine.status === 'playing'
				}
			});
		}

		syncOpen = true;
		await tick();
		focusFirst(syncLayer);
	}

	// Comme la référence : le lien Quick Connect n'apparaît que si le serveur
	// l'active (`GET /QuickConnect/Enabled`). La question est posée **à la
	// première ouverture** : un appel sur chaque page coûterait une requête au
	// chargement (et un 404 sur les serveurs qui ne l'exposent pas).
	async function loadQuickConnect(): Promise<void> {
		if (quickConnectChecked) return;
		quickConnectChecked = true;

		const client = getSessionStore().client;
		if (!client) return;

		try {
			quickConnect = (await client.getQuickConnectEnabled()) === true;
		} catch {
			quickConnect = false;
		}
	}

	// Clic extérieur : phase de capture pour fermer avant que la page ne réagisse.
	$effect(() => {
		if (!open) return;

		const onPointerDown = (event: PointerEvent): void => {
			if (root && !root.contains(event.target as Node)) open = false;
		};
		document.addEventListener('pointerdown', onPointerDown, true);
		return () => document.removeEventListener('pointerdown', onPointerDown, true);
	});

	async function toggle(): Promise<void> {
		open = !open;
		if (!open) return;
		if (menu) void loadQuickConnect();
		await tick();
		menuEl?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
	}

	function closeMenu(): void {
		open = false;
	}

	function onKeydown(event: KeyboardEvent): void {
		// Les dialogues ouverts depuis le menu gardent la tabulation (même
		// exigence que les autres dialogues modaux de l'application).
		if (castOpen || syncOpen) {
			const layer = castOpen ? castLayer : syncLayer;

			if (event.key === 'Escape') {
				event.preventDefault();
				event.stopPropagation();
				if (castOpen) closeCast();
				else closeSync();
				return;
			}

			if (event.key === 'Tab' && document.activeElement === layer) {
				const focusable = getFocusableElements(layer);
				const target = event.shiftKey ? focusable.at(-1) : focusable[0];
				if (target) {
					event.preventDefault();
					target.focus();
				}
				return;
			}

			trapTabKey(layer, event);
			return;
		}

		if (event.key !== 'Escape' || !open) return;
		event.stopPropagation();
		open = false;
		trigger?.focus();
	}

	async function signOut(): Promise<void> {
		if (signingOut) return;
		signingOut = true;
		open = false;
		try {
			await getSessionStore().logout();
		} finally {
			signingOut = false;
			if (typeof window !== 'undefined') window.location.hash = '#/login';
		}
	}
</script>

{#snippet identity(name: string)}
	<span class="avatar" aria-hidden="true">{initials}</span>
	{#if !compact}
		<span class="user-name">{name}</span>
	{/if}
{/snippet}

<div class="user-area" data-status={connection.status} bind:this={root} onkeydown={onKeydown}>
	{#if connection.status === 'connected' && connection.user}
		{#if menu}
			<button
				bind:this={trigger}
				class="user-button"
				type="button"
				aria-haspopup="menu"
				aria-controls={open ? 'app-user-menu' : undefined}
				aria-expanded={open}
				aria-label={triggerLabel}
				onclick={toggle}
			>
				{@render identity(connection.user.name)}
				<svg
					class="chevron"
					viewBox="0 0 24 24"
					width="16"
					height="16"
					fill="none"
					stroke="currentColor"
					stroke-width="2"
					stroke-linecap="round"
					stroke-linejoin="round"
					aria-hidden="true"
					focusable="false"
				>
					<path d="m6 9 6 6 6-6" />
				</svg>
			</button>
		{:else}
			{@render identity(connection.user.name)}
		{/if}
		<span class="visually-hidden">{i18n.t('App.SignedInAs', [connection.user.name])}</span>

		{#if menu && open}
			<ul
				id="app-user-menu"
				class="user-menu"
				role="menu"
				aria-label={i18n.t('UserMenu')}
				bind:this={menuEl}
			>
				<li role="none">
					<a
						class="menu-item"
						role="menuitem"
						href={`#/userprofile?userId=${connection.user.id}`}
						onclick={closeMenu}
					>
						{i18n.t('Profile')}
					</a>
				</li>
				<li role="none">
					<a class="menu-item" role="menuitem" href="#/mypreferencesmenu" onclick={closeMenu}>
						{i18n.t('Settings')}
					</a>
				</li>

				{#if connection.user.isAdmin}
					<li role="separator" class="menu-separator"></li>
					<li role="none">
						<a class="menu-item" role="menuitem" href="#/dashboard" onclick={closeMenu}>
							{i18n.t('TabDashboard')}
						</a>
					</li>
				{/if}

				<!--
					« Gestionnaire de métadonnées » est retiré tant que la navigation
					bibliothèque → dossiers → items n'existe pas : `#/metadata` sans
					`id` n'affiche qu'un état vide (`MetadataEditPage`). La référence
					garde ce lien parce que `metadata.html` accepte un itemId optionnel ;
					le remettre ici quand l'écran de navigation sera livré.
				-->

				<li role="separator" class="menu-separator"></li>
				<li role="none">
					<button
						class="menu-item"
						type="button"
						role="menuitem"
						data-testid="user-menu-cast"
						onclick={() => void openCast()}
					>
						{i18n.t('ButtonCast')}
					</button>
				</li>
				<li role="none">
					<button
						class="menu-item"
						type="button"
						role="menuitem"
						data-testid="user-menu-syncplay"
						onclick={() => void openSyncPlay()}
					>
						{i18n.t('ButtonSyncPlay')}
					</button>
				</li>

				<li role="separator" class="menu-separator"></li>
				{#if quickConnect}
					<li role="none">
						<a
							class="menu-item"
							role="menuitem"
							href={`#/quickconnect?userId=${connection.user.id}`}
							onclick={closeMenu}
						>
							{i18n.t('QuickConnect')}
						</a>
					</li>
				{/if}
				<li role="none">
					<a class="menu-item" role="menuitem" href="#/selectserver" onclick={closeMenu}>
						{i18n.t('SelectServer')}
					</a>
				</li>

				<li role="separator" class="menu-separator"></li>
				<li role="none">
					<button
						class="menu-item"
						type="button"
						role="menuitem"
						disabled={signingOut}
						onclick={signOut}
					>
						{i18n.t('ButtonSignOut')}
					</button>
				</li>
			</ul>
		{/if}
	{:else if connection.status === 'disconnected'}
		<a class="sign-in" href="#/login">{i18n.t('ButtonSignIn')}</a>
	{:else}
		<span class="user-placeholder" role="img" aria-label={i18n.t('App.UnknownConnection')}>
			<svg
				viewBox="0 0 24 24"
				width="20"
				height="20"
				fill="none"
				stroke="currentColor"
				stroke-width="1.8"
				stroke-linecap="round"
				stroke-linejoin="round"
				aria-hidden="true"
				focusable="false"
			>
				<circle cx="12" cy="8" r="4" />
				<path d="M4 21c0-4 3.6-7 8-7s8 3 8 7" />
			</svg>
		</span>
	{/if}

	{#if menu && castOpen}
		<div class="dialog-layer" bind:this={castLayer} tabindex="-1">
			{#await import('#lib/playback/CastMenu.svelte') then { default: CastMenu }}
				<CastMenu
					controller={castController}
					open
					title={castTitle}
					onClose={closeCast}
					onConnect={castCurrentAudio}
					onStop={resumeAfterCast}
				/>
			{/await}
		</div>
	{/if}

	{#if menu && syncOpen}
		<div class="dialog-layer syncplay-layer" bind:this={syncLayer} tabindex="-1">
			<button
				class="dialog-scrim"
				type="button"
				tabindex="-1"
				aria-label={i18n.t('ButtonClose')}
				onclick={closeSync}
			></button>
			{#await import('#lib/playback/SyncPlayMenu.svelte') then { default: SyncPlayMenu }}
				<SyncPlayMenu machine={syncMachine} open onClose={closeSync} />
			{/await}
		</div>
	{/if}
</div>

<style>
	.user-area {
		position: relative;
		display: inline-flex;
		align-items: center;
		gap: var(--space-8);
		min-width: 0;
	}

	.user-button {
		display: inline-flex;
		align-items: center;
		gap: var(--space-8);
		min-width: 0;
		min-height: var(--control-min);
		max-width: 100%;
		margin: 0;
		padding: 0;
		border: 0;
		border-radius: var(--radius-sm);
		background: transparent;
		color: inherit;
		font: inherit;
		cursor: pointer;
	}

	/* Le rendu fermé reste identique à l'ancien bandeau (baselines visuelles) :
	 * ni marge, ni fond, ni chevron tant que le menu est fermé. */
	.user-button[aria-expanded='true'] {
		background: var(--color-surface-raised);
	}

	.chevron {
		display: none;
		flex: none;
		color: var(--color-text-muted);
	}

	.user-button[aria-expanded='true'] .chevron {
		display: block;
	}

	.user-menu {
		position: absolute;
		top: calc(100% + var(--space-8));
		right: 0;
		z-index: 30;
		min-width: min(260px, calc(100vw - var(--space-16)));
		margin: 0;
		padding: var(--space-4);
		list-style: none;
		background: var(--color-surface-raised);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		box-shadow: var(--shadow-card);
	}

	.menu-item {
		display: flex;
		align-items: center;
		width: 100%;
		min-height: 40px;
		padding: 0 var(--space-12);
		border: 0;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--color-text);
		font: inherit;
		font-size: var(--font-size-14);
		text-align: left;
		text-decoration: none;
		cursor: pointer;
	}

	.menu-item:hover,
	.menu-item:focus-visible {
		background: var(--color-accent-soft);
	}

	.menu-item:disabled {
		opacity: 0.6;
		cursor: default;
	}

	.menu-separator {
		height: 1px;
		margin: var(--space-4) var(--space-8);
		background: var(--color-border);
	}

	.avatar {
		display: grid;
		place-items: center;
		width: var(--control-min);
		height: var(--control-min);
		flex: none;
		border-radius: 50%;
		background: var(--color-accent-soft);
		color: var(--color-text);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-bold);
		line-height: 1;
	}

	.user-name {
		min-width: 0;
		max-width: 16ch;
		overflow: hidden;
		color: var(--color-text);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-medium);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.sign-in {
		display: inline-flex;
		align-items: center;
		min-height: var(--control-min);
		padding: 0 var(--space-12);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-bold);
		text-decoration: none;
		white-space: nowrap;
		transition:
			background-color var(--transition-fast),
			border-color var(--transition-fast);
	}

	.sign-in:hover {
		border-color: var(--color-accent);
		background: var(--color-surface-raised);
	}

	.user-placeholder {
		display: grid;
		place-items: center;
		width: var(--control-min);
		height: var(--control-min);
		flex: none;
		border: 1px solid var(--color-border);
		border-radius: 50%;
		background: var(--color-surface-raised);
		color: var(--color-text-muted);
	}

	@media (min-width: 1920px) {
		.avatar,
		.user-placeholder {
			width: var(--control-tv);
			height: var(--control-tv);
		}

		.sign-in {
			min-height: var(--control-tv);
			padding: 0 var(--space-16);
			font-size: var(--font-size-16);
		}
	}

	/* Dialogues Cast/SyncPlay ouverts depuis le menu : la couche reçoit les
	   touches (Tab/Échap) et le scrim de SyncPlay capte les clics extérieurs.
	   `pointer-events: none` laisse CastMenu poser son propre backdrop modal. */
	.dialog-layer {
		position: fixed;
		inset: 0;
		z-index: 40;
	}

	.dialog-layer:focus {
		outline: none;
	}

	.syncplay-layer {
		pointer-events: none;
	}

	.dialog-scrim {
		position: absolute;
		inset: 0;
		padding: 0;
		border: 0;
		background: transparent;
		pointer-events: auto;
		cursor: default;
	}

	/* `SyncPlayMenu` est dessiné pour l'OSD vidéo (panneau absolu). Dans le
	   bandeau il est ancré sous l'en-tête, sans toucher à ses styles internes. */
	.syncplay-layer :global(.syncplay-panel) {
		position: fixed;
		top: calc(var(--header-height) + var(--space-8));
		right: max(var(--space-16), var(--safe-area-right));
		max-height: calc(100dvh - var(--header-height) - var(--space-24));
		pointer-events: auto;
	}
</style>
