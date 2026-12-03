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
		step: 'wizard-user',
		store,
		client,
		navigate,
		storage
	}));

	let usernameInput = $state<HTMLInputElement | null>(null);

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

	function back(): void {
		page.navigate(hashForStep('wizard-start'));
	}

	async function onSubmit(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		const saved = await page.run((current) => store.saveUser(current));
		if (saved) page.navigate(hashForStep('wizard-library'));
	}

	onMount(() => {
		void page.boot();
	});

	$effect(() => {
		if (page.status !== 'ready') return;
		void tick().then(() => usernameInput?.focus());
	});
</script>

{#if !page.redirected}
<WizardFrame
	step="wizard-user"
	title={i18n.t('TellUsAboutYourself')}
	description={i18n.t('UserProfilesIntro')}
	busy={page.status === 'loading'}
>
	{#if messageKey}
		<WizardAlert {messageKey} />
	{/if}

	{#if page.status !== 'loading'}
		<form class="wizard-form" aria-busy={page.busy} onsubmit={(event) => void onSubmit(event)}>
			<div class="wizard-field">
				<label for="wizard-username">{i18n.t('LabelUsername')}</label>
				<input
					id="wizard-username"
					bind:this={usernameInput}
					type="text"
					name="username"
					aria-required="true"
					autocomplete="username"
					value={store.data.username}
					oninput={(event) => {
						store.patch({ username: event.currentTarget.value });
						page.clearField('username');
					}}
					aria-invalid={page.fieldErrors.username ? 'true' : undefined}
					aria-describedby={page.fieldErrors.username
						? 'wizard-username-help wizard-username-error'
						: 'wizard-username-help'}
					disabled={page.busy}
				/>
				<p id="wizard-username-help" class="help">{i18n.t('SelectAdminUsername')}</p>
				{#if page.fieldErrors.username}
					<p id="wizard-username-error" class="field-error">
						{i18n.t(page.fieldErrors.username)}
					</p>
				{/if}
			</div>

			<div class="wizard-field">
				<label for="wizard-password">{i18n.t('LabelPassword')}</label>
				<input
					id="wizard-password"
					type="password"
					name="password"
					aria-required="true"
					autocomplete="new-password"
					value={store.data.password}
					oninput={(event) => {
						store.patch({ password: event.currentTarget.value });
						page.clearField('password');
					}}
					aria-invalid={page.fieldErrors.password ? 'true' : undefined}
					aria-describedby={page.fieldErrors.password
						? 'wizard-password-help wizard-password-error'
						: 'wizard-password-help'}
					disabled={page.busy}
				/>
				<p id="wizard-password-help" class="help">{i18n.t('PasswordRequiredForAdmin')}</p>
				{#if page.fieldErrors.password}
					<p id="wizard-password-error" class="field-error">
						{i18n.t(page.fieldErrors.password)}
					</p>
				{/if}
			</div>

			<div class="wizard-field">
				<label for="wizard-password-confirm">{i18n.t('LabelPasswordConfirm')}</label>
				<input
					id="wizard-password-confirm"
					type="password"
					name="passwordConfirm"
					aria-required="true"
					autocomplete="new-password"
					value={store.data.passwordConfirm}
					oninput={(event) => {
						store.patch({ passwordConfirm: event.currentTarget.value });
						page.clearField('passwordConfirm');
					}}
					aria-invalid={page.fieldErrors.passwordConfirm ? 'true' : undefined}
					aria-describedby={page.fieldErrors.passwordConfirm
						? 'wizard-password-confirm-error'
						: undefined}
					disabled={page.busy}
				/>
				{#if page.fieldErrors.passwordConfirm}
					<p id="wizard-password-confirm-error" class="field-error">
						{i18n.t(page.fieldErrors.passwordConfirm)}
					</p>
				{/if}
			</div>

			<p class="wizard-empty">{i18n.t('MoreUsersCanBeAddedLater')}</p>

			<WizardNav busy={page.busy} onPrevious={back} />
		</form>
	{/if}
</WizardFrame>
{/if}
