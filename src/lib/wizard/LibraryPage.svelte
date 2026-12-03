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

	const COLLECTION_TYPES = [
		{ value: 'movies', labelKey: 'Movies' },
		{ value: 'music', labelKey: 'TabMusic' },
		{ value: 'tvshows', labelKey: 'Shows' },
		{ value: 'books', labelKey: 'Books' },
		{ value: 'homevideos', labelKey: 'HomeVideosPhotos' },
		{ value: 'musicvideos', labelKey: 'MusicVideos' },
		{ value: 'mixed', labelKey: 'MixedMoviesShows' }
	] as const;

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
		step: 'wizard-library',
		store,
		client,
		navigate,
		storage
	}));

	let nameInput = $state<HTMLInputElement | null>(null);
	let added = $state(false);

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

	const metadataLanguages = $derived.by(() => {
		const seen: string[] = [];
		return store.cultures.filter((culture) => {
			const code = culture.TwoLetterISOLanguageName ?? '';
			if (code.length === 0 || seen.includes(code)) return false;
			seen.push(code);
			return true;
		});
	});

	function typeLabel(collectionType: string | null | undefined): string {
		const entry = COLLECTION_TYPES.find((type) => type.value === collectionType);
		return i18n.t(entry?.labelKey ?? 'Other');
	}

	function back(): void {
		page.navigate(hashForStep('wizard-user'));
	}

	function next(): void {
		page.navigate(hashForStep('wizard-settings'));
	}

	async function addLibrary(): Promise<void> {
		added = false;
		const saved = await page.run((current) => store.addLibrary(current));
		added = saved;
		if (saved) {
			await tick();
			nameInput?.focus();
		}
	}

	onMount(() => {
		void page.boot({ library: true });
	});

	$effect(() => {
		if (page.status !== 'ready') return;
		void tick().then(() => nameInput?.focus());
	});
</script>

{#if !page.redirected}
<WizardFrame
	step="wizard-library"
	title={i18n.t('HeaderSetupLibrary')}
	busy={page.status === 'loading'}
>
	{#if messageKey}
		<WizardAlert {messageKey} />
	{/if}

	{#if added}
		<p class="added" role="status">{i18n.t('App.WizardAdded')}</p>
	{/if}

	{#if page.status !== 'loading'}
		<h2 class="wizard-section-title">{i18n.t('App.WizardLibraryList')}</h2>
		{#if store.libraries.length === 0}
			<p class="wizard-empty">{i18n.t('App.WizardNoLibraries')}</p>
		{:else}
			<ul class="wizard-library-list">
				{#each store.libraries as library (library.ItemId ?? library.Name)}
					<li>
						<span class="library-name">{library.Name}</span>
						<span class="library-meta">{typeLabel(library.CollectionType)}</span>
						<span class="library-meta">{(library.Locations ?? []).join(', ')}</span>
					</li>
				{/each}
			</ul>
		{/if}

		<h2 class="wizard-section-title">{i18n.t('ButtonAddMediaLibrary')}</h2>
		<form
			class="wizard-form"
			aria-busy={page.busy}
			onsubmit={(event) => {
				event.preventDefault();
				void addLibrary();
			}}
		>
			<div class="wizard-field">
				<label for="wizard-library-name">{i18n.t('App.WizardLibraryName')}</label>
				<input
					id="wizard-library-name"
					bind:this={nameInput}
					type="text"
					name="libraryName"
					value={store.data.libraryDraft.name}
					oninput={(event) => {
						store.patch({
							libraryDraft: { ...store.data.libraryDraft, name: event.currentTarget.value }
						});
						page.clearField('name');
					}}
					aria-invalid={page.fieldErrors.name ? 'true' : undefined}
					disabled={page.busy}
				/>
				{#if page.fieldErrors.name}
					<p class="field-error">{i18n.t(page.fieldErrors.name)}</p>
				{/if}
			</div>

			<div class="wizard-field">
				<label for="wizard-library-path">{i18n.t('LabelPath')}</label>
				<input
					id="wizard-library-path"
					type="text"
					name="libraryPath"
					spellcheck="false"
					value={store.data.libraryDraft.path}
					oninput={(event) => {
						store.patch({
							libraryDraft: { ...store.data.libraryDraft, path: event.currentTarget.value }
						});
						page.clearField('path');
					}}
					aria-invalid={page.fieldErrors.path ? 'true' : undefined}
					aria-describedby="wizard-library-path-help"
					disabled={page.busy}
				/>
				<p id="wizard-library-path-help" class="help">{i18n.t('App.WizardLibraryPathHelp')}</p>
				{#if page.fieldErrors.path}
					<p class="field-error">{i18n.t(page.fieldErrors.path)}</p>
				{/if}
			</div>

			<div class="wizard-form-grid">
				<div class="wizard-field">
					<label for="wizard-library-type">{i18n.t('LabelType')}</label>
					<select
						id="wizard-library-type"
						name="libraryType"
						value={store.data.libraryDraft.collectionType}
						onchange={(event) => {
							store.patch({
								libraryDraft: { ...store.data.libraryDraft, collectionType: event.currentTarget.value }
							});
							page.clearField('collectionType');
						}}
						aria-required="true"
						aria-invalid={page.fieldErrors.collectionType || store.data.libraryDraft.collectionType === ''
							? 'true'
							: undefined}
						disabled={page.busy}
					>
						<option value="">{i18n.t('App.WizardSelectLibraryType')}</option>
						{#each COLLECTION_TYPES as type (type.value)}
							<option value={type.value}>{i18n.t(type.labelKey)}</option>
						{/each}
					</select>
					{#if page.fieldErrors.collectionType}
						<p class="field-error">{i18n.t(page.fieldErrors.collectionType)}</p>
					{/if}
				</div>

				<div class="wizard-field">
					<label for="wizard-library-language">{i18n.t('App.WizardMetadataLanguage')}</label>
					<select
						id="wizard-library-language"
						name="metadataLanguage"
						value={store.data.libraryDraft.metadataLanguage}
						onchange={(event) => {
							store.patch({
								libraryDraft: {
									...store.data.libraryDraft,
									metadataLanguage: event.currentTarget.value
								}
							});
						}}
						disabled={page.busy}
					>
						<option value="">{i18n.t('App.WizardDefault')}</option>
						{#each metadataLanguages as culture (culture.TwoLetterISOLanguageName)}
							<option value={culture.TwoLetterISOLanguageName}>
								{culture.DisplayName ?? culture.Name}
							</option>
						{/each}
					</select>
				</div>
			</div>

			<div class="wizard-form-actions">
				<button type="submit" class="primary" disabled={page.busy}>
					{i18n.t('ButtonAddMediaLibrary')}
				</button>
			</div>
		</form>

		<WizardNav busy={page.busy} onPrevious={back} nextType="button" onNext={next} />
	{/if}
</WizardFrame>
{/if}

<style>
	.added {
		margin: 0 0 var(--space-16);
		padding: var(--space-8) var(--space-12);
		border: 1px solid var(--color-accent);
		border-radius: var(--radius-sm);
		background: var(--color-accent-soft);
		font-size: var(--font-size-14);
	}
</style>
