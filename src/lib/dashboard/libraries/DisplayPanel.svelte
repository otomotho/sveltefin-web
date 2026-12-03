<script lang="ts">
	import { onMount, untrack } from 'svelte';

	import type {
		JellyfinApiClient,
		MetadataConfiguration,
		ServerConfiguration
	} from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import { resolveActiveClient } from './active-client.js';
	import {
		applyDisplaySettings,
		readDisplaySettings,
		type DateAddedBehavior,
		type DisplaySettings
	} from './settings.js';

	let {
		client = undefined
	}: {
		client?: JellyfinApiClient | null;
	} = $props();

	const i18n = getI18nStore();
	const resolvedClient = untrack(() => resolveActiveClient(client));

	let status = $state<'loading' | 'ready' | 'error'>('loading');
	let saving = $state(false);
	let saved = $state(false);
	let saveError = $state(false);

	let configuration = $state.raw<ServerConfiguration | null>(null);
	let values = $state<DisplaySettings>({
		dateAddedBehavior: 'import',
		displayFolderView: false,
		displaySpecialsWithinSeasons: false,
		groupMoviesIntoCollections: false,
		groupShowsIntoCollections: false,
		externalContentInSuggestions: false
	});

	const CHECKBOXES = [
		{
			key: 'displayFolderView',
			labelKey: 'OptionDisplayFolderView',
			helpKey: 'OptionDisplayFolderViewHelp'
		},
		{
			key: 'displaySpecialsWithinSeasons',
			labelKey: 'LabelDisplaySpecialsWithinSeasons',
			helpKey: null
		},
		{
			key: 'groupMoviesIntoCollections',
			labelKey: 'LabelGroupMoviesIntoCollections',
			helpKey: 'LabelGroupMoviesIntoCollectionsHelp'
		},
		{
			key: 'groupShowsIntoCollections',
			labelKey: 'LabelGroupShowsIntoCollections',
			helpKey: 'LabelGroupShowsIntoCollectionsHelp'
		},
		{
			key: 'externalContentInSuggestions',
			labelKey: 'OptionEnableExternalContentInSuggestions',
			helpKey: 'OptionEnableExternalContentInSuggestionsHelp'
		}
	] as const;

	async function load(): Promise<void> {
		if (!resolvedClient) {
			status = 'error';
			return;
		}

		status = 'loading';
		try {
			const [loadedConfiguration, metadata] = await Promise.all([
				resolvedClient.getConfiguration(),
				resolvedClient.getNamedConfiguration<MetadataConfiguration>('metadata')
			]);
			configuration = loadedConfiguration;
			values = readDisplaySettings(loadedConfiguration, metadata ?? {});
			status = 'ready';
		} catch {
			status = 'error';
		}
	}

	async function save(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		if (!resolvedClient || !configuration) return;

		saving = true;
		saved = false;
		saveError = false;

		const applied = applyDisplaySettings(configuration, values);

		try {
			await resolvedClient.updateConfiguration(applied.configuration);
			await resolvedClient.updateNamedConfiguration('metadata', applied.metadata);
			configuration = applied.configuration;
			saved = true;
		} catch {
			saveError = true;
		} finally {
			saving = false;
		}
	}

	onMount(() => {
		void load();
	});
</script>

{#if status === 'loading'}
	<Loading />
{:else if status === 'error'}
	<ErrorState message={i18n.t('DisplayLoadError')} onRetry={() => load()} />
{:else}
	<form class="settings" onsubmit={(event) => void save(event)}>
		{#if saved}
			<p class="notice success" role="status">{i18n.t('SettingsSaved')}</p>
		{/if}
		{#if saveError}
			<p class="notice error" role="alert">{i18n.t('App.LibrariesSaveError')}</p>
		{/if}

		<div class="field">
			<label for="date-added-behavior">{i18n.t('LabelDateAddedBehavior')}</label>
			<select
				id="date-added-behavior"
				name="dateAddedBehavior"
				value={values.dateAddedBehavior}
				onchange={(event) =>
					(values = {
						...values,
						dateAddedBehavior: event.currentTarget.value as DateAddedBehavior
					})}
				disabled={saving}
			>
				<option value={'import' satisfies DateAddedBehavior}>{i18n.t('OptionDateAddedImportTime')}</option>
				<option value={'file' satisfies DateAddedBehavior}>{i18n.t('OptionDateAddedFileTime')}</option>
			</select>
			<p class="help">{i18n.t('LabelDateAddedBehaviorHelp')}</p>
		</div>

		{#each CHECKBOXES as option (option.key)}
			<div class="check-field">
				<label class="check">
					<input
						type="checkbox"
						name={option.key}
						checked={values[option.key]}
						onchange={(event) =>
							(values = { ...values, [option.key]: event.currentTarget.checked })}
						disabled={saving}
					/>
					<span>{i18n.t(option.labelKey)}</span>
				</label>
				{#if option.helpKey}
					<p class="help">{i18n.t(option.helpKey)}</p>
				{/if}
			</div>
		{/each}

		<div class="actions">
			<button class="button primary" type="submit" disabled={saving}>
				{i18n.t('Save')}
			</button>
		</div>
	</form>
{/if}

<style>
	.settings {
		display: flex;
		flex-direction: column;
		gap: var(--space-24);
		max-width: 62ch;
	}

	.field,
	.check-field {
		display: flex;
		flex-direction: column;
		gap: var(--space-8);
	}

	label {
		color: var(--color-text);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-medium);
	}

	select {
		min-height: var(--control-min);
		padding: 0 var(--space-12);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font-size: var(--font-size-16);
	}

	.check {
		display: flex;
		align-items: flex-start;
		gap: var(--space-12);
		min-height: var(--control-min);
		cursor: pointer;
	}

	.check input {
		flex: none;
		width: var(--space-20);
		height: var(--space-20);
		margin: var(--space-4) 0 0;
		accent-color: var(--color-accent);
	}

	.help {
		margin: 0;
		color: var(--color-text-muted);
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

	.notice.error {
		color: var(--color-danger-text, var(--color-text));
	}

	.actions {
		display: flex;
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

	select:focus-visible,
	.check input:focus-visible,
	.button:focus-visible {
		outline: 2px solid var(--color-accent);
		outline-offset: 2px;
	}

	@media (min-width: 1920px) {
		.button {
			min-height: var(--control-tv);
			font-size: var(--font-size-20);
		}
	}
</style>
