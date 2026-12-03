<script lang="ts">
	/* eslint-disable svelte/no-navigation-without-resolve -- liens hash du routeur de la référence (#56) */
	import { onMount, untrack } from 'svelte';

	import type { JellyfinApiClient, UserDto } from '#lib/api/index.js';
	import DashboardShell from '#lib/dashboard/DashboardShell.svelte';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import type { MatchedResolution } from '#lib/router/match.js';
	import Empty from '#lib/ui/states/Empty.svelte';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import { resolveUsersClient } from './client.js';
	import { consumeUsersSaved } from './feedback.svelte.js';
	import { formatLastSeen, filterUsers, canDeleteUser, userTabHref } from './index.js';
	import { createUsersStore } from './store.svelte.js';
	import './forms.css';

	let {
		resolution,
		client: clientProp = undefined
	}: {
		resolution: MatchedResolution;
		client?: JellyfinApiClient | null;
	} = $props();

	const i18n = getI18nStore();
	const resolvedClient = untrack(() => resolveUsersClient(clientProp));
	const store = untrack(() => createUsersStore({ client: resolvedClient }));

	let query = $state('');
	let pendingDelete = $state<UserDto | null>(null);
	let savedNotice = $state(false);
	let deleting = $state(false);
	let actionMessage = $state<string | null>(null);

	const visibleUsers = $derived(filterUsers(store.users, query));
	const now = Date.now();

	onMount(() => {
		savedNotice = consumeUsersSaved();
		void store.load();
	});

	function lastSeen(user: UserDto): string {
		const relative = formatLastSeen(user.LastActivityDate, now, i18n.locale);
		return relative ? i18n.t('LastSeen', [relative]) : '';
	}

	function askDelete(user: UserDto): void {
		actionMessage = null;
		pendingDelete = user;
	}

	function cancelDelete(): void {
		pendingDelete = null;
	}

	async function confirmDelete(): Promise<void> {
		if (!pendingDelete?.Id) return;

		deleting = true;
		actionMessage = null;
		const result = await store.remove(pendingDelete.Id);
		deleting = false;

		if (result.ok) {
			pendingDelete = null;
			return;
		}

		actionMessage =
			result.reason === 'last-administrator'
				? i18n.t('App.UsersLastAdminBlocked')
				: i18n.t('App.UsersDeleteError');
		pendingDelete = null;
	}
</script>

<DashboardShell {resolution}>
	<div data-testid="users-page" data-route-id={resolution.route.id}>
	{#if store.status === 'idle' || store.status === 'loading'}
		<Loading variant="cards" cards={4} />
	{:else if store.status === 'error'}
		<ErrorState
			headingLevel={2}
			title={i18n.t('HeaderUsers')}
			message={i18n.t('App.UsersLoadError')}
			onRetry={() => store.load()}
		/>
	{:else}
		<div class="users">
			{#if savedNotice}
				<p class="uf-notice" role="status">{i18n.t('SettingsSaved')}</p>
			{/if}

			{#if actionMessage}
				<p class="uf-error" role="alert">{actionMessage}</p>
			{/if}

			<div class="toolbar">
				<div class="search">
					<label class="uf-label" for="users-search">{i18n.t('App.UsersSearchLabel')}</label>
					<input
						id="users-search"
						class="uf-input"
						type="search"
						placeholder={i18n.t('App.UsersSearchPlaceholder')}
						bind:value={query}
					/>
				</div>

				<a class="uf-button primary add-user" href="#/dashboard/users/add">
					{i18n.t('ButtonAddUser')}
				</a>
			</div>

			{#if store.users.length === 0}
				<Empty
					title={i18n.t('App.UsersEmptyTitle')}
					description={i18n.t('App.UsersEmptyHelp')}
					actionLabel={i18n.t('ButtonAddUser')}
					actionHref="#/dashboard/users/add"
					headingLevel={2}
				/>
			{:else if visibleUsers.length === 0}
				<p class="no-match" role="status">{i18n.t('App.UsersNoMatch', [query.trim()])}</p>
			{:else}
				<ul class="user-grid">
					{#each visibleUsers as user (user.Id)}
						{@const deletable = canDeleteUser(user.Id ?? '', store.users)}
						{@const imageUrl = user.PrimaryImageTag
						? resolvedClient?.getUserImageUrl(user, { width: 192 })
						: undefined}
						<li class="user-card" data-testid="user-card">
							<div class="card-head">
								{#if imageUrl}
									<img
										class="avatar"
										src={imageUrl}
										alt=""
										width="96"
										height="96"
										loading="lazy"
									/>
								{:else}
									<span class="avatar fallback" aria-hidden="true">
										{(user.Name ?? '?').slice(0, 1).toLocaleUpperCase()}
									</span>
								{/if}

								<div class="identity">
									<a class="name" href={userTabHref(user.Id ?? '', 'profile')}>
										{user.Name}
									</a>
									{#if user.Policy?.IsAdministrator}
										<span class="badge">{i18n.t('App.UsersAdminBadge')}</span>
									{/if}
									{#if lastSeen(user)}
										<span class="seen">{lastSeen(user)}</span>
									{/if}
								</div>

								<details class="card-menu">
									<summary
										class="menu-button"
										aria-label={i18n.t('App.UsersActions', [user.Name ?? ''])}
									>
										<span aria-hidden="true">⋮</span>
									</summary>
									<ul class="menu-list">
										<li>
											<a href={userTabHref(user.Id ?? '', 'profile')}>
												{i18n.t('ButtonEditUser')}
											</a>
										</li>
										<li>
											<a href={userTabHref(user.Id ?? '', 'access')}>
												{i18n.t('ButtonLibraryAccess')}
											</a>
										</li>
										<li>
											<a href={userTabHref(user.Id ?? '', 'parentalcontrol')}>
												{i18n.t('ButtonParentalControl')}
											</a>
										</li>
										<li>
											<button
												type="button"
												class="menu-delete"
												disabled={!deletable || store.busy}
												onclick={() => askDelete(user)}
											>
												{i18n.t('Delete')}
											</button>
										</li>
									</ul>
								</details>
							</div>

							{#if !deletable}
								<p class="uf-help">{i18n.t('App.UsersLastAdminHelp')}</p>
							{/if}
						</li>
					{/each}
				</ul>
			{/if}
		</div>
	{/if}
	</div>
</DashboardShell>

{#if pendingDelete}
	<div class="uf-backdrop">
		<div
			class="uf-dialog"
			role="dialog"
			aria-modal="true"
			aria-labelledby="delete-user-title"
			tabindex="-1"
		>
			<h2 id="delete-user-title">
				{pendingDelete.Name
					? i18n.t('DeleteName', [pendingDelete.Name])
					: i18n.t('DeleteUser')}
			</h2>
			<p>{i18n.t('DeleteUserConfirmation')}</p>
			<div class="uf-dialog-actions">
				<button type="button" class="uf-button" onclick={cancelDelete}>
					{i18n.t('ButtonCancel')}
				</button>
				<button
					type="button"
					class="uf-button danger"
					disabled={deleting}
					onclick={confirmDelete}
				>
					{i18n.t('Delete')}
				</button>
			</div>
		</div>
	</div>
{/if}

<style>
	.users {
		display: flex;
		flex-direction: column;
		gap: var(--space-24);
	}

	.toolbar {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		justify-content: space-between;
		gap: var(--space-16);
	}

	.search {
		display: flex;
		flex: 1 1 16rem;
		flex-direction: column;
		gap: var(--space-8);
		max-width: 28rem;
	}

	.add-user {
		text-decoration: none;
	}

	.user-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr));
		gap: var(--space-16);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.user-card {
		display: flex;
		flex-direction: column;
		gap: var(--space-8);
		padding: var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
	}

	.card-head {
		display: flex;
		align-items: flex-start;
		gap: var(--space-12);
		min-width: 0;
	}

	.avatar {
		flex: none;
		width: 64px;
		height: 64px;
		border-radius: 50%;
		object-fit: cover;
		background: var(--color-surface-raised);
	}

	.avatar.fallback {
		display: grid;
		place-items: center;
		background: var(--color-accent-soft);
		color: var(--color-accent-text);
		font-size: var(--font-size-24);
		font-weight: var(--font-weight-bold);
	}

	.identity {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: var(--space-4);
		min-width: 0;
	}

	.name {
		color: var(--color-text);
		font-size: var(--font-size-16);
		font-weight: var(--font-weight-medium);
		text-decoration: none;
		overflow-wrap: anywhere;
	}

	.name:hover {
		color: var(--color-accent-text);
		text-decoration: underline;
	}

	.badge {
		align-self: flex-start;
		padding: 0 var(--space-8);
		border-radius: var(--radius-sm);
		background: var(--color-accent-soft);
		color: var(--color-accent-text);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-bold);
		letter-spacing: 0.04em;
		text-transform: uppercase;
	}

	.seen {
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
		overflow-wrap: anywhere;
	}

	.card-menu {
		position: relative;
		flex: none;
	}

	.menu-button {
		display: grid;
		place-items: center;
		width: var(--control-min);
		height: var(--control-min);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		color: var(--color-text);
		font-size: var(--font-size-20);
		cursor: pointer;
		list-style: none;
	}

	.menu-button::-webkit-details-marker {
		display: none;
	}

	.menu-button:hover {
		border-color: var(--color-accent);
		background: var(--color-surface-raised);
	}

	.menu-list {
		position: absolute;
		top: calc(100% + var(--space-4));
		right: 0;
		z-index: 10;
		display: flex;
		flex-direction: column;
		min-width: 13rem;
		margin: 0;
		padding: var(--space-8) 0;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		box-shadow: var(--shadow-card);
		list-style: none;
	}

	.menu-list a,
	.menu-delete {
		display: block;
		box-sizing: border-box;
		width: 100%;
		min-height: var(--control-min);
		padding: var(--space-8) var(--space-16);
		border: 0;
		background: none;
		color: var(--color-text);
		font: inherit;
		font-size: var(--font-size-14);
		text-align: left;
		text-decoration: none;
		cursor: pointer;
	}

	.menu-list a:hover,
	.menu-delete:hover:not(:disabled) {
		background: var(--color-surface-raised);
	}

	.menu-delete {
		color: var(--color-danger);
	}

	.menu-delete:disabled {
		color: var(--color-text-muted);
		cursor: not-allowed;
	}

	.no-match {
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-16);
	}

	@media (max-width: 639px) {
		.toolbar {
			flex-direction: column;
			align-items: stretch;
		}

		.search {
			flex: none;
			max-width: none;
		}
	}
</style>
