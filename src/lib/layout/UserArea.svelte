<script lang="ts">
	import { tick } from 'svelte';

	import { getI18nStore } from '#lib/i18n/runtime.js';
	import type { ConnectionStore } from '#lib/session/connection.svelte.js';
	import { getSessionStore } from '#lib/session/session.svelte.js';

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

	// Comme la référence : le lien Quick Connect n'apparaît que si le serveur
	// l'active (`GET /QuickConnect/Enabled`). Une erreur le masque.
	$effect(() => {
		if (!menu) {
			quickConnect = false;
			return;
		}
		const current = connection;
		if (current.status !== 'connected' || !current.user) {
			quickConnect = false;
			return;
		}
		const client = getSessionStore().client;
		if (!client) return;

		let cancelled = false;
		void client
			.getQuickConnectEnabled()
			.then((enabled) => {
				if (!cancelled) quickConnect = enabled === true;
			})
			.catch(() => {
				if (!cancelled) quickConnect = false;
			});
		return () => {
			cancelled = true;
		};
	});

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
		await tick();
		menuEl?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
	}

	function closeMenu(): void {
		open = false;
	}

	function onKeydown(event: KeyboardEvent): void {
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
					<li role="none">
						<a class="menu-item" role="menuitem" href="#/metadata" onclick={closeMenu}>
							{i18n.t('MetadataManager')}
						</a>
					</li>
				{/if}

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
</style>
