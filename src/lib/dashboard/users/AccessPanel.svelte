<script lang="ts">
	import { onMount, untrack } from 'svelte';

	import type {
		BaseItemDto,
		DeviceInfoDto,
		JellyfinApiClient,
		UserDto,
		UserPolicy
	} from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import { accessFormFromPolicy, applyAccessForm, type AccessFormDraft } from './index.js';
	import './forms.css';

	let {
		client,
		user
	}: {
		client: JellyfinApiClient | null;
		user: UserDto;
	} = $props();

	const i18n = getI18nStore();
	const basePolicy: UserPolicy = untrack(
		() => user.Policy ?? { AuthenticationProviderId: '', PasswordResetProviderId: '' }
	);

	let status = $state<'loading' | 'ready' | 'error'>('loading');
	let folders = $state.raw<readonly BaseItemDto[]>([]);
	let channels = $state.raw<readonly BaseItemDto[]>([]);
	let devices = $state.raw<readonly DeviceInfoDto[]>([]);
	let form = $state<AccessFormDraft>(untrack(() => ({ ...accessFormFromPolicy(basePolicy) })));
	let busy = $state(false);
	let errorMessage = $state<string | null>(null);
	let saved = $state(false);

	async function load(): Promise<void> {
		if (!client) {
			status = 'error';
			return;
		}

		status = 'loading';
		try {
			const [mediaFolders, mediaChannels, knownDevices] = await Promise.all([
				client.getMediaFolders({ isHidden: false }),
				client.getChannels(),
				client.getDevices()
			]);
			folders = mediaFolders.Items ?? [];
			channels = mediaChannels.Items ?? [];
			devices = knownDevices.Items ?? [];
			status = 'ready';
		} catch {
			status = 'error';
		}
	}

	onMount(() => {
		void load();
	});

	function toggle(
		field: 'enabledFolders' | 'enabledChannels' | 'enabledDevices',
		id: string,
		checked: boolean
	): void {
		form[field] = checked
			? [...form[field], id]
			: form[field].filter((entry) => entry !== id);
	}

	function deviceLabel(device: DeviceInfoDto): string {
		return [device.CustomName || device.Name, device.AppName].filter(Boolean).join(' - ');
	}

	async function save(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		errorMessage = null;
		saved = false;

		if (!client || !user.Id) {
			errorMessage = i18n.t('App.UsersSaveError');
			return;
		}

		busy = true;
		try {
			await client.updateUserPolicy(user.Id, applyAccessForm(basePolicy, form));
			saved = true;
		} catch {
			errorMessage = i18n.t('App.UsersSaveError');
		} finally {
			busy = false;
		}
	}
</script>

{#if status === 'loading'}
	<Loading variant="text" rows={5} />
{:else if status === 'error'}
	<ErrorState
		headingLevel={2}
		title={i18n.t('TabAccess')}
		message={i18n.t('App.UsersFormLoadError')}
		onRetry={() => load()}
	/>
{:else}
	<div class="uf-panel" data-testid="user-access-panel">
		{#if saved}
			<p class="uf-notice" role="status">{i18n.t('SettingsSaved')}</p>
		{/if}
		{#if errorMessage}
			<p class="uf-error" role="alert">{errorMessage}</p>
		{/if}

		<form class="uf-form" onsubmit={save}>
			<section class="uf-section" aria-labelledby="access-folders-title">
				<h2 class="uf-section-title" id="access-folders-title">
					{i18n.t('HeaderLibraryAccess')}
				</h2>

				<label class="uf-check">
					<input type="checkbox" bind:checked={form.enableAllFolders} />
					<span>{i18n.t('OptionEnableAccessToAllLibraries')}</span>
				</label>

				{#if !form.enableAllFolders}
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
											checked={form.enabledFolders.includes(folder.Id ?? '')}
											onchange={(event) =>
												toggle('enabledFolders', folder.Id ?? '', event.currentTarget.checked)}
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
				<section class="uf-section" aria-labelledby="access-channels-title">
					<h2 class="uf-section-title" id="access-channels-title">
						{i18n.t('HeaderChannelAccess')}
					</h2>

					<label class="uf-check">
						<input type="checkbox" bind:checked={form.enableAllChannels} />
						<span>{i18n.t('OptionEnableAccessToAllChannels')}</span>
					</label>

					{#if !form.enableAllChannels}
						<h3 class="uf-section-title">{i18n.t('Channels')}</h3>
						<ul class="uf-check-list">
							{#each channels as channel (channel.Id)}
								<li>
									<label class="uf-check">
										<input
											type="checkbox"
											checked={form.enabledChannels.includes(channel.Id ?? '')}
											onchange={(event) =>
												toggle('enabledChannels', channel.Id ?? '', event.currentTarget.checked)}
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

			{#if !user.Policy?.IsAdministrator}
				<section class="uf-section" aria-labelledby="access-devices-title">
					<h2 class="uf-section-title" id="access-devices-title">
						{i18n.t('HeaderDeviceAccess')}
					</h2>

					<label class="uf-check">
						<input type="checkbox" bind:checked={form.enableAllDevices} />
						<span>{i18n.t('OptionEnableAccessFromAllDevices')}</span>
					</label>

					{#if !form.enableAllDevices}
						<h3 class="uf-section-title">{i18n.t('HeaderDevices')}</h3>
						{#if devices.length === 0}
							<p class="uf-help">{i18n.t('App.UsersNoDevices')}</p>
						{:else}
							<ul class="uf-check-list">
								{#each devices as device (device.Id)}
									<li>
										<label class="uf-check">
											<input
												type="checkbox"
												checked={form.enabledDevices.includes(device.Id ?? '')}
												onchange={(event) =>
													toggle('enabledDevices', device.Id ?? '', event.currentTarget.checked)}
											/>
											<span>{deviceLabel(device)}</span>
										</label>
									</li>
								{/each}
							</ul>
						{/if}
						<p class="uf-help">{i18n.t('DeviceAccessHelp')}</p>
					{/if}
				</section>
			{/if}

			<div class="uf-actions">
				<button type="submit" class="uf-button primary" disabled={busy}>
					{i18n.t('Save')}
				</button>
			</div>
		</form>
	</div>
{/if}
