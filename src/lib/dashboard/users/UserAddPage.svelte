<script lang="ts">
	import { onMount, untrack } from 'svelte';

	import type { BaseItemDto, JellyfinApiClient } from '#lib/api/index.js';
	import DashboardShell from '#lib/dashboard/DashboardShell.svelte';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import type { MatchedResolution } from '#lib/router/match.js';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import { resolveUsersClient } from './client.js';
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

	let status = $state<'loading' | 'ready' | 'error'>('loading');
	let folders = $state.raw<readonly BaseItemDto[]>([]);
	let channels = $state.raw<readonly BaseItemDto[]>([]);

	let name = $state('');
	let password = $state('');
	let enableAllFolders = $state(false);
	let enabledFolders = $state<readonly string[]>([]);
	let enableAllChannels = $state(false);
	let enabledChannels = $state<readonly string[]>([]);

	let errorMessage = $state<string | null>(null);
	let busy = $state(false);

	async function load(): Promise<void> {
		if (!resolvedClient) {
			status = 'error';
			return;
		}

		status = 'loading';
		try {
			const [folderResult, channelResult] = await Promise.all([
				resolvedClient.getMediaFolders({ isHidden: false }),
				resolvedClient.getChannels()
			]);
			folders = folderResult.Items ?? [];
			channels = channelResult.Items ?? [];
			status = 'ready';
		} catch {
			status = 'error';
		}
	}

	onMount(() => {
		void load();
	});

	function toggleFolder(id: string, checked: boolean): void {
		enabledFolders = checked
			? [...enabledFolders, id]
			: enabledFolders.filter((entry) => entry !== id);
	}

	function toggleChannel(id: string, checked: boolean): void {
		enabledChannels = checked
			? [...enabledChannels, id]
			: enabledChannels.filter((entry) => entry !== id);
	}

	async function submit(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		errorMessage = null;

		if (name.trim().length === 0) {
			errorMessage = i18n.t('App.UsersNameRequired');
			return;
		}

		busy = true;
		const result = await store.create(
			{ name, password },
			{
				enableAllFolders,
				enabledFolders,
				enableAllChannels,
				enabledChannels
			}
		);
		busy = false;

		if (result.ok && result.user.Id) {
			location.hash = `#/dashboard/users/${result.user.Id}/profile`;
			return;
		}

		errorMessage = i18n.t('App.UsersCreateError');
	}

	function cancel(): void {
		history.back();
	}
</script>

<DashboardShell {resolution}>
	{#if status === 'loading'}
		<Loading variant="text" rows={5} />
	{:else if status === 'error'}
		<ErrorState
			headingLevel={2}
			title={i18n.t('HeaderAddUser')}
			message={i18n.t('App.UsersFormLoadError')}
			onRetry={() => load()}
		/>
	{:else}
		<div class="uf-panel" data-testid="user-add-page">
			{#if errorMessage}
				<p class="uf-error" role="alert">{errorMessage}</p>
			{/if}

			<form class="uf-form" onsubmit={submit}>
				<div class="uf-field">
					<label class="uf-label" for="user-name">{i18n.t('LabelName')}</label>
					<input
						id="user-name"
						class="uf-input"
						type="text"
						required
						bind:value={name}
						autocomplete="off"
					/>
					<p class="uf-help">{i18n.t('LabelUsernameAllowedCharactersHelp')}</p>
				</div>

				<div class="uf-field">
					<label class="uf-label" for="user-password">{i18n.t('LabelPassword')}</label>
					<input
						id="user-password"
						class="uf-input"
						type="password"
						bind:value={password}
						autocomplete="new-password"
					/>
				</div>

				<section class="uf-section" aria-labelledby="folders-title">
					<h2 class="uf-section-title" id="folders-title">
						{i18n.t('HeaderLibraryAccess')}
					</h2>

					<label class="uf-check">
						<input type="checkbox" bind:checked={enableAllFolders} />
						<span>{i18n.t('OptionEnableAccessToAllLibraries')}</span>
					</label>

					{#if !enableAllFolders}
						<h3 class="uf-section-title">{i18n.t('HeaderLibraries')}</h3>
						{#if folders.length === 0}
							<p class="uf-help">{i18n.t('App.UsersNoLibraries')}</p>
						{:else}
							<ul class="uf-check-list">
								{#each folders as folder (folder.Id)}
									<li>
										<label class="uf-check">
											<input
												type="checkbox"
												checked={enabledFolders.includes(folder.Id ?? '')}
												onchange={(event) =>
													toggleFolder(folder.Id ?? '', event.currentTarget.checked)}
											/>
											<span>{folder.Name}</span>
										</label>
									</li>
								{/each}
							</ul>
						{/if}
						<p class="uf-help">{i18n.t('LibraryAccessHelp')}</p>
					{/if}
				</section>

				{#if channels.length > 0}
					<section class="uf-section" aria-labelledby="channels-title">
						<h2 class="uf-section-title" id="channels-title">
							{i18n.t('HeaderChannelAccess')}
						</h2>

						<label class="uf-check">
							<input type="checkbox" bind:checked={enableAllChannels} />
							<span>{i18n.t('OptionEnableAccessToAllChannels')}</span>
						</label>

						{#if !enableAllChannels}
							<h3 class="uf-section-title">{i18n.t('Channels')}</h3>
							<ul class="uf-check-list">
								{#each channels as channel (channel.Id)}
									<li>
										<label class="uf-check">
											<input
												type="checkbox"
												checked={enabledChannels.includes(channel.Id ?? '')}
												onchange={(event) =>
													toggleChannel(channel.Id ?? '', event.currentTarget.checked)}
											/>
											<span>{channel.Name}</span>
										</label>
									</li>
								{/each}
							</ul>
							<p class="uf-help">{i18n.t('ChannelAccessHelp')}</p>
						{/if}
					</section>
				{/if}

				<div class="uf-actions">
					<button type="submit" class="uf-button primary" disabled={busy || store.busy}>
						{i18n.t('Save')}
					</button>
					<button type="button" class="uf-button" onclick={cancel}>
						{i18n.t('ButtonCancel')}
					</button>
				</div>
			</form>
		</div>
	{/if}
</DashboardShell>
