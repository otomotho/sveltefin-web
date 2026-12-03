<script lang="ts">
	/* eslint-disable svelte/no-navigation-without-resolve -- liens hash du routeur de la référence (#56) */
	import { onMount, untrack } from 'svelte';

	import type { JellyfinApiClient, UserDto } from '#lib/api/index.js';
	import DashboardShell from '#lib/dashboard/DashboardShell.svelte';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import type { MatchedResolution } from '#lib/router/match.js';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import { resolveUsersClient } from './client.js';
	import { markUsersSaved } from './feedback.svelte.js';
	import {
		isLastAdministrator,
		parseUserTab,
		USER_TAB_LABEL_KEYS,
		USER_TABS,
		userTabHref
	} from './index.js';
	import AccessPanel from './AccessPanel.svelte';
	import ParentalPanel from './ParentalPanel.svelte';
	import PasswordPanel from './PasswordPanel.svelte';
	import UserAvatar from './UserAvatar.svelte';
	import ProfilePanel from './ProfilePanel.svelte';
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

	const userId = $derived(resolution.params.userId ?? '');
	const tab = $derived(parseUserTab(resolution.params.tab));

	let status = $state<'loading' | 'ready' | 'error'>('loading');
	let user = $state.raw<UserDto | null>(null);
	let users = $state.raw<readonly UserDto[]>([]);

	async function load(): Promise<void> {
		if (!resolvedClient || !userId) {
			status = 'error';
			return;
		}

		status = 'loading';
		try {
			const [loadedUser, loadedUsers] = await Promise.all([
				resolvedClient.getUser(userId),
				resolvedClient.getUsers()
			]);
			user = loadedUser;
			users = loadedUsers;
			status = 'ready';
		} catch {
			status = 'error';
		}
	}

	onMount(() => {
		void load();
	});

	function onProfileSaved(): void {
		markUsersSaved();
		location.hash = '#/dashboard/users';
	}
</script>

{#snippet userAvatar()}
	{#if user}
		<UserAvatar {user} client={resolvedClient} size={40} />
	{/if}
{/snippet}

<DashboardShell {resolution} title={user?.Name ?? undefined} leading={userAvatar}>
	{#if status === 'loading'}
		<Loading variant="detail" rows={4} />
	{:else if status === 'error' || !user}
		<ErrorState
			headingLevel={2}
			title={i18n.t('App.AdminUser')}
			message={i18n.t('App.UsersEditLoadError')}
			onRetry={() => load()}
		/>
	{:else}
		<div class="edit" data-testid="user-edit-page">
			<nav class="tabs" aria-label={i18n.t('App.UsersTabs')}>
				<ul>
					{#each USER_TABS as entry (entry)}
						<li>
							<a
								href={userTabHref(userId, entry)}
								class:active={entry === tab}
								aria-current={entry === tab ? 'page' : undefined}
							>
								{i18n.t(USER_TAB_LABEL_KEYS[entry])}
							</a>
						</li>
					{/each}
				</ul>
			</nav>

			{#if tab === 'profile'}
				<ProfilePanel
					client={resolvedClient}
					{user}
					lastAdministrator={isLastAdministrator(userId, users)}
					onSaved={onProfileSaved}
				/>
			{:else if tab === 'access'}
				<AccessPanel client={resolvedClient} {user} />
			{:else if tab === 'parentalcontrol'}
				<ParentalPanel client={resolvedClient} {user} />
			{:else}
				<PasswordPanel client={resolvedClient} {user} />
			{/if}
		</div>
	{/if}
</DashboardShell>

<style>
	.edit {
		display: flex;
		flex-direction: column;
		gap: var(--space-24);
	}

	.tabs ul {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-4);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.tabs a {
		display: inline-flex;
		align-items: center;
		min-height: var(--control-min);
		padding: 0 var(--space-16);
		border: 1px solid transparent;
		border-radius: var(--radius-sm);
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-medium);
		text-decoration: none;
		white-space: nowrap;
	}

	.tabs a:hover {
		background: var(--color-surface-raised);
		color: var(--color-text);
	}

	.tabs a.active {
		border-color: var(--color-accent);
		background: var(--color-accent-soft);
		color: var(--color-text);
	}
</style>
