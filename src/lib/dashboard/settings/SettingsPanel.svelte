<script lang="ts">
	import { untrack } from 'svelte';

	import type {
		JellyfinApiClient,
		LocalizationOption,
		ServerConfiguration
	} from '#lib/api/index.js';
	import { resolveActiveClient } from '#lib/dashboard/libraries/active-client.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import {
		applyGeneralSettings,
		readGeneralSettings,
		toLanguageOptions,
		type GeneralSettings,
		type LanguageOption
	} from './model.js';
	import '../../preferences/preferences.css';

	/**
	 * Écran « Général » de l'administration.
	 *
	 * Reproduit `src/apps/dashboard/routes/settings/index.tsx` de la référence :
	 * chargement de `GET /System/Configuration` et `GET /Localization/Options`,
	 * sept champs, enregistrement de la configuration **complète** par
	 * `POST /System/Configuration`.
	 */
	let {
		client = undefined
	}: {
		client?: JellyfinApiClient | null;
	} = $props();

	const i18n = getI18nStore();
	const resolvedClient = untrack(() => resolveActiveClient(client));

	let status = $state<'loading' | 'ready' | 'error'>('loading');
	let config = $state<ServerConfiguration | null>(null);
	let settings = $state<GeneralSettings>(readGeneralSettings({}));
	let languages = $state<LanguageOption[]>([]);
	let saving = $state(false);
	let saved = $state(false);
	let actionError = $state<string | null>(null);

	async function load(): Promise<void> {
		if (!resolvedClient) {
			status = 'error';
			return;
		}

		status = 'loading';
		actionError = null;
		saved = false;

		try {
			const [configuration, localization] = await Promise.all([
				resolvedClient.getConfiguration(),
				resolvedClient.getLocalizationOptions()
			]);

			const loaded = readGeneralSettings(configuration);
			config = configuration;
			settings = loaded;
			languages = toLanguageOptions(
				(localization ?? []) as readonly LocalizationOption[],
				loaded.uiCulture
			);
			status = 'ready';
		} catch {
			status = 'error';
		}
	}

	untrack(() => void load());

	function update<K extends keyof GeneralSettings>(key: K, value: GeneralSettings[K]): void {
		settings = { ...settings, [key]: value };
		saved = false;
		actionError = null;
	}

	async function save(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		if (!resolvedClient || !config || saving) return;

		saving = true;
		saved = false;
		actionError = null;

		try {
			const next = applyGeneralSettings(config, settings);
			await resolvedClient.updateConfiguration(next);
			config = next;
			saved = true;
		} catch {
			actionError = 'App.LibrariesSaveError';
		} finally {
			saving = false;
		}
	}
</script>

<section class="settings-panel" data-testid="settings-panel">
	{#if status === 'loading'}
		<Loading />
	{:else if status === 'error'}
		<ErrorState
			headingLevel={2}
			message={i18n.t('SettingsPageLoadError')}
			retryLabel={i18n.t('Retry')}
			onRetry={() => void load()}
		/>
	{:else}
		<form class="pref-form" onsubmit={save}>
			<div class="pref-section">
				<label class="pref-label" for="settings-server-name">{i18n.t('LabelServerName')}</label>
				<input
					id="settings-server-name"
					class="pref-input"
					type="text"
					value={settings.serverName}
					aria-describedby="settings-server-name-help"
					oninput={(event) => update('serverName', event.currentTarget.value)}
				/>
				<p class="pref-help" id="settings-server-name-help">{i18n.t('LabelServerNameHelp')}</p>

				<label class="pref-label" for="settings-ui-culture">
					{i18n.t('LabelPreferredDisplayLanguage')}
				</label>
				<select
					id="settings-ui-culture"
					class="pref-select"
					value={settings.uiCulture}
					aria-describedby="settings-ui-culture-help"
					onchange={(event) => update('uiCulture', event.currentTarget.value)}
				>
					{#each languages as language (language.value)}
						<option value={language.value} selected={language.value === settings.uiCulture}>
							{language.label}
						</option>
					{/each}
				</select>
				<p class="pref-help" id="settings-ui-culture-help">
					{i18n.t('LabelDisplayLanguageHelp')}
				</p>
			</div>

			<div class="pref-section">
				<h2 class="pref-section-title">{i18n.t('HeaderPaths')}</h2>

				<label class="pref-label" for="settings-cache-path">{i18n.t('LabelCachePath')}</label>
				<input
					id="settings-cache-path"
					class="pref-input"
					type="text"
					value={settings.cachePath}
					aria-describedby="settings-cache-path-help"
					oninput={(event) => update('cachePath', event.currentTarget.value)}
				/>
				<p class="pref-help" id="settings-cache-path-help">{i18n.t('LabelCachePathHelp')}</p>

				<label class="pref-label" for="settings-metadata-path">
					{i18n.t('LabelMetadataPath')}
				</label>
				<input
					id="settings-metadata-path"
					class="pref-input"
					type="text"
					value={settings.metadataPath}
					aria-describedby="settings-metadata-path-help"
					oninput={(event) => update('metadataPath', event.currentTarget.value)}
				/>
				<p class="pref-help" id="settings-metadata-path-help">
					{i18n.t('LabelMetadataPathHelp')}
				</p>
			</div>

			<div class="pref-section">
				<h2 class="pref-section-title">{i18n.t('QuickConnect')}</h2>
				<label class="pref-check" for="settings-quick-connect">
					<input
						id="settings-quick-connect"
						type="checkbox"
						checked={settings.quickConnectAvailable}
						onchange={(event) => update('quickConnectAvailable', event.currentTarget.checked)}
					/>
					<span>{i18n.t('EnableQuickConnect')}</span>
				</label>
			</div>

			<div class="pref-section">
				<h2 class="pref-section-title">{i18n.t('HeaderPerformance')}</h2>

				<label class="pref-label" for="settings-scan-fanout">
					{i18n.t('LibraryScanFanoutConcurrency')}
				</label>
				<input
					id="settings-scan-fanout"
					class="pref-input"
					type="number"
					inputmode="numeric"
					min="0"
					step="1"
					value={settings.libraryScanFanoutConcurrency}
					aria-describedby="settings-scan-fanout-help"
					oninput={(event) => update('libraryScanFanoutConcurrency', event.currentTarget.value)}
				/>
				<p class="pref-help" id="settings-scan-fanout-help">
					{i18n.t('LibraryScanFanoutConcurrencyHelp')}
				</p>

				<label class="pref-label" for="settings-image-encoding">
					{i18n.t('LabelParallelImageEncodingLimit')}
				</label>
				<input
					id="settings-image-encoding"
					class="pref-input"
					type="number"
					inputmode="numeric"
					min="0"
					step="1"
					value={settings.parallelImageEncodingLimit}
					aria-describedby="settings-image-encoding-help"
					oninput={(event) => update('parallelImageEncodingLimit', event.currentTarget.value)}
				/>
				<p class="pref-help" id="settings-image-encoding-help">
					{i18n.t('LabelParallelImageEncodingLimitHelp')}
				</p>
			</div>

			<div class="settings-actions">
				<button type="submit" class="settings-save" data-testid="settings-save" disabled={saving}>
					{i18n.t('Save')}
				</button>
				{#if saved}
					<p class="settings-feedback" role="status" data-testid="settings-saved">
						{i18n.t('SettingsSaved')}
					</p>
				{/if}
				{#if actionError}
					<p class="settings-error" role="alert" data-testid="settings-error">
						{i18n.t(actionError)}
					</p>
				{/if}
			</div>
		</form>
	{/if}
</section>

<style>
	.settings-panel {
		width: 100%;
		max-width: 72ch;
	}

	.settings-actions {
		display: flex;
		align-items: center;
		gap: var(--space-16);
		flex-wrap: wrap;
	}

	.settings-save {
		min-height: var(--control-min);
		padding: 0 var(--space-24);
		border: 1px solid var(--color-accent);
		border-radius: var(--radius-sm);
		background: var(--color-accent);
		color: var(--color-on-accent);
		font: inherit;
		font-weight: var(--font-weight-bold);
		cursor: pointer;
	}

	.settings-save:disabled {
		opacity: 0.6;
		cursor: default;
	}

	.settings-feedback {
		margin: 0;
		color: var(--color-text-muted);
	}

	.settings-error {
		margin: 0;
		color: var(--color-danger);
	}
</style>
