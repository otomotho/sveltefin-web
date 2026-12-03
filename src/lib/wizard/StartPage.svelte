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
		step: 'wizard-start',
		store,
		client,
		navigate,
		storage
	}));

	let nameInput = $state<HTMLInputElement | null>(null);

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

	async function onSubmit(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		const saved = await page.run((current) => store.saveStart(current));
		if (saved) page.navigate(hashForStep('wizard-user'));
	}

	onMount(() => {
		void page.boot({ start: true });
	});

	$effect(() => {
		if (page.status !== 'ready') return;
		void tick().then(() => nameInput?.focus());
	});
</script>

{#if !page.redirected}
<WizardFrame
	step="wizard-start"
	title={i18n.t('WelcomeToProject')}
	description={i18n.t('ThisWizardWillGuideYou')}
	busy={page.status === 'loading'}
>
	{#if messageKey}
		<WizardAlert {messageKey} />
		{#if page.errorKind === 'no-server'}
			<p class="wizard-empty">
				<a class="text-link" href="#/addserver">{i18n.t('App.LoginAddServer')}</a>
			</p>
		{/if}
	{/if}

	{#if page.status !== 'loading' && page.errorKind !== 'no-server'}
		<form class="wizard-form" aria-busy={page.busy} onsubmit={(event) => void onSubmit(event)}>
			<div class="wizard-field">
				<label for="wizard-server-name">{i18n.t('LabelServerName')}</label>
				<input
					id="wizard-server-name"
					bind:this={nameInput}
					type="text"
					name="serverName"
					aria-required="true"
					autocomplete="off"
					value={store.data.serverName}
					oninput={(event) => {
						store.patch({ serverName: event.currentTarget.value });
						page.clearField('serverName');
					}}
					aria-invalid={page.fieldErrors.serverName ? 'true' : undefined}
					aria-describedby={page.fieldErrors.serverName
						? 'wizard-server-name-help wizard-server-name-error'
						: 'wizard-server-name-help'}
					disabled={page.busy}
				/>
				<p id="wizard-server-name-help" class="help">{i18n.t('LabelServerNameHelp')}</p>
				{#if page.fieldErrors.serverName}
					<p id="wizard-server-name-error" class="field-error">
						{i18n.t(page.fieldErrors.serverName)}
					</p>
				{/if}
			</div>

			<div class="wizard-field">
				<label for="wizard-ui-culture">{i18n.t('LabelPreferredDisplayLanguage')}</label>
				<select
					id="wizard-ui-culture"
					name="uiCulture"
					value={store.data.uiCulture}
					onchange={(event) => {
						store.patch({ uiCulture: event.currentTarget.value });
						page.clearField('uiCulture');
					}}
					disabled={page.busy}
				>
					{#each store.languages as language (language.Value)}
						<option value={language.Value}>{language.Name}</option>
					{/each}
				</select>
			</div>

			<WizardNav busy={page.busy} />

			<p class="quick-guide">
				<a
					href="https://jellyfin.org/docs/general/post-install/setup-wizard/"
					target="_blank"
					rel="noopener noreferrer"
				>
					{i18n.t('ButtonQuickStartGuide')}
				</a>
			</p>
		</form>
	{/if}
</WizardFrame>
{/if}

<style>
	.quick-guide {
		margin: var(--space-16) 0 0;
		font-size: var(--font-size-14);
	}

	.text-link {
		display: inline-flex;
		min-height: var(--control-min);
		align-items: center;
	}
</style>
