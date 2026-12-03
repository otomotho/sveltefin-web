<script lang="ts">
	import { onMount, untrack } from 'svelte';

	import type { JellyfinApiClient, ServerConfiguration } from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import { resolveActiveClient } from './active-client.js';
	import {
		applyMetadataSettings,
		IMAGE_RESOLUTION_OPTIONS,
		readMetadataSettings,
		validateMetadataSettings,
		type MetadataSettings,
		type MetadataSettingsErrors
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
	let cultures = $state.raw<{ code: string; name: string }[]>([]);
	let countries = $state.raw<{ code: string; name: string }[]>([]);

	let values = $state<MetadataSettings>({
		preferredMetadataLanguage: '',
		metadataCountryCode: '',
		dummyChapterDuration: 0,
		chapterImageResolution: 'MatchSource'
	});
	let fieldErrors = $state<MetadataSettingsErrors>({});

	async function load(): Promise<void> {
		if (!resolvedClient) {
			status = 'error';
			return;
		}

		status = 'loading';
		try {
			const [loadedConfiguration, loadedCultures, loadedCountries] = await Promise.all([
				resolvedClient.getConfiguration(),
				resolvedClient.getCultures(),
				resolvedClient.getCountries()
			]);

			configuration = loadedConfiguration;
			values = readMetadataSettings(loadedConfiguration);
			cultures = loadedCultures
				.filter((culture) => (culture.TwoLetterISOLanguageName ?? '').length > 0)
				.map((culture) => ({
					code: culture.TwoLetterISOLanguageName ?? '',
					name: culture.DisplayName ?? culture.TwoLetterISOLanguageName ?? ''
				}));
			countries = loadedCountries
				.filter((country) => (country.TwoLetterISORegionName ?? '').length > 0)
				.map((country) => ({
					code: country.TwoLetterISORegionName ?? '',
					name: country.DisplayName ?? country.TwoLetterISORegionName ?? ''
				}));
			status = 'ready';
		} catch {
			status = 'error';
		}
	}

	async function save(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		if (!resolvedClient || !configuration) return;

		const errors = validateMetadataSettings(values);
		fieldErrors = errors;
		if (Object.keys(errors).length > 0) return;

		saving = true;
		saved = false;
		saveError = false;

		const applied = applyMetadataSettings(configuration, values);

		try {
			await resolvedClient.updateConfiguration(applied);
			configuration = applied;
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
	<ErrorState message={i18n.t('MetadataImagesLoadError')} onRetry={() => load()} />
{:else}
	<form class="settings" onsubmit={(event) => void save(event)}>
		{#if saved}
			<p class="notice success" role="status">{i18n.t('SettingsSaved')}</p>
		{/if}
		{#if saveError}
			<p class="notice error" role="alert">{i18n.t('App.LibrariesSaveError')}</p>
		{/if}

		<section class="section">
			<h2>{i18n.t('HeaderPreferredMetadataLanguage')}</h2>
			<p class="help">{i18n.t('DefaultMetadataLangaugeDescription')}</p>

			<div class="field">
				<label for="metadata-language">{i18n.t('LabelLanguage')}</label>
				<select
					id="metadata-language"
					name="language"
					value={values.preferredMetadataLanguage}
					onchange={(event) =>
						(values = { ...values, preferredMetadataLanguage: event.currentTarget.value })}
					aria-invalid={fieldErrors.preferredMetadataLanguage ? 'true' : undefined}
					disabled={saving}
				>
					{#each cultures as culture (culture.code)}
						<option value={culture.code}>{culture.name}</option>
					{/each}
				</select>
				{#if fieldErrors.preferredMetadataLanguage}
					<p class="field-error">{i18n.t('App.WizardLanguageRequired')}</p>
				{/if}
			</div>

			<div class="field">
				<label for="metadata-country">{i18n.t('LabelCountry')}</label>
				<select
					id="metadata-country"
					name="country"
					value={values.metadataCountryCode}
					onchange={(event) =>
						(values = { ...values, metadataCountryCode: event.currentTarget.value })}
					aria-invalid={fieldErrors.metadataCountryCode ? 'true' : undefined}
					disabled={saving}
				>
					{#each countries as country (country.code)}
						<option value={country.code}>{country.name}</option>
					{/each}
				</select>
				{#if fieldErrors.metadataCountryCode}
					<p class="field-error">{i18n.t('App.WizardCountryRequired')}</p>
				{/if}
			</div>
		</section>

		<section class="section">
			<h2>{i18n.t('HeaderDummyChapter')}</h2>

			<div class="field">
				<label for="dummy-chapter-duration">{i18n.t('LabelDummyChapterDuration')}</label>
				<input
					id="dummy-chapter-duration"
					name="dummyChapterDuration"
					type="number"
					value={values.dummyChapterDuration}
					oninput={(event) =>
						(values = { ...values, dummyChapterDuration: event.currentTarget.valueAsNumber })}
					aria-invalid={fieldErrors.dummyChapterDuration ? 'true' : undefined}
					disabled={saving}
				/>
				<p class="help">{i18n.t('LabelDummyChapterDurationHelp')}</p>
				{#if fieldErrors.dummyChapterDuration}
					<p class="field-error">{i18n.t('App.LibrariesInvalidDuration')}</p>
				{/if}
			</div>

			<div class="field">
				<label for="chapter-image-resolution">{i18n.t('LabelChapterImageResolution')}</label>
				<select
					id="chapter-image-resolution"
					name="chapterImageResolution"
					value={values.chapterImageResolution}
					onchange={(event) =>
						(values = {
							...values,
							chapterImageResolution: event.currentTarget.value as MetadataSettings['chapterImageResolution']
						})}
					disabled={saving}
				>
					{#each IMAGE_RESOLUTION_OPTIONS as option (option.value)}
						<option value={option.value}>
							{option.labelKey ? i18n.t(option.labelKey) : option.label}
						</option>
					{/each}
				</select>
				<p class="help">{i18n.t('LabelChapterImageResolutionHelp')}</p>
			</div>
		</section>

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
		gap: var(--space-32);
		max-width: 62ch;
	}

	.section {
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
	}

	label {
		color: var(--color-text);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-medium);
	}

	input,
	select {
		min-height: var(--control-min);
		padding: 0 var(--space-12);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font-size: var(--font-size-16);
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

	.notice.error {
		color: var(--color-danger);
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

	input:focus-visible,
	select:focus-visible,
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
