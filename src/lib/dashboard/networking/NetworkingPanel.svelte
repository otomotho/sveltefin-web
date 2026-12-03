<script lang="ts">
	import { onMount, untrack } from 'svelte';

	import type { JellyfinApiClient, NetworkConfiguration } from '#lib/api/index.js';
	import { resolveActiveClient } from '#lib/dashboard/libraries/active-client.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import {
		applyNetworkSettings,
		hasRestartPending,
		readNetworkSettings,
		validateNetworkSettings,
		type NetworkField,
		type NetworkSettings,
		type NetworkValidationCode
	} from './settings.js';

	let {
		client = undefined
	}: {
		client?: JellyfinApiClient | null;
	} = $props();

	const i18n = getI18nStore();
	const resolvedClient = untrack(() => resolveActiveClient(client));

	type StringField = {
		[K in NetworkField]: NetworkSettings[K] extends string ? K : never;
	}[NetworkField];
	type BooleanField = Exclude<NetworkField, StringField>;

	let status = $state<'loading' | 'ready' | 'error'>('loading');
	let saving = $state(false);
	let saved = $state(false);
	let saveError = $state(false);
	let showErrors = $state(false);

	let configuration = $state.raw<NetworkConfiguration | null>(null);
	let baseline = $state.raw<NetworkSettings>(readNetworkSettings({}));
	let values = $state<NetworkSettings>(readNetworkSettings({}));

	const issues = $derived(validateNetworkSettings(values));
	const restartPending = $derived(hasRestartPending(values, baseline));

	function errorCode(field: NetworkField): NetworkValidationCode | undefined {
		if (!showErrors) return undefined;
		return issues.find((issue) => issue.field === field)?.code;
	}

	function errorFor(field: NetworkField): boolean {
		return errorCode(field) !== undefined;
	}

	function errorMessage(code: NetworkValidationCode): string {
		if (code === 'port') return i18n.t('App.NetworkingInvalidPort');
		if (code === 'baseUrl') return i18n.t('App.NetworkingInvalidBaseUrl');
		return i18n.t('App.NetworkingInvalidCertificatePath');
	}

	function describedBy(field: NetworkField): string {
		return errorFor(field)
			? `net-${field}-help net-${field}-error`
			: `net-${field}-help`;
	}

	function update(field: StringField, value: string): void {
		values = { ...values, [field]: value };
	}

	function toggle(field: BooleanField, checked: boolean): void {
		values = { ...values, [field]: checked };
	}

	async function load(): Promise<void> {
		if (!resolvedClient) {
			status = 'error';
			return;
		}

		status = 'loading';
		try {
			const loaded = await resolvedClient.getNetworkConfiguration();
			configuration = loaded;
			baseline = readNetworkSettings(loaded);
			values = baseline;
			showErrors = false;
			saved = false;
			saveError = false;
			status = 'ready';
		} catch {
			status = 'error';
		}
	}

	async function save(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		if (!resolvedClient || !configuration) return;

		showErrors = true;
		if (issues.length > 0) return;

		saving = true;
		saved = false;
		saveError = false;

		try {
			const applied = applyNetworkSettings(configuration, values);
			await resolvedClient.updateNetworkConfiguration(applied);
			configuration = applied;
			baseline = readNetworkSettings(applied);
			values = baseline;
			showErrors = false;
			saved = true;
		} catch {
			saveError = true;
		} finally {
			saving = false;
		}
	}

	/** Restaure les valeurs serveur ; aucun appel réseau n'est émis. */
	function cancel(): void {
		values = { ...baseline };
		showErrors = false;
		saved = false;
		saveError = false;
	}

	onMount(() => {
		void load();
	});
</script>

{#snippet textField(field: StringField, labelKey: string, helpKey: string, type = 'text')}
	<div class="field">
		<label for={`net-${field}`}>{i18n.t(labelKey)}</label>
		<input
			id={`net-${field}`}
			name={field}
			type={type}
			value={values[field]}
			oninput={(event) => update(field, event.currentTarget.value)}
			aria-invalid={errorFor(field) ? 'true' : undefined}
			aria-describedby={describedBy(field)}
			disabled={saving}
		/>
		<p class="help" id={`net-${field}-help`}>{i18n.t(helpKey)}</p>
		{#if errorCode(field)}
			<p class="field-error" id={`net-${field}-error`}>{errorMessage(errorCode(field) ?? 'port')}</p>
		{/if}
	</div>
{/snippet}

{#snippet checkField(field: BooleanField, labelKey: string, helpKey?: string)}
	<div class="field check-field">
		<label class="check" for={`net-${field}`}>
			<input
				id={`net-${field}`}
				name={field}
				type="checkbox"
				checked={values[field]}
				onchange={(event) => toggle(field, event.currentTarget.checked)}
				disabled={saving}
			/>
			<span>{i18n.t(labelKey)}</span>
		</label>
		{#if helpKey}
			<p class="help" id={`net-${field}-help`}>{i18n.t(helpKey)}</p>
		{/if}
	</div>
{/snippet}

{#if status === 'loading'}
	<Loading />
{:else if status === 'error'}
	<ErrorState message={i18n.t('NetworkingPageLoadError')} onRetry={() => load()} />
{:else}
	<form
		class="settings"
		data-testid="networking-form"
		novalidate
		onsubmit={(event) => void save(event)}
	>
		{#if saved}
			<p class="notice success" role="status">{i18n.t('SettingsSaved')}</p>
		{/if}
		{#if saveError}
			<p class="notice error" role="alert">{i18n.t('App.LibrariesSaveError')}</p>
		{/if}
		{#if showErrors && issues.length > 0}
			<p class="notice error" role="alert">{i18n.t('App.NetworkingValidationSummary')}</p>
		{/if}
		{#if restartPending}
			<div class="notice warning" data-testid="networking-restart" role="status">
				<strong>{i18n.t('App.NetworkingRestartRequiredTitle')}</strong>
				<p>{i18n.t('App.NetworkingRestartRequiredHelp')}</p>
			</div>
		{/if}

		<section class="group" aria-labelledby="networking-server-address">
			<h2 id="networking-server-address">{i18n.t('HeaderServerAddressSettings')}</h2>

			{@render textField(
				'internalHttpPort',
				'LabelLocalHttpServerPortNumber',
				'LabelLocalHttpServerPortNumberHelp'
			)}
			{@render checkField('enableHttps', 'LabelEnableHttps', 'LabelEnableHttpsHelp')}
			{@render textField('internalHttpsPort', 'LabelHttpsPort', 'LabelHttpsPortHelp')}
			{@render textField('baseUrl', 'LabelBaseUrl', 'LabelBaseUrlHelp')}
			{@render textField(
				'localNetworkAddresses',
				'LabelBindToLocalNetworkAddress',
				'LabelBindToLocalNetworkAddressHelp'
			)}
			{@render textField('localNetworkSubnets', 'LabelLanNetworks', 'LanNetworksHelp')}
			{@render textField('knownProxies', 'LabelKnownProxies', 'KnownProxiesHelp')}
		</section>

		<section class="group" aria-labelledby="networking-https">
			<h2 id="networking-https">{i18n.t('HeaderHttpsSettings')}</h2>

			{@render checkField('requireHttps', 'LabelRequireHttps', 'LabelRequireHttpsHelp')}
			{@render textField(
				'certificatePath',
				'LabelCustomCertificatePath',
				'LabelCustomCertificatePathHelp'
			)}
			{@render textField(
				'certificatePassword',
				'LabelCertificatePassword',
				'LabelCertificatePasswordHelp',
				'password'
			)}
		</section>

		<section class="group" aria-labelledby="networking-remote-access">
			<h2 id="networking-remote-access">{i18n.t('HeaderRemoteAccessSettings')}</h2>

			{@render checkField(
				'enableRemoteAccess',
				'AllowRemoteAccess',
				'AllowRemoteAccessHelp'
			)}
			{@render textField(
				'remoteIPFilter',
				'LabelAllowedRemoteAddresses',
				'AllowedRemoteAddressesHelp'
			)}

			<div class="field">
				<label for="net-remoteIPFilterBlacklist"
					>{i18n.t('LabelAllowedRemoteAddressesMode')}</label
				>
				<select
					id="net-remoteIPFilterBlacklist"
					name="remoteIPFilterBlacklist"
					value={values.remoteIPFilterBlacklist ? 'blacklist' : 'whitelist'}
					onchange={(event) =>
						toggle('remoteIPFilterBlacklist', event.currentTarget.value === 'blacklist')}
					disabled={saving}
				>
					<option value="whitelist">{i18n.t('Whitelist')}</option>
					<option value="blacklist">{i18n.t('Blacklist')}</option>
				</select>
			</div>

			{@render textField('publicHttpPort', 'LabelPublicHttpPort', 'LabelPublicHttpPortHelp')}
			{@render textField('publicHttpsPort', 'LabelPublicHttpsPort', 'LabelPublicHttpsPortHelp')}
		</section>

		<section class="group" aria-labelledby="networking-protocols">
			<h2 id="networking-protocols">{i18n.t('HeaderNetworking')}</h2>

			{@render checkField('enableIPv4', 'LabelEnableIP4', 'LabelEnableIP4Help')}
			{@render checkField('enableIPv6', 'LabelEnableIP6', 'LabelEnableIP6Help')}
		</section>

		<section class="group" aria-labelledby="networking-discovery">
			<h2 id="networking-discovery">{i18n.t('HeaderAutoDiscovery')}</h2>

			{@render checkField(
				'autoDiscovery',
				'LabelAutomaticDiscovery',
				'LabelAutomaticDiscoveryHelp'
			)}
		</section>

		<section class="group" aria-labelledby="networking-firewall">
			<h2 id="networking-firewall">{i18n.t('HeaderPortRanges')}</h2>

			{@render checkField(
				'useSamePublishedUri',
				'LabelUseSamePublishedServerUri'
			)}

			{#if values.useSamePublishedUri}
				{@render textField(
					'publishedServerUri',
					'LabelPublishedServerUri',
					'LabelPublishedServerUriHelp'
				)}
			{:else}
				<div class="field-row">
					{@render textField(
						'internalPublishedServerUri',
						'LabelInternalServerUri',
						'LabelInternalServerUriHelp'
					)}
					{@render textField(
						'externalPublishedServerUri',
						'LabelExternalServerUri',
						'LabelExternalServerUriHelp'
					)}
				</div>
			{/if}
		</section>

		<div class="actions">
			<button class="button primary" type="submit" disabled={saving}>
				{i18n.t('Save')}
			</button>
			<button class="button" type="button" onclick={cancel} disabled={saving}>
				{i18n.t('ButtonCancel')}
			</button>
		</div>
	</form>
{/if}

<style>
	.settings {
		display: flex;
		flex-direction: column;
		gap: var(--space-32);
		width: 100%;
		max-width: 72ch;
	}

	.group {
		display: flex;
		flex-direction: column;
		gap: var(--space-16);
	}

	h2 {
		margin: 0;
		font-size: var(--font-size-20);
		line-height: var(--line-height-tight);
	}

	.field {
		display: flex;
		flex-direction: column;
		gap: var(--space-8);
		min-width: 0;
	}

	.field-row {
		display: grid;
		grid-template-columns: 1fr;
		gap: var(--space-16);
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

	.help {
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
	}

	.field-error {
		margin: 0;
		color: var(--color-danger);
		font-size: var(--font-size-14);
	}

	.notice {
		margin: 0;
		padding: var(--space-12) var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		font-size: var(--font-size-14);
	}

	.notice p {
		margin: var(--space-4) 0 0;
	}

	.notice.error {
		border-color: var(--color-danger);
		background: var(--color-danger-soft);
	}

	.notice.warning {
		border-color: var(--color-warning);
		border-left-width: var(--space-4);
		background: var(--color-warning-soft);
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-12);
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
	.button:focus-visible {
		outline: 2px solid var(--color-accent);
		outline-offset: 2px;
	}

	input[aria-invalid='true'] {
		border-color: var(--color-danger);
	}

	@media (min-width: 720px) {
		.field-row {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}

	@media (min-width: 1920px) {
		.button {
			min-height: var(--control-tv);
			font-size: var(--font-size-20);
		}
	}
</style>
