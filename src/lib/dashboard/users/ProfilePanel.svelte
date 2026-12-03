<script lang="ts">
	import { onMount, untrack } from 'svelte';

	import type {
		BaseItemDto,
		JellyfinApiClient,
		NameIdPair,
		SyncPlayUserAccessType,
		UserDto
	} from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import { applyProfileForm, profileFormFromUser, type ProfileFormDraft } from './index.js';
	import './forms.css';

	let {
		client,
		user,
		lastAdministrator,
		onSaved
	}: {
		client: JellyfinApiClient | null;
		user: UserDto;
		lastAdministrator: boolean;
		onSaved: () => void;
	} = $props();

	const i18n = getI18nStore();

	let status = $state<'loading' | 'ready' | 'error'>('loading');
	let authProviders = $state.raw<readonly NameIdPair[]>([]);
	let passwordResetProviders = $state.raw<readonly NameIdPair[]>([]);
	let folders = $state.raw<readonly BaseItemDto[]>([]);
	let channels = $state.raw<readonly BaseItemDto[]>([]);
	let remoteAccessEnabled = $state(false);

	let form = $state<ProfileFormDraft>(untrack(() => profileFormFromUser(user)));
	let busy = $state(false);
	let errorMessage = $state<string | null>(null);

	async function load(): Promise<void> {
		if (!client) {
			status = 'error';
			return;
		}

		status = 'loading';
		try {
			const [providers, resets, mediaFolders, mediaChannels, network] = await Promise.all([
				client.getAuthProviders(),
				client.getPasswordResetProviders(),
				client.getMediaFolders({ isHidden: false }),
				client.getChannels(),
				client.getNamedConfiguration<{ EnableRemoteAccess?: boolean }>('network')
			]);
			authProviders = providers;
			passwordResetProviders = resets;
			folders = mediaFolders.Items ?? [];
			channels = mediaChannels.Items ?? [];
			remoteAccessEnabled = network?.EnableRemoteAccess === true;
			status = 'ready';
		} catch {
			status = 'error';
		}
	}

	onMount(() => {
		void load();
	});

	function syncPlayValue(value: string): SyncPlayUserAccessType {
		return value as SyncPlayUserAccessType;
	}

	async function save(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		errorMessage = null;

		if (!client || !user.Id) {
			errorMessage = i18n.t('App.UsersSaveError');
			return;
		}

		if (lastAdministrator && !form.isAdministrator) {
			errorMessage = i18n.t('App.UsersLastAdminBlocked');
			return;
		}

		busy = true;
		const applied = applyProfileForm(user, form);

		try {
			await client.updateUser(user.Id, applied.user);
			await client.updateUserPolicy(user.Id, applied.policy);
			onSaved();
		} catch {
			errorMessage = i18n.t('App.UsersSaveError');
		} finally {
			busy = false;
		}
	}

	function cancel(): void {
		history.back();
	}

	function deletionTargets(): readonly BaseItemDto[] {
		return [...folders, ...channels];
	}

	function toggleDeletionFolder(id: string, checked: boolean): void {
		form.contentDeletionFolders = checked
			? [...form.contentDeletionFolders, id]
			: form.contentDeletionFolders.filter((entry) => entry !== id);
	}
</script>

{#if status === 'loading'}
	<Loading variant="text" rows={6} />
{:else if status === 'error'}
	<ErrorState
		headingLevel={2}
		title={i18n.t('Profile')}
		message={i18n.t('App.UsersFormLoadError')}
		onRetry={() => load()}
	/>
{:else}
	<div class="uf-panel" data-testid="user-profile-panel">
		{#if errorMessage}
			<p class="uf-error" role="alert">{errorMessage}</p>
		{/if}

		<form class="uf-form" onsubmit={save}>
			<div class="uf-field">
				<label class="uf-label" for="profile-name">{i18n.t('LabelName')}</label>
				<input
					id="profile-name"
					class="uf-input"
					type="text"
					required
					bind:value={form.name}
					autocomplete="off"
				/>
				<p class="uf-help">{i18n.t('LabelUsernameAllowedCharactersHelp')}</p>
			</div>

			{#if authProviders.length > 1}
				<div class="uf-field">
					<label class="uf-label" for="auth-provider">{i18n.t('LabelAuthProvider')}</label>
					<select id="auth-provider" class="uf-select" bind:value={form.authenticationProviderId}>
						{#each authProviders as provider (provider.Id)}
							<option value={provider.Id}>{provider.Name}</option>
						{/each}
					</select>
					<p class="uf-help">{i18n.t('AuthProviderHelp')}</p>
				</div>
			{/if}

			{#if passwordResetProviders.length > 1}
				<div class="uf-field">
					<label class="uf-label" for="password-reset-provider">
						{i18n.t('LabelPasswordResetProvider')}
					</label>
					<select
						id="password-reset-provider"
						class="uf-select"
						bind:value={form.passwordResetProviderId}
					>
						{#each passwordResetProviders as provider (provider.Id)}
							<option value={provider.Id}>{provider.Name}</option>
						{/each}
					</select>
					<p class="uf-help">{i18n.t('PasswordResetProviderHelp')}</p>
				</div>
			{/if}

			<div class="uf-check-group">
				{#if remoteAccessEnabled}
					<label class="uf-check">
						<input type="checkbox" bind:checked={form.enableRemoteAccess} />
						<span>{i18n.t('AllowRemoteAccess')}</span>
					</label>
					<p class="uf-help">{i18n.t('AllowRemoteAccessHelp')}</p>
				{/if}

				<label class="uf-check">
					<input type="checkbox" bind:checked={form.isAdministrator} disabled={lastAdministrator} />
					<span>{i18n.t('OptionAllowUserToManageServer')}</span>
				</label>
				{#if lastAdministrator}
					<p class="uf-help">{i18n.t('App.UsersLastAdminHelp')}</p>
				{/if}

				<label class="uf-check">
					<input type="checkbox" bind:checked={form.enableCollectionManagement} />
					<span>{i18n.t('AllowCollectionManagement')}</span>
				</label>

				<label class="uf-check">
					<input type="checkbox" bind:checked={form.enableSubtitleManagement} />
					<span>{i18n.t('AllowSubtitleManagement')}</span>
				</label>
			</div>

			<section class="uf-section" aria-labelledby="feature-access-title">
				<h2 class="uf-section-title" id="feature-access-title">
					{i18n.t('HeaderFeatureAccess')}
				</h2>
				<label class="uf-check">
					<input type="checkbox" bind:checked={form.enableLiveTvAccess} />
					<span>{i18n.t('OptionAllowBrowsingLiveTv')}</span>
				</label>
				<label class="uf-check">
					<input type="checkbox" bind:checked={form.enableLiveTvManagement} />
					<span>{i18n.t('OptionAllowManageLiveTv')}</span>
				</label>
			</section>

			<section class="uf-section" aria-labelledby="playback-title">
				<h2 class="uf-section-title" id="playback-title">{i18n.t('HeaderPlayback')}</h2>
				<label class="uf-check">
					<input type="checkbox" bind:checked={form.enableMediaPlayback} />
					<span>{i18n.t('OptionAllowMediaPlayback')}</span>
				</label>
				<label class="uf-check">
					<input type="checkbox" bind:checked={form.enableAudioPlaybackTranscoding} />
					<span>{i18n.t('OptionAllowAudioPlaybackTranscoding')}</span>
				</label>
				<label class="uf-check">
					<input type="checkbox" bind:checked={form.enableVideoPlaybackTranscoding} />
					<span>{i18n.t('OptionAllowVideoPlaybackTranscoding')}</span>
				</label>
				<label class="uf-check">
					<input type="checkbox" bind:checked={form.enablePlaybackRemuxing} />
					<span>{i18n.t('OptionAllowVideoPlaybackRemuxing')}</span>
				</label>
				<label class="uf-check">
					<input type="checkbox" bind:checked={form.forceRemoteSourceTranscoding} />
					<span>{i18n.t('OptionForceRemoteSourceTranscoding')}</span>
				</label>
				<p class="uf-help">{i18n.t('OptionAllowMediaPlaybackTranscodingHelp')}</p>
			</section>

			<div class="uf-field">
				<label class="uf-label" for="bitrate-limit">
					{i18n.t('LabelRemoteClientBitrateLimit')}
				</label>
				<input
					id="bitrate-limit"
					class="uf-input"
					type="number"
					min="0"
					step="0.25"
					inputmode="decimal"
					bind:value={form.remoteClientBitrateLimitMbps}
				/>
				<p class="uf-help">{i18n.t('LabelRemoteClientBitrateLimitHelp')}</p>
				<p class="uf-help">{i18n.t('LabelUserRemoteClientBitrateLimitHelp')}</p>
			</div>

			<div class="uf-field">
				<label class="uf-label" for="syncplay-access">{i18n.t('LabelSyncPlayAccess')}</label>
				<select
					id="syncplay-access"
					class="uf-select"
					value={form.syncPlayAccess}
					onchange={(event) => (form.syncPlayAccess = syncPlayValue(event.currentTarget.value))}
				>
					<option value="CreateAndJoinGroups">
						{i18n.t('LabelSyncPlayAccessCreateAndJoinGroups')}
					</option>
					<option value="JoinGroups">{i18n.t('LabelSyncPlayAccessJoinGroups')}</option>
					<option value="None">{i18n.t('LabelSyncPlayAccessNone')}</option>
				</select>
				<p class="uf-help">{i18n.t('SyncPlayAccessHelp')}</p>
			</div>

			<section class="uf-section" aria-labelledby="deletion-title">
				<h2 class="uf-section-title" id="deletion-title">
					{i18n.t('HeaderAllowMediaDeletionFrom')}
				</h2>
				<label class="uf-check">
					<input type="checkbox" bind:checked={form.enableContentDeletion} />
					<span>{i18n.t('AllLibraries')}</span>
				</label>

				{#if !form.enableContentDeletion}
					<ul class="uf-check-list">
						{#each deletionTargets() as target (target.Id)}
							<li>
								<label class="uf-check">
									<input
										type="checkbox"
										checked={form.contentDeletionFolders.includes(target.Id ?? '')}
										onchange={(event) =>
											toggleDeletionFolder(target.Id ?? '', event.currentTarget.checked)}
									/>
									<span>{target.Name}</span>
								</label>
							</li>
						{/each}
					</ul>
				{/if}
			</section>

			<section class="uf-section" aria-labelledby="remote-control-title">
				<h2 class="uf-section-title" id="remote-control-title">
					{i18n.t('HeaderRemoteControl')}
				</h2>
				<label class="uf-check">
					<input type="checkbox" bind:checked={form.enableRemoteControlOtherUsers} />
					<span>{i18n.t('OptionAllowRemoteControlOthers')}</span>
				</label>
				<label class="uf-check">
					<input type="checkbox" bind:checked={form.enableSharedDeviceControl} />
					<span>{i18n.t('OptionAllowRemoteSharedDevices')}</span>
				</label>
				<p class="uf-help">{i18n.t('OptionAllowRemoteSharedDevicesHelp')}</p>
			</section>

			<section class="uf-section" aria-labelledby="other-title">
				<h2 class="uf-section-title" id="other-title">{i18n.t('Other')}</h2>
				<label class="uf-check">
					<input type="checkbox" bind:checked={form.enableContentDownloading} />
					<span>{i18n.t('OptionAllowContentDownload')}</span>
				</label>
				<p class="uf-help">{i18n.t('OptionAllowContentDownloadHelp')}</p>

				<label class="uf-check">
					<input type="checkbox" bind:checked={form.isDisabled} />
					<span>{i18n.t('OptionDisableUser')}</span>
				</label>
				<p class="uf-help">{i18n.t('OptionDisableUserHelp')}</p>

				<label class="uf-check">
					<input type="checkbox" bind:checked={form.isHidden} />
					<span>{i18n.t('OptionHideUser')}</span>
				</label>
				<p class="uf-help">{i18n.t('OptionHideUserFromLoginHelp')}</p>
			</section>

			<div class="uf-field">
				<label class="uf-label" for="login-attempts">
					{i18n.t('LabelUserLoginAttemptsBeforeLockout')}
				</label>
				<input
					id="login-attempts"
					class="uf-input"
					type="number"
					min="-1"
					step="1"
					bind:value={form.loginAttemptsBeforeLockout}
				/>
				<p class="uf-help">{i18n.t('OptionLoginAttemptsBeforeLockout')}</p>
				<p class="uf-help">{i18n.t('OptionLoginAttemptsBeforeLockoutHelp')}</p>
			</div>

			<div class="uf-field">
				<label class="uf-label" for="max-sessions">
					{i18n.t('LabelUserMaxActiveSessions')}
				</label>
				<input
					id="max-sessions"
					class="uf-input"
					type="number"
					min="0"
					step="1"
					bind:value={form.maxActiveSessions}
				/>
				<p class="uf-help">{i18n.t('OptionMaxActiveSessions')}</p>
				<p class="uf-help">{i18n.t('OptionMaxActiveSessionsHelp')}</p>
			</div>

			<div class="uf-actions">
				<button type="submit" class="uf-button primary" disabled={busy}> {i18n.t('Save')} </button>
				<button type="button" class="uf-button" onclick={cancel}>
					{i18n.t('ButtonCancel')}
				</button>
			</div>
		</form>
	</div>
{/if}
