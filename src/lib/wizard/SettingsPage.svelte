<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';

	import type { JellyfinApiClient } from '#lib/api/index.js';
	import type { StorageLike } from '#lib/connection/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';

	import { defaultWizardNavigate, WizardPageController } from './page.svelte.js';
	import { hashForStep } from './steps.js';
	import { getWizardStore, type WizardStore } from './store.svelte.js';
	import WizardAlert from './WizardAlert.svelte';
	import WizardFrame from './WizardFrame.svelte';
	import WizardNav from './WizardNav.svelte';

	let {
		client = undefined,
		store = getWizardStore(),
		navigate = defaultWizardNavigate,
		storage = undefined
	}: {
		client?: JellyfinApiClient | null;
		store?: WizardStore;
		navigate?: typeof defaultWizardNavigate;
		storage?: StorageLike | null;
	} = $props();

	const i18n = getI18nStore();
	const page = untrack(() => new WizardPageController({
		step: 'wizard-settings',
		store,
		client,
		navigate,
		storage
	}));

	let languageSelect = $state<HTMLSelectElement | null>(null);

	const messageKey = $derived.by<string | null>(() => {
		const firstFieldError = Object.values(page.fieldErrors)[0];
		if (firstFieldError) return firstFieldError;
		if (page.errorKind === 'no-server') return 'App.WizardNoServer';
		if (page.errorKind === 'forbidden') return 'App.WizardForbidden';
		if (page.errorKind === 'request' || page.errorKind === 'unknown') {
			return 'App.WizardSaveFailed';
		}
		return null;
	});

	const languages = $derived.by(() => {
		const seen: string[] = [];
		return store.cultures.filter((culture) => {
			const code = culture.TwoLetterISOLanguageName ?? '';
			if (code.length === 0 || seen.includes(code)) return false;
			seen.push(code);
			return true;
		});
	});

	function back(): void {
		page.navigate(hashForStep('wizard-library'));
	}

	async function onSubmit(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		const saved = await page.run((current) => store.saveSettings(current));
		if (saved) page.navigate(hashForStep('wizard-remoteaccess'));
	}

	onMount(() => {
		void page.boot({ settings: true });
	});

	$effect(() => {
		if (page.status !== 'ready') return;
		void tick().then(() => languageSelect?.focus());
	});
</script>

{#if !page.redirected}
<WizardFrame
	step="wizard-settings"
	title={i18n.t('HeaderPreferredMetadataLanguage')}
	description={i18n.t('DefaultMetadataLangaugeDescription')}
	busy={page.status === 'loading'}
>
	{#if messageKey}
		<WizardAlert {messageKey} />
	{/if}

	{#if page.status !== 'loading'}
		<form class="wizard-form" aria-busy={page.busy} onsubmit={(event) => void onSubmit(event)}>
			<div class="wizard-field">
				<label for="wizard-metadata-language">{i18n.t('LabelLanguage')}</label>
				<select
					id="wizard-metadata-language"
					bind:this={languageSelect}
					name="metadataLanguage"
					aria-required="true"
					value={store.data.preferredMetadataLanguage}
					onchange={(event) => {
						store.patch({ preferredMetadataLanguage: event.currentTarget.value });
						page.clearField('preferredMetadataLanguage');
					}}
					aria-invalid={page.fieldErrors.preferredMetadataLanguage ? 'true' : undefined}
					disabled={page.busy}
				>
					{#each languages as culture (culture.TwoLetterISOLanguageName)}
						<option value={culture.TwoLetterISOLanguageName}>
							{culture.DisplayName ?? culture.Name}
						</option>
					{/each}
				</select>
				{#if page.fieldErrors.preferredMetadataLanguage}
					<p class="field-error">{i18n.t(page.fieldErrors.preferredMetadataLanguage)}</p>
				{/if}
			</div>

			<div class="wizard-field">
				<label for="wizard-metadata-country">{i18n.t('LabelCountry')}</label>
				<select
					id="wizard-metadata-country"
					name="metadataCountry"
					aria-required="true"
					value={store.data.metadataCountryCode}
					onchange={(event) => {
						store.patch({ metadataCountryCode: event.currentTarget.value });
						page.clearField('metadataCountryCode');
					}}
					aria-invalid={page.fieldErrors.metadataCountryCode ? 'true' : undefined}
					disabled={page.busy}
				>
					{#each store.countries as country (country.TwoLetterISORegionName)}
						<option value={country.TwoLetterISORegionName}>{country.DisplayName}</option>
					{/each}
				</select>
				{#if page.fieldErrors.metadataCountryCode}
					<p class="field-error">{i18n.t(page.fieldErrors.metadataCountryCode)}</p>
				{/if}
			</div>

			<WizardNav busy={page.busy} onPrevious={back} />
		</form>
	{/if}
</WizardFrame>
{/if}
