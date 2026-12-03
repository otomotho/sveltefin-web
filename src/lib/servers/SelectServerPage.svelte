<script lang="ts">
	import { onMount, tick } from 'svelte';

	import {
		ConnectionMode,
		defaultStorage,
		getLastUsedServer,
		getServerAddress,
		isLocalAddress,
		readCredentials,
		removeServer,
		resolveServers,
		saveServer,
		switchServer,
		type ResolveServersOptions,
		type StorageLike,
		type StoredServer
	} from '#lib/connection/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import Empty from '#lib/ui/states/Empty.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	let {
		storage = defaultStorage(),
		navigate = defaultNavigate,
		resolveOptions
	}: {
		storage?: StorageLike | null;
		navigate?: (hash: string) => void;
		/** Options de découverte (tests, aperçu) ; `persist` reste forcé à `false`. */
		resolveOptions?: Partial<ResolveServersOptions>;
	} = $props();

	const i18n = getI18nStore();

	let servers = $state<StoredServer[]>([]);
	let currentId = $state<string | null>(null);
	let discovering = $state(true);
	let confirmingId = $state<string | null>(null);
	let confirmButton = $state<HTMLButtonElement | null>(null);

	function defaultNavigate(hash: string): void {
		if (typeof window === 'undefined') return;
		window.location.hash = hash;
	}

	function addressOf(server: StoredServer): string {
		return (
			getServerAddress(server) ??
			server.ManualAddress ??
			server.LocalAddress ??
			server.RemoteAddress ??
			''
		);
	}

	function nameOf(server: StoredServer): string {
		return server.Name || addressOf(server) || server.Id;
	}

	/** Les plus récents d'abord, comme `sortByAccess` de la référence. */
	function sortServers(list: readonly StoredServer[]): StoredServer[] {
		return [...list].sort((left, right) => {
			const delta = (right.DateLastAccessed ?? 0) - (left.DateLastAccessed ?? 0);
			return delta !== 0 ? delta : nameOf(left).localeCompare(nameOf(right));
		});
	}

	/** Fusionne sans écraser une entrée déjà mémorisée (elle porte le jeton). */
	function merge(known: readonly StoredServer[], detected: readonly StoredServer[]): StoredServer[] {
		const merged = [...known];
		for (const server of detected) {
			if (!merged.some((entry) => entry.Id === server.Id)) merged.push(server);
		}

		return sortServers(merged);
	}

	function isCurrent(server: StoredServer): boolean {
		return server.Id === currentId;
	}

	async function select(server: StoredServer): Promise<void> {
		const mode =
			server.LastConnectionMode ??
			(isLocalAddress(addressOf(server)) ? ConnectionMode.Local : ConnectionMode.Manual);

		// Un serveur seulement détecté n'existe pas encore dans `jellyfin_credentials`.
		if (!readCredentials(storage).Servers.some((entry) => entry.Id === server.Id)) {
			saveServer(server, storage);
		}
		switchServer(server.Id, mode, storage);
		currentId = server.Id;

		navigate(`#/login?serverid=${encodeURIComponent(server.Id)}`);
	}

	async function askDelete(server: StoredServer): Promise<void> {
		confirmingId = server.Id;
		await tick();
		confirmButton?.focus();
	}

	function cancelDelete(server: StoredServer): void {
		confirmingId = null;
		// Rends le focus au bouton qui a ouvert la confirmation.
		document.querySelector<HTMLButtonElement>(`[data-server-id="${server.Id}"] .server-delete`)?.focus();
	}

	function confirmDelete(server: StoredServer): void {
		removeServer(server.Id, storage);
		servers = servers.filter((entry) => entry.Id !== server.Id);
		confirmingId = null;
		if (currentId === server.Id) {
			currentId = getLastUsedServer(readCredentials(storage))?.Id ?? null;
		}
	}

	async function discover(): Promise<void> {
		try {
			// `persist: false` : visiter l'écran ne doit pas réécrire `DateLastAccessed`,
			// qui pilote le serveur courant et la cible de connexion de #11.
			const result = await resolveServers({ ...resolveOptions, storage, persist: false });
			servers = merge(
				servers,
				result.servers.map((entry) => entry.server)
			);
		} catch {
			// La découverte est un bonus : les serveurs connus restent affichés.
		} finally {
			discovering = false;
		}
	}

	onMount(() => {
		const credentials = readCredentials(storage);
		currentId = getLastUsedServer(credentials)?.Id ?? null;
		servers = sortServers(credentials.Servers);
		void discover();
	});
</script>

<div class="servers-page" data-testid="select-server-page">
	<header class="page-head">
		<h1>{i18n.t('SelectServer')}</h1>
	</header>

	{#if discovering && servers.length === 0}
		<Loading variant="cards" label={i18n.t('App.SelectServerDiscovering')} />
	{:else if servers.length === 0}
		<Empty
			title={i18n.t('MessageNoServersAvailable')}
			actionLabel={i18n.t('ButtonAddServer')}
			actionHref="#/addserver"
		/>
	{:else}
		{#if discovering}
			<p class="discovering" role="status">{i18n.t('App.SelectServerDiscovering')}</p>
		{/if}

		<ul class="server-list">
			{#each servers as server (server.Id)}
				{@const address = addressOf(server)}
				{@const local = isLocalAddress(address)}
				<li class="server-card" data-testid="server-card" data-server-id={server.Id}>
					<button
						type="button"
						class="server-select"
						aria-label={i18n.t('App.SelectServerConnect', [nameOf(server)])}
						aria-current={isCurrent(server) ? 'true' : undefined}
						onclick={() => void select(server)}
					>
						<span class="server-icon" aria-hidden="true">
							<svg
								viewBox="0 0 24 24"
								width="24"
								height="24"
								fill="none"
								stroke="currentColor"
								stroke-width="1.8"
								stroke-linecap="round"
								stroke-linejoin="round"
								focusable="false"
							>
								<rect x="4" y="4" width="16" height="7" rx="2" />
								<rect x="4" y="13" width="16" height="7" rx="2" />
								<path d="M8 7.5h.01M8 16.5h.01" />
							</svg>
						</span>
						<span class="server-body">
							<span class="server-name">{nameOf(server)}</span>
							{#if address}
								<span class="server-address">{address}</span>
							{/if}
							<span class="server-badges">
								{#if isCurrent(server)}
									<span class="badge badge-current">{i18n.t('App.SelectServerCurrent')}</span>
								{/if}
								<span class="badge">
									{local ? i18n.t('App.SelectServerLocal') : i18n.t('App.SelectServerRemote')}
								</span>
							</span>
						</span>
					</button>

					<div class="server-actions">
						{#if confirmingId === server.Id}
							<div class="confirm">
								<p class="confirm-text">
									{i18n.t('App.SelectServerDeleteConfirm', [nameOf(server)])}
								</p>
								<div class="confirm-buttons">
									<button
										type="button"
										class="danger"
										bind:this={confirmButton}
										aria-label={i18n.t('App.SelectServerConfirmDelete')}
										onclick={() => confirmDelete(server)}
									>
										{i18n.t('Delete')}
									</button>
									<button type="button" class="ghost" onclick={() => cancelDelete(server)}>
										{i18n.t('ButtonCancel')}
									</button>
								</div>
							</div>
						{:else}
							<button
								type="button"
								class="server-delete"
								aria-label={i18n.t('DeleteName', [nameOf(server)])}
								onclick={() => void askDelete(server)}
							>
								{i18n.t('Delete')}
							</button>
						{/if}
					</div>
				</li>
			{/each}
		</ul>

		<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- destination fournie par l'appelant -->
		<a class="add-link" href="#/addserver">{i18n.t('ButtonAddServer')}</a>
	{/if}
</div>

<style>
	.servers-page {
		width: 100%;
		max-width: var(--content-max);
		min-height: calc(100vh - var(--header-height));
		margin: 0 auto;
		padding: var(--space-32) var(--space-16);
		box-sizing: border-box;
	}

	.page-head {
		margin-bottom: var(--space-24);
	}

	h1 {
		margin: 0;
		font-size: var(--font-size-32);
		line-height: var(--line-height-tight);
		letter-spacing: -0.02em;
		text-wrap: balance;
	}

	.discovering {
		margin: 0 0 var(--space-16);
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
	}

	.server-list {
		display: grid;
		grid-template-columns: 1fr;
		gap: var(--space-12);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.server-card {
		display: flex;
		flex-direction: column;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
		box-shadow: var(--shadow-card);
		overflow: hidden;
	}

	.server-select {
		display: flex;
		align-items: center;
		gap: var(--space-12);
		width: 100%;
		min-height: var(--control-min);
		padding: var(--space-16);
		border: 0;
		background: transparent;
		color: var(--color-text);
		font: inherit;
		text-align: left;
		cursor: pointer;
		transition: background-color var(--transition-fast);
	}

	.server-select:hover {
		background: var(--color-surface-raised);
	}

	.server-select[aria-current='true'] {
		background: var(--color-accent-soft);
	}

	.server-icon {
		display: grid;
		place-items: center;
		width: var(--space-48);
		height: var(--space-48);
		flex: none;
		border-radius: var(--radius-sm);
		background: var(--color-accent-soft);
		color: var(--color-accent-text);
	}

	.server-body {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		min-width: 0;
	}

	.server-name {
		overflow: hidden;
		font-size: var(--font-size-16);
		font-weight: var(--font-weight-bold);
		line-height: var(--line-height-tight);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.server-address {
		overflow: hidden;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.server-badges {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-4);
		margin-top: var(--space-4);
	}

	.badge {
		display: inline-flex;
		align-items: center;
		min-height: var(--space-24);
		padding: 0 var(--space-8);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-medium);
	}

	.badge-current {
		border-color: var(--color-accent);
		background: var(--color-accent-soft);
		color: var(--color-accent-text);
	}

	.server-actions {
		display: flex;
		justify-content: flex-end;
		padding: var(--space-8) var(--space-16) var(--space-12);
		border-top: 1px solid var(--color-border);
	}

	.confirm {
		display: flex;
		flex: 1;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-8) var(--space-16);
	}

	.server-delete,
	.confirm button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-height: var(--control-min);
		padding: 0 var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text-muted);
		font: inherit;
		font-size: var(--font-size-14);
		cursor: pointer;
	}

	.server-delete:hover {
		border-color: var(--color-accent);
		color: var(--color-text);
	}

	.confirm {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-8) var(--space-16);
	}

	.confirm-text {
		flex: 1 1 12rem;
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
	}

	.confirm-buttons {
		display: flex;
		gap: var(--space-8);
	}

	.danger {
		border-color: var(--color-accent);
		background: var(--color-accent);
		color: var(--color-on-accent);
	}

	.danger:hover {
		filter: brightness(1.1);
	}

	.ghost:hover {
		border-color: var(--color-accent);
		color: var(--color-text);
	}

	.add-link {
		display: inline-flex;
		align-items: center;
		min-height: var(--control-min);
		margin-top: var(--space-24);
		padding: 0 var(--space-24);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font-weight: var(--font-weight-bold);
		text-decoration: none;
	}

	.add-link:hover {
		border-color: var(--color-accent);
		background: var(--color-surface-raised);
	}

	@media (min-width: 640px) {
		.servers-page {
			padding-right: var(--space-24);
			padding-left: var(--space-24);
		}

		h1 {
			font-size: var(--font-size-40);
		}

		.server-list {
			grid-template-columns: repeat(2, minmax(0, 1fr));
			gap: var(--space-16);
		}
	}

	@media (min-width: 1024px) {
		.servers-page {
			padding: var(--space-48) var(--space-32);
		}

		.server-list {
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}
	}

	@media (min-width: 1920px) {
		.server-select {
			min-height: var(--control-tv);
			font-size: var(--font-size-20);
		}
	}
</style>
