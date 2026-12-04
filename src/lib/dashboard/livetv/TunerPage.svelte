<script lang="ts">
	import { onMount, untrack } from 'svelte';

	import type { JellyfinApiClient, NameIdPair, TunerHostInfo } from '#lib/api/index.js';
	import DashboardShell from '#lib/dashboard/DashboardShell.svelte';
	import { resolveActiveClient } from '#lib/dashboard/libraries/active-client.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import type { MatchedResolution } from '#lib/router/match.js';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import {
		EMPTY_TUNER_FORM,
		tunerCapabilities,
		tunerFormFromInfo,
		tunerInfoFromForm,
		tunerTypeName,
		type TunerForm
	} from './model.js';

	let {
		resolution,
		client: clientProp = undefined
	}: {
		resolution: MatchedResolution;
		client?: JellyfinApiClient | null;
	} = $props();

	const i18n = getI18nStore();
	const client = untrack(() => resolveActiveClient(clientProp));
	const tunerId = untrack(() => resolution.rawQuery.get('id'));

	let status = $state<'loading' | 'ready' | 'error' | 'missing'>('loading');
	let types = $state.raw<readonly NameIdPair[]>([]);
	let form = $state<TunerForm>({ ...EMPTY_TUNER_FORM });
	let saving = $state(false);
	let saveError = $state(false);
	let detecting = $state(false);
	let detectError = $state(false);
	let detectOpen = $state(false);
	let detected = $state.raw<readonly TunerHostInfo[]>([]);

	const capabilities = $derived(tunerCapabilities(form.type));
	const pathLabel = $derived(
		capabilities.supportsTunerIpAddress
			? i18n.t('LabelTunerIpAddress')
			: i18n.t('LabelFileOrUrl')
	);
	const typeOptions = $derived.by(() => {
		const options = types.map((type) => ({ value: type.Id ?? '', label: type.Name ?? '' }));
		if (form.type && !options.some((option) => option.value === form.type)) {
			options.unshift({ value: form.type, label: tunerTypeName(form.type) });
		}
		return options;
	});

	onMount(() => {
		void load();
	});

	async function load(): Promise<void> {
		if (!client) {
			status = 'error';
			return;
		}

		status = 'loading';
		try {
			const [loadedTypes, config] = await Promise.all([
				client.getTunerHostTypes(),
				tunerId ? client.getNamedConfiguration<{ TunerHosts?: TunerHostInfo[] }>('livetv') : null
			]);
			types = loadedTypes ?? [];

			if (tunerId) {
				const tuner = (config?.TunerHosts ?? []).find((entry) => entry.Id === tunerId);
				if (!tuner) {
					status = 'missing';
					return;
				}
				form = tunerFormFromInfo(tuner);
			}

			status = 'ready';
		} catch {
			status = 'error';
		}
	}

	function update<K extends keyof TunerForm>(field: K, value: TunerForm[K]): void {
		form = { ...form, [field]: value };
	}

	function onTypeChange(value: string): void {
		form = { ...form, type: value };
	}

	async function detect(): Promise<void> {
		if (!client) return;

		detecting = true;
		detectError = false;
		try {
			detected = await client.discoverTuners(true);
			detectOpen = true;
		} catch {
			detectError = true;
		} finally {
			detecting = false;
		}
	}

	function selectDetected(device: TunerHostInfo): void {
		form = { ...tunerFormFromInfo(device), type: device.Type ?? '' };
		detectOpen = false;
	}

	async function save(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		if (!client || !capabilities.supportsSubmit || saving) return;

		saving = true;
		saveError = false;

		try {
			const info = tunerInfoFromForm(form);
			if (tunerId) info.Id = tunerId;
			await client.addTunerHost(info);
			window.location.hash = '#/dashboard/livetv';
		} catch {
			saveError = true;
			saving = false;
		}
	}

	function cancel(): void {
		window.location.hash = '#/dashboard/livetv';
	}
</script>

<DashboardShell {resolution}>
	<div class="tuner" data-testid="livetv-tuner-form">
		<h2>{i18n.t('HeaderLiveTvTunerSetup')}</h2>

		{#if status === 'loading'}
			<Loading variant="text" rows={6} label={i18n.t('App.Loading')} />
		{:else if status === 'error'}
			<ErrorState
				headingLevel={2}
				message={i18n.t('App.LiveTvAdminLoadError')}
				onRetry={() => load()}
			/>
		{:else if status === 'missing'}
			<ErrorState headingLevel={2} message={i18n.t('App.LiveTvAdminTunerMissing')} />
		{:else}
			<form novalidate={false} onsubmit={(event) => void save(event)}>
				{#if saveError}
					<p class="alert" role="alert">{i18n.t('ErrorSavingTvProvider')}</p>
				{/if}
				{#if detectError}
					<p class="alert" role="alert">{i18n.t('App.LiveTvAdminDetectFailed')}</p>
				{/if}

				<div class="field">
					<label for="tuner-type">{i18n.t('LabelTunerType')}</label>
					<select
						id="tuner-type"
						value={form.type}
						disabled={tunerId !== null || saving}
						required
						onchange={(event) => onTypeChange(event.currentTarget.value)}
					>
						<option value="" disabled>{i18n.t('LabelTunerType')}</option>
						{#each typeOptions as option (option.value)}
							<option value={option.value}>{option.label}</option>
						{/each}
						<option value="other">{i18n.t('TabOther')}</option>
					</select>
				</div>

				{#if tunerId === null}
					<div class="detect">
						<button
							class="button"
							type="button"
							disabled={detecting || saving}
							onclick={() => void detect()}
						>
							{i18n.t('HeaderDetectMyDevices')}
						</button>
					</div>
				{/if}

				<div class="field">
					<label for="tuner-friendly-name">{i18n.t('LabelFriendlyName')}</label>
					<input
						id="tuner-friendly-name"
						type="text"
						value={form.friendlyName}
						autocomplete="off"
						disabled={saving}
						oninput={(event) => update('friendlyName', event.currentTarget.value)}
					/>
				</div>

				{#if capabilities.supportsFileOrUrl || capabilities.supportsTunerIpAddress}
					<div class="field">
						<label for="tuner-url">{pathLabel}</label>
						<input
							id="tuner-url"
							type="text"
							value={form.url}
							autocomplete="off"
							required
							aria-describedby="tuner-url-help"
							disabled={saving}
							oninput={(event) => update('url', event.currentTarget.value)}
						/>
						<p class="help" id="tuner-url-help">
							{capabilities.supportsTunerIpAddress ? i18n.t('LabelTunerIpAddress') : i18n.t('XmlTvPathHelp')}
						</p>
					</div>
				{/if}

				{#if capabilities.supportsUserAgent}
					<div class="field">
						<label for="tuner-user-agent">{i18n.t('LabelUserAgent')}</label>
						<input
							id="tuner-user-agent"
							type="text"
							value={form.userAgent}
							autocomplete="off"
							aria-describedby="tuner-user-agent-help"
							disabled={saving}
							oninput={(event) => update('userAgent', event.currentTarget.value)}
						/>
						<p class="help" id="tuner-user-agent-help">{i18n.t('UserAgentHelp')}</p>
					</div>
				{/if}

				{#if capabilities.supportsTunerCount}
					<div class="field">
						<label for="tuner-count">{i18n.t('LabelSimultaneousConnectionLimit')}</label>
						<input
							id="tuner-count"
							type="number"
							min="0"
							step="1"
							value={form.tunerCount}
							required
							aria-describedby="tuner-count-help"
							disabled={saving}
							oninput={(event) => update('tunerCount', event.currentTarget.value)}
						/>
						<p class="help" id="tuner-count-help">{i18n.t('SimultaneousConnectionLimitHelp')}</p>
					</div>
				{/if}

				{#if capabilities.supportsFallbackBitrate}
					<div class="field">
						<label for="tuner-bitrate">{i18n.t('LabelFallbackMaxStreamingBitrate')}</label>
						<input
							id="tuner-bitrate"
							type="number"
							min="1"
							step="1"
							value={form.fallbackMaxStreamingBitrate}
							required
							aria-describedby="tuner-bitrate-help"
							disabled={saving}
							oninput={(event) =>
								update('fallbackMaxStreamingBitrate', event.currentTarget.value)}
						/>
						<p class="help" id="tuner-bitrate-help">{i18n.t('FallbackMaxStreamingBitrateHelp')}</p>
					</div>
				{/if}

				{#if capabilities.supportsFavorites}
					{@render check('favorite', 'importFavoritesOnly', 'LabelImportOnlyFavoriteChannels', 'ImportFavoriteChannelsHelp')}
				{/if}
				{#if capabilities.supportsHwTranscoding}
					{@render check('transcode', 'allowHWTranscoding', 'LabelAllowHWTranscoding', 'AllowHWTranscodingHelp')}
				{/if}
				{#if capabilities.supportsFmp4Container}
					{@render check('fmp4', 'allowFmp4TranscodingContainer', 'LabelAllowFmp4TranscodingContainer', 'AllowFmp4TranscodingContainerHelp')}
				{/if}
				{#if capabilities.supportsStreamSharing}
					{@render check('stream-sharing', 'allowStreamSharing', 'LabelAllowStreamSharing', 'AllowStreamSharingHelp')}
				{/if}
				{#if capabilities.supportsStreamLooping}
					{@render check('stream-loop', 'enableStreamLooping', 'EnableStreamLooping', 'EnableStreamLoopingHelp')}
				{/if}
				{#if capabilities.supportsIgnoreDts}
					{@render check('ignore-dts', 'ignoreDts', 'IgnoreDts', 'IgnoreDtsHelp')}
				{/if}
				{#if capabilities.supportsReadAtNativeFramerate}
					{@render check('native-framerate', 'readAtNativeFramerate', 'ReadInputAtNativeFramerate', 'ReadInputAtNativeFramerateHelp')}
				{/if}

				{#if capabilities.mayIncludeDrmChannels}
					<p class="drm">{i18n.t('DrmChannelsNotImported')}</p>
				{/if}

				{#if capabilities.supportsSubmit}
					<div class="actions">
						<button class="button primary" type="submit" disabled={saving}>
							{i18n.t('Save')}
						</button>
						<button class="button" type="button" onclick={cancel} disabled={saving}>
							{i18n.t('ButtonCancel')}
						</button>
					</div>
				{/if}
			</form>
		{/if}
	</div>
</DashboardShell>

{#if detectOpen}
	<div class="dialog-layer">
		<button
			class="scrim"
			type="button"
			tabindex="-1"
			aria-label={i18n.t('ButtonClose')}
			onclick={() => (detectOpen = false)}
		></button>
		<div
			class="dialog"
			role="dialog"
			aria-modal="true"
			aria-labelledby="detect-title"
		>
			<h2 id="detect-title">{i18n.t('HeaderLiveTvTunerSetup')}</h2>
			{#if detected.length === 0}
				<p class="help">{i18n.t('NoNewDevicesFound')}</p>
			{:else}
				<h3>{i18n.t('HeaderNewDevices')}</h3>
				<ul class="devices">
					{#each detected as device, index (device.DeviceId ?? index)}
						{@const name = device.FriendlyName?.trim() || tunerTypeName(device.Type)}
						<li>
							<button
								class="device"
								type="button"
								aria-label={name}
								onclick={() => selectDetected(device)}
							>
								<span class="device-name">{name}</span>
								<span class="device-detail">
									{tunerTypeName(device.Type)}{device.Url ? ` — ${device.Url}` : ''}
								</span>
							</button>
						</li>
					{/each}
				</ul>
			{/if}
			<div class="actions">
				<button class="button" type="button" onclick={() => (detectOpen = false)}>
					{i18n.t('ButtonClose')}
				</button>
			</div>
		</div>
	</div>
{/if}

{#snippet check(id: string, field: 'importFavoritesOnly' | 'allowHWTranscoding' | 'allowFmp4TranscodingContainer' | 'allowStreamSharing' | 'enableStreamLooping' | 'ignoreDts' | 'readAtNativeFramerate', labelKey: string, helpKey: string)}
	<div class="field check-field">
		<label class="check" for={`tuner-${id}`}>
			<input
				id={`tuner-${id}`}
				type="checkbox"
				checked={form[field]}
				disabled={saving}
				onchange={(event) => update(field, event.currentTarget.checked)}
			/>
			<span>{i18n.t(labelKey)}</span>
		</label>
		<p class="help">{i18n.t(helpKey)}</p>
	</div>
{/snippet}

<style>
	.tuner {
		display: flex;
		flex-direction: column;
		gap: var(--space-24);
		width: 100%;
		max-width: 72ch;
	}

	h2 {
		margin: 0;
		font-size: var(--font-size-20);
		line-height: var(--line-height-tight);
	}

	form {
		display: flex;
		flex-direction: column;
		gap: var(--space-16);
	}

	.field {
		display: flex;
		flex-direction: column;
		gap: var(--space-8);
		min-width: 0;
	}

	label {
		color: var(--color-text);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-medium);
	}

	input:not([type='checkbox']),
	select {
		width: 100%;
		min-height: var(--control-min);
		padding: 0 var(--space-12);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font-size: var(--font-size-16);
	}

	input[type='checkbox'] {
		flex: none;
		width: var(--space-20);
		height: var(--space-20);
		margin: var(--space-4) 0 0;
		accent-color: var(--color-accent);
	}

	.check {
		display: flex;
		align-items: flex-start;
		gap: var(--space-12);
		min-height: var(--control-min);
		cursor: pointer;
	}

	.check span {
		font-size: var(--font-size-16);
		font-weight: var(--font-weight-regular);
	}

	.help,
	.drm {
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
	}

	.drm {
		padding: var(--space-12) var(--space-16);
		border: 1px solid var(--color-warning);
		border-left-width: var(--space-4);
		border-radius: var(--radius-sm);
		background: var(--color-warning-soft);
	}

	.alert {
		margin: 0;
		padding: var(--space-12) var(--space-16);
		border: 1px solid var(--color-danger);
		border-radius: var(--radius-sm);
		background: var(--color-danger-soft);
		font-size: var(--font-size-14);
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-12);
		margin-top: var(--space-8);
	}

	.detect {
		display: flex;
	}

	.button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-height: var(--control-min);
		padding: 0 var(--space-24);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-medium);
		cursor: pointer;
	}

	.primary {
		border-color: var(--color-accent);
		background: var(--color-accent);
		color: var(--color-on-accent);
	}

	.button:hover:not(:disabled) {
		border-color: var(--color-accent);
		background: var(--color-accent-soft);
		color: var(--color-text);
	}

	.button:disabled {
		cursor: not-allowed;
		opacity: 0.55;
	}

	input:focus-visible,
	select:focus-visible,
	.button:focus-visible,
	.device:focus-visible {
		outline: 2px solid var(--color-accent);
		outline-offset: 2px;
	}

	.dialog-layer {
		position: fixed;
		inset: 0;
		z-index: 40;
		display: grid;
		place-items: center;
		padding: var(--space-16);
	}

	.scrim {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		padding: 0;
		border: 0;
		background: var(--color-scrim);
		cursor: pointer;
	}

	.dialog {
		position: relative;
		display: flex;
		flex-direction: column;
		gap: var(--space-16);
		width: min(560px, 100%);
		max-height: calc(100vh - var(--space-32));
		overflow-y: auto;
		padding: var(--space-24);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
		box-shadow: var(--shadow-card);
	}

	.dialog h3 {
		margin: 0;
		font-size: var(--font-size-16);
	}

	.devices {
		display: flex;
		flex-direction: column;
		gap: var(--space-8);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.device {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		width: 100%;
		padding: var(--space-12) var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		text-align: left;
		cursor: pointer;
	}

	.device:hover {
		border-color: var(--color-accent);
		background: var(--color-accent-soft);
	}

	.device-name {
		font-size: var(--font-size-16);
		font-weight: var(--font-weight-medium);
	}

	.device-detail {
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
		overflow-wrap: anywhere;
	}

	@media (min-width: 1920px) {
		.button,
		input:not([type='checkbox']),
		select {
			min-height: var(--control-tv);
			font-size: var(--font-size-20);
		}
	}
</style>
